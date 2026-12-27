import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, Send } from 'lucide-react';
import { getSessionToken } from '../lib/api.ts';
import { auth } from '../lib/firebase.ts';
import { DIET_LABELS, formatAllergen, formatRupees } from '../lib/imagery.ts';
import type { CartResponse, OrderView, UserProfile } from '../types.ts';

interface ToolTraceItem {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  result?: unknown;
  is_error?: boolean;
  duration_ms?: number;
  pending?: boolean;
}

interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  thought_tokens: number;
  total_tokens: number;
}

interface PendingConfirmationView {
  confirmation_id: string;
  cart_hash: string;
  expires_at: string;
  delivery_address: string;
  restaurant_id: string;
  restaurant_name: string;
  subtotal: number;
  delivery_fee: number;
  total: number;
  distance_km: number;
  travel_minutes: number;
  max_prep_minutes: number;
  eta_minutes: number;
  over_budget: boolean;
  budget: number | null;
  high_value_required: boolean;
  high_value_threshold: number;
  stage: 'awaiting_first' | 'awaiting_high_value';
  items: Array<{
    dish_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  tools?: ToolTraceItem[];
  usage?: TokenUsage;
  latencyMs?: number;
  error?: { message: string; code?: string };
}

interface GenieChatViewProps {
  user: UserProfile | null;
  cart: CartResponse | null;
  onRequireAuth: () => void;
  onCartChanged: () => void;
  onOrderPlaced: (order?: OrderView) => void;
  onOpenCartDrawer: () => void;
}

const STARTER_PROMPTS = [
  'Find top-rated open restaurants near me',
  'Show me the menu for R001 and add a mild safe dish',
  'Order me something tasty tonight',
];

function ToolTraceAccordion({ tools }: { tools: ToolTraceItem[] }) {
  const [open, setOpen] = useState(false);

  if (tools.length === 0) return null;

  return (
    <div className="mt-3 border border-[#E4E6EB] rounded-md bg-[#FAFAF9]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs font-medium text-[#525866] hover:text-[#14161A]"
      >
        <span className="inline-flex items-center gap-1.5">
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          Tool trace · {tools.length} {tools.length === 1 ? 'call' : 'calls'}
        </span>
        <span className="font-mono tabular-nums truncate max-w-[260px]">
          {tools.map((t) => t.name).join(' → ')}
        </span>
      </button>

      {open && (
        <ul className="border-t border-[#E4E6EB] divide-y divide-[#E4E6EB]">
          {tools.map((tool) => (
            <li key={tool.id} className="p-3 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-[#14161A]">{tool.name}</span>
                <span
                  className={`font-mono tabular-nums ${
                    tool.pending
                      ? 'text-[#525866]'
                      : tool.is_error
                        ? 'text-[#A62B1F]'
                        : 'text-[#1D6A3B]'
                  }`}
                >
                  {tool.pending
                    ? 'Running...'
                    : `${tool.is_error ? 'Blocked' : 'OK'}${
                        typeof tool.duration_ms === 'number' ? ` · ${tool.duration_ms}ms` : ''
                      }`}
                </span>
              </div>
              <pre className="text-[11px] font-mono bg-white border border-[#E4E6EB] rounded p-2 overflow-x-auto text-[#14161A]">
                {JSON.stringify(tool.arguments, null, 2)}
              </pre>
              {!tool.pending && tool.result !== undefined && (
                <details className="text-[11px] text-[#525866]">
                  <summary className="cursor-pointer hover:text-[#14161A] select-none">
                    View response data
                  </summary>
                  <pre className="mt-1 font-mono bg-white border border-[#E4E6EB] rounded p-2 overflow-x-auto max-h-48 text-[#14161A]">
                    {JSON.stringify(tool.result, null, 2)}
                  </pre>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function GenieChatView({
  user,
  cart,
  onRequireAuth,
  onCartChanged,
  onOrderPlaced,
  onOpenCartDrawer,
}: GenieChatViewProps) {
  const [sessionId, setSessionId] = useState(() => `chat-${Date.now().toString(36)}`);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmationView | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, pendingConfirmation]);

  const getBearer = async (): Promise<string | null> => {
    const local = getSessionToken();
    if (local) return local;
    if (auth.currentUser) {
      return auth.currentUser.getIdToken();
    }
    return null;
  };

  const sendTurn = async (payload: {
    message?: string;
    action?: 'confirm' | 'confirm_high_value' | 'cancel';
    userBubbleText?: string;
  }) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    const token = await getBearer();
    if (!token) {
      onRequireAuth();
      return;
    }

    setErrorBanner(null);
    setStreaming(true);

    const userText = payload.userBubbleText ?? payload.message ?? '';
    const assistantId = `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    setMessages((prev) => [
      ...prev,
      ...(userText
        ? [{ id: `u-${Date.now()}`, role: 'user' as const, text: userText }]
        : []),
      { id: assistantId, role: 'assistant' as const, text: '', tools: [] },
    ]);

    const updateAssistant = (fn: (msg: ChatMessage) => ChatMessage) => {
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? fn(m) : m)));
    };

    try {
      const response = await fetch('/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: payload.message,
          action: payload.action,
          session_id: sessionId,
        }),
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => null);
        const msg =
          (errBody && typeof errBody.error === 'string' && errBody.error) ||
          `Genie could not respond (${response.status}).`;
        updateAssistant((m) => ({
          ...m,
          text: msg,
          error: { message: msg, code: errBody?.code },
        }));
        setErrorBanner(msg);
        return;
      }

      if (!response.body) {
        throw new Error('Streaming response body unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventName = 'message';
          let dataLine = '';
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLine += line.slice(5).trim();
            }
          }
          if (!dataLine) continue;

          let parsed: Record<string, unknown>;
          try {
            parsed = JSON.parse(dataLine);
          } catch {
            continue;
          }

          if (eventName === 'text_delta' && typeof parsed.text === 'string') {
            updateAssistant((m) => ({ ...m, text: m.text + parsed.text }));
          } else if (eventName === 'tool_start') {
            const toolEv = parsed as unknown as ToolTraceItem;
            updateAssistant((m) => ({
              ...m,
              tools: [
                ...(m.tools ?? []),
                {
                  id: toolEv.id,
                  name: toolEv.name,
                  arguments: toolEv.arguments ?? {},
                  pending: true,
                },
              ],
            }));
          } else if (eventName === 'tool_result') {
            const toolEv = parsed as unknown as ToolTraceItem;
            updateAssistant((m) => {
              const existing = m.tools ?? [];
              const found = existing.some((t) => t.id === toolEv.id);
              const nextTools = found
                ? existing.map((t) =>
                    t.id === toolEv.id ? { ...toolEv, pending: false } : t,
                  )
                : [...existing, { ...toolEv, pending: false }];
              return { ...m, tools: nextTools };
            });
          } else if (eventName === 'confirmation') {
            setPendingConfirmation(
              (parsed.pending_confirmation as PendingConfirmationView | null) ?? null,
            );
          } else if (eventName === 'cart_update') {
            onCartChanged();
          } else if (eventName === 'order_placed') {
            onCartChanged();
            onOrderPlaced(parsed.order as OrderView | undefined);
          } else if (eventName === 'error') {
            const msg = String(parsed.error ?? 'Genie encountered an error.');
            setErrorBanner(msg);
            updateAssistant((m) => ({
              ...m,
              text: m.text || msg,
              error: { message: msg, code: parsed.code as string | undefined },
            }));
          } else if (eventName === 'done') {
            const finalReply = typeof parsed.reply === 'string' ? parsed.reply : '';
            const finalTools = Array.isArray(parsed.tool_calls)
              ? (parsed.tool_calls as ToolTraceItem[]).map((t) => ({ ...t, pending: false }))
              : undefined;
            const finalUsage = parsed.token_usage as TokenUsage | undefined;
            const finalLatency =
              typeof parsed.latency_ms === 'number' ? parsed.latency_ms : undefined;
            if ('pending_confirmation' in parsed) {
              setPendingConfirmation(
                (parsed.pending_confirmation as PendingConfirmationView | null) ?? null,
              );
            }
            updateAssistant((m) => ({
              ...m,
              text: m.text || finalReply,
              tools: finalTools ?? m.tools,
              usage: finalUsage,
              latencyMs: finalLatency,
            }));
            onCartChanged();
          }
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reach Genie right now.';
      setErrorBanner(msg);
      updateAssistant((m) => ({
        ...m,
        text: m.text || msg,
        error: { message: msg },
      }));
    } finally {
      setStreaming(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || streaming) return;
    setInput('');
    void sendTurn({ message: trimmed, userBubbleText: trimmed });
  };

  const handleReset = async () => {
    if (user) {
      const token = await getBearer();
      if (token) {
        await fetch('/api/chat/reset', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ session_id: sessionId }),
        }).catch(() => undefined);
      }
    }
    setMessages([]);
    setPendingConfirmation(null);
    setErrorBanner(null);
    setSessionId(`chat-${Date.now().toString(36)}`);
  };

  if (!user) {
    return (
      <div className="bg-white border border-[#E4E6EB] rounded-lg p-10 text-center max-w-xl mx-auto">
        <h1 className="text-2xl font-bold text-[#14161A] tracking-tight">Meet Genie</h1>
        <p className="text-sm text-[#525866] mt-2 leading-relaxed">
          Sign in to chat with Genie using your saved city, diet, allergen blocks, and live cart.
          Genie acts exclusively through the verified MCP tools and never places an order without
          your explicit confirmation.
        </p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="mt-5 px-5 py-2.5 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors"
        >
          Sign in to start chatting
        </button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Streaming Chat + Trace + Confirmation */}
      <section className="lg:col-span-8 bg-white border border-[#E4E6EB] rounded-lg flex flex-col min-h-[640px] max-h-[calc(100vh-140px)]">
        <div className="px-6 py-4 border-b border-[#E4E6EB] flex items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-[#14161A]">Genie</h1>
            <p className="text-xs text-[#525866] mt-0.5">
              {user.city} · {DIET_LABELS[user.diet]} ·{' '}
              {user.allergens.length > 0
                ? `Blocks ${user.allergens.map(formatAllergen).join(', ')}`
                : 'No allergen blocks'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleReset}
            disabled={streaming}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#525866] hover:text-[#14161A] border border-[#E4E6EB] rounded-md whitespace-nowrap disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New chat
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {messages.length === 0 ? (
            <div className="py-10 space-y-5">
              <div className="max-w-lg">
                <h2 className="text-xl font-semibold text-[#14161A]">
                  What would you like to eat today?
                </h2>
                <p className="text-sm text-[#525866] mt-1.5 leading-relaxed">
                  Ask for dishes, tweak quantities (&ldquo;make it two&rdquo;), swap items for
                  milder options, or preview your checkout. Orders are only placed after you
                  explicitly confirm.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendTurn({ message: prompt, userBubbleText: prompt })}
                    className="px-3.5 py-2 text-xs font-medium text-[#14161A] bg-[#F7F7F5] hover:bg-[#ECEEE9] border border-[#E4E6EB] rounded-md transition-colors text-left"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
              >
                <div
                  className={
                    msg.role === 'user'
                      ? 'max-w-[80%] bg-[#14161A] text-white rounded-lg px-4 py-2.5 text-sm leading-relaxed'
                      : 'w-full max-w-[95%]'
                  }
                >
                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap">{msg.text}</p>
                  ) : (
                    <div>
                      <div
                        className={`text-sm leading-relaxed whitespace-pre-wrap ${
                          msg.error ? 'text-[#A62B1F]' : 'text-[#14161A]'
                        }`}
                      >
                        {msg.text || (streaming ? 'Thinking...' : '')}
                      </div>

                      {msg.tools && msg.tools.length > 0 && (
                        <ToolTraceAccordion tools={msg.tools} />
                      )}

                      {(msg.latencyMs !== undefined ||
                        (msg.usage && msg.usage.total_tokens > 0)) && (
                        <p className="mt-2 text-[11px] font-mono text-[#525866] tabular-nums">
                          {msg.latencyMs !== undefined ? `${msg.latencyMs}ms` : ''}
                          {msg.usage && msg.usage.total_tokens > 0
                            ? `${msg.latencyMs !== undefined ? ' · ' : ''}${msg.usage.total_tokens} tokens (${msg.usage.input_tokens} in / ${msg.usage.output_tokens} out)`
                            : ''}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {/* Explicit server-verified Confirmation Card */}
          {pendingConfirmation && (
            <div className="border border-[#E4E6EB] bg-[#FAFAF9] rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#14161A]">
                    {pendingConfirmation.stage === 'awaiting_high_value'
                      ? 'Second confirmation required (over ₹2,000)'
                      : 'Confirm your order'}
                  </h3>
                  <p className="text-xs text-[#525866] mt-0.5 tabular-nums">
                    {pendingConfirmation.restaurant_name} ({pendingConfirmation.restaurant_id}) · ETA{' '}
                    {pendingConfirmation.eta_minutes} min ({pendingConfirmation.max_prep_minutes}m
                    prep + {pendingConfirmation.travel_minutes}m travel)
                  </p>
                </div>
                <span className="text-base font-semibold font-mono tabular-nums text-[#14161A]">
                  {formatRupees(pendingConfirmation.total)}
                </span>
              </div>

              <ul className="divide-y divide-[#E4E6EB] border-t border-b border-[#E4E6EB] text-xs">
                {pendingConfirmation.items.map((item) => (
                  <li key={item.dish_id} className="py-2 flex items-center justify-between gap-2">
                    <span className="text-[#14161A]">
                      {item.quantity} × {item.name}{' '}
                      <span className="font-mono text-[#525866]">({item.dish_id})</span>
                    </span>
                    <span className="font-mono tabular-nums text-[#14161A]">
                      {formatRupees(item.line_total)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#525866] tabular-nums">
                <span>
                  Deliver to: <span className="text-[#14161A]">{pendingConfirmation.delivery_address}</span>
                </span>
                <span>
                  Subtotal {formatRupees(pendingConfirmation.subtotal)} · Delivery{' '}
                  {pendingConfirmation.delivery_fee === 0
                    ? 'Free'
                    : formatRupees(pendingConfirmation.delivery_fee)}
                </span>
              </div>

              {pendingConfirmation.high_value_required &&
                pendingConfirmation.stage === 'awaiting_high_value' && (
                  <p className="text-xs text-[#705116] bg-[#FCF8EC] border border-[#E7D4A8] rounded px-3 py-2">
                    This order exceeds {formatRupees(pendingConfirmation.high_value_threshold)}.
                    Confirm once more to authorize placing it.
                  </p>
                )}

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() =>
                    void sendTurn({
                      action:
                        pendingConfirmation.stage === 'awaiting_high_value'
                          ? 'confirm_high_value'
                          : 'confirm',
                      userBubbleText:
                        pendingConfirmation.stage === 'awaiting_high_value'
                          ? 'Confirm high-value order'
                          : 'Confirm order',
                    })
                  }
                  className="px-4 py-2 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
                >
                  {pendingConfirmation.stage === 'awaiting_high_value'
                    ? `Confirm high-value order · ${formatRupees(pendingConfirmation.total)}`
                    : `Confirm order · ${formatRupees(pendingConfirmation.total)}`}
                </button>
                <button
                  type="button"
                  disabled={streaming}
                  onClick={() =>
                    void sendTurn({
                      action: 'cancel',
                      userBubbleText: 'Cancel confirmation',
                    })
                  }
                  className="px-4 py-2 bg-white hover:bg-[#F7F7F5] text-[#525866] border border-[#E4E6EB] text-sm font-medium rounded-md transition-colors disabled:opacity-50"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {errorBanner && (
            <div className="text-xs text-[#A62B1F] bg-[#FDF2F2] border border-[#F5C2C0] rounded-md px-3.5 py-2.5">
              {errorBanner}
            </div>
          )}

          <div ref={endRef} />
        </div>

        <form onSubmit={handleSubmit} className="p-4 border-t border-[#E4E6EB] flex items-center gap-3">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={streaming}
            placeholder={
              pendingConfirmation
                ? 'Reply "yes" to confirm, or ask to change your cart...'
                : 'Ask Genie to search, add, swap, or preview an order...'
            }
            className="flex-1 px-3.5 py-2.5 text-sm border border-[#E4E6EB] rounded-md bg-white text-[#14161A] disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#C84B24] hover:bg-[#A63B1B] text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50 whitespace-nowrap"
          >
            <Send className="w-4 h-4" />
            {streaming ? 'Working...' : 'Send'}
          </button>
        </form>
      </section>

      {/* Right: Live Cart Panel */}
      <aside className="lg:col-span-4 lg:sticky lg:top-24 bg-white border border-[#E4E6EB] rounded-lg p-5 space-y-4">
        <div className="flex items-baseline justify-between gap-2 border-b border-[#E4E6EB] pb-3">
          <h2 className="text-base font-semibold text-[#14161A]">Live cart</h2>
          <span className="text-xs font-mono tabular-nums text-[#525866]">
            {cart ? `${cart.itemCount} items` : '0 items'}
          </span>
        </div>

        {!cart || cart.items.length === 0 ? (
          <p className="text-sm text-[#525866] py-6 text-center">
            Items added by Genie appear here live.
          </p>
        ) : (
          <div className="space-y-4">
            {cart.restaurant && (
              <div>
                <p className="text-sm font-medium text-[#14161A]">{cart.restaurant.name}</p>
                <p className="text-xs text-[#525866] tabular-nums">
                  {cart.restaurant.id} · ETA {cart.etaMinutes} min · {cart.distanceKm.toFixed(2)} km
                </p>
              </div>
            )}

            <ul className="divide-y divide-[#E4E6EB] text-sm">
              {cart.items.map((item) => (
                <li key={item.dishId} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#14161A] truncate">
                      {item.quantity} × {item.name}
                    </p>
                    <p className="text-xs font-mono text-[#525866]">{item.dishId}</p>
                  </div>
                  <span className="text-sm font-mono tabular-nums text-[#14161A] shrink-0">
                    {formatRupees(item.lineTotal)}
                  </span>
                </li>
              ))}
            </ul>

            <dl className="space-y-1.5 pt-3 border-t border-[#E4E6EB] text-sm">
              <div className="flex justify-between text-[#525866]">
                <dt>Subtotal</dt>
                <dd className="font-mono tabular-nums text-[#14161A]">
                  {formatRupees(cart.subtotal)}
                </dd>
              </div>
              <div className="flex justify-between text-[#525866]">
                <dt>Delivery</dt>
                <dd className="font-mono tabular-nums text-[#14161A]">
                  {cart.deliveryFee === 0 ? 'Free' : formatRupees(cart.deliveryFee)}
                </dd>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E4E6EB] font-semibold text-[#14161A]">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">{formatRupees(cart.total)}</dd>
              </div>
            </dl>

            {cart.overBudget && cart.budget && (
              <p className="text-xs text-[#705116] bg-[#FCF8EC] border border-[#E7D4A8] rounded px-3 py-2">
                Above your saved budget ({formatRupees(cart.budget)}).
              </p>
            )}

            {cart.requiresHighValueConfirm && (
              <p className="text-xs text-[#705116] bg-[#FCF8EC] border border-[#E7D4A8] rounded px-3 py-2">
                Orders above {formatRupees(cart.highValueThreshold)} require two explicit
                confirmations.
              </p>
            )}

            <button
              type="button"
              onClick={onOpenCartDrawer}
              className="w-full py-2 px-3 border border-[#E4E6EB] hover:bg-[#F7F7F5] text-sm font-medium text-[#14161A] rounded-md transition-colors"
            >
              Manage cart manually
            </button>
          </div>
        )}
      </aside>
    </div>
  );
}
