import type { Diet, OrderStatus } from '../types.ts';

export const HERO_IMAGE = '/src/assets/images/hero_indian_feast_1798382632405.jpg';

const CUISINE_IMAGE_MAP: Record<string, string> = {
  'South Indian': '/src/assets/images/cuisine_south_indian_1798382632381.jpg',
  Healthy: '/src/assets/images/cuisine_south_indian_1798382632381.jpg',
  Biryani: '/src/assets/images/cuisine_biryani_feast_1798382632896.jpg',
  Seafood: '/src/assets/images/cuisine_biryani_feast_1798382632896.jpg',
  'North Indian': '/src/assets/images/cuisine_north_indian_1798382632391.jpg',
  Chinese: '/src/assets/images/cuisine_north_indian_1798382632391.jpg',
  'Street Food': '/src/assets/images/cuisine_chaat_desserts_1798382674080.jpg',
  Desserts: '/src/assets/images/cuisine_chaat_desserts_1798382674080.jpg',
};

export function getCuisineImage(cuisine: string): string {
  return CUISINE_IMAGE_MAP[cuisine] ?? HERO_IMAGE;
}

export const DIET_LABELS: Record<Diet, string> = {
  veg: 'Vegetarian',
  jain: 'Jain',
  eggetarian: 'Eggetarian',
  nonveg: 'All / Non-Veg',
};

export const ALLERGEN_LABELS: Record<string, string> = {
  gluten: 'Gluten',
  tree_nut: 'Tree nuts',
  peanut: 'Peanuts',
  dairy: 'Dairy',
  soy: 'Soy',
  egg: 'Egg',
  shellfish: 'Shellfish',
};

export function formatAllergen(allergen: string): string {
  return ALLERGEN_LABELS[allergen] ?? allergen.replaceAll('_', ' ');
}

export function formatDietType(vegType: string, jainFriendly: boolean): string {
  if (vegType === 'veg' && jainFriendly) return 'Veg · Jain';
  if (vegType === 'veg') return 'Veg';
  if (vegType === 'egg') return 'Egg';
  return 'Non-Veg';
}

export function getPriceBandLabel(band: number): string {
  return '₹'.repeat(Math.max(1, Math.min(4, band)));
}

export function formatSpiceLevel(level: number): string {
  if (level <= 0) return 'Mild';
  if (level === 1) return 'Light';
  if (level === 2) return 'Medium';
  if (level === 3) return 'Spiced';
  if (level === 4) return 'Hot';
  return 'Fiery';
}

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PLACED: 'Placed',
  ACCEPTED: 'Accepted',
  PREPARING: 'Preparing',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
};

export function formatRupees(amount: number): string {
  return `₹${amount.toLocaleString('en-IN')}`;
}
