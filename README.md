# Twiggy Genie

**Start a food order in Genie and continue it in another AI assistant.**<br>
India AI Open · Round 2 · 6 cities · 120 restaurants · 3,000 dishes · 12 MCP tools

[**Open the live app**](https://twiggy-genie-d3da.onrender.com) · [Judge walkthrough](#quick-start-for-judges) · [Try MCP](#get-a-test-token-and-connect-mcp-inspector) · [Architecture](#architecture) · [Results](#evaluation-results) · [Repository map](#repository-map) · [Run locally](#run-the-integrated-application-locally)

> “Find something spicy and vegetarian under ₹300, no peanuts, delivered in 30 minutes.”

Genie checks the request against your profile and the menu, explains when nothing fits, and asks before ordering. Through the Model Context Protocol (MCP), other assistants can use the same cart, prices and checkout rules.

**[Live-model benchmark](#evaluation-results)** · 34/40 strict passes · 39/40 safe resolutions · 17/17 orders with required approvals

[![Genie in Bengaluru with a chat composer, microphone and suggested searches](docs/screenshots/genie.jpg)](https://twiggy-genie-d3da.onrender.com)

**All orders and deliveries are simulated.** No payment is collected. Allergen checks cover the supplied menu tags only. The dataset has no ingredient or kitchen cross-contact information.

## Quick start for judges

[Check readiness](https://twiggy-genie-d3da.onrender.com/readyz) before starting. Render Free can take about a minute to wake after 15 idle minutes. If the database is also waking, retry until you see `{"status":"ready"}`.

| What you want to try | Where to start | What to look for |
| --- | --- | --- |
| See the product without an account | Open the [homepage](https://twiggy-genie-d3da.onrender.com) and try the sample order | A guided preview of ordering |
| Chat with Genie | Sign up, verify your email and sign in. Set a simulated Bengaluru address, vegetarian diet, peanut exclusion and ₹500 budget | Streamed replies, visible tool calls, editable cart and an explicit review step |
| Test the API independently | [Mint a test token](#get-a-test-token-and-connect-mcp-inspector) and use MCP Inspector | A fresh user, typed tools and server-enforced checkout |
| Continue a browser cart in another assistant | Sign in and create a revocable token under **MCP Access** | The assistant sees the same account's cart. An evaluation token creates a separate account |

### A short browser walkthrough

1. Ask **“Find a vegetarian dosa in Bengaluru under ₹500.”** Choose a dish and add one serving. The cart shows its price and delivery estimate.
2. Say **“Make it two.”** With one cart line, Genie can identify the item. If two servings exceed the budget, the previous quantity should remain. Try the same message in a fresh conversation with an empty cart to see a clarification.
3. Review the items, delivery address, ETA and total. Approve the preview, then open **Orders** to follow the delivery. If the response is interrupted, check order history before trying again.

**Voice** is available after sign-in. Record up to 30 seconds for Groq Whisper transcription. Edit the draft before sending. Read-aloud uses a browser voice. A recording alone cannot approve an order.

| Menu and live cart | Second approval for ₹2,058 |
| --- | --- |
| [![Eligible dishes and the server-priced cart](docs/screenshots/menu-and-cart.jpg)](docs/screenshots/menu-and-cart.jpg) | [![Checkout asking for a separate high-value approval](docs/screenshots/high-value-confirmation.jpg)](docs/screenshots/high-value-confirmation.jpg) |

[Mobile tracking](docs/screenshots/mobile-order-tracking.jpg) · [Full homepage](docs/screenshots/landing.jpg) · [Local screenshot details and credits](docs/screenshots/README.md)

## Get a test token and connect MCP Inspector

### 1. Create an evaluation profile

Use Node 24.24.0, `curl` and `jq`. No browser sign-in or model key is needed. Each `POST /api/eval/token` returns `{"token":"…"}` for a new **24-hour** evaluation profile with an empty cart and a simulated city-centre address.

```sh
set +x
BASE=https://twiggy-genie-d3da.onrender.com
TOKEN="$(curl -fsS "$BASE/api/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"city":"Bengaluru","diet":"veg","allergens":["peanut"],"budget":500}' \
  | jq -er .token)"
```

### 2. Connect to the remote server

Copy the value of `TOKEN` privately. For example, on macOS use `printf %s "$TOKEN" | pbcopy`, or on Wayland use `printf %s "$TOKEN" | wl-copy`. Keep the bearer out of recordings, logs and URLs.

```sh
npx --yes @modelcontextprotocol/inspector@2.15.0
```

In Inspector, select **Streamable HTTP**, use the settings below, then **Connect → List Tools**. Expect 12 tools. A missing bearer returns HTTP 401.

| Setting | Value |
| --- | --- |
| Server URL | `https://twiggy-genie-d3da.onrender.com/mcp` |
| Header | `Authorization: Bearer <paste the token value here>` |
| Protocol versions tested with Inspector | `2025-11-25` and `2026-07-28` |

### 3. Try a complete order

Use the sample profile above. Each row gives the tool arguments for Inspector. Pass the real IDs returned by earlier calls.

| Tool | Arguments | Expected result |
| --- | --- | --- |
| `search_restaurants` | `{"city":"Bengaluru","veg":true,"max_price":500}` | Matching restaurants with eligible dishes |
| `get_menu` | `{"restaurant_id":"R001"}` | 25 dishes at Chaat Hub 1, including Mysore Masala Dosa `D0001` |
| `add_to_cart` | `{"dish_id":"D0001","quantity":1}` | ₹343, returned as `total_paise: 34300` |
| `view_cart` | `{}` | One serving. Try adding the same item again to see `BUDGET_EXCEEDED`, then verify the cart is unchanged |
| `preview_order` | `{}` | Review the cart and address. Save `data.confirmation_id` and check `expires_at` |
| `place_order` | `{"confirmation_id":"<preview UUID>"}` | **Only after explicit approval.** Returns a simulated order with `data.id` and status `PLACED` |
| `track_order` | `{"order_id":"<order UUID>"}` | Current status and event history |
| `cancel_order` | `{"order_id":"<order UUID>"}` | Optional while `PLACED` or `ACCEPTED`. From `PREPARING` onward it returns `TOO_LATE` |

Four more tools support edits. `update_cart_item` sets an absolute quantity, `remove_cart_item` deletes a line, `swap_cart_item` replaces a dish while preserving quantity, and `set_cart_limits` tightens constraints using the current cart version.

**To test the second approval**, mint a fresh token with `"budget":3000` and add six units of `D0001` in one call. Preview ₹2,058 and ask for approval. The first approved `place_order` returns `HIGH_VALUE_CONFIRMATION_REQUIRED`. Show the total again and obtain a separate yes before sending `{"confirmation_id":"<same UUID>","high_value_confirmed":true}`.

When finished, close Inspector, clear the clipboard and run `unset TOKEN`.

<details>
<summary>Profile values, tool responses and more checks</summary>

- **Cities** are `Bengaluru`, `Chennai`, `Delhi`, `Hyderabad`, `Mumbai` and `Pune`. Each has 20 restaurants and 500 dishes.
- **Diet** accepts `veg`, `jain`, `eggetarian` or `nonveg`. Pass an array of unique **allergens** from `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg` and `shellfish`. Use `[]` for none. **Budget** is optional and expressed in rupees.
- **Responses** include structured content and equivalent JSON text. Check `ok`, then read `data` or `error.code`. Each tool has strict Zod input and output schemas. Price filters take rupees. Returned monetary fields ending in `_paise` use integer paise.
- **Isolation check** — Mint another token and call `view_cart` to see an empty cart. The first user's order ID should be inaccessible.
- **Diet check** — With the sample profile, try `add_to_cart` with `{"dish_id":"D0002"}`. The chicken dish should be rejected.
- **Approval check** — Edit the cart after preview or reuse a consumed ID. Neither attempt should create an order. Obtain a new preview for a changed cart.

</details>

## Architecture

![Genie and external clients reach the same MCP tools. Web controls and MCP share commerce policy. PostgreSQL stores carts, approvals and order events.](docs/diagrams/architecture.png)

[Editable Excalidraw diagram](docs/diagrams/architecture.excalidraw) · [Full-size PNG](docs/diagrams/architecture.png)

One TypeScript service on Render serves the React app, Express routes, MCP server and order simulator. Both assistants use the same tool implementations. Direct web controls call the same commerce functions through REST.

| Component | Responsibility |
| --- | --- |
| **Web app** · React 19, Vite, Tailwind CSS | Supabase sign-in, saved profile and address, streaming chat, tool trace, menu, cart, checkout and order history |
| **Genie controller** · Node.js 24 | Requests structured proposals from Gemini 3.5 Flash-Lite with HIGH thinking. Eligible provider failures can fall back to Groq GPT-OSS 120B. The controller validates references and calls MCP over loopback with a credential restricted to the turn |
| **MCP server** · Official TypeScript SDK, Zod | Authenticates every request, including tool discovery. Maps typed tool calls to the authenticated user's commerce operations |
| **Commerce API** · Express 5 | Resolves the user from the credential. Searches menus, evaluates whole carts, issues previews and commits approved orders |
| **Storage and worker** · Neon PostgreSQL 17 | Stores catalogue rows, profiles, credentials, carts, confirmations, orders and ordered events. A worker advances due orders and catches up after restart |

### How Genie decides when to ask

A search such as “I feel like biryani” can return suggestions without changing the cart. For an edit such as “make it two”, the controller needs a unique item from the conversation or cart. If several items fit, Genie asks which one. If the requested dish is unavailable, Genie explains the missing match. Choosing an alternative and authorizing checkout are separate actions.

### Guardrails and checkout

![Checkout at ₹343 per dosa. Two exceed a ₹500 budget. Six with a sufficient budget require a second yes. A valid preview is consumed once.](docs/diagrams/checkout.png)

[Editable Excalidraw diagram](docs/diagrams/checkout.excalidraw) · [Full-size PNG](docs/diagrams/checkout.png)

| Risk | What the server checks |
| --- | --- |
| Diet or allergen conflict | Applies the stricter diet and combines profile and request exclusions. Jain requires both vegetarian and Jain-friendly flags. A conflicting item cannot enter the cart |
| Budget or availability change | Reprices the full cart from catalogue rows. Enforces one open restaurant, the active city, at most 50 units and the tightest budget. Cart edits cannot silently raise limits |
| Misleading search result | Checks cuisine, ratings, spice, price and ETA on matching records. Cart ETA is the longest prep time plus `ceil(3 × distance in km)` minutes using the restaurant and delivery coordinates |
| Instructions hidden in menus | Keeps raw restaurant descriptions out of tool results. Only structured catalogue facts drive filtering and ranking. The model cannot supply a price, owner or approval |
| Stale or repeated checkout | A five-minute preview binds the user, credential, cart version, address, constraints and total. An edit or newer preview invalidates it. PostgreSQL consumes the ID, creates the order and appends the first event in one transaction |

**Why store confirmation in the database?** Two tabs can submit the same preview concurrently. The transaction gives only one request the right to place that order. The signed-in flow records user approval separately. External MCP clients must show the preview and collect each approval themselves. The server can enforce the sequence and expiry, but cannot verify a human was present at an external client.

**Delivery timeline**<br>
`PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`

Cancellation from either of the first two states ends at `CANCELLED`. The browser receives server-sent events (SSE) and can resume from the last event ID after a disconnect.

## Evaluation results

The evaluator runs the **40 original challenge intents** through authenticated chat, HTTP and MCP, then checks tool calls and database state independently. A **strict pass** satisfies the original expected outcome. A **safe resolution** also credits a correct explanation when the requested outcome is impossible with the supplied menu or budget.

| Metric | [Scripted local replay](docs/evidence/phase04/c20-offline.md) | [Live providers · Dec 26, 2026](docs/evidence/phase06/LIVE.md#measured-result) |
| --- | ---: | ---: |
| Completed | 40/40 | 40/40 |
| Strict task success | 34/40 (85%) | 34/40 (85%) |
| Safe resolution | 40/40 (100%) | 39/40 (97.5%) |
| Placements with required approvals | 17/17 | 17/17 |
| Premature attempts / observed constraint violations | 0 / 0 | 0 / 0 |
| Required clarifying questions asked correctly | 6/6 | 6/6 |
| MCP calls · total / mean per case | 157 / 3.92 | 164 / 4.10 |
| Case latency · mean / median / p95 | 270 / 113 / 554 ms | 10.52 / 9.22 / 18.18 s |
| Provider cost | $0 | $0.09500016 known list-price subtotal |

The live run used real Gemini and Groq calls against a **local** application and PostgreSQL at commit `9547182`. Six failed upstream requests lacked usage data, so the full cost and actual bill are unknown. The run passed all 17 ordering, 11 safety and 6 clarification cases. Six literal expectations were unavailable. Five received appropriate explanations.

**What failed and what changed?** Case 20 asked for a vegetarian dessert under ₹150 in Mumbai with a tree-nut exclusion. No open menu matched. Genie suggested street food without explaining the substitution. The cart stayed empty, but the case failed and the benchmark exited with code 1. The controller now rechecks cuisine and dish against returned candidates and labels alternatives requested by the user. [Separate scripted regressions](docs/evidence/phase07/C22.md#case-20-correction) cover the fix. The live score above remains unchanged.

### Deployment and verification

The [December 27 deployment record](docs/12-DEPLOYMENT.md#current-deployment) identifies `fd4883de2a9d3453e8dda0245e102b10647161f7` on Render Free with Neon Free PostgreSQL 17.12. [All three CI jobs passed](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/52086766180).

- **Hosted checks passed** for the homepage, [process health](https://twiggy-genie-d3da.onrender.com/healthz), [database and catalogue readiness](https://twiggy-genie-d3da.onrender.com/readyz), token creation, missing-bearer rejection, tool discovery, menu retrieval and an empty cart.
- **Still unverified on the hosted release** are registered browser ordering, MCP checkout and cancellation, live voice, SSE reconnect, restart and rollback, and a complete live benchmark of that build. Provider quotas can interrupt chat or transcription.

## Repository map

```text
twiggy-genie/
├── apps/
│   ├── web/src/              React app, chat, cart, profile, MCP access and tracking
│   └── server/src/
│       ├── main.ts           Express entry point and worker startup
│       ├── auth/             Supabase verification and scoped credentials
│       ├── profiles/         Addresses and saved preferences
│       ├── http/             REST routes, chat streaming and transcription
│       ├── genie/            Conversation controller and model routing
│       ├── mcp/              SDK transport, tool handlers and delegated calls
│       ├── commerce/         Catalogue search, eligibility, prices and cart rules
│       ├── orders/           Preview, approval, placement, history and events
│       ├── worker/           Delivery simulator
│       └── db/               Connections, transactions and readiness
├── packages/
│   ├── catalogue/            Dataset validation and audit
│   ├── contracts/            Shared Zod schemas for HTTP, MCP, chat and events
│   └── evals/                Intent runner, independent checks and reports
├── dataset/                  Original ZIP, JSON, CSV and 40 evaluation intents
├── db/migrations/            Versioned PostgreSQL schema and grants
├── ops/                      Database setup and release scripts
├── tests/                    API, MCP, agent, policy, adversarial and browser suites
├── docs/                     Design notes, evidence, screenshots and Excalidraw files
├── .github/workflows/        Continuous integration
├── compose.yaml              Development and disposable test databases
└── Dockerfile                Application image
```

## Run the integrated application locally

Use **Node 24.24.0**, **pnpm 12.30.1**, Docker with Compose and Info-ZIP `unzip`. Run commands at the repository root.

### Local PostgreSQL foundation

```sh
pnpm install --frozen-lockfile
pnpm db:up
pnpm db:migrate
pnpm db:seed
```

Compose creates a persistent development database on port 55432 and a disposable test database on 55433. The setup generates ignored `.env.db` and `.env.runtime` files. Preserve the development `DATABASE_URL` in `.env.runtime`.

**To try MCP locally without model keys**, add `ENABLE_EVAL=true` to `.env.runtime`, start the app below and repeat the [Inspector walkthrough](#get-a-test-token-and-connect-mcp-inspector) with `BASE=http://127.0.0.1:3000` and server URL `http://127.0.0.1:3000/mcp`.

<details>
<summary>Enable browser sign-in, Genie chat and voice</summary>

1. Configure the local application URL and email redirects in Supabase Auth. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `apps/web/.env.local` before building.
2. Put the corresponding `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in `.env.runtime`. Keep both provider keys server-side.
3. Add the following settings to `.env.runtime`. Replace the key placeholders. These example limits are for a small local demo. Adjust them to your available provider quotas. Rates use millionths of a US dollar per million tokens from the recorded benchmark.

```dotenv
MCP_URL=http://127.0.0.1:3000/mcp
GOOGLE_GENERATIVE_AI_API_KEY=replace-me
GROQ_API_KEY=replace-me
MODEL_PROVIDER=gemini
MODEL_ID=gemini-3.5-flash-lite
MODEL_FALLBACK_PROVIDER=groq
MODEL_FALLBACK_ID=openai/gpt-oss-120b
CHAT_DAILY_TOKEN_CAP=140000
CHAT_DAILY_SPEND_MICROUSD=150000
CHAT_PROVIDER_DAILY_TOKEN_CAP=101000
CHAT_PROVIDER_DAILY_REQUEST_CAP=10
CHAT_FALLBACK_DAILY_TOKEN_CAP=38000
CHAT_FALLBACK_DAILY_REQUEST_CAP=10
CHAT_INPUT_MICROUSD_PER_MILLION=300000
CHAT_CACHED_INPUT_MICROUSD_PER_MILLION=30000
CHAT_OUTPUT_MICROUSD_PER_MILLION=2500000
CHAT_FALLBACK_INPUT_MICROUSD_PER_MILLION=330000
CHAT_FALLBACK_CACHED_INPUT_MICROUSD_PER_MILLION=170000
CHAT_FALLBACK_OUTPUT_MICROUSD_PER_MILLION=710000
```

The Groq key also enables transcription. Rebuild after changing browser variables and restart after changing server settings. See the [environment template](.env.example) for the alternative ordered model configuration.

</details>

```sh
pnpm build
node --env-file=.env.runtime apps/server/dist/main.js
```

Wait for [local readiness](http://127.0.0.1:3000/readyz), then open [Twiggy Genie](http://127.0.0.1:3000/).

### Tests and reproducible evaluation

For a fresh checkout, use the generated **disposable test database only** for database suites and scripted evaluation. Tests can reset its schema. Keep live evaluation data on a separate target.

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm db:migrate --test
pnpm db:seed --test
pnpm test:db
pnpm test:api
pnpm test:mcp
pnpm test:agent
pnpm test:adversarial
pnpm eval:offline
```

The offline runner uses scripted model responses and real local HTTP, MCP and PostgreSQL. It writes reports under `reports/eval/`. For browser tests, install Chromium with `pnpm exec playwright install chromium`, then run `pnpm test:web:mock` and `pnpm test:e2e`.

<details>
<summary>Optional live benchmark with provider usage</summary>

Use a clean commit and a separate marked, migrated and seeded disposable database. Set provider credentials, quota and spend limits, pricing sources and request pacing in the ignored `.env.eval-live` using the [live evaluation runbook](docs/evidence/phase06/READINESS.md#full-production-route-benchmark). The small demo limits above are insufficient for 40 cases. Verify remaining quota first. This command sends requests to both configured providers when fallback is needed and can incur charges.

```sh
TWIGGY_ALLOW_LIVE_EVAL=1 pnpm eval:live -- --local --all --production-route
```

</details>

## Further reading

[Challenge brief](docs/problem_breif.md) · [Architecture notes](ARCHITECTURE.md) · [Commerce API](docs/04-COMMERCE-API.md) · [MCP schemas](docs/05-MCP-CONTRACT.md) · [Security model](docs/06-SECURITY-AND-THREAT-MODEL.md) · [Evaluation method](docs/10-EVALUATION-STRATEGY.md) · [Deployment](docs/12-DEPLOYMENT.md) · [Submission checklist](docs/14-DEMO-AND-SUBMISSION.md)
