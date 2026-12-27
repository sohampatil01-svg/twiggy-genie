import crypto from 'node:crypto';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import { cartItems, dishes, restaurants, users } from './src/db/schema.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  createSession,
  deleteSessionByToken,
  hashPassword,
  sanitizeUser,
  verifyPassword,
} from './src/server/auth.ts';
import {
  annotateDish,
  buildCartResponse,
  buildEffectiveProfile,
  getDistinctCuisines,
  loadAllRestaurantsAndDishes,
} from './src/server/catalog.ts';
import {
  addToCartService,
  advanceOrderService,
  cancelOrderService,
  getOrderForUserService,
  getRestaurantMenuService,
  listOrdersForUserService,
  placeOrderService,
  previewOrderService,
  removeFromCartService,
  searchRestaurantsService,
  updateCartItemService,
} from './src/server/commerce.ts';
import { GenieError, resetGenieSession, runGenieTurn } from './src/server/genie.ts';
import { handleMcpMethodNotAllowed, handleMcpPost } from './src/server/mcp.ts';
import {
  ALLERGENS,
  checkDishEligibility,
  checkRestaurantOpen,
  CITIES,
  CITY_DEFAULT_LOCATIONS,
  DEFAULT_DELIVERY_SPEED_KMH,
  DIETS,
  formatIstTime,
  FREE_DELIVERY_THRESHOLD,
  getCityDefaultLocation,
  HIGH_VALUE_ORDER_THRESHOLD,
  isValidDiet,
  normalizeAllergens,
  ORDER_STATUS_FLOW,
} from './src/server/rules.ts';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

const signupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  email: z.string().trim().email('Valid email is required').max(200),
  password: z.string().min(6, 'Password must be at least 6 characters').max(200),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(80).optional(),
  diet: z.enum(DIETS).optional(),
  allergens: z.array(z.string().trim().max(40)).max(20).optional(),
  budget: z.number().int().positive().max(100000).nullable().optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(1, 'Password is required'),
});

const profileUpdateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  address: z.string().trim().max(300).optional(),
  city: z.string().trim().max(80).optional(),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  diet: z.enum(DIETS).optional(),
  allergens: z.array(z.string().trim().max(40)).max(20).optional(),
  budget: z.number().int().positive().max(100000).nullable().optional(),
});

const evalTokenSchema = z.object({
  diet: z.enum(DIETS).default('nonveg'),
  allergens: z.array(z.string().trim().max(40)).max(20).default([]),
  city: z.string().trim().min(1).max(80).default('Bengaluru'),
  budget: z.number().int().positive().max(100000).nullable().optional(),
  name: z.string().trim().min(1).max(120).optional(),
  address: z.string().trim().max(300).optional(),
});

const addCartItemSchema = z.object({
  dishId: z.string().trim().min(1).max(40),
  quantity: z.number().int().min(1).max(50).default(1),
  replaceCart: z.boolean().optional(),
});

const updateCartQtySchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

const previewOrderSchema = z.object({
  deliveryAddress: z.string().trim().max(300).optional(),
});

const placeOrderSchema = z.object({
  deliveryAddress: z.string().trim().max(300).optional(),
  confirmationId: z.string().trim().max(120).optional(),
  confirmHighValue: z.boolean().optional(),
  highValueConfirmed: z.boolean().optional(),
});

const cancelOrderSchema = z.object({
  reason: z.string().trim().max(240).optional(),
});

const chatSchema = z.object({
  message: z.string().trim().max(2000).optional(),
  session_id: z.string().trim().max(80).optional(),
  action: z.enum(['confirm', 'confirm_high_value', 'cancel']).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(4000),
      }),
    )
    .max(30)
    .optional(),
});

function parseCsvAllergens(raw: unknown): string[] | undefined {
  if (typeof raw !== 'string') return undefined;
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? normalizeAllergens(parts) : [];
}

function handleRouteError(res: Response, label: string, error: unknown): void {
  console.error(`${label}:`, error);
  res.status(500).json({ error: 'Something went wrong while processing your request.' });
}

// Health check (does not eagerly probe DB)
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', istTime: formatIstTime() });
});

// Metadata endpoint
app.get('/api/meta', async (_req: Request, res: Response) => {
  try {
    const cuisines = await getDistinctCuisines();
    const now = new Date();
    res.json({
      cities: CITIES,
      cityCoords: CITY_DEFAULT_LOCATIONS,
      cuisines,
      diets: DIETS,
      allergens: ALLERGENS,
      orderStatuses: ORDER_STATUS_FLOW,
      highValueThreshold: HIGH_VALUE_ORDER_THRESHOLD,
      freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
      deliverySpeedKmh: DEFAULT_DELIVERY_SPEED_KMH,
      currentIstTime: formatIstTime(now),
      currentIstIso: now.toISOString(),
    });
  } catch (error) {
    handleRouteError(res, 'GET /api/meta failed', error);
  }
});

// ==================== MCP (Stateless Streamable HTTP) ====================

app.post('/mcp', requireAuth, handleMcpPost);
app.get('/mcp', requireAuth, handleMcpMethodNotAllowed);
app.delete('/mcp', requireAuth, handleMcpMethodNotAllowed);

// ==================== GENIE CHAT (GEMINI + /mcp) ====================

app.post('/api/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = chatSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid chat payload.' });
    return;
  }

  try {
    const token = req.authToken;
    if (!token) {
      res.status(401).json({ error: 'Bearer token is required for Genie chat.' });
      return;
    }
    const result = await runGenieTurn({
      user: req.authUser!,
      userToken: token,
      message: parsed.data.message,
      sessionId: parsed.data.session_id,
      action: parsed.data.action,
      history: parsed.data.history,
    });
    res.json(result);
  } catch (error) {
    if (error instanceof GenieError) {
      res.status(error.status).json({ error: error.message, code: error.code });
      return;
    }
    handleRouteError(res, 'POST /api/chat failed', error);
  }
});

app.post('/api/chat/stream', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = chatSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid chat payload.' });
    return;
  }

  const token = req.authToken;
  if (!token) {
    res.status(401).json({ error: 'Bearer token is required for Genie chat.' });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const sendEvent = (event: string, data: unknown) => {
    if (res.writableEnded) return;
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await runGenieTurn({
      user: req.authUser!,
      userToken: token,
      message: parsed.data.message,
      sessionId: parsed.data.session_id,
      action: parsed.data.action,
      history: parsed.data.history,
      callbacks: {
        onToolStart: (ev) => sendEvent('tool_start', ev),
        onToolResult: (ev) => sendEvent('tool_result', ev),
        onTextDelta: (text) => sendEvent('text_delta', { text }),
        onCartUpdate: (cart) => sendEvent('cart_update', { cart }),
        onConfirmation: (pending_confirmation) =>
          sendEvent('confirmation', { pending_confirmation }),
        onOrderPlaced: (order) => sendEvent('order_placed', { order }),
      },
    });
    sendEvent('done', result);
  } catch (error) {
    if (error instanceof GenieError) {
      sendEvent('error', { error: error.message, code: error.code });
    } else {
      console.error('POST /api/chat/stream failed:', error);
      sendEvent('error', {
        error: 'Genie encountered an unexpected error. Please try again.',
        code: 'INTERNAL_ERROR',
      });
    }
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/chat/reset', requireAuth, (req: AuthRequest, res: Response) => {
  const sessionId =
    typeof req.body?.session_id === 'string' && req.body.session_id.trim()
      ? req.body.session_id.trim()
      : 'default';
  resetGenieSession(req.authUser!.id, sessionId);
  res.json({ ok: true });
});

// ==================== AUTH ====================

app.post('/api/auth/signup', async (req: Request, res: Response) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid signup payload.' });
    return;
  }

  try {
    const email = parsed.data.email.toLowerCase();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing[0]) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const cityLoc = getCityDefaultLocation(parsed.data.city);
    const uid = `local-${crypto.randomUUID()}`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email,
        passwordHash: hashPassword(parsed.data.password),
        name: parsed.data.name,
        address: parsed.data.address?.trim() || cityLoc.label,
        city: cityLoc.city,
        lat: cityLoc.lat,
        lng: cityLoc.lng,
        diet: parsed.data.diet ?? 'nonveg',
        allergens: normalizeAllergens(parsed.data.allergens),
        budget: parsed.data.budget ?? null,
        isEval: false,
      })
      .returning();

    const token = await createSession(created.id);
    res.status(201).json({ token, user: sanitizeUser(created) });
  } catch (error) {
    handleRouteError(res, 'POST /api/auth/signup failed', error);
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid login credentials.' });
    return;
  }

  try {
    const email = parsed.data.email.toLowerCase();
    const rows = await db.select().from(users).where(eq(users.email, email)).limit(1);
    const user = rows[0];
    if (!user || !verifyPassword(parsed.data.password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = await createSession(user.id);
    res.json({ token, user: sanitizeUser(user) });
  } catch (error) {
    handleRouteError(res, 'POST /api/auth/login failed', error);
  }
});

app.post('/api/auth/firebase', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    res.json({ user: sanitizeUser(req.authUser!) });
  } catch (error) {
    handleRouteError(res, 'POST /api/auth/firebase failed', error);
  }
});

app.post('/api/auth/logout', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (req.authKind === 'session' && req.authToken) {
      await deleteSessionByToken(req.authToken);
    }
    res.json({ ok: true });
  } catch (error) {
    handleRouteError(res, 'POST /api/auth/logout failed', error);
  }
});

// ==================== EVAL TOKEN ====================

app.post('/api/eval/token', async (req: Request, res: Response) => {
  const parsed = evalTokenSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid eval token payload.' });
    return;
  }

  try {
    const cityLoc = getCityDefaultLocation(parsed.data.city);
    const uid = `eval-${crypto.randomUUID()}`;
    const email = `${uid}@eval.twiggy.local`;
    const [created] = await db
      .insert(users)
      .values({
        uid,
        email,
        passwordHash: null,
        name: parsed.data.name ?? `Eval Diner (${cityLoc.city})`,
        address: parsed.data.address ?? cityLoc.label,
        city: cityLoc.city,
        lat: cityLoc.lat,
        lng: cityLoc.lng,
        diet: parsed.data.diet,
        allergens: normalizeAllergens(parsed.data.allergens),
        budget: parsed.data.budget ?? null,
        isEval: true,
      })
      .returning();

    const token = await createSession(created.id);
    res.status(201).json({
      token,
      user: sanitizeUser(created),
    });
  } catch (error) {
    handleRouteError(res, 'POST /api/eval/token failed', error);
  }
});

// ==================== PROFILE ====================

app.get('/api/profile', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    res.json({ user: sanitizeUser(req.authUser!) });
  } catch (error) {
    handleRouteError(res, 'GET /api/profile failed', error);
  }
});

async function handleProfileUpdate(req: AuthRequest, res: Response) {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid profile update.' });
    return;
  }

  try {
    const current = req.authUser!;
    const data = parsed.data;
    const nextCityLoc = getCityDefaultLocation(data.city ?? current.city);
    const cityChanged = data.city !== undefined && nextCityLoc.city !== current.city;

    let nextLat = data.lat !== undefined ? data.lat : current.lat;
    let nextLng = data.lng !== undefined ? data.lng : current.lng;
    if (cityChanged && data.lat === undefined && data.lng === undefined) {
      nextLat = nextCityLoc.lat;
      nextLng = nextCityLoc.lng;
    }

    const [updated] = await db
      .update(users)
      .set({
        name: data.name ?? current.name,
        address:
          data.address !== undefined
            ? data.address
            : cityChanged
              ? nextCityLoc.label
              : current.address,
        city: nextCityLoc.city,
        lat: nextLat,
        lng: nextLng,
        diet: data.diet ?? current.diet,
        allergens:
          data.allergens !== undefined
            ? normalizeAllergens(data.allergens)
            : current.allergens,
        budget: data.budget !== undefined ? data.budget : current.budget,
        updatedAt: new Date(),
      })
      .where(eq(users.id, current.id))
      .returning();

    res.json({ user: sanitizeUser(updated) });
  } catch (error) {
    handleRouteError(res, 'UPDATE /api/profile failed', error);
  }
}

app.put('/api/profile', requireAuth, handleProfileUpdate);
app.patch('/api/profile', requireAuth, handleProfileUpdate);

// ==================== RESTAURANTS & SEARCH ====================

app.get('/api/restaurants', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const data = await searchRestaurantsService(req.authUser, {
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      city: typeof req.query.city === 'string' ? req.query.city : undefined,
      cuisine: typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined,
      priceBand: req.query.priceBand !== undefined ? Number(req.query.priceBand) : undefined,
      minRating: req.query.minRating !== undefined ? Number(req.query.minRating) : undefined,
      openNow: req.query.openNow === 'true' || req.query.openNow === '1',
      maxPrice: req.query.maxPrice !== undefined ? Number(req.query.maxPrice) : undefined,
      maxSpice:
        req.query.maxSpice !== undefined && req.query.maxSpice !== ''
          ? Number(req.query.maxSpice)
          : undefined,
      diet: typeof req.query.diet === 'string' ? req.query.diet : undefined,
      excludeAllergens: parseCsvAllergens(req.query.excludeAllergens),
      sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
    });
    res.json(data);
  } catch (error) {
    handleRouteError(res, 'GET /api/restaurants failed', error);
  }
});

app.get('/api/dishes/search', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const cityFilter = typeof req.query.city === 'string' ? req.query.city.trim() : '';
    const cuisineFilter = typeof req.query.cuisine === 'string' ? req.query.cuisine.trim() : '';
    const maxPriceParam = Number(req.query.maxPrice);
    const maxSpiceParam =
      req.query.maxSpice !== undefined && req.query.maxSpice !== ''
        ? Number(req.query.maxSpice)
        : NaN;
    const minRatingParam = Number(req.query.minRating);
    const openNowOnly = req.query.openNow === 'true' || req.query.openNow === '1';
    const jainOnly = req.query.jainOnly === 'true' || req.query.jainOnly === '1';
    const includeIneligible =
      req.query.includeIneligible === 'true' || req.query.includeIneligible === '1';
    const sortBy = typeof req.query.sort === 'string' ? req.query.sort : 'rating';
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    const dietParam =
      typeof req.query.diet === 'string' && isValidDiet(req.query.diet)
        ? req.query.diet
        : jainOnly
          ? 'jain'
          : undefined;
    const allergensOverride = parseCsvAllergens(req.query.excludeAllergens);

    const profile = buildEffectiveProfile(req.authUser, {
      city: cityFilter && cityFilter !== 'All' ? cityFilter : undefined,
      diet: dietParam,
      allergens: allergensOverride,
    });

    const now = new Date();
    const { restRows, dishRows } = await loadAllRestaurantsAndDishes();
    const restMap = new Map(restRows.map((r) => [r.id, r]));

    const matches = [];
    for (const dish of dishRows) {
      const rest = restMap.get(dish.restaurantId);
      if (!rest) continue;
      if (cityFilter && cityFilter !== 'All' && rest.city.toLowerCase() !== cityFilter.toLowerCase()) {
        continue;
      }
      if (
        cuisineFilter &&
        cuisineFilter !== 'All' &&
        rest.cuisine.toLowerCase() !== cuisineFilter.toLowerCase()
      ) {
        continue;
      }
      if (q) {
        const hit =
          dish.name.toLowerCase().includes(q) ||
          dish.id.toLowerCase().includes(q) ||
          rest.name.toLowerCase().includes(q) ||
          rest.cuisine.toLowerCase().includes(q);
        if (!hit) continue;
      }
      if (Number.isFinite(maxPriceParam) && maxPriceParam > 0 && dish.price > maxPriceParam) continue;
      if (Number.isFinite(maxSpiceParam) && dish.spiceLevel > maxSpiceParam) continue;
      if (Number.isFinite(minRatingParam) && minRatingParam > 0 && dish.rating < minRatingParam) continue;

      const openCheck = checkRestaurantOpen(rest, now);
      if (openNowOnly && !openCheck.ok) continue;

      const annotated = annotateDish(dish, rest, profile, now);
      if (!includeIneligible && (!annotated.dietOk || !annotated.allergenOk)) continue;
      if (openNowOnly && !annotated.openOk) continue;

      matches.push(annotated);
    }

    matches.sort((a, b) => {
      switch (sortBy) {
        case 'price':
          return a.price - b.price || b.rating - a.rating;
        case 'eta':
          return (a.etaMinutes ?? 999) - (b.etaMinutes ?? 999) || b.rating - a.rating;
        case 'spice':
          return a.spiceLevel - b.spiceLevel || b.rating - a.rating;
        case 'rating':
        default:
          return Number(b.eligible) - Number(a.eligible) || b.rating - a.rating;
      }
    });

    const total = matches.length;
    res.json({
      dishes: matches.slice(offset, offset + limit),
      total,
      limit,
      offset,
      currentIstTime: formatIstTime(now),
      appliedProfile: profile,
    });
  } catch (error) {
    handleRouteError(res, 'GET /api/dishes/search failed', error);
  }
});

async function handleGetRestaurantMenu(req: AuthRequest, res: Response) {
  try {
    const result = await getRestaurantMenuService(req.authUser, {
      restaurantId: String(req.params.id ?? ''),
      diet: typeof req.query.diet === 'string' ? req.query.diet : undefined,
      excludeAllergens: parseCsvAllergens(req.query.excludeAllergens),
      safeOnly: req.query.safeOnly === 'true' || req.query.safeOnly === '1',
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      maxPrice: req.query.maxPrice !== undefined ? Number(req.query.maxPrice) : undefined,
      maxSpice:
        req.query.maxSpice !== undefined && req.query.maxSpice !== ''
          ? Number(req.query.maxSpice)
          : undefined,
    });
    if (!result.ok) {
      res.status(result.status).json({ error: result.error, code: result.code });
      return;
    }
    res.json(result.data);
  } catch (error) {
    handleRouteError(res, 'GET /api/restaurants/:id failed', error);
  }
}

app.get('/api/restaurants/:id', optionalAuth, handleGetRestaurantMenu);
app.get('/api/restaurants/:id/menu', optionalAuth, handleGetRestaurantMenu);

// ==================== CART ====================

app.get('/api/cart', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const cart = await buildCartResponse(req.authUser!);
    res.json(cart);
  } catch (error) {
    handleRouteError(res, 'GET /api/cart failed', error);
  }
});

app.post('/api/cart/items', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = addCartItemSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid cart item payload.' });
    return;
  }

  try {
    const result = await addToCartService(req.authUser!, parsed.data);
    if (!result.ok) {
      res.status(result.status).json({
        error: result.error,
        code: result.code,
        codes: result.codes,
        reasons: result.reasons,
        ...(result.details ?? {}),
      });
      return;
    }
    res.status(result.status).json(result.data);
  } catch (error) {
    handleRouteError(res, 'POST /api/cart/items failed', error);
  }
});

app.patch('/api/cart/items/:dishId', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = updateCartQtySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid quantity.' });
    return;
  }

  try {
    const result = await updateCartItemService(req.authUser!, {
      dishId: String(req.params.dishId ?? ''),
      quantity: parsed.data.quantity,
    });
    if (!result.ok) {
      res.status(result.status).json({
        error: result.error,
        code: result.code,
        codes: result.codes,
        reasons: result.reasons,
      });
      return;
    }
    res.status(result.status).json(result.data);
  } catch (error) {
    handleRouteError(res, 'PATCH /api/cart/items/:dishId failed', error);
  }
});

app.delete('/api/cart/items/:dishId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await removeFromCartService(req.authUser!, String(req.params.dishId ?? ''));
    if (!result.ok) {
      res.status(result.status).json({ error: result.error, code: result.code });
      return;
    }
    res.status(result.status).json(result.data);
  } catch (error) {
    handleRouteError(res, 'DELETE /api/cart/items/:dishId failed', error);
  }
});

app.delete('/api/cart', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = req.authUser!;
    await db.delete(cartItems).where(eq(cartItems.userId, user.id));
    const cart = await buildCartResponse(user);
    res.json(cart);
  } catch (error) {
    handleRouteError(res, 'DELETE /api/cart failed', error);
  }
});

// ==================== ORDERS & STATUS SIMULATOR ====================

app.get('/api/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const list = await listOrdersForUserService(req.authUser!);
    res.json({ orders: list });
  } catch (error) {
    handleRouteError(res, 'GET /api/orders failed', error);
  }
});

app.post('/api/orders/preview', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = previewOrderSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid preview payload.' });
    return;
  }

  try {
    const result = await previewOrderService(req.authUser!, {
      deliveryAddress: parsed.data.deliveryAddress,
    });
    if (!result.ok) {
      res.status(result.status).json({
        error: result.error,
        code: result.code,
        codes: result.codes,
        reasons: result.reasons,
      });
      return;
    }
    res.status(result.status).json(result.data);
  } catch (error) {
    handleRouteError(res, 'POST /api/orders/preview failed', error);
  }
});

app.get('/api/orders/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await getOrderForUserService(req.authUser!, String(req.params.id ?? ''));
    if (!result.ok) {
      res.status(result.status).json({ error: result.error, code: result.code });
      return;
    }
    res.json(result.data);
  } catch (error) {
    handleRouteError(res, 'GET /api/orders/:id failed', error);
  }
});

app.post('/api/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = placeOrderSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid order payload.' });
    return;
  }

  try {
    const result = await placeOrderService(req.authUser!, {
      deliveryAddress: parsed.data.deliveryAddress,
      confirmationId: parsed.data.confirmationId,
      highValueConfirmed: parsed.data.highValueConfirmed ?? parsed.data.confirmHighValue,
    });
    if (!result.ok) {
      res.status(result.status).json({
        error: result.error,
        code: result.code,
        codes: result.codes,
        reasons: result.reasons,
        ...(result.details ?? {}),
      });
      return;
    }
    res.status(result.status).json(result.data);
  } catch (error) {
    handleRouteError(res, 'POST /api/orders failed', error);
  }
});

app.post('/api/orders/:id/advance', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const result = await advanceOrderService(req.authUser!, String(req.params.id ?? ''));
    if (!result.ok) {
      res.status(result.status).json({ error: result.error, code: result.code });
      return;
    }
    res.json(result.data);
  } catch (error) {
    handleRouteError(res, 'POST /api/orders/:id/advance failed', error);
  }
});

app.post('/api/orders/:id/cancel', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = cancelOrderSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid cancel payload.' });
    return;
  }

  try {
    const result = await cancelOrderService(
      req.authUser!,
      String(req.params.id ?? ''),
      parsed.data.reason,
    );
    if (!result.ok) {
      res.status(result.status).json({ error: result.error, code: result.code });
      return;
    }
    res.json(result.data);
  } catch (error) {
    handleRouteError(res, 'POST /api/orders/:id/cancel failed', error);
  }
});

// ==================== FRONTEND SERVING ====================

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/(?:api|mcp)(?:\/|$)).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Twiggy Genie server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
