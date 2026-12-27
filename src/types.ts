export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';
export type City = 'Bengaluru' | 'Mumbai' | 'Delhi' | 'Hyderabad' | 'Pune' | 'Chennai';
export type OrderStatus = 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED';

export interface CityDefaultLocation {
  city: City;
  lat: number;
  lng: number;
  label: string;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  name: string;
  address: string;
  city: City;
  lat: number | null;
  lng: number | null;
  effectiveLat: number;
  effectiveLng: number;
  defaultCityLocation: CityDefaultLocation;
  diet: Diet;
  allergens: string[];
  budget: number | null;
  isEval: boolean;
  authProvider: 'password' | 'eval' | 'google';
}

export interface DishItem {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  restaurantCity?: string;
  restaurantCuisine?: string;
  restaurantOpenHours?: string;
  restaurantIsOpenFlag?: boolean;
  restaurantIsOpenNow?: boolean;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg' | string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
  distanceKm?: number;
  travelMinutes?: number;
  etaMinutes?: number;
  eligible: boolean;
  dietOk: boolean;
  allergenOk: boolean;
  openOk: boolean;
  conflictingAllergens: string[];
  rejectionReasons: string[];
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  isOpenNow: boolean;
  closedCode: string | null;
  closedReason: string | null;
  priceBand: number;
  distanceKm: number;
  travelMinutes: number;
  avgPrepMinutes: number;
  etaMinutes: number;
  totalDishes: number;
  matchingDishCount: number;
  startingPrice: number | null;
}

export interface RestaurantDetailResponse {
  restaurant: RestaurantSummary;
  dishes: DishItem[];
  currentIstTime: string;
  appliedProfile: {
    diet: Diet;
    allergens: string[];
    city: string;
    lat: number;
    lng: number;
  };
}

export interface CartItemView {
  id: number;
  dishId: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  unitPrice: number;
  lineTotal: number;
  quantity: number;
  prepMinutes: number;
  eligible: boolean;
  rejectionReasons: string[];
}

export interface CartResponse {
  restaurant: RestaurantSummary | null;
  items: CartItemView[];
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  total: number;
  distanceKm: number;
  travelMinutes: number;
  maxPrepMinutes: number;
  etaMinutes: number;
  valid: boolean;
  overBudget: boolean;
  budget: number | null;
  requiresHighValueConfirm: boolean;
  highValueThreshold: number;
  codes: string[];
  reasons: string[];
  currentIstTime: string;
}

export interface OrderItemView {
  id: number;
  dishId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  prepMinutes: number;
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
}

export interface OrderView {
  id: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  deliveryAddress: string;
  deliveryLat: number;
  deliveryLng: number;
  subtotal: number;
  deliveryFee: number;
  total: number;
  distanceKm: number;
  travelMinutes: number;
  maxPrepMinutes: number;
  etaMinutes: number;
  statusHistory: Array<{ status: string; at: string }>;
  createdAt: string;
  updatedAt: string;
  items: OrderItemView[];
}

export interface MetaResponse {
  cities: City[];
  cityCoords: Record<City, CityDefaultLocation>;
  cuisines: string[];
  diets: Diet[];
  allergens: string[];
  orderStatuses: OrderStatus[];
  highValueThreshold: number;
  freeDeliveryThreshold: number;
  deliverySpeedKmh: number;
  currentIstTime: string;
  currentIstIso: string;
}
