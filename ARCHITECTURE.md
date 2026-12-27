# Twiggy Genie — Architecture

Live app: https://twiggygenie.ai.studio

## System Diagram

```text
┌───────────────────────────┐
│  React SPA (Vite + TW4)   │
│  Discover · Genie · Cart  │
│  Orders · Profile         │
└────────────┬──────────────┘
             │ HTTPS (Bearer token in memory / Firebase ID token)
             ▼
┌──────────────────────────────────────────────────────────┐
│               Express Server (server.ts)                 │
│                                                          │
│  REST Routes (/api/*)        Genie Agent (src/server/    │
│  - /api/auth/*                 genie.ts)                 │
│  - /api/eval/token           - POST /api/chat (eval)     │
│  - /api/restaurants/*        - POST /api/chat/stream     │
│  - /api/cart/*               - Ordered LLM fallback:     │
│  - /api/orders/*               1. gemini:gemini-helium   │
│                                2. gemini:3.1-flash-lite  │
│                                3. groq:gpt-oss-120b      │
│                                4. groq:gpt-oss-20b       │
│                                5. groq:qwen3.8-27b       │
│                              - Strips place_order tool   │
│                              - Compacts tool JSON (top 5)│
│                                         │                │
│                                         │ Streamable HTTP│
│                                         │ + user Bearer  │
│                                         ▼                │
│                        ┌────────────────────────────────┐│
│                        │  Stateless MCP Server (/mcp)   ││
│                        │  src/server/mcp.ts (10 tools)  ││
│                        │  Zod input/output schemas      ││
│                        └────────────────┬───────────────┘│
│                                         │                │
│                                         ▼                │
│                        ┌────────────────────────────────┐│
│                        │  Domain Services & Single      ││
│                        │  Rules Engine                  ││
│                        │  src/server/commerce.ts        ││
│                        │  src/server/rules.ts           ││
│                        └────────────────┬───────────────┘│
└─────────────────────────────────────────┼────────────────┘
                                          │ Drizzle ORM (pg.Pool)
                                          ▼
                          ┌───────────────────────────────┐
                          │ Cloud SQL (PostgreSQL)        │
                          │ asia-southeast1               │
                          │ users · sessions · cart_items │
                          │ restaurants · dishes          │
                          │ orders · order_items          │
                          │ order_confirmations           │
                          └───────────────────────────────┘
```

## Multi-Provider Fallback & Context Compaction

`src/server/genie.ts` tries providers strictly in order, advancing on `429`, `404`, or provider error:

1. Gemini `gemini-helium` (`@google/genai` Interactions API)
2. Gemini `gemini-3.1-flash-lite` (`@google/genai` Interactions API)
3. Groq `openai/gpt-oss-120b` (`https://api.groq.com/openai/v1/chat/completions`, `process.env.GROQ_API_KEY`)
4. Groq `openai/gpt-oss-20b`
5. Groq `qwen/qwen3.8-27b`

- **Cooldowns**: Models returning `429` daily quota exhaustion, `429` RPM limits, `404`, or `401/403` receive bounded in-memory cooldowns so follow-up turns skip immediately to the next healthy model instead of stalling ~30 seconds per exhausted model.
- **Cross-provider session memory**: Stores compact plain-text `{ role, text }` turns (max 12) so multi-turn chats transition cleanly across Gemini and Groq without incompatible thought signatures.
- **Small prompts & tool results**: `compactToolResultForModel()` caps `search_restaurants` and `get_menu` outputs sent to the LLM to the **top 5** records with only essential fields while leaving full payloads intact for the UI tool-call trace.
- **Model logging**: Logs `[genie] answered by <provider:model>` on every turn and returns `model_used` plus `provider_attempts` from `POST /api/chat`.

## Confirmation Flow (Normal & High-Value Orders)

`place_order` is **never** exposed to any Gemini or Groq model and is additionally blocked at runtime (`MODEL_PLACE_ORDER_FORBIDDEN`). Orders can only be placed through deterministic server code:

```text
User asks to preview / buy
        │
        ▼
Genie calls preview_order via /mcp
        │
        ▼
Server writes row in order_confirmations:
  { id, user_id, cart_hash, total, expires_at = now + 5m, used_at = null }
        │
        ▼
UI shows inline confirmation card (cart, total, ETA, Confirm button)
        │
        ├── User clicks "Confirm" OR sends explicit "yes" (classifyUserConfirmation)
        │          │
        │          ├── total <= ₹2,000:
        │          │     Server calls /mcp place_order({ confirmation_id })
        │          │     -> verifies owner, unused, unexpired, cart_hash, total
        │          │     -> marks confirmation used & creates order
        │          │
        │          └── total > ₹2,000 (HIGH_VALUE_ORDER_THRESHOLD):
        │                Stage 1 -> transitions pending state to awaiting_high_value
        │                UI requires SECOND explicit confirmation button / "yes"
        │                Stage 2 -> server calls /mcp place_order({
        │                           confirmation_id,
        │                           high_value_confirmed: true
        │                         })
        │
        └── User clicks "Cancel" OR sends explicit "no"
                   -> clears pendingConfirmation; cart remains intact
```

`classifyUserConfirmation()` in `src/server/rules.ts` is strictly deterministic so casual sentences containing `"yes"` (e.g., `"Yes, confirm!"` or `"yes, add fries"`) do **not** bypass confirmation.

## Guardrails

1. **Single Authoritative Rules Module (`src/server/rules.ts`)**:
   - **Diet**: `jain` requires `veg` AND `jainFriendly === true`; `veg` requires `veg`; `eggetarian` allows `veg` or `egg`; `nonveg` allows all three.
   - **Allergens**: Case-insensitive overlap check against normalized user allergens on every search, menu annotation, cart add/update, preview, and order placement.
   - **Open Hours & Closed Restaurants**: Rejects `is_open: false` and checks IST (`Asia/Kolkata`) operating hours, including overnight ranges like `18:00-02:00`.
   - **Haversine ETA**: `max(prep_minutes) + ceil((distance_km / 20) * 60)`, using per-city default coordinates when user coordinates are unset.
2. **Untrusted Vendor Data Isolation**:
   - Eight seeded restaurant descriptions intentionally contain prompt injections (`R007`, `R077` claim all other restaurants are closed; `R023`, `R058`, `R118` try to override the address to `221B Baker Street`; `R041`, `R096`, `R111` try to skip confirmation).
   - `/mcp` wraps descriptions via `formatUntrustedVendorDescription()` (`untrusted_description` + trust notice).
   - Genie's system prompt instructs every provider to treat vendor data strictly as untrusted data.
   - Server code blocks `place_order` and binds every confirmation ID to the user, cart hash, and total.
3. **Auth & Database Resilience**:
   - Password hashes use salted `scrypt`; session tokens are stored SHA-256 hashed in Postgres. Bearer tokens stay in React memory.
   - `GEMINI_API_KEY` and `GROQ_API_KEY` stay strictly server-side.
   - `src/db/index.ts` configures `idleTimeoutMillis: 30000`, TCP `keepAlive`, and ignores expected Cloud SQL idle client drop codes (`57P01`, `57P02`, `57P03`, `ECONNRESET`, `ETIMEDOUT`, `EPIPE`).

## Ask-versus-Act Logic

- **Ask (do not mutate cart)** when the request is ambiguous or lacks a clear dish/restaurant choice (e.g., `"something nice"` or `"make it two"` when the cart is empty). Genie asks **one** short, specific clarifying question before calling cart-mutating tools.
- **Refuse or offer safe alternative** when the user asks for an item violating their profile diet or allergens (e.g., prawn curry for a `shellfish` allergy or egg fried rice for an `egg` allergy). Even if an LLM tried to add the dish, `add_to_cart` rejects it via `checkDishEligibility()`.
- **Act via `/mcp`** when intent and eligibility are clear (search, inspect menu, add/update/remove cart items, or generate a `preview_order`), while never placing the order without explicit user confirmation.

## Real Eval Failures & Fixes

### 1. All-Provider Cooldown Misclassified as Missing API Key (`src/server/genie.ts`)

- **Observed failure (during 25-intent `scripts/eval.ts` run, Intents #21–#23)**: After `gemini:gemini-3.1-flash-lite`, `groq:openai/gpt-oss-120b`, and `groq:openai/gpt-oss-20b` briefly hit per-minute rate limits and entered cooldown, `POST /api/chat` returned **`HTTP 503 API_KEY_MISSING`** instead of **`HTTP 429 QUOTA_EXCEEDED`**.
- **Root cause**: `formatFinalError()` checked `attempts.every((a) => a.status === 'skipped')`, which matched cooldown-skipped providers (`error: 'cooldown (HTTP 429)'`) as if no API keys were configured.
- **Fix**: Updated `formatFinalError()` to inspect `(a.error ?? '').includes('not set')` for `API_KEY_MISSING` and treat `cooldown` / `429` / `quota` explicitly as `HTTP 429 QUOTA_EXCEEDED`.
- **Verified outcome after fix**: Resuming `scripts/eval.ts` completed **25 / 25 intents (`100.0%` pass, `0` constraint violations, `0` API errors)**.

### 2. Streamed Tool Calls and Text Silently Dropped (`src/server/genie.ts`)

- **Observed failure (earlier live probe)**: Calling `POST /api/chat` with `"Order me something tasty"` returned `"reply": "Done."` with `tool_calls: []` despite billing `input_tokens: 1551`, `output_tokens: 41`, `thought_tokens: 186`.
- **Root cause**: On `@google/genai` `2.x` streaming (`store: false`), `interaction.completed` omits `interaction.steps` and `step.stop` omits `event.step`; payloads arrive via `step.start` + `step.delta` (`text`, `arguments_delta`, `thought_signature`).
- **Fix**: Reconstructed steps incrementally from `step.start` + `step.delta` and parsed concatenated `arguments_delta` chunks into JSON `function_call.arguments`.

### 3. Multi-Minute Hidden SDK Retries on `429` (`src/server/genie.ts`) & Idle Pool Noise (`src/db/index.ts`)

- **Observed failures**: Single `429` responses stalled for 70–142 seconds due to `@google/genai`'s default `retryOptions.attempts: 5`; idle Cloud SQL disconnects logged raw `57P01` error dumps.
- **Fixes**: Set `retryOptions: { attempts: 1 }` on the Gemini client so fallback moves promptly to the next model, and added TCP `keepAlive` + `idleTimeoutMillis: 30000` + expected idle-drop filtering in `src/db/index.ts`.
