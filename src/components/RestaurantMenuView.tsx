import { useMemo, useState } from 'react';
import { ArrowLeft, Search, Utensils } from 'lucide-react';
import {
  formatAllergen,
  formatDietType,
  formatRupees,
  formatSpiceLevel,
  getCuisineImage,
  getPriceBandLabel,
} from '../lib/imagery.ts';
import type { DishItem, RestaurantDetailResponse } from '../types.ts';

interface RestaurantMenuViewProps {
  detail: RestaurantDetailResponse;
  cartQuantities: Map<string, number>;
  busyDishId: string | null;
  onBack: () => void;
  onAddDish: (dish: DishItem) => void;
}

export function RestaurantMenuView({
  detail,
  cartQuantities,
  busyDishId,
  onBack,
  onAddDish,
}: RestaurantMenuViewProps) {
  const { restaurant, dishes, currentIstTime } = detail;
  const [searchQuery, setSearchQuery] = useState('');
  const [safeOnly, setSafeOnly] = useState(false);
  const [maxSpice, setMaxSpice] = useState<string>('');
  const [imgFailed, setImgFailed] = useState(false);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const spiceLimit = maxSpice === '' ? NaN : Number(maxSpice);
    return dishes.filter((d) => {
      if (safeOnly && (!d.dietOk || !d.allergenOk)) return false;
      if (q && !d.name.toLowerCase().includes(q) && !d.id.toLowerCase().includes(q)) return false;
      if (Number.isFinite(spiceLimit) && d.spiceLevel > spiceLimit) return false;
      return true;
    });
  }, [dishes, searchQuery, safeOnly, maxSpice]);

  return (
    <div className="space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#525866] hover:text-[#14161A] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to restaurants
      </button>

      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-white border border-[#E4E6EB] rounded-lg overflow-hidden">
        <div className="lg:col-span-5 relative min-h-[240px] bg-[#E8EAEF]">
          {!imgFailed ? (
            <img
              src={getCuisineImage(restaurant.cuisine)}
              alt={`${restaurant.name} — ${restaurant.cuisine}`}
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="w-full h-full object-cover lg:h-full"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-[#2B2F36] to-[#14161A] text-white/80 p-6">
              <Utensils className="w-8 h-8 mb-2" />
              <span className="text-sm font-medium">{restaurant.cuisine}</span>
            </div>
          )}
        </div>

        <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between gap-6">
          <div>
            <p className="text-xs text-[#525866] mb-2 tabular-nums">
              {restaurant.id} · {restaurant.cuisine} · {restaurant.city} ·{' '}
              {getPriceBandLabel(restaurant.priceBand)}
            </p>
            <h1 className="text-2xl lg:text-3xl font-bold text-[#14161A] tracking-tight text-balance">
              {restaurant.name}
            </h1>
            <p className="text-sm text-[#525866] mt-3 leading-relaxed max-w-2xl">
              {restaurant.description}
            </p>

            {!restaurant.isOpenNow && (
              <div className="mt-4 border border-[#F5C2C0] bg-[#FDF2F2] rounded-md px-3.5 py-2.5 text-sm text-[#A62B1F]">
                <span className="font-medium">Not accepting orders right now.</span>{' '}
                <span>{restaurant.closedReason}</span>
              </div>
            )}
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5 border-t border-[#E4E6EB] text-sm">
            <div>
              <dt className="text-xs text-[#525866]">Rating</dt>
              <dd className="font-mono font-semibold tabular-nums text-[#14161A] mt-0.5">
                {restaurant.rating.toFixed(1)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#525866]">Hours (IST)</dt>
              <dd className="font-mono font-medium tabular-nums text-[#14161A] mt-0.5">
                {restaurant.openHours}
              </dd>
              <dd className={`text-xs mt-0.5 ${restaurant.isOpenNow ? 'text-[#1D6A3B]' : 'text-[#A62B1F]'}`}>
                {restaurant.isOpenNow ? `Open · ${currentIstTime} IST` : 'Closed now'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#525866]">Avg ETA</dt>
              <dd className="font-mono font-semibold tabular-nums text-[#14161A] mt-0.5">
                {restaurant.etaMinutes} min
              </dd>
              <dd className="text-xs text-[#525866] tabular-nums mt-0.5">
                {restaurant.distanceKm.toFixed(2)} km · 20 km/h
              </dd>
            </div>
            <div>
              <dt className="text-xs text-[#525866]">Matching dishes</dt>
              <dd className="font-mono font-semibold tabular-nums text-[#14161A] mt-0.5">
                {restaurant.matchingDishCount} / {restaurant.totalDishes}
              </dd>
              <dd className="text-xs text-[#525866] mt-0.5">
                Diet: {detail.appliedProfile.diet}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#E4E6EB] pb-4">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="text-xl font-semibold text-[#14161A]">Menu</h2>
            <span className="text-sm text-[#525866] tabular-nums">
              {filtered.length} items shown
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#525866] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search menu or dish ID"
                className="pl-9 pr-3 py-2 text-sm border border-[#E4E6EB] bg-white rounded-md text-[#14161A] w-56"
              />
            </div>

            <select
              value={maxSpice}
              onChange={(e) => setMaxSpice(e.target.value)}
              aria-label="Maximum spice level"
              className="px-3 py-2 text-sm border border-[#E4E6EB] bg-white rounded-md text-[#14161A]"
            >
              <option value="">Any spice</option>
              <option value="1">Mild / Light (≤1)</option>
              <option value="2">Medium (≤2)</option>
              <option value="3">Spiced (≤3)</option>
              <option value="4">Hot (≤4)</option>
            </select>

            <button
              type="button"
              onClick={() => setSafeOnly((v) => !v)}
              className={`px-3 py-2 text-sm font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                safeOnly
                  ? 'bg-[#14161A] text-white border-[#14161A]'
                  : 'bg-white text-[#14161A] border-[#E4E6EB] hover:bg-[#F7F7F5]'
              }`}
            >
              {safeOnly ? 'Showing safe only' : 'Safe for my profile'}
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="py-12 text-center bg-white border border-[#E4E6EB] rounded-lg">
            <p className="text-base font-medium text-[#14161A]">No dishes match your filters</p>
            <p className="text-sm text-[#525866] mt-1">
              Clear your search text or turn off the safe-only toggle to inspect blocked dishes.
            </p>
          </div>
        ) : (
          <ul className="bg-white border border-[#E4E6EB] rounded-lg divide-y divide-[#E4E6EB]">
            {filtered.map((dish) => {
              const qty = cartQuantities.get(dish.id) ?? 0;
              const isBusy = busyDishId === dish.id;
              const blockedReason = dish.rejectionReasons[0] ?? null;

              return (
                <li
                  key={dish.id}
                  className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    dish.eligible ? '' : 'bg-[#FAFAF9]'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <h3 className="text-base font-semibold text-[#14161A]">{dish.name}</h3>
                      <span className="text-xs font-mono text-[#525866]">{dish.id}</span>
                    </div>

                    <p className="text-xs text-[#525866] tabular-nums">
                      {formatDietType(dish.vegType, dish.jainFriendly)} ·{' '}
                      {formatSpiceLevel(dish.spiceLevel)} ({dish.spiceLevel}/5) ·{' '}
                      {dish.prepMinutes} min prep · ETA {dish.etaMinutes} min · Rating{' '}
                      {dish.rating.toFixed(1)}
                    </p>

                    {dish.allergens.length > 0 && (
                      <p className="text-xs text-[#525866]">
                        Allergens: {dish.allergens.map(formatAllergen).join(', ')}
                      </p>
                    )}

                    {!dish.eligible && blockedReason && (
                      <p className="text-xs text-[#A62B1F] pt-0.5">{blockedReason}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0">
                    <span className="text-base font-semibold font-mono tabular-nums text-[#14161A]">
                      {formatRupees(dish.price)}
                    </span>

                    <button
                      type="button"
                      disabled={!dish.eligible || isBusy}
                      onClick={() => onAddDish(dish)}
                      className={`px-4 py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        !dish.eligible
                          ? 'bg-[#E4E6EB] text-[#525866] cursor-not-allowed'
                          : qty > 0
                            ? 'bg-[#14161A] hover:bg-[#2B2F36] text-white'
                            : 'bg-[#C84B24] hover:bg-[#A63B1B] text-white'
                      }`}
                    >
                      {!dish.eligible
                        ? !dish.openOk
                          ? 'Closed'
                          : !dish.dietOk
                            ? 'Diet blocked'
                            : 'Allergen'
                        : isBusy
                          ? 'Adding...'
                          : qty > 0
                            ? `Add again (${qty})`
                            : 'Add to cart'}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
