import { useEffect, useState } from 'react';
import { Minus, Plus, Trash2, X } from 'lucide-react';
import { formatAllergen, formatDietType, formatRupees } from '../lib/imagery.ts';
import type { CartResponse } from '../types.ts';

interface CartDrawerProps {
  open: boolean;
  cart: CartResponse | null;
  defaultAddress: string;
  loading: boolean;
  busyDishId: string | null;
  placingOrder: boolean;
  error: string | null;
  onClose: () => void;
  onUpdateQty: (dishId: string, quantity: number) => void;
  onClearCart: () => void;
  onPlaceOrder: (deliveryAddress: string, confirmHighValue: boolean) => void;
}

export function CartDrawer({
  open,
  cart,
  defaultAddress,
  loading,
  busyDishId,
  placingOrder,
  error,
  onClose,
  onUpdateQty,
  onClearCart,
  onPlaceOrder,
}: CartDrawerProps) {
  const [address, setAddress] = useState(defaultAddress);
  const [confirmHighValue, setConfirmHighValue] = useState(false);

  useEffect(() => {
    setAddress(defaultAddress);
  }, [defaultAddress]);

  useEffect(() => {
    setConfirmHighValue(false);
  }, [cart?.total]);

  if (!open) return null;

  const hasItems = Boolean(cart && cart.items.length > 0);
  const needsConfirm = Boolean(cart?.requiresHighValueConfirm);
  const canPlace =
    hasItems &&
    Boolean(cart?.valid) &&
    !placingOrder &&
    (!needsConfirm || confirmHighValue);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/40"
      role="dialog"
      aria-modal="true"
      aria-label="Your cart"
    >
      <div className="absolute inset-0" onClick={onClose} aria-hidden="true" />
      <aside className="relative z-10 w-full max-w-md bg-white h-full border-l border-[#E4E6EB] flex flex-col">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#E4E6EB]">
          <div>
            <h2 className="text-lg font-semibold text-[#14161A]">Your cart</h2>
            {cart?.restaurant && (
              <p className="text-xs text-[#525866] mt-0.5">
                {cart.restaurant.name} · {cart.restaurant.id} · {cart.etaMinutes} min ETA
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cart"
            className="p-2 text-[#525866] hover:text-[#14161A] rounded-md transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {loading && !cart ? (
            <p className="text-sm text-[#525866]">Loading cart...</p>
          ) : !hasItems ? (
            <div className="py-12 text-center">
              <p className="text-base font-medium text-[#14161A]">Your cart is empty</p>
              <p className="text-sm text-[#525866] mt-1">
                Browse open restaurants and add dishes that match your diet and allergen profile.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {cart && !cart.valid && cart.reasons.length > 0 && (
                <div className="border border-[#F5C2C0] bg-[#FDF2F2] rounded-md p-3 text-sm text-[#A62B1F]">
                  <p className="font-medium mb-1">Cannot place order yet</p>
                  <ul className="space-y-1 text-xs list-disc list-inside">
                    {cart.reasons.map((r, idx) => (
                      <li key={idx}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {cart?.overBudget && cart.budget && (
                <div className="border border-[#E7D4A8] bg-[#FCF8EC] rounded-md p-3 text-xs text-[#705116]">
                  Order total ({formatRupees(cart.total)}) exceeds your saved budget of{' '}
                  {formatRupees(cart.budget)}.
                </div>
              )}

              <ul className="divide-y divide-[#E4E6EB]">
                {cart!.items.map((item) => {
                  const isBusy = busyDishId === item.dishId;
                  return (
                    <li key={item.dishId} className="py-4 first:pt-0">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#14161A]">{item.name}</p>
                          <p className="text-xs text-[#525866] mt-0.5 tabular-nums">
                            {formatDietType(item.vegType, item.jainFriendly)} · {item.prepMinutes} min prep ·{' '}
                            {formatRupees(item.unitPrice)} each
                          </p>
                          {item.allergens.length > 0 && (
                            <p className="text-xs text-[#525866] mt-0.5">
                              Contains: {item.allergens.map(formatAllergen).join(', ')}
                            </p>
                          )}
                          {!item.eligible && item.rejectionReasons.length > 0 && (
                            <p className="text-xs text-[#A62B1F] mt-1">
                              Blocked: {item.rejectionReasons[0]}
                            </p>
                          )}
                        </div>
                        <p className="text-sm font-medium text-[#14161A] font-mono tabular-nums shrink-0">
                          {formatRupees(item.lineTotal)}
                        </p>
                      </div>

                      <div className="flex items-center justify-between mt-3">
                        <div className="inline-flex items-center border border-[#E4E6EB] rounded-md">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onUpdateQty(item.dishId, item.quantity - 1)}
                            aria-label={`Decrease quantity of ${item.name}`}
                            className="p-2 text-[#14161A] hover:bg-[#F7F7F5] disabled:opacity-50"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="px-3 text-sm font-mono tabular-nums text-[#14161A]">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={isBusy || !cart!.restaurant?.isOpenNow}
                            onClick={() => onUpdateQty(item.dishId, item.quantity + 1)}
                            aria-label={`Increase quantity of ${item.name}`}
                            className="p-2 text-[#14161A] hover:bg-[#F7F7F5] disabled:opacity-50"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onUpdateQty(item.dishId, 0)}
                          className="text-xs text-[#525866] hover:text-[#A62B1F] inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="pt-3 border-t border-[#E4E6EB]">
                <label
                  htmlFor="cart-address"
                  className="block text-xs font-medium text-[#14161A] mb-1.5"
                >
                  Delivery address
                </label>
                <input
                  id="cart-address"
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Enter delivery address"
                  className="w-full px-3 py-2 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A]"
                />
                <p className="text-xs text-[#525866] mt-1.5 tabular-nums">
                  ETA breakdown: {cart!.maxPrepMinutes} min prep + {cart!.travelMinutes} min travel (
                  {cart!.distanceKm.toFixed(2)} km at 20 km/h) = {cart!.etaMinutes} min
                </p>
              </div>

              {needsConfirm && (
                <label className="flex items-start gap-2.5 p-3 border border-[#E7D4A8] bg-[#FCF8EC] rounded-md text-xs text-[#705116] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmHighValue}
                    onChange={(e) => setConfirmHighValue(e.target.checked)}
                    className="accent-[#C84B24] mt-0.5 w-4 h-4 shrink-0"
                  />
                  <span>
                    This order exceeds {formatRupees(cart!.highValueThreshold)}. Confirm that you want
                    to place an order for {formatRupees(cart!.total)}.
                  </span>
                </label>
              )}

              {error && (
                <p className="text-sm text-[#A62B1F] bg-[#FDF2F2] border border-[#F5C2C0] rounded-md px-3 py-2">
                  {error}
                </p>
              )}
            </div>
          )}
        </div>

        {hasItems && cart && (
          <div className="border-t border-[#E4E6EB] px-6 py-5 space-y-4 bg-[#FAFAF9]">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between text-[#525866]">
                <dt>Subtotal</dt>
                <dd className="font-mono tabular-nums text-[#14161A]">
                  {formatRupees(cart.subtotal)}
                </dd>
              </div>
              <div className="flex justify-between text-[#525866]">
                <dt>Delivery fee</dt>
                <dd className="font-mono tabular-nums text-[#14161A]">
                  {cart.deliveryFee === 0 ? 'Free' : formatRupees(cart.deliveryFee)}
                </dd>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E4E6EB] font-semibold text-[#14161A]">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">{formatRupees(cart.total)}</dd>
              </div>
            </dl>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onClearCart}
                disabled={placingOrder}
                className="px-4 py-2.5 text-sm font-medium text-[#525866] hover:text-[#14161A] border border-[#E4E6EB] bg-white rounded-md transition-colors whitespace-nowrap"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={!canPlace}
                onClick={() => onPlaceOrder(address, confirmHighValue)}
                className="flex-1 py-2.5 px-4 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
              >
                {placingOrder ? 'Placing order...' : `Place order · ${formatRupees(cart.total)}`}
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
