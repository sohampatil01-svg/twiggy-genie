import fs from 'node:fs';
import path from 'node:path';
import { count } from 'drizzle-orm';
import { db } from './index.ts';
import { dishes, restaurants } from './schema.ts';

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

const RESTAURANTS_FILE = path.resolve(
  process.cwd(),
  'public/assets/aistudio/restaurants_4b5456c2.json',
);
const DISHES_FILE = path.resolve(
  process.cwd(),
  'public/assets/aistudio/dishes_c83e1dea.json',
);

const CHUNK_SIZE = 250;

let seedPromise: Promise<void> | null = null;
let seededInProcess = false;

export async function seedCatalog(force = false): Promise<{
  restaurantsInserted: number;
  dishesInserted: number;
  alreadySeeded: boolean;
}> {
  const [restCountRow] = await db.select({ value: count() }).from(restaurants);
  const [dishCountRow] = await db.select({ value: count() }).from(dishes);
  const existingRestaurants = Number(restCountRow?.value ?? 0);
  const existingDishes = Number(dishCountRow?.value ?? 0);

  if (!force && existingRestaurants >= 120 && existingDishes >= 3000) {
    seededInProcess = true;
    return { restaurantsInserted: 0, dishesInserted: 0, alreadySeeded: true };
  }

  const rawRestaurants = JSON.parse(fs.readFileSync(RESTAURANTS_FILE, 'utf8')) as RawRestaurant[];
  const rawDishes = JSON.parse(fs.readFileSync(DISHES_FILE, 'utf8')) as RawDish[];

  const restaurantRows = rawRestaurants.map((r) => ({
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    openHours: r.open_hours,
    isOpen: Boolean(r.is_open),
    priceBand: r.price_band,
  }));

  await db.insert(restaurants).values(restaurantRows).onConflictDoNothing();

  for (let i = 0; i < rawDishes.length; i += CHUNK_SIZE) {
    const chunk = rawDishes.slice(i, i + CHUNK_SIZE).map((d) => ({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: d.name,
      vegType: d.veg_type,
      jainFriendly: Boolean(d.jain_friendly),
      spiceLevel: d.spice_level,
      allergens: Array.isArray(d.allergens) ? d.allergens : [],
      price: d.price,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    }));
    await db.insert(dishes).values(chunk).onConflictDoNothing();
  }

  seededInProcess = true;
  return {
    restaurantsInserted: restaurantRows.length,
    dishesInserted: rawDishes.length,
    alreadySeeded: false,
  };
}

export async function ensureSeeded(): Promise<void> {
  if (seededInProcess) return;
  if (!seedPromise) {
    seedPromise = seedCatalog(false)
      .then(() => undefined)
      .catch((err) => {
        seedPromise = null;
        throw err;
      });
  }
  await seedPromise;
}
