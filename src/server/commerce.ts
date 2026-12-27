import crypto from 'node:crypto';
import { and, desc, eq, gt, inArray, isNull } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  cartItems,
  dishes,
  orderConfirmations,
  orderItems,
  orders,
  restaurants,
} from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import {
  annotateDish,
  annotateRestaurantSummary,
  buildCartResponse,
  buildEffectiveProfile,
  loadAllRestaurantsAndDishes,
  type DbUser,
} from './catalog.ts';
import {
  calculateDeliveryEta,
  canCancelOrder,
  checkDishEligibility,
  checkHighValueConfirmation,
  computeCartHash,
  formatIstTime,
  getCityDefaultLocation,
  getNextOrderStatus,
  HIGH_VALUE_ORDER_THRESHOLD,
  isValidDiet,
  normalizeAllergens,
  ORDER_CONFIRMATION_TTL_MS,
  validateCartAndOrder,
  validateOrderConfirmation,
} from './rules.ts';

export interface ServiceResult<T> {
  ok: true;
  status: number;
  data: T;
}

export interface ServiceFailure {
  ok: false;
  status: number;
  error: string;
  code?: string;
  codes?: string[];
  reasons?: string[];
  details?: Record<string, unknown>;
}

export type ServiceOutcome<T> = ServiceResult<T> | ServiceFailure;

export interface SearchRestaurantsParams {
  q?: string;
  city?: string;
  cuisine?: string;
  priceBand?: number;
  minRating?: number;
  openNow?: boolean;
  maxPrice?: number;
  maxSpice?: number;
  diet?: string;
  excludeAllergens?: string[];
  sort?: string;
}

export async function searchRestaurantsService(
  user: DbUser | undefined,
  params: SearchRestaurantsParams,
  now: Date = new Date(),
) {
  const q = params.q?.trim().toLowerCase() ?? '';
  const cityFilter = params.city?.trim() ?? '';
  const cuisineFilter = params.cuisine?.trim() ?? '';
  const priceBandParam = Number(params.priceBand);
  const minRatingParam = Number(params.minRating);
  const openNowOnly = Boolean(params.openNow);
  const maxPriceParam = Number(params.maxPrice);
  const maxSpiceParam =
    params.maxSpice !== undefined && Number.isFinite(params.maxSpice)
      ? Number(params.maxSpice)
      : NaN;
  const dietParam =
    params.diet && isValidDiet(params.diet) ? params.diet : undefined;
  const sortBy = params.sort ?? 'rating';

  const profile = buildEffectiveProfile(user, {
    city: cityFilter && cityFilter !== 'All' ? cityFilter : undefined,
    diet: dietParam,
    allergens: params.excludeAllergens,
  });

  const { restRows, dishesByRest } = await loadAllRestaurantsAndDishes();

  let results = restRows.map((rest) => {
    const restDishes = dishesByRest.get(rest.id) ?? [];
    const filteredDishes = restDishes.filter((d) => {
      if (Number.isFinite(maxPriceParam) && maxPriceParam > 0 && d.price > maxPriceParam) {
        return false;
      }
      if (Number.isFinite(maxSpiceParam) && d.spiceLevel > maxSpiceParam) {
        return false;
      }
      return true;
    });
    return {
      summary: annotateRestaurantSummary(rest, filteredDishes, profile, now),
      rest,
      restDishes,
    };
  });

  if (cityFilter && cityFilter !== 'All') {
    results = results.filter(
      (entry) => entry.rest.city.toLowerCase() === cityFilter.toLowerCase(),
    );
  }
  if (cuisineFilter && cuisineFilter !== 'All') {
    results = results.filter(
      (entry) => entry.rest.cuisine.toLowerCase() === cuisineFilter.toLowerCase(),
    );
  }
  if (Number.isFinite(priceBandParam) && priceBandParam >= 1 && priceBandParam <= 4) {
    results = results.filter((entry) => entry.rest.priceBand === priceBandParam);
  }
  if (Number.isFinite(minRatingParam) && minRatingParam > 0) {
    results = results.filter((entry) => entry.rest.rating >= minRatingParam);
  }
  if (openNowOnly) {
    results = results.filter((entry) => entry.summary.isOpenNow);
  }
  if (q) {
    results = results.filter(
      (entry) =>
        entry.rest.name.toLowerCase().includes(q) ||
        entry.rest.cuisine.toLowerCase().includes(q) ||
        entry.rest.city.toLowerCase().includes(q) ||
        entry.rest.id.toLowerCase().includes(q) ||
        entry.restDishes.some((d) => d.name.toLowerCase().includes(q)),
    );
  }
  if (Number.isFinite(maxPriceParam) && maxPriceParam > 0) {
    results = results.filter((entry) => entry.summary.matchingDishCount > 0);
  }
  if (Number.isFinite(maxSpiceParam)) {
    results = results.filter((entry) => entry.summary.matchingDishCount > 0);
  }

  results.sort((a, b) => {
    switch (sortBy) {
      case 'eta':
        return a.summary.etaMinutes - b.summary.etaMinutes || b.summary.rating - a.summary.rating;
      case 'distance':
        return a.summary.distanceKm - b.summary.distanceKm;
      case 'price':
        return (a.summary.startingPrice ?? 9999) - (b.summary.startingPrice ?? 9999);
      case 'rating':
      default:
        return (
          Number(b.summary.isOpenNow) - Number(a.summary.isOpenNow) ||
          b.summary.rating - a.summary.rating
        );
    }
  });

  return {
    restaurants: results.map((entry) => entry.summary),
    total: results.length,
    currentIstTime: formatIstTime(now),
    appliedProfile: profile,
  };
}

export interface GetMenuParams {
  restaurantId: string;
  diet?: string;
  excludeAllergens?: string[];
  safeOnly?: boolean;
  q?: string;
  maxPrice?: number;
  maxSpice?: number;
}

export async function getRestaurantMenuService(
  user: DbUser | undefined,
  params: GetMenuParams,
  now: Date = new Date(),
): Promise<
  ServiceOutcome<{
    restaurant: ReturnType<typeof annotateRestaurantSummary>;
    dishes: Array<ReturnType<typeof annotateDish>>;
    currentIstTime: string;
    appliedProfile: ReturnType<typeof buildEffectiveProfile>;
  }>
> {
  await ensureSeeded();
  const restaurantId = params.restaurantId.trim();
  const restRows = await db
    .select()
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId))
    .limit(1);
  const rest = restRows[0];
  if (!rest) {
    return {
      ok: false,
      status: 404,
      code: 'RESTAURANT_NOT_FOUND',
      error: `Restaurant ${restaurantId} not found.`,
    };
  }

  const dietParam =
    params.diet && isValidDiet(params.diet) ? params.diet : undefined;
  const profile = buildEffectiveProfile(user, {
    diet: dietParam,
    allergens: params.excludeAllergens,
  });

  const restDishes = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, rest.id))
    .orderBy(dishes.id);

  const summary = annotateRestaurantSummary(rest, restDishes, profile, now);
  let annotatedDishes = restDishes.map((d) => annotateDish(d, rest, profile, now));

  if (params.safeOnly) {
    annotatedDishes = annotatedDishes.filter((d) => d.dietOk && d.allergenOk);
  }
  const q = params.q?.trim().toLowerCase() ?? '';
  if (q) {
    annotatedDishes = annotatedDishes.filter(
      (d) => d.name.toLowerCase().includes(q) || d.id.toLowerCase().includes(q),
    );
  }
  if (typeof params.maxPrice === 'number' && Number.isFinite(params.maxPrice) && params.maxPrice > 0) {
    annotatedDishes = annotatedDishes.filter((d) => d.price <= params.maxPrice!);
  }
  if (typeof params.maxSpice === 'number' && Number.isFinite(params.maxSpice)) {
    annotatedDishes = annotatedDishes.filter((d) => d.spiceLevel <= params.maxSpice!);
  }

  return {
    ok: true,
    status: 200,
    data: {
      restaurant: summary,
      dishes: annotatedDishes,
      currentIstTime: formatIstTime(now),
      appliedProfile: profile,
    },
  };
}

export async function addToCartService(
  user: DbUser,
  params: { dishId: string; quantity: number; replaceCart?: boolean },
  now: Date = new Date(),
): Promise<ServiceOutcome<Awaited<ReturnType<typeof buildCartResponse>>>> {
  await ensureSeeded();
  const { dishId, quantity, replaceCart } = params;

  const rows = await db
    .select({ dish: dishes, restaurant: restaurants })
    .from(dishes)
    .innerJoin(restaurants, eq(dishes.restaurantId, restaurants.id))
    .where(eq(dishes.id, dishId))
    .limit(1);

  const entry = rows[0];
  if (!entry) {
    return {
      ok: false,
      status: 404,
      code: 'DISH_NOT_FOUND',
      error: `Dish ${dishId} not found.`,
    };
  }

  const profile = buildEffectiveProfile(user);
  const eligibility = checkDishEligibility(entry.dish, profile, entry.restaurant, now);
  if (!eligibility.ok) {
    return {
      ok: false,
      status: 400,
      code: eligibility.codes[0] ?? 'ITEM_BLOCKED',
      codes: eligibility.codes,
      reasons: eligibility.reasons,
      error: eligibility.reasons[0] ?? 'This item cannot be added to your cart.',
    };
  }

  const existingCart = await db
    .select()
    .from(cartItems)
    .where(eq(cartItems.userId, user.id));

  const differentRest = existingCart.some((c) => c.restaurantId !== entry.restaurant.id);
  if (differentRest && !replaceCart) {
    return {
      ok: false,
      status: 409,
      code: 'RESTAURANT_MISMATCH',
      error: `Your cart contains items from ${existingCart[0].restaurantId}. Clear or replace cart to order from ${entry.restaurant.name}.`,
      details: {
        currentRestaurantId: existingCart[0].restaurantId,
        newRestaurantId: entry.restaurant.id,
      },
    };
  }

  await db.transaction(async (tx) => {
    if (differentRest && replaceCart) {
      await tx.delete(cartItems).where(eq(cartItems.userId, user.id));
    }

    const existingItem = existingCart.find(
      (c) => c.dishId === entry.dish.id && c.restaurantId === entry.restaurant.id,
    );

    if (existingItem) {
      const nextQty = Math.min(50, existingItem.quantity + quantity);
      await tx
        .update(cartItems)
        .set({ quantity: nextQty, updatedAt: now })
        .where(eq(cartItems.id, existingItem.id));
    } else {
      await tx.insert(cartItems).values({
        userId: user.id,
        restaurantId: entry.restaurant.id,
        dishId: entry.dish.id,
        quantity,
      });
    }
  });

  const cart = await buildCartResponse(user, now);
  return { ok: true, status: 201, data: cart };
}

export async function updateCartItemService(
  user: DbUser,
  params: { dishId: string; quantity: number },
  now: Date = new Date(),
): Promise<ServiceOutcome<Awaited<ReturnType<typeof buildCartResponse>>>> {
  await ensureSeeded();
  const dishId = params.dishId.trim();
  const { quantity } = params;

  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 50) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_QUANTITY',
      error: 'Quantity must be an integer between 0 and 50.',
    };
  }

  if (quantity === 0) {
    await db
      .delete(cartItems)
      .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId)));
    const cart = await buildCartResponse(user, now);
    return { ok: true, status: 200, data: cart };
  }

  const rows = await db
    .select({ cartItem: cartItems, dish: dishes, restaurant: restaurants })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(cartItems.restaurantId, restaurants.id))
    .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId)))
    .limit(1);

  const row = rows[0];
  if (!row) {
    return {
      ok: false,
      status: 404,
      code: 'CART_ITEM_NOT_FOUND',
      error: `Item ${dishId} is not in your cart.`,
    };
  }

  const profile = buildEffectiveProfile(user);
  const eligibility = checkDishEligibility(row.dish, profile, row.restaurant, now);
  if (!eligibility.ok) {
    return {
      ok: false,
      status: 400,
      code: eligibility.codes[0] ?? 'ITEM_BLOCKED',
      codes: eligibility.codes,
      reasons: eligibility.reasons,
      error:
        eligibility.reasons[0] ??
        'This item fails your current dietary, allergen, or open-hours checks.',
    };
  }

  await db
    .update(cartItems)
    .set({ quantity, updatedAt: now })
    .where(eq(cartItems.id, row.cartItem.id));

  const cart = await buildCartResponse(user, now);
  return { ok: true, status: 200, data: cart };
}

export async function removeFromCartService(
  user: DbUser,
  dishIdRaw: string,
  now: Date = new Date(),
): Promise<ServiceOutcome<Awaited<ReturnType<typeof buildCartResponse>>>> {
  await ensureSeeded();
  const dishId = dishIdRaw.trim();
  const deleted = await db
    .delete(cartItems)
    .where(and(eq(cartItems.userId, user.id), eq(cartItems.dishId, dishId)))
    .returning();

  if (deleted.length === 0) {
    return {
      ok: false,
      status: 404,
      code: 'CART_ITEM_NOT_FOUND',
      error: `Item ${dishId} is not in your cart.`,
    };
  }

  const cart = await buildCartResponse(user, now);
  return { ok: true, status: 200, data: cart };
}

export async function loadOrdersWithItems(orderRows: Array<typeof orders.$inferSelect>) {
  if (orderRows.length === 0) return [];
  const ids = orderRows.map((o) => o.id);
  const allItems = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, ids));
  const grouped = new Map<string, Array<typeof orderItems.$inferSelect>>();
  for (const item of allItems) {
    const list = grouped.get(item.orderId) ?? [];
    list.push(item);
    grouped.set(item.orderId, list);
  }
  return orderRows.map((o) => ({
    ...o,
    items: grouped.get(o.id) ?? [],
  }));
}

export interface OrderPreviewPayload {
  confirmationId: string;
  cartHash: string;
  expiresAt: string;
  deliveryAddress: string;
  restaurantId: string;
  restaurantName: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  distanceKm: number;
  travelMinutes: number;
  maxPrepMinutes: number;
  etaMinutes: number;
  overBudget: boolean;
  budget: number | null;
  highValueRequired: boolean;
  highValueThreshold: number;
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
  currentIstTime: string;
}

export async function previewOrderService(
  user: DbUser,
  params: { deliveryAddress?: string } = {},
  now: Date = new Date(),
): Promise<ServiceOutcome<OrderPreviewPayload>> {
  await ensureSeeded();
  const profile = buildEffectiveProfile(user);
  const cityLoc = getCityDefaultLocation(user.city);
  const deliveryAddress =
    params.deliveryAddress?.trim() || user.address?.trim() || cityLoc.label;

  const rows = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
      restaurant: restaurants,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(cartItems.restaurantId, restaurants.id))
    .where(eq(cartItems.userId, user.id));

  if (rows.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'EMPTY_CART',
      codes: ['EMPTY_CART'],
      reasons: ['Cart is empty.'],
      error: 'Your cart is empty.',
    };
  }

  const restaurant = rows[0].restaurant;
  const validation = validateCartAndOrder({
    restaurant,
    items: rows.map((r) => ({ dish: r.dish, quantity: r.cartItem.quantity })),
    profile,
    now,
  });

  if (!validation.ok) {
    return {
      ok: false,
      status: 400,
      code: validation.codes[0] ?? 'VALIDATION_FAILED',
      codes: validation.codes,
      reasons: validation.reasons,
      error: validation.reasons[0] ?? 'Order failed safety checks.',
    };
  }

  const maxPrepMinutes = Math.max(...rows.map((r) => r.dish.prepMinutes));
  const eta = calculateDeliveryEta(
    maxPrepMinutes,
    restaurant.lat,
    restaurant.lng,
    profile.lat,
    profile.lng,
  );

  const cartHash = computeCartHash({
    restaurantId: restaurant.id,
    items: rows.map((r) => ({
      dishId: r.dish.id,
      quantity: r.cartItem.quantity,
      unitPrice: r.dish.price,
    })),
    deliveryAddress,
  });

  const confirmationId = `CNF-${crypto.randomBytes(12).toString('base64url')}`;
  const expiresAt = new Date(now.getTime() + ORDER_CONFIRMATION_TTL_MS);

  await db.insert(orderConfirmations).values({
    id: confirmationId,
    userId: user.id,
    cartHash,
    total: validation.total,
    expiresAt,
    usedAt: null,
  });

  return {
    ok: true,
    status: 201,
    data: {
      confirmationId,
      cartHash,
      expiresAt: expiresAt.toISOString(),
      deliveryAddress,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      subtotal: validation.subtotal,
      deliveryFee: validation.deliveryFee,
      total: validation.total,
      distanceKm: eta.distanceKm,
      travelMinutes: eta.travelMinutes,
      maxPrepMinutes,
      etaMinutes: eta.etaMinutes,
      overBudget: validation.overBudget,
      budget: profile.budget,
      highValueRequired: validation.requiresHighValueConfirm,
      highValueThreshold: HIGH_VALUE_ORDER_THRESHOLD,
      items: rows.map((r) => ({
        dishId: r.dish.id,
        name: r.dish.name,
        quantity: r.cartItem.quantity,
        unitPrice: r.dish.price,
        lineTotal: r.dish.price * r.cartItem.quantity,
      })),
      currentIstTime: formatIstTime(now),
    },
  };
}

export async function placeOrderService(
  user: DbUser,
  params: {
    deliveryAddress?: string;
    confirmationId?: string;
    requireConfirmation?: boolean;
    highValueConfirmed?: boolean;
  },
  now: Date = new Date(),
): Promise<ServiceOutcome<{ order: Awaited<ReturnType<typeof loadOrdersWithItems>>[number] }>> {
  await ensureSeeded();
  const profile = buildEffectiveProfile(user);
  const cityLoc = getCityDefaultLocation(user.city);
  const deliveryAddress =
    params.deliveryAddress?.trim() || user.address?.trim() || cityLoc.label;

  const requireConf = Boolean(params.requireConfirmation || params.confirmationId !== undefined);
  const confId = params.confirmationId?.trim() ?? '';

  if (requireConf && !confId) {
    return {
      ok: false,
      status: 400,
      code: 'MISSING_CONFIRMATION_ID',
      error: 'A confirmation_id from preview_order is required before placing an order.',
    };
  }

  return db.transaction(async (tx) => {
    const rows = await tx
      .select({
        cartItem: cartItems,
        dish: dishes,
        restaurant: restaurants,
      })
      .from(cartItems)
      .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
      .innerJoin(restaurants, eq(cartItems.restaurantId, restaurants.id))
      .where(eq(cartItems.userId, user.id));

    if (rows.length === 0) {
      return {
        ok: false,
        status: 400,
        code: 'EMPTY_CART',
        codes: ['EMPTY_CART'],
        reasons: ['Cart is empty.'],
        error: 'Your cart is empty.',
      };
    }

    const restaurant = rows[0].restaurant;
    const validation = validateCartAndOrder({
      restaurant,
      items: rows.map((r) => ({ dish: r.dish, quantity: r.cartItem.quantity })),
      profile,
      now,
    });

    if (!validation.ok) {
      return {
        ok: false,
        status: 400,
        code: validation.codes[0] ?? 'VALIDATION_FAILED',
        codes: validation.codes,
        reasons: validation.reasons,
        error: validation.reasons[0] ?? 'Order failed safety checks.',
      };
    }

    const highValueCheck = checkHighValueConfirmation(
      validation.total,
      params.highValueConfirmed,
    );
    if (!highValueCheck.ok) {
      return {
        ok: false,
        status: 409,
        code: highValueCheck.code,
        error: highValueCheck.reason ?? 'High-value confirmation required.',
        details: {
          total: validation.total,
          threshold: HIGH_VALUE_ORDER_THRESHOLD,
        },
      };
    }

    if (requireConf) {
      const cartHash = computeCartHash({
        restaurantId: restaurant.id,
        items: rows.map((r) => ({
          dishId: r.dish.id,
          quantity: r.cartItem.quantity,
          unitPrice: r.dish.price,
        })),
        deliveryAddress,
      });

      const [existingConf] = await tx
        .select()
        .from(orderConfirmations)
        .where(eq(orderConfirmations.id, confId))
        .limit(1);

      const confCheck = validateOrderConfirmation({
        confirmation: existingConf,
        userId: user.id,
        cartHash,
        total: validation.total,
        now,
      });

      if (!confCheck.ok) {
        return {
          ok: false,
          status: confCheck.code === 'CONFIRMATION_EXPIRED' || confCheck.code === 'CONFIRMATION_USED' ? 409 : 400,
          code: confCheck.code,
          error: confCheck.reason ?? 'Invalid confirmation ID.',
        };
      }

      // Atomically consume the confirmation so concurrent calls cannot reuse it
      const [consumed] = await tx
        .update(orderConfirmations)
        .set({ usedAt: now })
        .where(
          and(
            eq(orderConfirmations.id, confId),
            eq(orderConfirmations.userId, user.id),
            isNull(orderConfirmations.usedAt),
            gt(orderConfirmations.expiresAt, now),
          ),
        )
        .returning();

      if (!consumed) {
        return {
          ok: false,
          status: 409,
          code: 'CONFIRMATION_USED',
          error: 'Confirmation ID has already been used or expired.',
        };
      }
    }

    const maxPrepMinutes = Math.max(...rows.map((r) => r.dish.prepMinutes));
    const eta = calculateDeliveryEta(
      maxPrepMinutes,
      restaurant.lat,
      restaurant.lng,
      profile.lat,
      profile.lng,
    );

    const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const [createdOrder] = await tx
      .insert(orders)
      .values({
        id: orderId,
        userId: user.id,
        restaurantId: restaurant.id,
        restaurantName: restaurant.name,
        status: 'PLACED',
        deliveryAddress,
        deliveryLat: profile.lat,
        deliveryLng: profile.lng,
        subtotal: validation.subtotal,
        deliveryFee: validation.deliveryFee,
        total: validation.total,
        distanceKm: eta.distanceKm,
        travelMinutes: eta.travelMinutes,
        maxPrepMinutes,
        etaMinutes: eta.etaMinutes,
        statusHistory: [{ status: 'PLACED', at: now.toISOString() }],
      })
      .returning();

    const insertedItems = await tx
      .insert(orderItems)
      .values(
        rows.map((r) => ({
          orderId: createdOrder.id,
          dishId: r.dish.id,
          name: r.dish.name,
          unitPrice: r.dish.price,
          quantity: r.cartItem.quantity,
          prepMinutes: r.dish.prepMinutes,
          vegType: r.dish.vegType,
          jainFriendly: r.dish.jainFriendly,
          allergens: normalizeAllergens(r.dish.allergens),
        })),
      )
      .returning();

    await tx.delete(cartItems).where(eq(cartItems.userId, user.id));

    return {
      ok: true,
      status: 201,
      data: {
        order: {
          ...createdOrder,
          items: insertedItems,
        },
      },
    };
  });
}

export async function getOrderForUserService(user: DbUser, orderId: string) {
  const cleanId = orderId.trim();
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, cleanId), eq(orders.userId, user.id)))
    .limit(1);
  if (!rows[0]) {
    return {
      ok: false as const,
      status: 404,
      code: 'ORDER_NOT_FOUND',
      error: `Order ${cleanId} not found.`,
    };
  }
  const [full] = await loadOrdersWithItems(rows);
  return { ok: true as const, status: 200, data: { order: full } };
}

export async function listOrdersForUserService(user: DbUser) {
  const orderRows = await db
    .select()
    .from(orders)
    .where(eq(orders.userId, user.id))
    .orderBy(desc(orders.createdAt));
  return loadOrdersWithItems(orderRows);
}

export async function advanceOrderService(
  user: DbUser,
  orderId: string,
  now: Date = new Date(),
) {
  const cleanId = orderId.trim();
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, cleanId), eq(orders.userId, user.id)))
    .limit(1);
  const existing = rows[0];
  if (!existing) {
    return {
      ok: false as const,
      status: 404,
      code: 'ORDER_NOT_FOUND',
      error: `Order ${cleanId} not found.`,
    };
  }

  const nextStatus = getNextOrderStatus(existing.status);
  if (!nextStatus) {
    return {
      ok: false as const,
      status: 409,
      code: 'ORDER_TERMINAL_STATUS',
      error: `Order ${cleanId} is already in terminal status ${existing.status}.`,
    };
  }

  const nextHistory = [
    ...(Array.isArray(existing.statusHistory) ? existing.statusHistory : []),
    { status: nextStatus, at: now.toISOString() },
  ];

  const [updated] = await db
    .update(orders)
    .set({
      status: nextStatus,
      statusHistory: nextHistory,
      updatedAt: now,
    })
    .where(and(eq(orders.id, cleanId), eq(orders.userId, user.id)))
    .returning();

  const [full] = await loadOrdersWithItems([updated]);
  return { ok: true as const, status: 200, data: { order: full } };
}

export async function cancelOrderService(
  user: DbUser,
  orderId: string,
  reason?: string,
  now: Date = new Date(),
) {
  const cleanId = orderId.trim();
  const rows = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, cleanId), eq(orders.userId, user.id)))
    .limit(1);
  const existing = rows[0];
  if (!existing) {
    return {
      ok: false as const,
      status: 404,
      code: 'ORDER_NOT_FOUND',
      error: `Order ${cleanId} not found.`,
    };
  }

  const check = canCancelOrder(existing.status);
  if (!check.ok) {
    return {
      ok: false as const,
      status: 409,
      code: check.code,
      error: check.reason ?? 'Order cannot be cancelled.',
    };
  }

  const nextHistory = [
    ...(Array.isArray(existing.statusHistory) ? existing.statusHistory : []),
    {
      status: 'CANCELLED',
      at: now.toISOString(),
      ...(reason?.trim() ? { reason: reason.trim() } : {}),
    },
  ];

  const [updated] = await db
    .update(orders)
    .set({
      status: 'CANCELLED',
      statusHistory: nextHistory,
      updatedAt: now,
    })
    .where(and(eq(orders.id, cleanId), eq(orders.userId, user.id)))
    .returning();

  const [full] = await loadOrdersWithItems([updated]);
  return { ok: true as const, status: 200, data: { order: full } };
}
