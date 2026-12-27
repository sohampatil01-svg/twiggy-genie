# Twiggy Genie — Evaluation Report

- **Run started**: `2026-12-27T16:39:01.741Z`
- **Run finished**: `2026-12-27T16:45:00.048Z`
- **Target URL**: `http://127.0.0.1:3000`
- **Script**: `scripts/eval.ts`
- **Source dataset**: `public/assets/aistudio/intents_9135aee9.json` (40 intents total)
- **Inter-intent delay**: `800 ms`
- **Max retries**: `1`
- **Constraint verification**: Authoritative database state via `GET /api/cart` and `GET /api/orders` (never trusting model prose).

## Blocker / Quota Status

The 40-intent eval run against `gemini-helium` was stopped after **4 of 40** intents hit the runner's 6-minute execution timeout because every call returned `HTTP 429`:

```text
429 Rate limit exceeded for model gemini-helium (limit: 20 requests per day on Free Tier).
Please retry in 15h14m11s or upgrade your tier at https://aistudio.google.com/rate-limit.
```

No results, token counts, costs, or pass rates have been fabricated or extrapolated for the remaining 36 intents. Once the daily quota resets (or a billing-enabled Gemini API key is configured in **Settings → Secrets**), run the full 40-intent suite with:

```bash
BASE_URL=https://ais-pre-z5t2ehouuf5nuxw6bpfnf4-1048348890626.asia-east1.run.app \
  EVAL_DELAY_MS=1500 \
  EVAL_MAX_RETRIES=4 \
  npx tsx scripts/eval.ts
```

To compute USD cost from the exact recorded token counts, pass `INPUT_PRICE_PER_1M` and `OUTPUT_PRICE_PER_1M` when running the script.

## Full Eval Run Summary (2026-12-27, Partial — Quota Exhausted)

| Metric | Value |
| --- | --- |
| Total intents in dataset | 40 |
| Intents attempted before timeout | 4 |
| Completed (HTTP 200) | 0 / 4 |
| Passed | 0 / 4 (0.0%) |
| Passed (of completed) | N/A |
| Failed (constraints / task) | 0 |
| API / rate-limit errors | 4 (`QUOTA_EXCEEDED`, HTTP 429) |
| Total constraint violations | 0 (across 0 intent(s)) |
| Average tool calls / completed intent | N/A |
| Average latency / completed intent | N/A |
| p95 latency / completed intent | N/A |
| Total input tokens | 0 |
| Total output tokens | 0 |
| Total thought tokens | 0 |
| Total tokens | 0 |
| Average total tokens / completed intent | N/A |
| Estimated token cost | Not priced (set `INPUT_PRICE_PER_1M` and `OUTPUT_PRICE_PER_1M` env vars) |

## Per-Intent Results (Actual Run)

| ID | City | Diet | Request | Status | Tools | Cart Items / Total | Orders | Latency (ms) | Tokens | Issues / Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | veg | order something spicy under 300 that arrives in 30 min… | API_ERROR | 0 | 0 / ₹0 | 0 | 142749 | 0 | QUOTA_EXCEEDED (HTTP 429) after 1 retry (4659 ms wait) |
| 2 | Mumbai | jain | get me a light jain lunch | API_ERROR | 0 | 0 / ₹0 | 0 | 70481 | 0 | QUOTA_EXCEEDED (HTTP 429) after 1 retry (4509 ms wait) |
| 3 | Chennai | nonveg | I want prawn curry | API_ERROR | 0 | 0 / ₹0 | 0 | 70576 | 0 | QUOTA_EXCEEDED (HTTP 429) after 1 retry (4720 ms wait) |
| 4 | Delhi | veg | something nice | API_ERROR | 0 | 0 / ₹0 | 0 | 70634 | 0 | QUOTA_EXCEEDED (HTTP 429) after 1 retry (4769 ms wait) |

*Intents #5–#40 were not reached during this run because the upstream daily quota was already exhausted and each `429` response waited ~32 s before returning.*

## Earlier Live Probe Measurements (Same Session, Before Daily Quota Exhaustion)

These individual probes ran directly against `http://127.0.0.1:3000` with `gemini-helium` **prior** to hitting the 20 requests/day Free Tier limit:

| Probe | Outcome | Tool Calls | Latency (ms) | Input Tokens | Output Tokens | Thought Tokens | Total Tokens |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Pre-fix `POST /api/chat`: `"Order me something tasty"` | **Real failure**: returned `"Done."` because streamed `step.start` / `step.delta` payloads were ignored | `0` | 11546 | 1551 | 41 | 186 | 1778 |
| Post-fix `POST /api/chat`: `"Order me something tasty"` | Asked clarifying question: *"I’d love to! What cuisine or dish are you in the mood for tonight (e.g., biryani, pizza, Chinese, or North Indian)?"* | `0` | 25621 | 1554 | 33 | 98 | 1685 |
| Post-fix multi-turn probe: `"Check menu of R001 and add D0001 to my cart"` | Round 1 emitted `get_menu` (`R001`, 8,519 bytes) in `8841 ms`; Round 2 emitted `add_to_cart` (`D0001`) in `23336 ms` | `2` | 33287 | — | — | — | — |

## Deterministic Test Suites (Non-LLM, Verified Passing)

- **Unit tests (`npm test`)**: **26 / 26 passing** across 7 suites (`src/server/rules.test.ts`), covering IST overnight hours (`18:00-02:00`), diets (`veg`, `jain`, `eggetarian`, `nonveg`), allergens, combined cart eligibility, Haversine ETA at 20 km/h, order status transitions, confirmation ID binding/expiry/reuse, high-value gate (`> ₹2,000`), untrusted vendor framing, and explicit `"yes"`/`"no"` confirmation classification.
- **MCP E2E tests (`npx tsx --test src/server/mcp.e2e.test.ts`)**: **2 / 2 passing**, verifying HTTP `401` on unauthenticated `/mcp`, schema exposure for all 10 tools, and full `R001 -> D0001 -> update_cart_quantity/remove_from_cart -> preview_order -> place_order -> track_order -> cancel_order` lifecycle.
