import { useState } from 'react';
import { ORDER_STATUS_LABELS, formatRupees } from '../lib/imagery.ts';
import type { OrderStatus, OrderView } from '../types.ts';

const STATUS_STEPS: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

interface OrdersViewProps {
  orders: OrderView[];
  loading: boolean;
  advancingOrderId: string | null;
  onAdvanceOrder: (orderId: string) => void;
  onBrowseRestaurants: () => void;
}

export function OrdersView({
  orders,
  loading,
  advancingOrderId,
  onAdvanceOrder,
  onBrowseRestaurants,
}: OrdersViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>(orders[0]?.id ?? null);

  if (loading && orders.length === 0) {
    return (
      <div className="py-12 text-center text-sm text-[#525866]">Loading your orders...</div>
    );
  }

  if (orders.length === 0) {
    return (
      <div className="bg-white border border-[#E4E6EB] rounded-lg p-10 text-center max-w-xl mx-auto">
        <h2 className="text-xl font-semibold text-[#14161A]">No orders placed yet</h2>
        <p className="text-sm text-[#525866] mt-2">
          Once you place an order, you can track its live ETA and step it through every delivery
          stage from Placed to Delivered.
        </p>
        <button
          type="button"
          onClick={onBrowseRestaurants}
          className="mt-5 px-5 py-2.5 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors"
        >
          Browse restaurants
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-[#E4E6EB] pb-4">
        <div>
          <h1 className="text-2xl font-bold text-[#14161A] tracking-tight">Orders</h1>
          <p className="text-sm text-[#525866] mt-1">
            Simulate order progression along Placed, Accepted, Preparing, Out for delivery, and
            Delivered.
          </p>
        </div>
        <span className="text-sm text-[#525866] tabular-nums">
          {orders.length} {orders.length === 1 ? 'order' : 'orders'}
        </span>
      </div>

      <div className="space-y-5">
        {orders.map((order) => {
          const currentIdx = STATUS_STEPS.indexOf(order.status);
          const nextStatus = currentIdx >= 0 && currentIdx < STATUS_STEPS.length - 1
            ? STATUS_STEPS[currentIdx + 1]
            : null;
          const isAdvancing = advancingOrderId === order.id;
          const isExpanded = expandedId === order.id || orders.length === 1;

          return (
            <article
              key={order.id}
              className="bg-white border border-[#E4E6EB] rounded-lg p-6 space-y-5"
            >
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-mono text-[#525866] tabular-nums">
                    {order.id} · {order.restaurantId} ·{' '}
                    {new Date(order.createdAt).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </p>
                  <h2 className="text-lg font-semibold text-[#14161A] mt-1">
                    {order.restaurantName}
                  </h2>
                  <p className="text-sm text-[#525866] mt-0.5 tabular-nums">
                    Status: <span className="font-medium text-[#14161A]">{ORDER_STATUS_LABELS[order.status]}</span>
                    {' · '}ETA {order.etaMinutes} min ({order.maxPrepMinutes}m prep + {order.travelMinutes}m travel,{' '}
                    {order.distanceKm.toFixed(2)} km)
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-lg font-semibold font-mono tabular-nums text-[#14161A]">
                    {formatRupees(order.total)}
                  </span>
                  {nextStatus ? (
                    <button
                      type="button"
                      disabled={isAdvancing}
                      onClick={() => onAdvanceOrder(order.id)}
                      className="px-4 py-2 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-60"
                    >
                      {isAdvancing ? 'Updating...' : `Advance to ${ORDER_STATUS_LABELS[nextStatus]}`}
                    </button>
                  ) : (
                    <span className="text-sm font-medium text-[#1D6A3B] whitespace-nowrap">
                      Completed
                    </span>
                  )}
                </div>
              </div>

              {/* 5-step progress bar */}
              <ol className="grid grid-cols-5 gap-2 pt-2">
                {STATUS_STEPS.map((step, idx) => {
                  const done = idx <= currentIdx;
                  const active = idx === currentIdx;
                  return (
                    <li key={step} className="space-y-2">
                      <div
                        className={`h-1.5 rounded-full transition-colors ${
                          done ? 'bg-[#C84B24]' : 'bg-[#E4E6EB]'
                        }`}
                      />
                      <p
                        className={`text-xs leading-tight ${
                          active
                            ? 'font-semibold text-[#14161A]'
                            : done
                              ? 'text-[#14161A]'
                              : 'text-[#525866]'
                        }`}
                      >
                        {ORDER_STATUS_LABELS[step]}
                      </p>
                    </li>
                  );
                })}
              </ol>

              <div className="pt-4 border-t border-[#E4E6EB] flex items-center justify-between text-sm">
                <p className="text-[#525866] truncate pr-4">
                  Deliver to: <span className="text-[#14161A]">{order.deliveryAddress}</span>
                </p>
                {orders.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : order.id)}
                    className="text-xs font-medium text-[#14161A] hover:underline whitespace-nowrap shrink-0"
                  >
                    {isExpanded ? 'Hide receipt' : 'View receipt'}
                  </button>
                )}
              </div>

              {isExpanded && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-[#E4E6EB] text-sm">
                  <div>
                    <h3 className="text-xs font-semibold text-[#525866] mb-2">Items ordered</h3>
                    <ul className="space-y-1.5">
                      {order.items.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 text-[#14161A]"
                        >
                          <span className="truncate">
                            {item.quantity} × {item.name}{' '}
                            <span className="text-xs font-mono text-[#525866]">({item.dishId})</span>
                          </span>
                          <span className="font-mono tabular-nums shrink-0">
                            {formatRupees(item.unitPrice * item.quantity)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 pt-2 border-t border-[#E4E6EB] flex justify-between text-xs text-[#525866] tabular-nums">
                      <span>Subtotal {formatRupees(order.subtotal)}</span>
                      <span>
                        Delivery {order.deliveryFee === 0 ? 'Free' : formatRupees(order.deliveryFee)}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-[#525866] mb-2">Status log</h3>
                    <ul className="space-y-1.5 text-xs">
                      {order.statusHistory.map((ev, idx) => (
                        <li key={idx} className="flex items-center justify-between gap-3">
                          <span className="font-medium text-[#14161A]">
                            {ORDER_STATUS_LABELS[ev.status as OrderStatus] ?? ev.status}
                          </span>
                          <span className="font-mono tabular-nums text-[#525866]">
                            {new Date(ev.at).toLocaleTimeString('en-IN', {
                              hour: '2-digit',
                              minute: '2-digit',
                              second: '2-digit',
                            })}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
