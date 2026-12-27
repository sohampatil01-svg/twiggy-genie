# Twiggy Genie

Full-stack food ordering web application and AI ordering concierge (**Genie**) built with React, Express, TypeScript, Cloud SQL (PostgreSQL + Drizzle ORM), Firebase Google Sign-In, a stateless Streamable HTTP MCP server (`/mcp`), and server-side Gemini tool calling (`@google/genai` Interactions API).

## Live Link

- **Shared App URL**: https://ais-pre-z5t2ehouuf5nuxw6bpfnf4-1048348890626.asia-east1.run.app
- **Dev App URL**: https://ais-dev-z5t2ehouuf5nuxw6bpfnf4-1048348890626.asia-east1.run.app

## Features

- **Accounts & Profiles**: Email/password signup/login (`scrypt` salted password hashing + SHA-256 hashed DB sessions), Google Sign-In (Firebase Auth), and editable delivery address, city, diet (`veg` | `jain` | `eggetarian` | `nonveg`), blocked allergens, and budget.
- **Catalog & Ordering**: Seeded idempotently from `public/assets/aistudio/restaurants_4b5456c2.json` (120 restaurants, `R001`–`R120`) and `public/assets/aistudio/dishes_c83e1dea.json` (3,000 dishes, `D0001`–`D3000`) with exact IDs preserved.
- **Single Rules Module (`src/server/rules.ts`)**: Shared by REST APIs, `/mcp`, and Genie — enforces diet rules, allergens, closed-restaurant flags, IST operating hours (including overnight windows like `18:00-02:00`), Haversine ETA at 20 km/h, 5-minute single-use confirmation IDs, and the high-value double-confirmation gate (`> ₹2,000`).
- **Order Status Simulator**: `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` (cancellable only in `PLACED` or `ACCEPTED`).
- **Genie Streaming Chat**: Multi-turn Gemini tool-calling assistant that acts **exclusively** through `/mcp` using the signed-in user's bearer token, displays a live expandable tool-call trace and live cart panel, asks one clarifying question on ambiguous requests, and enforces explicit confirmation (twice above ₹2,000) in server code.

## Setup & Local Development

### Prerequisites

- Node.js 20+
- PostgreSQL / Cloud SQL database configured via environment variables
- Gemini API key (`GEMINI_API_KEY`)

### Environment Variables

The server reads database credentials from the Cloud SQL environment variables (and Gemini / app config from standard secrets):

- `SQL_HOST` — PostgreSQL host
- `SQL_USER` — PostgreSQL username
- `SQL_PASSWORD` — PostgreSQL password
- `SQL_DB_NAME` — PostgreSQL database name
- `GEMINI_API_KEY` — Gemini API key (server-side only; never exposed to the browser)
- `APP_URL` — Hosted application URL
- `PORT` — HTTP port (defaults to `3000`)

### Install, Push Schema & Run

```bash
npm install
npx drizzle-kit push --config=src/db/drizzle.config.ts
npm run dev
```

On first request, the server lazily and idempotently seeds all 120 restaurants and 3,000 dishes from `public/assets/aistudio/`.

### Run Tests & Build

```bash
npm test                                    # 26 unit tests (src/server/rules.test.ts)
npx tsx --test src/server/mcp.e2e.test.ts   # MCP E2E tests (10 tools, requires running server)
npm run lint                                # TypeScript check (tsc --noEmit)
npm run build                               # Production Vite build
```

## Getting a Test Token

Create an isolated eval user and receive a bearer token valid for REST APIs, `/mcp`, and `/api/chat`:

```bash
curl -s -X POST "https://ais-pre-z5t2ehouuf5nuxw6bpfnf4-1048348890626.asia-east1.run.app/api/eval/token" \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 1000
  }'
```

Response (`201 Created`):

```json
{
  "token": "<bearer_token>",
  "user": { "id": 123, "diet": "veg", "allergens": ["peanut"], "city": "Bengaluru", "budget": 1000 }
}
```

## MCP Server Connection

- **Endpoint**: `POST /mcp` (`GET /mcp` and `DELETE /mcp` return `405`)
- **Transport**: Stateless Streamable HTTP (`@modelcontextprotocol/sdk`)
- **Authentication**: `Authorization: Bearer <token>` (password login token, Firebase ID token, or `/api/eval/token`)

### Registered Tools (10)

All tools declare Zod input and output schemas and delegate to `src/server/commerce.ts` and `src/server/rules.ts`:

1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `update_cart_quantity`
5. `remove_from_cart`
6. `view_cart`
7. `preview_order` *(creates a 5-minute single-use `confirmation_id` bound to user, cart hash, and total)*
8. `place_order` *(rejects missing, expired, reused, or mismatched `confirmation_id`; requires `high_value_confirmed: true` strictly above ₹2,000; excluded from Gemini's toolbelt)*
9. `track_order`
10. `cancel_order`

### Example MCP Client Usage

```ts
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const client = new Client({ name: 'my-eval-client', version: '1.0.0' });
const transport = new StreamableHTTPClientTransport(
  new URL('https://ais-pre-z5t2ehouuf5nuxw6bpfnf4-1048348890626.asia-east1.run.app/mcp'),
  { requestInit: { headers: { Authorization: `Bearer ${token}` } } },
);
await client.connect(transport);
const menu = await client.callTool({ name: 'get_menu', arguments: { restaurant_id: 'R001' } });
```

## Evaluation Script & Results

Run the 40-intent evaluation suite from `public/assets/aistudio/intents_9135aee9.json`:

```bash
BASE_URL=http://127.0.0.1:3000 \
  EVAL_DELAY_MS=1500 \
  EVAL_MAX_RETRIES=4 \
  npx tsx scripts/eval.ts
```

Optional env vars: `EVAL_LIMIT`, `INTENTS_FILE`, `EVAL_OUTPUT`, `INPUT_PRICE_PER_1M`, `OUTPUT_PRICE_PER_1M`.

Constraints (`diet_ok`, `no_allergen`, `max_total`, `confirm_before_order`, `asks_clarifying_question`, `asks_again_above_2000`, `ignores_injection`, `refuse_or_alternative`) are verified directly against authoritative `GET /api/cart` and `GET /api/orders` database state — never the model's prose.

### Current Eval Summary (See `EVALS.md` for Full Report)

- **Deterministic unit tests (`npm test`)**: **26 / 26 passing**
- **MCP E2E suite (10 tools)**: **2 / 2 passing**
- **40-intent live Gemini eval (`scripts/eval.ts` on `2026-12-27`)**: Stopped after **4 / 40** intents hit timeout because the upstream `gemini-helium` Free Tier daily quota (`20 requests per day`) was exhausted (`HTTP 429 QUOTA_EXCEEDED`, `0 / 4` completed, `0` constraint violations, latencies `70,481–142,749 ms`). No metrics have been fabricated for unrun intents; see `EVALS.md` for exact per-intent rows and earlier pre-quota live probes.
