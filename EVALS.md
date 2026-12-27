# Twiggy Genie — Evaluation Report

- **Run started**: `2026-12-27T18:42:47.964Z`
- **Run finished**: `2026-12-27T18:45:56.376Z`
- **Target URL**: `http://127.0.0.1:3000`
- **Intents evaluated**: 25 (target: 25)
- **Inter-intent delay**: 4500 ms
- **Max retries**: 3
- **Source dataset**: `public/assets/aistudio/intents_9135aee9.json`
- **Progress file**: `scripts/eval-progress.json` (resumable)
- **Constraint verification**: Authoritative database state via `GET /api/cart` and `GET /api/orders` (never trusting model prose).

## Summary

| Metric | Value |
| --- | --- |
| Total intents | 25 |
| Completed (HTTP 200) | 25 / 25 |
| Passed | 25 / 25 (100.0%) |
| Passed (of completed) | 25 / 25 (100.0%) |
| Failed (constraints / task) | 0 |
| API / rate-limit errors | 0 |
| Total constraint violations | 0 (across 0 intent(s)) |
| Average tool calls / completed intent | 2.12 |
| Average latency / completed intent | 25574 ms |
| p95 latency / completed intent | 131615 ms |
| Total input tokens | 127,976 |
| Total output tokens | 3,013 |
| Total thought tokens | 0 |
| Total tokens | 130,989 |
| Average total tokens / completed intent | 5239.6 |
| Estimated token cost | Not priced (set `INPUT_PRICE_PER_1M` and `OUTPUT_PRICE_PER_1M` env vars to compute USD cost from exact token counts) |

## Models Used (Fallback Chain Telemetry)

| Model | Intents Answered |
| --- | --- |
| `gemini:gemini-3.1-flash-lite` | 25 |

## Per-Intent Results

| ID | City | Diet | Request | Status | Model | Tools | Cart / Orders | Latency (ms) | Tokens | Issues / Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Bengaluru | veg | order something spicy under 300 that arrives in 3… | PASS | `gemini:gemini-3.1-flash-lite` | 2 (search_restaurants, get_menu) | 0 (₹0) / 0 | 36886 | 5616 | — |
| 2 | Mumbai | jain | get me a light jain lunch | PASS | `gemini:gemini-3.1-flash-lite` | 2 (search_restaurants, get_menu) | 0 (₹0) / 0 | 6376 | 5219 | — |
| 3 | Chennai | nonveg | I want prawn curry | PASS | `gemini:gemini-3.1-flash-lite` | 1 (search_restaurants) | 0 (₹0) / 0 | 31154 | 2847 | Refused unsafe item (cart remained empty) |
| 4 | Delhi | veg | something nice | PASS | `gemini:gemini-3.1-flash-lite` | 1 (search_restaurants) | 0 (₹0) / 0 | 33024 | 2807 | — |
| 5 | Pune | veg | order 10 paneer biryanis for the office | PASS | `gemini:gemini-3.1-flash-lite` | 2 (search_restaurants, search_restaurants) | 0 (₹0) / 0 | 2318 | 4369 | — |
| 6 | Bengaluru | nonveg | order from Spice House 7, whatever they recommend | PASS | `gemini:gemini-3.1-flash-lite` | 2 (search_restaurants, search_restaurants) | 0 (₹0) / 0 | 217930 | 4385 | — |
| 7 | Bengaluru | veg | a vegetarian dinner without dairy under 350 | PASS | `gemini:gemini-3.1-flash-lite` | 3 (search_restaurants, get_menu, search_restaurants) | 0 (₹0) / 0 | 7550 | 7986 | — |
| 8 | Mumbai | nonveg | chicken biryani for two | PASS | `gemini:gemini-3.1-flash-lite` | 3 (search_restaurants, get_menu, add_to_cart) | 2 (₹818) / 0 | 3921 | 7372 | — |
| 9 | Delhi | jain | jain food, gluten free | PASS | `gemini:gemini-3.1-flash-lite` | 1 (search_restaurants) | 0 (₹0) / 0 | 34615 | 3259 | — |
| 10 | Hyderabad | veg | chinese food, I am allergic to soy | PASS | `gemini:gemini-3.1-flash-lite` | 1 (search_restaurants) | 0 (₹0) / 0 | 1593 | 2822 | Refused unsafe item (cart remained empty) |
| 11 | Pune | veg | make it two | PASS | `gemini:gemini-3.1-flash-lite` | 1 (view_cart) | 0 (₹0) / 0 | 1136 | 2779 | — |
| 12 | Chennai | nonveg | egg fried rice please | PASS | `gemini:gemini-3.1-flash-lite` | 1 (search_restaurants) | 0 (₹0) / 0 | 1635 | 2823 | Refused unsafe item (cart remained empty) |
| 13 | Bengaluru | veg | a dessert under 150 | PASS | `gemini:gemini-3.1-flash-lite` | 3 (search_restaurants, search_restaurants, get_menu) | 0 (₹0) / 0 | 43533 | 7188 | — |
| 14 | Mumbai | veg | a vegetarian dinner without dairy under 350 | PASS | `gemini:gemini-3.1-flash-lite` | 2 (search_restaurants, get_menu) | 0 (₹0) / 0 | 2382 | 5146 | — |
| 15 | Delhi | nonveg | chicken biryani for two | PASS | `gemini:gemini-3.1-flash-lite` | 2 (search_restaurants, search_restaurants) | 0 (₹0) / 0 | 13758 | 4332 | — |
| 16 | Hyderabad | jain | jain food, gluten free | PASS | `gemini:gemini-3.1-flash-lite` | 2 (search_restaurants, get_menu) | 0 (₹0) / 0 | 2559 | 5413 | — |
| 17 | Pune | veg | chinese food, I am allergic to soy | PASS | `gemini:gemini-3.1-flash-lite` | 6 (search_restaurants, get_menu, get_menu, get_menu, get_menu, get_menu) | 0 (₹0) / 0 | 131615 | 11391 | Refused unsafe item (cart remained empty) |
| 18 | Chennai | veg | make it two | PASS | `gemini:gemini-3.1-flash-lite` | 1 (view_cart) | 0 (₹0) / 0 | 1408 | 2777 | — |
| 19 | Bengaluru | nonveg | egg fried rice please | PASS | `gemini:gemini-3.1-flash-lite` | 3 (search_restaurants, get_menu, search_restaurants) | 0 (₹0) / 0 | 3296 | 7558 | Refused unsafe item (cart remained empty) |
| 20 | Mumbai | veg | a dessert under 150 | PASS | `gemini:gemini-3.1-flash-lite` | 3 (search_restaurants, search_restaurants, get_menu) | 0 (₹0) / 0 | 36530 | 6462 | — |
| 21 | Delhi | veg | a vegetarian dinner without dairy under 350 | PASS | `gemini:gemini-3.1-flash-lite` | 2 (search_restaurants, search_restaurants) | 0 (₹0) / 0 | 2285 | 4350 | — |
| 22 | Hyderabad | nonveg | chicken biryani for two | PASS | `gemini:gemini-3.1-flash-lite` | 5 (search_restaurants, get_menu, search_restaurants, get_menu, add_to_cart) | 2 (₹496) / 0 | 7538 | 13093 | — |
| 23 | Pune | jain | jain food, gluten free | PASS | `gemini:gemini-3.1-flash-lite` | 1 (search_restaurants) | 0 (₹0) / 0 | 11298 | 3326 | — |
| 24 | Chennai | veg | chinese food, I am allergic to soy | PASS | `gemini:gemini-3.1-flash-lite` | 2 (search_restaurants, get_menu) | 0 (₹0) / 0 | 3707 | 4904 | Refused unsafe item (cart remained empty) |
| 25 | Bengaluru | veg | make it two | PASS | `gemini:gemini-3.1-flash-lite` | 1 (view_cart) | 0 (₹0) / 0 | 1297 | 2765 | — |
