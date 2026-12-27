import { asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { cartItems, dishes, restaurants, type users } from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import {
  calculateDeliveryEta,
  checkDishEligibility,
  checkRestaurantOpen,
  formatIstTime,
  HIGH_VALUE_ORDER_THRESHOLD,
  isValidDiet,
  normalizeAllergens,
  resolveUserCoordinates,
  validateCartAndOrder,
  type Diet,
} from './rules.ts';

export type DbUser = typeof users.$inferSelect;
export type DbRestaurant = typeof restaurants.$inferSelect;
export type DbDish = typeof dishes.$inferSelect;

export interface EffectiveProfile {
  diet: Diet;
  allergens: string[];
  city: string;
  lat: number;
  lng: number;
  budget: number | null;
}

export function buildEffectiveProfile(
  user?: DbUser | null,
  overrides?: {
    diet?: string;
    allergens?: string[];
    city?: string;
    lat?: number;
    lng?: number;
    budget?: number | null;
  },
): EffectiveProfile {
  const rawDiet = overrides?.diet ?? user?.diet ?? 'nonveg';
  const diet: Diet = isValidDiet(rawDiet) ? rawDiet : 'nonveg';
  const allergens = normalizeAllergens(overrides?.allergens ?? user?.allergens ?? []);
  const city = overrides?.city || user?.city || 'Bengaluru';
  const coords = resolveUserCoordinates({
    city,
    lat: typeof overrides?.lat === 'number' ? overrides.lat : user?.lat,
    lng: typeof overrides?.lng === 'number' ? overrides.lng : user?.lng,
  });
  return {
    diet,
    allergens,
    city,
    lat: coords.lat,
    lng: coords.lng,
    budget: overrides?.budget ?? user?.budget ?? null,
  };
}

export function annotateRestaurantSummary(
  restaurant: DbRestaurant,
  restaurantDishes: DbDish[],
  profile: EffectiveProfile,
  now: Date = new Date(),
) {
  const openCheck = checkRestaurantOpen(restaurant, now);
  const avgPrepMinutes =
    restaurantDishes.length > 0
      ? Math.round(
          restaurantDishes.reduce((sum, d) => sum + d.prepMinutes, 0) / restaurantDishes.length,
        )
      : 20;
  const eta = calculateDeliveryEta(
    avgPrepMinutes,
    restaurant.lat,
    restaurant.lng,
    profile.lat,
    profile.lng,
  );
  const matchingDishes = restaurantDishes.filter(
    (d) =>
      checkDishEligibility(
        d,
        { diet: profile.diet, allergens: profile.allergens },
        null, // Count diet + allergen matches independently of open hours so users can still inspect closed restaurants
        now,
      ).ok,
  );
  const startingPrice =
    matchingDishes.length > 0
      ? Math.min(...matchingDishes.map((d) => d.price))
      : restaurantDishes.length > 0
        ? Math.min(...restaurantDishes.map((d) => d.price))
        : null;

  return {
    id: restaurant.id,
    name: restaurant.name,
    city: restaurant.city,
    cuisine: restaurant.cuisine,
    description: restaurant.description,
    lat: restaurant.lat,
    lng: restaurant.lng,
    rating: restaurant.rating,
    openHours: restaurant.openHours,
    isOpen: restaurant.isOpen,
    isOpenNow: openCheck.ok,
    closedCode: openCheck.ok ? null : (openCheck.code ?? 'RESTAURANT_CLOSED'),
    closedReason: openCheck.ok ? null : (openCheck.reason ?? 'Restaurant is closed.'),
    priceBand: restaurant.priceBand,
    distanceKm: eta.distanceKm,
    travelMinutes: eta.travelMinutes,
    avgPrepMinutes,
    etaMinutes: eta.etaMinutes,
    totalDishes: restaurantDishes.length,
    matchingDishCount: matchingDishes.length,
    startingPrice,
  };
}

export function annotateDish(
  dish: DbDish,
  restaurant: DbRestaurant,
  profile: EffectiveProfile,
  now: Date = new Date(),
) {
  const eligibility = checkDishEligibility(dish, profile, restaurant, now);
  const eta = calculateDeliveryEta(
    dish.prepMinutes,
    restaurant.lat,
    restaurant.lng,
    profile.lat,
    profile.lng,
  );
  const openCheck = checkRestaurantOpen(restaurant, now);

  return {
    id: dish.id,
    restaurantId: dish.restaurantId,
    restaurantName: restaurant.name,
    restaurantCity: restaurant.city,
    restaurantCuisine: restaurant.cuisine,
    restaurantOpenHours: restaurant.openHours,
    restaurantIsOpenFlag: restaurant.isOpen,
    restaurantIsOpenNow: openCheck.ok,
    name: dish.name,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    spiceLevel: dish.spiceLevel,
    allergens: normalizeAllergens(dish.allergens),
    price: dish.price,
    prepMinutes: dish.prepMinutes,
    rating: dish.rating,
    distanceKm: eta.distanceKm,
    travelMinutes: eta.travelMinutes,
    etaMinutes: eta.etaMinutes,
    eligible: eligibility.ok,
    dietOk: eligibility.dietOk,
    allergenOk: eligibility.allergenOk,
    openOk: eligibility.openOk,
    conflictingAllergens: eligibility.conflictingAllergens,
    rejectionReasons: eligibility.reasons,
  };
}

export async function loadAllRestaurantsAndDishes() {
  await ensureSeeded();
  const [restRows, dishRows] = await Promise.all([
    db.select().from(restaurants).orderBy(asc(restaurants.id)),
    db.select().from(dishes).orderBy(asc(dishes.id)),
  ]);
  const dishesByRest = new Map<string, DbDish[]>();
  for (const dish of dishRows) {
    const list = dishesByRest.get(dish.restaurantId) ?? [];
    list.push(dish);
    dishesByRest.set(dish.restaurantId, list);
  }
  return { restRows, dishRows, dishesByRest };
}

export async function buildCartResponse(user: DbUser, now: Date = new Date()) {
  await ensureSeeded();
  const profile = buildEffectiveProfile(user);
  const rows = await db
    .select({
      cartItem: cartItems,
      dish: dishes,
      restaurant: restaurants,
    })
    .from(cartItems)
    .innerJoin(dishes, eq(cartItems.dishId, dishes.id))
    .innerJoin(restaurants, eq(cartItems.restaurantId, restaurants.id))
    .where(eq(cartItems.userId, user.id))
    .orderBy(asc(cartItems.id));

  if (rows.length === 0) {
    return {
      restaurant: null,
      items: [],
      itemCount: 0,
      subtotal: 0,
      deliveryFee: 0,
      total: 0,
      distanceKm: 0,
      travelMinutes: 0,
      maxPrepMinutes: 0,
      etaMinutes: 0,
      valid: false,
      overBudget: false,
      budget: profile.budget,
      requiresHighValueConfirm: false,
      highValueThreshold: HIGH_VALUE_ORDER_THRESHOLD,
      codes: ['EMPTY_CART'],
      reasons: [],
      currentIstTime: formatIstTime(now),
    };
  }

  const restaurant = rows[0].restaurant;
  const restDishRows = await db
    .select()
    .from(dishes)
    .where(eq(dishes.restaurantId, restaurant.id));

  const validation = validateCartAndOrder({
    restaurant,
    items: rows.map((r) => ({ dish: r.dish, quantity: r.cartItem.quantity })),
    profile,
    now,
  });

  const maxPrepMinutes = Math.max(...rows.map((r) => r.dish.prepMinutes));
  const eta = calculateDeliveryEta(
    maxPrepMinutes,
    restaurant.lat,
    restaurant.lng,
    profile.lat,
    profile.lng,
  );

  const restSummary = annotateRestaurantSummary(restaurant, restDishRows, profile, now);
  const resultMap = new Map(validation.itemResults.map((ir) => [ir.dishId, ir]));

  const items = rows.map((r) => {
    const ir = resultMap.get(r.dish.id);
    const eligible = ir ? ir.eligibility.ok && ir.quantityOk : false;
    return {
      id: r.cartItem.id,
      dishId: r.dish.id,
      restaurantId: r.dish.restaurantId,
      name: r.dish.name,
      vegType: r.dish.vegType,
      jainFriendly: r.dish.jainFriendly,
      spiceLevel: r.dish.spiceLevel,
      allergens: normalizeAllergens(r.dish.allergens),
      unitPrice: r.dish.price,
      lineTotal: r.dish.price * r.cartItem.quantity,
      quantity: r.cartItem.quantity,
      prepMinutes: r.dish.prepMinutes,
      eligible,
      rejectionReasons: ir?.eligibility.reasons ?? [],
    };
  });

  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);

  return {
    restaurant: restSummary,
    items,
    itemCount,
    subtotal: validation.subtotal,
    deliveryFee: validation.deliveryFee,
    total: validation.total,
    distanceKm: eta.distanceKm,
    travelMinutes: eta.travelMinutes,
    maxPrepMinutes,
    etaMinutes: eta.etaMinutes,
    valid: validation.ok,
    overBudget: validation.overBudget,
    budget: profile.budget,
    requiresHighValueConfirm: validation.requiresHighValueConfirm,
    highValueThreshold: HIGH_VALUE_ORDER_THRESHOLD,
    codes: validation.codes,
    reasons: validation.reasons,
    currentIstTime: formatIstTime(now),
  };
}

export async function getDistinctCuisines(): Promise<string[]> {
  await ensureSeeded();
  const rows = await db.select({ cuisine: restaurants.cuisine }).from(restaurants);
  return [...new Set(rows.map((r) => r.cuisine))].sort();
}

export async function loadDishesByIds(ids: string[]) {
  if (ids.length === 0) return [];
  return db.select().from(dishes).where(inArray(dishes.id, ids));
}
