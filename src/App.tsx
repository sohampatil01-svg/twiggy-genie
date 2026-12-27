import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, Utensils } from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import { AuthModal } from './components/AuthModal.tsx';
import { CartDrawer } from './components/CartDrawer.tsx';
import { GenieChatView } from './components/GenieChatView.tsx';
import { OrdersView } from './components/OrdersView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { RestaurantMenuView } from './components/RestaurantMenuView.tsx';
import { ApiError, apiFetch, getSessionToken, setSessionToken } from './lib/api.ts';
import { auth, signOutFirebase } from './lib/firebase.ts';
import {
  ALLERGEN_LABELS,
  DIET_LABELS,
  formatAllergen,
  formatDietType,
  formatRupees,
  formatSpiceLevel,
  getCuisineImage,
  getPriceBandLabel,
  HERO_IMAGE,
} from './lib/imagery.ts';
import type {
  CartResponse,
  City,
  Diet,
  DishItem,
  MetaResponse,
  OrderView,
  RestaurantDetailResponse,
  RestaurantSummary,
  UserProfile,
} from './types.ts';

type ActiveTab = 'discover' | 'genie' | 'dishes' | 'orders' | 'profile';

interface ToastState {
  tone: 'info' | 'success' | 'error';
  message: string;
}

function RestaurantCard({
  restaurant,
  onSelect,
}: {
  restaurant: RestaurantSummary;
  onSelect: (id: string) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <button
      type="button"
      onClick={() => onSelect(restaurant.id)}
      className="group text-left bg-white border border-[#E4E6EB] rounded-lg overflow-hidden transition-transform duration-150 hover:-translate-y-0.5 flex flex-col h-full"
    >
      <div className="relative aspect-[4/3] w-full bg-[#E8EAEF] overflow-hidden">
        {!imgFailed ? (
          <img
            src={getCuisineImage(restaurant.cuisine)}
            alt={`${restaurant.name} — ${restaurant.cuisine}`}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#2B2F36] to-[#14161A] text-white/80">
            <Utensils className="w-7 h-7 mb-1.5" />
            <span className="text-xs font-medium">{restaurant.cuisine}</span>
          </div>
        )}
        {!restaurant.isOpenNow && (
          <div className="absolute inset-0 bg-black/55 flex items-end p-4">
            <span className="text-xs font-medium text-white">
              Closed · Opens {restaurant.openHours.split('-')[0]} IST
            </span>
          </div>
        )}
      </div>

      <div className="p-4 flex flex-col flex-1 justify-between gap-3">
        <div>
          <p className="text-xs text-[#525866] truncate">
            {restaurant.cuisine} · {restaurant.city} · {getPriceBandLabel(restaurant.priceBand)}
          </p>
          <h3 className="text-base font-semibold text-[#14161A] mt-1 truncate">
            {restaurant.name}
          </h3>
        </div>

        <div className="pt-3 border-t border-[#E4E6EB] flex items-center justify-between gap-2 text-xs text-[#525866] tabular-nums">
          <span>
            <span className="font-mono font-medium text-[#14161A]">
              {restaurant.rating.toFixed(1)}
            </span>{' '}
            · {restaurant.etaMinutes} min · {restaurant.distanceKm.toFixed(1)} km
          </span>
          <span className="font-mono text-[#14161A]">
            {restaurant.startingPrice !== null
              ? `From ${formatRupees(restaurant.startingPrice)}`
              : restaurant.id}
          </span>
        </div>
      </div>
    </button>
  );
}

export default function App() {
  const [meta, setMeta] = useState<MetaResponse | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('discover');
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [restaurantDetail, setRestaurantDetail] = useState<RestaurantDetailResponse | null>(null);

  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [dishes, setDishes] = useState<DishItem[]>([]);
  const [dishTotal, setDishTotal] = useState(0);
  const [currentIstTime, setCurrentIstTime] = useState('');
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Filters
  const [query, setQuery] = useState('');
  const [selectedCity, setSelectedCity] = useState<string>('Bengaluru');
  const [selectedCuisine, setSelectedCuisine] = useState<string>('All');
  const [dietFilter, setDietFilter] = useState<Diet>('nonveg');
  const [allergenFilter, setAllergenFilter] = useState<string[]>([]);
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState<string>('');
  const [maxSpice, setMaxSpice] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('rating');

  // Cart & Orders
  const [cart, setCart] = useState<CartResponse | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartLoading, setCartLoading] = useState(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [busyDishId, setBusyDishId] = useState<string | null>(null);
  const [placingOrder, setPlacingOrder] = useState(false);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [advancingOrderId, setAdvancingOrderId] = useState<string | null>(null);

  // Modals & UI feedback
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [replacePrompt, setReplacePrompt] = useState<{ dish: DishItem; message: string } | null>(
    null,
  );
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const showToast = useCallback((tone: ToastState['tone'], message: string) => {
    setToast({ tone, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Initial metadata load
  useEffect(() => {
    apiFetch<MetaResponse>('/api/meta')
      .then((res) => {
        setMeta(res);
        setCurrentIstTime(res.currentIstTime);
      })
      .catch((err) => {
        console.error('Failed to load metadata:', err);
        setCatalogError('Could not load restaurant catalog metadata.');
      });
  }, []);

  // Rehydrate Firebase Google auth session if signed in
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && !getSessionToken()) {
        try {
          const idToken = await fbUser.getIdToken();
          const res = await apiFetch<{ user: UserProfile }>('/api/auth/firebase', {
            method: 'POST',
            tokenOverride: idToken,
          });
          setUser(res.user);
          setSelectedCity(res.user.city);
          setDietFilter(res.user.diet);
          setAllergenFilter(res.user.allergens);
        } catch {
          // Ignore silent auth restore failure
        }
      }
    });
    return () => unsub();
  }, []);

  const refreshCart = useCallback(async () => {
    if (!user) {
      setCart(null);
      return;
    }
    setCartLoading(true);
    try {
      const res = await apiFetch<CartResponse>('/api/cart');
      setCart(res);
      setCartError(null);
    } catch (err) {
      console.error('Failed to load cart:', err);
    } finally {
      setCartLoading(false);
    }
  }, [user]);

  const refreshOrders = useCallback(async () => {
    if (!user) {
      setOrders([]);
      return;
    }
    setOrdersLoading(true);
    try {
      const res = await apiFetch<{ orders: OrderView[] }>('/api/orders');
      setOrders(res.orders);
    } catch (err) {
      console.error('Failed to load orders:', err);
    } finally {
      setOrdersLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshCart();
      refreshOrders();
    } else {
      setCart(null);
      setOrders([]);
    }
  }, [user, refreshCart, refreshOrders]);

  // Load restaurants or dishes based on active tab & filters
  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    setCatalogError(null);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (selectedCity && selectedCity !== 'All') params.set('city', selectedCity);
      if (selectedCuisine && selectedCuisine !== 'All') params.set('cuisine', selectedCuisine);
      params.set('diet', dietFilter);
      if (allergenFilter.length > 0) params.set('excludeAllergens', allergenFilter.join(','));
      if (openNowOnly) params.set('openNow', 'true');
      if (maxPrice.trim()) params.set('maxPrice', maxPrice.trim());
      if (maxSpice !== '') params.set('maxSpice', maxSpice);
      params.set('sort', sortBy);

      if (activeTab === 'dishes') {
        params.set('limit', '60');
        const res = await apiFetch<{
          dishes: DishItem[];
          total: number;
          currentIstTime: string;
        }>(`/api/dishes/search?${params.toString()}`);
        setDishes(res.dishes);
        setDishTotal(res.total);
        setCurrentIstTime(res.currentIstTime);
      } else {
        const res = await apiFetch<{
          restaurants: RestaurantSummary[];
          currentIstTime: string;
        }>(`/api/restaurants?${params.toString()}`);
        setRestaurants(res.restaurants);
        setCurrentIstTime(res.currentIstTime);
      }
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Could not fetch catalog.');
    } finally {
      setLoadingCatalog(false);
    }
  }, [
    activeTab,
    query,
    selectedCity,
    selectedCuisine,
    dietFilter,
    allergenFilter,
    openNowOnly,
    maxPrice,
    maxSpice,
    sortBy,
  ]);

  useEffect(() => {
    if (selectedRestaurantId) return;
    if (activeTab !== 'discover' && activeTab !== 'dishes') return;
    const timer = window.setTimeout(() => {
      loadCatalog();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activeTab, selectedRestaurantId, loadCatalog]);

  const loadRestaurantDetail = useCallback(
    async (id: string) => {
      setLoadingCatalog(true);
      setCatalogError(null);
      try {
        const params = new URLSearchParams();
        params.set('diet', dietFilter);
        if (allergenFilter.length > 0) params.set('excludeAllergens', allergenFilter.join(','));
        const res = await apiFetch<RestaurantDetailResponse>(
          `/api/restaurants/${encodeURIComponent(id)}?${params.toString()}`,
        );
        setRestaurantDetail(res);
        setCurrentIstTime(res.currentIstTime);
      } catch (err) {
        setCatalogError(err instanceof Error ? err.message : 'Could not load restaurant menu.');
      } finally {
        setLoadingCatalog(false);
      }
    },
    [dietFilter, allergenFilter],
  );

  useEffect(() => {
    if (selectedRestaurantId) {
      loadRestaurantDetail(selectedRestaurantId);
    }
  }, [selectedRestaurantId, loadRestaurantDetail]);

  const handleAuthenticated = (authenticatedUser: UserProfile) => {
    setUser(authenticatedUser);
    setSelectedCity(authenticatedUser.city);
    setDietFilter(authenticatedUser.diet);
    setAllergenFilter(authenticatedUser.allergens);
    showToast('success', `Welcome, ${authenticatedUser.name}.`);
  };

  const handleSignOut = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // Ignore logout network error
    }
    setSessionToken(null);
    try {
      await signOutFirebase();
    } catch {
      // Ignore if not Firebase signed in
    }
    setUser(null);
    setCart(null);
    setOrders([]);
    setActiveTab('discover');
    setSelectedRestaurantId(null);
    showToast('info', 'Signed out.');
  };

  const handleAddDish = async (dish: DishItem, replaceCart = false) => {
    if (!user) {
      setAuthModalOpen(true);
      showToast('info', 'Sign in to add dishes to your cart.');
      return;
    }
    setBusyDishId(dish.id);
    setCartError(null);
    try {
      const updatedCart = await apiFetch<CartResponse>('/api/cart/items', {
        method: 'POST',
        body: { dishId: dish.id, quantity: 1, replaceCart },
      });
      setCart(updatedCart);
      setReplacePrompt(null);
      showToast('success', `Added ${dish.name} to cart.`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RESTAURANT_MISMATCH') {
        setReplacePrompt({ dish, message: err.message });
      } else {
        const msg = err instanceof Error ? err.message : 'Could not add item to cart.';
        showToast('error', msg);
      }
    } finally {
      setBusyDishId(null);
    }
  };

  const handleUpdateCartQty = async (dishId: string, quantity: number) => {
    setBusyDishId(dishId);
    setCartError(null);
    try {
      const updated = await apiFetch<CartResponse>(`/api/cart/items/${encodeURIComponent(dishId)}`, {
        method: 'PATCH',
        body: { quantity: Math.max(0, quantity) },
      });
      setCart(updated);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Could not update cart item.');
    } finally {
      setBusyDishId(null);
    }
  };

  const handleClearCart = async () => {
    setCartError(null);
    try {
      const updated = await apiFetch<CartResponse>('/api/cart', { method: 'DELETE' });
      setCart(updated);
      showToast('info', 'Cart cleared.');
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Could not clear cart.');
    }
  };

  const handlePlaceOrder = async (deliveryAddress: string, confirmHighValue: boolean) => {
    setPlacingOrder(true);
    setCartError(null);
    try {
      const res = await apiFetch<{ order: OrderView }>('/api/orders', {
        method: 'POST',
        body: { deliveryAddress, confirmHighValue },
      });
      setCartOpen(false);
      setOrders((prev) => [res.order, ...prev]);
      await refreshCart();
      setActiveTab('orders');
      setSelectedRestaurantId(null);
      showToast('success', `Order ${res.order.id} placed.`);
    } catch (err) {
      setCartError(err instanceof Error ? err.message : 'Could not place order.');
    } finally {
      setPlacingOrder(false);
    }
  };

  const handleAdvanceOrder = async (orderId: string) => {
    setAdvancingOrderId(orderId);
    try {
      const res = await apiFetch<{ order: OrderView }>(
        `/api/orders/${encodeURIComponent(orderId)}/advance`,
        { method: 'POST' },
      );
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      showToast('success', `Order ${orderId} is now ${res.order.status.replaceAll('_', ' ')}.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not advance order status.');
    } finally {
      setAdvancingOrderId(null);
    }
  };

  const handleSaveProfile = async (updates: {
    name: string;
    address: string;
    city: City;
    lat: number | null;
    lng: number | null;
    diet: Diet;
    allergens: string[];
    budget: number | null;
  }) => {
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PUT',
        body: updates,
      });
      setUser(res.user);
      setSelectedCity(res.user.city);
      setDietFilter(res.user.diet);
      setAllergenFilter(res.user.allergens);
      await refreshCart();
      showToast('success', 'Profile and safety rules saved.');
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const cartQuantities = useMemo(() => {
    const map = new Map<string, number>();
    if (cart?.items) {
      for (const item of cart.items) {
        map.set(item.dishId, item.quantity);
      }
    }
    return map;
  }, [cart]);

  const toggleAllergenFilter = (a: string) => {
    setAllergenFilter((prev) =>
      prev.includes(a) ? prev.filter((item) => item !== a) : [...prev, a],
    );
  };

  const navToTab = (tab: ActiveTab) => {
    if ((tab === 'orders' || tab === 'profile') && !user) {
      setAuthModalOpen(true);
      return;
    }
    setSelectedRestaurantId(null);
    setActiveTab(tab);
  };

  const cities = meta?.cities ?? (['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'] as City[]);
  const cuisines = meta?.cuisines ?? [];
  const diets = meta?.diets ?? (['veg', 'jain', 'eggetarian', 'nonveg'] as Diet[]);
  const allergens = meta?.allergens ?? ['gluten', 'tree_nut', 'peanut', 'dairy', 'soy', 'egg', 'shellfish'];

  return (
    <div className="min-h-screen flex flex-col bg-[#F7F7F5] text-[#14161A]">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-[#E4E6EB]">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setSelectedRestaurantId(null);
              setActiveTab('discover');
            }}
            className="text-lg font-bold tracking-tight text-[#14161A] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Twiggy Genie
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#525866]">
            {(['discover', 'genie', 'dishes', 'orders', 'profile'] as ActiveTab[]).map((tab) => {
              const active = !selectedRestaurantId && activeTab === tab;
              const label =
                tab === 'discover'
                  ? 'Discover'
                  : tab === 'genie'
                    ? 'Genie'
                    : tab === 'dishes'
                      ? 'Dishes'
                      : tab === 'orders'
                        ? 'Orders'
                        : 'Profile';
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => navToTab(tab)}
                  className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-[#14161A] border-[#C84B24]'
                      : 'border-transparent hover:text-[#14161A]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center shrink-0">
            {user ? (
              <button
                type="button"
                onClick={() => setCartOpen(true)}
                className="px-4 py-2 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums"
              >
                {cart && cart.itemCount > 0
                  ? `Cart · ${formatRupees(cart.total)}`
                  : 'Cart'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="px-4 py-2 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile compact nav */}
      <nav className="md:hidden bg-white border-b border-[#E4E6EB] px-4 flex items-center gap-5 overflow-x-auto text-sm font-medium text-[#525866]">
        {(['discover', 'genie', 'dishes', 'orders', 'profile'] as ActiveTab[]).map((tab) => {
          const active = !selectedRestaurantId && activeTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => navToTab(tab)}
              className={`py-3 border-b-2 capitalize whitespace-nowrap shrink-0 ${
                active ? 'text-[#14161A] border-[#C84B24]' : 'border-transparent'
              }`}
            >
              {tab}
            </button>
          );
        })}
      </nav>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-4 sm:px-6 py-8">
        {selectedRestaurantId && restaurantDetail ? (
          <RestaurantMenuView
            detail={restaurantDetail}
            cartQuantities={cartQuantities}
            busyDishId={busyDishId}
            onBack={() => setSelectedRestaurantId(null)}
            onAddDish={(dish) => handleAddDish(dish, false)}
          />
        ) : activeTab === 'genie' ? (
          <GenieChatView
            user={user}
            cart={cart}
            onRequireAuth={() => setAuthModalOpen(true)}
            onCartChanged={() => void refreshCart()}
            onOrderPlaced={() => {
              void refreshOrders();
              showToast('success', 'Order placed via Genie.');
            }}
            onOpenCartDrawer={() => setCartOpen(true)}
          />
        ) : activeTab === 'orders' && user ? (
          <OrdersView
            orders={orders}
            loading={ordersLoading}
            advancingOrderId={advancingOrderId}
            onAdvanceOrder={handleAdvanceOrder}
            onBrowseRestaurants={() => setActiveTab('discover')}
          />
        ) : activeTab === 'profile' && user && meta ? (
          <ProfileView
            user={user}
            cities={cities}
            cityCoords={meta.cityCoords}
            diets={diets}
            allergens={allergens}
            saving={savingProfile}
            onSave={handleSaveProfile}
            onSignOut={handleSignOut}
          />
        ) : (
          <div className="space-y-8">
            {/* Storefront Hero */}
            {activeTab === 'discover' && (
              <section className="grid grid-cols-1 lg:grid-cols-12 bg-white border border-[#E4E6EB] rounded-lg overflow-hidden items-stretch">
                <div className="lg:col-span-6 p-7 lg:p-10 flex flex-col justify-between gap-6">
                  <div>
                    <p className="text-xs text-[#525866] mb-3 tabular-nums">
                      {selectedCity === 'All' ? '6 Indian cities' : selectedCity} ·{' '}
                      {DIET_LABELS[dietFilter]}
                      {currentIstTime ? ` · ${currentIstTime} IST` : ''}
                    </p>
                    <h1
                      className="font-bold text-[#14161A] tracking-tight leading-[1.08] text-balance"
                      style={{ fontSize: 'clamp(2rem, 3.6vw, 3rem)' }}
                    >
                      Order safely across every kitchen in your city.
                    </h1>
                    <p className="text-base text-[#525866] mt-4 leading-relaxed max-w-lg">
                      Every menu, cart item, and checkout check enforces your dietary preference,
                      blocked allergens, and live IST opening hours—with delivery ETAs calculated
                      from kitchen prep time and real distance.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenNowOnly(true);
                        document.getElementById('catalog-controls')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className="px-5 py-2.5 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap"
                    >
                      Browse open kitchens
                    </button>
                    <button
                      type="button"
                      onClick={() => setActiveTab('dishes')}
                      className="px-5 py-2.5 bg-white hover:bg-[#F7F7F5] text-[#14161A] border border-[#E4E6EB] text-sm font-medium rounded-md transition-colors whitespace-nowrap"
                    >
                      Search 3,000 dishes
                    </button>
                  </div>
                </div>

                <div className="lg:col-span-6 min-h-[260px] lg:min-h-[360px] bg-[#E8EAEF]">
                  {!heroImgFailed ? (
                    <img
                      src={HERO_IMAGE}
                      alt="Spread of dosa, saffron biryani, dal, chutneys, and garlic naan"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImgFailed(true)}
                      className="w-full h-full object-cover lg:h-full"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#2B2F36] to-[#14161A] text-white/80">
                      <Utensils className="w-10 h-10" />
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* Filter & Search Toolbar */}
            <section
              id="catalog-controls"
              className="bg-white border border-[#E4E6EB] rounded-lg p-5 space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-4 relative">
                  <Search className="w-4 h-4 text-[#525866] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={
                      activeTab === 'dishes'
                        ? 'Search dish name or ID (e.g. D0001)'
                        : 'Search restaurant, cuisine, or ID (R001)'
                    }
                    className="w-full pl-9 pr-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                  />
                </div>

                <select
                  value={selectedCity}
                  onChange={(e) => setSelectedCity(e.target.value)}
                  aria-label="City"
                  className="md:col-span-2 px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                >
                  <option value="All">All cities</option>
                  {cities.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedCuisine}
                  onChange={(e) => setSelectedCuisine(e.target.value)}
                  aria-label="Cuisine"
                  className="md:col-span-2 px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                >
                  <option value="All">All cuisines</option>
                  {cuisines.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>

                <select
                  value={dietFilter}
                  onChange={(e) => setDietFilter(e.target.value as Diet)}
                  aria-label="Diet filter"
                  className="md:col-span-2 px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                >
                  {diets.map((d) => (
                    <option key={d} value={d}>
                      {DIET_LABELS[d]}
                    </option>
                  ))}
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  aria-label="Sort by"
                  className="md:col-span-2 px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                >
                  <option value="rating">Top rated</option>
                  <option value="eta">Fastest ETA</option>
                  <option value="price">Lowest price</option>
                  {activeTab === 'discover' && <option value="distance">Nearest</option>}
                  {activeTab === 'dishes' && <option value="spice">Mildest first</option>}
                </select>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-[#E4E6EB]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-medium text-[#525866] mr-1">Exclude allergens:</span>
                  {allergens.map((a) => {
                    const active = allergenFilter.includes(a);
                    return (
                      <button
                        key={a}
                        type="button"
                        onClick={() => toggleAllergenFilter(a)}
                        className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-[#14161A] text-white border-[#14161A]'
                            : 'bg-white text-[#525866] border-[#E4E6EB] hover:text-[#14161A]'
                        }`}
                      >
                        {ALLERGEN_LABELS[a] ?? a}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="number"
                    min={50}
                    step={50}
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    placeholder="Max ₹"
                    aria-label="Maximum dish price"
                    className="w-24 px-2.5 py-1.5 text-xs border border-[#E4E6EB] rounded-md bg-white text-[#14161A] tabular-nums"
                  />
                  <select
                    value={maxSpice}
                    onChange={(e) => setMaxSpice(e.target.value)}
                    aria-label="Max spice level"
                    className="px-2.5 py-1.5 text-xs border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                  >
                    <option value="">Any spice</option>
                    <option value="1">≤1 Light</option>
                    <option value="2">≤2 Medium</option>
                    <option value="3">≤3 Spiced</option>
                    <option value="4">≤4 Hot</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setOpenNowOnly((v) => !v)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      openNowOnly
                        ? 'bg-[#14161A] text-white border-[#14161A]'
                        : 'bg-white text-[#14161A] border-[#E4E6EB] hover:bg-[#F7F7F5]'
                    }`}
                  >
                    Open now (IST)
                  </button>
                </div>
              </div>
            </section>

            {catalogError && (
              <div className="p-4 border border-[#F5C2C0] bg-[#FDF2F2] rounded-md text-sm text-[#A62B1F]">
                {catalogError}
              </div>
            )}

            {/* Catalog results */}
            {activeTab === 'discover' ? (
              <section className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-xl font-semibold text-[#14161A]">
                    {selectedCity === 'All' ? 'All restaurants' : `Restaurants in ${selectedCity}`}
                  </h2>
                  <p className="text-sm text-[#525866] tabular-nums">
                    {restaurants.length} {restaurants.length === 1 ? 'kitchen' : 'kitchens'} ·{' '}
                    {currentIstTime} IST
                  </p>
                </div>

                {loadingCatalog ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div
                        key={i}
                        className="bg-white border border-[#E4E6EB] rounded-lg h-72 animate-pulse"
                      />
                    ))}
                  </div>
                ) : restaurants.length === 0 ? (
                  <div className="bg-white border border-[#E4E6EB] rounded-lg p-12 text-center">
                    <p className="text-base font-medium text-[#14161A]">
                      No restaurants match these filters
                    </p>
                    <p className="text-sm text-[#525866] mt-1">
                      Try clearing your price cap, spice level, or opening-hours filter.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {restaurants.map((rest) => (
                      <RestaurantCard
                        key={rest.id}
                        restaurant={rest}
                        onSelect={(id) => setSelectedRestaurantId(id)}
                      />
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <section className="space-y-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-xl font-semibold text-[#14161A]">Matching dishes</h2>
                  <p className="text-sm text-[#525866] tabular-nums">
                    Showing {dishes.length} of {dishTotal} · {DIET_LABELS[dietFilter]} ·{' '}
                    {currentIstTime} IST
                  </p>
                </div>

                {loadingCatalog ? (
                  <div className="bg-white border border-[#E4E6EB] rounded-lg p-8 text-sm text-[#525866] text-center">
                    Searching dishes...
                  </div>
                ) : dishes.length === 0 ? (
                  <div className="bg-white border border-[#E4E6EB] rounded-lg p-12 text-center">
                    <p className="text-base font-medium text-[#14161A]">
                      No dishes match your criteria
                    </p>
                    <p className="text-sm text-[#525866] mt-1">
                      Try relaxing your maximum price, spice level, or allergen exclusions.
                    </p>
                  </div>
                ) : (
                  <ul className="bg-white border border-[#E4E6EB] rounded-lg divide-y divide-[#E4E6EB]">
                    {dishes.map((dish) => {
                      const qty = cartQuantities.get(dish.id) ?? 0;
                      const isBusy = busyDishId === dish.id;
                      return (
                        <li
                          key={dish.id}
                          className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-baseline gap-x-2.5">
                              <h3 className="text-base font-semibold text-[#14161A]">{dish.name}</h3>
                              <span className="text-xs font-mono text-[#525866]">{dish.id}</span>
                            </div>
                            <p className="text-xs text-[#525866] tabular-nums">
                              <button
                                type="button"
                                onClick={() => setSelectedRestaurantId(dish.restaurantId)}
                                className="font-medium text-[#14161A] hover:underline"
                              >
                                {dish.restaurantName}
                              </button>{' '}
                              · {dish.restaurantCity} · {formatDietType(dish.vegType, dish.jainFriendly)}{' '}
                              · {formatSpiceLevel(dish.spiceLevel)} ({dish.spiceLevel}/5) · ETA{' '}
                              {dish.etaMinutes} min · Rating {dish.rating.toFixed(1)}
                            </p>
                            {dish.allergens.length > 0 && (
                              <p className="text-xs text-[#525866]">
                                Allergens: {dish.allergens.map(formatAllergen).join(', ')}
                              </p>
                            )}
                            {!dish.eligible && dish.rejectionReasons[0] && (
                              <p className="text-xs text-[#A62B1F]">{dish.rejectionReasons[0]}</p>
                            )}
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0">
                            <span className="text-base font-semibold font-mono tabular-nums text-[#14161A]">
                              {formatRupees(dish.price)}
                            </span>
                            <button
                              type="button"
                              disabled={!dish.eligible || isBusy}
                              onClick={() => handleAddDish(dish, false)}
                              className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                                !dish.eligible
                                  ? 'bg-[#E4E6EB] text-[#525866] cursor-not-allowed'
                                  : qty > 0
                                    ? 'bg-[#14161A] hover:bg-[#2B2F36] text-white'
                                    : 'bg-[#C84B24] hover:bg-[#A63B1B] text-white'
                              }`}
                            >
                              {!dish.eligible
                                ? 'Unavailable'
                                : isBusy
                                  ? 'Adding...'
                                  : qty > 0
                                    ? `In cart (${qty})`
                                    : 'Add to cart'}
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            )}
          </div>
        )}
      </main>

      <footer className="mt-16 border-t border-[#E4E6EB] bg-white">
        <div className="max-w-[1200px] mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#525866]">
          <span>Twiggy Genie · Bengaluru, Mumbai, Delhi, Hyderabad, Pune & Chennai</span>
          <span className="tabular-nums">
            Hours evaluated in IST · ETA = prep time + Haversine distance at 20 km/h
          </span>
        </div>
      </footer>

      {/* Auth modal */}
      <AuthModal
        open={authModalOpen}
        cities={cities}
        diets={diets}
        allergens={allergens}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      {/* Cart Drawer */}
      <CartDrawer
        open={cartOpen}
        cart={cart}
        defaultAddress={user?.address ?? ''}
        loading={cartLoading}
        busyDishId={busyDishId}
        placingOrder={placingOrder}
        error={cartError}
        onClose={() => setCartOpen(false)}
        onUpdateQty={handleUpdateCartQty}
        onClearCart={handleClearCart}
        onPlaceOrder={handlePlaceOrder}
      />

      {/* Single-restaurant replace cart dialog */}
      {replacePrompt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-white border border-[#E4E6EB] rounded-lg p-6 space-y-4">
            <h3 className="text-lg font-semibold text-[#14161A]">Replace current cart?</h3>
            <p className="text-sm text-[#525866]">{replacePrompt.message}</p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setReplacePrompt(null)}
                className="px-4 py-2 text-sm font-medium text-[#525866] border border-[#E4E6EB] rounded-md"
              >
                Keep current
              </button>
              <button
                type="button"
                onClick={() => handleAddDish(replacePrompt.dish, true)}
                className="px-4 py-2 text-sm font-medium bg-[#C84B24] hover:bg-[#A63B1B] text-white rounded-md"
              >
                Start new cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle toast feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-md border text-sm font-medium max-w-sm ${
            toast.tone === 'error'
              ? 'bg-[#FDF2F2] border-[#F5C2C0] text-[#A62B1F]'
              : toast.tone === 'success'
                ? 'bg-[#14161A] border-[#14161A] text-white'
                : 'bg-white border-[#E4E6EB] text-[#14161A]'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
