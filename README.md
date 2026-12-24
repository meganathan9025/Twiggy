\# Twiggy \& Genie — MCP Food Ordering Platform



\*\*Twiggy\*\* is a three-piece, end-to-end food delivery platform exposing restaurant search, filtered menus, cart management, and order lifecycle tracking over a remote, authenticated \*\*Streamable HTTP MCP server\*\* (`/mcp`). It is consumed identically by external AI assistants and \*\*Genie\*\*, Twiggy's own Next.js web agent.



\---



\## Architecture



| Service | Path | Port | Stack | Responsibility |

| :--- | :--- | :--- | :--- | :--- |

| \*\*Twiggy Commerce API\*\* | `apps/api` | `4000` | Express, TypeScript, Neon/Supabase Postgres | Auth, `POST /api/eval/token`, catalog/menu APIs, deterministic ETA, cart \& order guardrails, SSE live tracking, order status simulator (`PLACED` → `ACCEPTED` → `PREPARING` → `OUT\_FOR\_DELIVERY` → `DELIVERED`). |

| \*\*Twiggy MCP Server\*\* | `apps/mcp` | `4001` | Official MCP TypeScript SDK (Streamable HTTP) | Authenticated remote MCP endpoint (`/mcp`) exposing 8 tools with Bearer JWT auth, fail-closed allergen filtering, single-use `confirmation\_id` gating, and prompt-injection delimiting. |

| \*\*Genie Web Agent\*\* | `apps/genie` | `3000` | Next.js App Router (Turbopack), Vercel AI SDK (`@ai-sdk/mcp`, `@ai-sdk/react`, `@ai-sdk/google`), Gemini (`gemini-3.5-flash-lite`) | Streaming chat UI with collapsible tool-call trace pills, Live Cart sidebar, user profile switcher, Hinglish support, and Web Speech API voice input. |

| \*\*Automated Evals\*\* | `evals/run-evals.ts` | — | TypeScript (`tsx`) | Runs 25 intents end-to-end against the live API and MCP server using isolated eval tokens. |



\---



\## Features \& Guardrails



\- \*\*Dataset:\*\* 120 restaurants and 3,000 dishes across 6 Indian cities, plus 40 sample intents (`data/twiggy\_genie\_v1`).

\- \*\*Fail-Closed Allergen Filtering:\*\* Dishes with unknown/null allergen metadata (`allergens IS NULL`) are strictly blocked whenever any allergen filter is active.

\- \*\*Diet Enforcement in Code:\*\* Vegetarian/Jain/dietary rules are enforced in SQL and backend logic inside `get\_menu`, `add\_to\_cart`, and `preview\_order`.

\- \*\*Deterministic ETA:\*\* Calculated strictly in code as `prep\_time + distance\_travel` rather than hallucinated by the LLM.

\- \*\*Closed-Restaurant Blocking:\*\* Orders from restaurants where `is\_open` is false are rejected with `409 Conflict`.

\- \*\*Single-Use `confirmation\_id` Gate:\*\* `preview\_order` writes a 10-minute-expiring, single-use `confirmation\_id` locking exact item totals, GST (5%), delivery fee (₹35), diet checks, and allergen checks. `place\_order` cannot execute without it.

\- \*\*Prompt-Injection Defense:\*\* All merchant/restaurant/dish descriptions returned by MCP tools are wrapped in `<untrusted\_merchant\_data>...</untrusted\_merchant\_data>`.

\- \*\*Hinglish \& Voice I/O:\*\* Genie accepts natural English, Hinglish, and browser microphone input via the Web Speech API.



\---



\## MCP Tools (`/mcp`)



All tool calls require an `Authorization: Bearer <jwt\_token>` header:



1\. `search\_restaurants` — Search open/closed restaurants by city, cuisine, or query.

2\. `get\_menu` — Fetch restaurant menu filtered strictly by diet, fail-closed allergens, and max price.

3\. `add\_to\_cart` — Add a validated dish to the authenticated user's cart.

4\. `view\_cart` — Retrieve current cart items, ETA, GST, delivery fee, and total.

5\. `preview\_order` — Validate all constraints and issue a single-use, expiring `confirmation\_id`.

6\. `place\_order` — Consume a valid `confirmation\_id` and submit the order.

7\. `track\_order` — Check live order status (`PLACED` → `DELIVERED`).

8\. `cancel\_order` — Cancel an eligible active order.



\---



\## Getting a Test Bearer Token (Eval Contract)



Call `POST /api/eval/token` on the Commerce API to create a fresh, isolated user profile and receive a Bearer JWT usable directly against `/mcp`:



```bash

curl -X POST http://localhost:4000/api/eval/token \\

&#x20; -H "Content-Type: application/json" \\

&#x20; -d '{"diet":"veg","allergens":\["peanuts"],"city":"Bengaluru","budget":500}'

