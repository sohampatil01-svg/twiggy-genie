import {
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export interface OrderStatusEvent {
  status: string;
  at: string;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash'),
  name: text('name').notNull(),
  address: text('address').notNull().default(''),
  city: text('city').notNull().default('Bengaluru'),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  diet: text('diet').notNull().default('nonveg'),
  allergens: jsonb('allergens').$type<string[]>().notNull().default([]),
  budget: integer('budget'),
  isEval: boolean('is_eval').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const restaurants = pgTable('restaurants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  city: text('city').notNull(),
  cuisine: text('cuisine').notNull(),
  description: text('description').notNull(),
  lat: doublePrecision('lat').notNull(),
  lng: doublePrecision('lng').notNull(),
  rating: doublePrecision('rating').notNull(),
  openHours: text('open_hours').notNull(),
  isOpen: boolean('is_open').notNull(),
  priceBand: integer('price_band').notNull(),
});

export const dishes = pgTable('dishes', {
  id: text('id').primaryKey(),
  restaurantId: text('restaurant_id')
    .references(() => restaurants.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  vegType: text('veg_type').notNull(),
  jainFriendly: boolean('jain_friendly').notNull(),
  spiceLevel: integer('spice_level').notNull(),
  allergens: jsonb('allergens').$type<string[]>().notNull().default([]),
  price: integer('price').notNull(),
  prepMinutes: integer('prep_minutes').notNull(),
  rating: doublePrecision('rating').notNull(),
});

export const cartItems = pgTable(
  'cart_items',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    restaurantId: text('restaurant_id')
      .references(() => restaurants.id, { onDelete: 'cascade' })
      .notNull(),
    dishId: text('dish_id')
      .references(() => dishes.id, { onDelete: 'cascade' })
      .notNull(),
    quantity: integer('quantity').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [uniqueIndex('cart_items_user_dish_idx').on(table.userId, table.dishId)],
);

export const orders = pgTable('orders', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  restaurantId: text('restaurant_id')
    .references(() => restaurants.id)
    .notNull(),
  restaurantName: text('restaurant_name').notNull(),
  status: text('status').notNull().default('PLACED'),
  deliveryAddress: text('delivery_address').notNull(),
  deliveryLat: doublePrecision('delivery_lat').notNull(),
  deliveryLng: doublePrecision('delivery_lng').notNull(),
  subtotal: integer('subtotal').notNull(),
  deliveryFee: integer('delivery_fee').notNull(),
  total: integer('total').notNull(),
  distanceKm: doublePrecision('distance_km').notNull(),
  travelMinutes: integer('travel_minutes').notNull(),
  maxPrepMinutes: integer('max_prep_minutes').notNull(),
  etaMinutes: integer('eta_minutes').notNull(),
  statusHistory: jsonb('status_history').$type<OrderStatusEvent[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orderItems = pgTable('order_items', {
  id: serial('id').primaryKey(),
  orderId: text('order_id')
    .references(() => orders.id, { onDelete: 'cascade' })
    .notNull(),
  dishId: text('dish_id')
    .references(() => dishes.id)
    .notNull(),
  name: text('name').notNull(),
  unitPrice: integer('unit_price').notNull(),
  quantity: integer('quantity').notNull(),
  prepMinutes: integer('prep_minutes').notNull(),
  vegType: text('veg_type').notNull(),
  jainFriendly: boolean('jain_friendly').notNull(),
  allergens: jsonb('allergens').$type<string[]>().notNull().default([]),
});

export const orderConfirmations = pgTable('order_confirmations', {
  id: text('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  cartHash: text('cart_hash').notNull(),
  total: integer('total').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});
