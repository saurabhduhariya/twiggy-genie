# Twiggy Genie

India AI Open, Round 2. Runnable development fixture shell, shared browser contracts, audited PostgreSQL catalogue, registered authentication, evaluation token mint, commerce discovery, transactional priced carts, secure checkout, order history, cancellation, durable lifecycle simulation and authenticated order streams. MCP serving, live Genie, deployment and evaluation results are pending. See the [phase gate record](docs/PROGRESS.md) for verification status.

Start with [architecture](ARCHITECTURE.md), [brief](docs/problem_breif.md), [catalogue audit](docs/01-DATASET-ANALYSIS.md), [coverage](docs/REQUIREMENTS-TRACEABILITY.md) and [phase gates](docs/13-IMPLEMENTATION-PLAN.md). [Progress](docs/PROGRESS.md) tracks blockers. The preliminary research is background.

## Start the shared foundation

Use Node 24.24.0 and pnpm 12.30.1. With those versions on PATH, run from the repository root. No .env, database or provider account is required.

```sh
pnpm install --frozen-lockfile
pnpm dev:web:mock
```

Open the Vite preview (local default http://127.0.0.1:5173) and press **Suggest a vegetarian dish**. The development-only shell plays M02. No real order is possible. In a second terminal run `pnpm dev:server` for GET http://127.0.0.1:3000/healthz. A production build deliberately shows a connection-unavailable state until 05B.

### Portable Linux x64 bootstrap

For a fresh Linux x64 glibc shell with npm, including a compatible Replit workspace, use this session-local setup before the commands above. Repeat the PATH export in each shell. This installs no project dependencies outside the lockfile.

```sh
tools="$(mktemp -d)"
npm install --prefix "$tools" --no-audit --no-fund --ignore-scripts node-linux-x64@24.24.0 pnpm@12.30.1
export PATH="$tools/node_modules/.bin:$PATH"
node --version
pnpm --version
```

Verify the platform and versions before R1. Replit itself has not been accessed. Vite uses REPLIT_DEV_DOMAIN when supplied by the development environment. Keep preview private. Avoid importing platform-generated manifests or lockfiles.

### Verify locally

```sh
pnpm exec playwright install chromium --only-shell
pnpm lint
pnpm typecheck
pnpm test
pnpm test:contracts
pnpm build
pnpm test:web:mock
```

The last command starts its own servers on ports 5173, 4173 and 3101. Stop any conflicting servers first. Chromium needs Linux browser libraries. CI provisions these with Playwright. Production graph validation runs during Vite build.

## Local PostgreSQL foundation

Install Docker with the Compose plugin and a running daemon using your normal local setup. Use the pinned Node and pnpm above and Info-ZIP `unzip`. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm db:seed
pnpm test:db
pnpm test:api
pnpm test:checkout
pnpm test:race
pnpm test:simulator
pnpm test:sse
pnpm check:mcp
node packages/catalogue/src/audit.ts
```

Compose pins PostgreSQL 17.12 by image digest. Development listens on 127.0.0.1:55432 with a persistent named volume. The separate disposable test service listens on 127.0.0.1:55433 with temporary data. `db:up` generates local random credentials in ignored, mode-0600 `.env.db` and a runtime-only `.env.runtime`, waits for the service health checks and bootstraps the roles and private schemas. Keep these files private. `db:migrate` and `db:seed` load the migration configuration. `pnpm dev:server` loads only the runtime configuration. Existing shell liveness remains credential-free. `GET /readyz` returns HTTP 200 with `{"status":"ready"}` once the database, ledger and full catalogue digest match. Otherwise it returns HTTP 503 with `{"status":"unavailable"}`.

The bootstrap role administers local databases, the migration role owns the catalogue and ledger and runs seed transactions, and the runtime role reads the serving catalogue and integrity views and has scoped access to the private identity, profile, address, token and cart tables. The serving restaurant projection excludes descriptions. The 40 intents remain in the audited evaluation data.

`pnpm test:db` requires the explicitly authorized test target with a matching database-side marker. It recreates the private test schemas and exercises PostgreSQL transactions, permissions and readiness. Ordinary development data is preserved. To stop only this project's Compose services, run `docker compose --env-file .env.db stop`. The development volume remains available for the next start. Test data is disposable and is recreated on startup.

### Frontend handoff

Read the [parallel gate](docs/parallel/PARALLEL-IMPLEMENTATION-PLAN.md) before the [Replit prompt](docs/parallel/REPLIT-STARTER-PROMPT.md). Import runtime schemas and inferred types from `@twiggy/contracts/browser` and `TwiggyTransport` from `@twiggy/contracts/port`. The `http` map holds browser REST paths relative to /api and validated, decoded inputs. The corresponding `operations` entries define positional argument tuples and outputs (one frame per stream result). Only development modules may import `@twiggy/contracts/fixtures`. Use createPlayback(scenarios.M06) for a fresh two-approval script, never to accept arbitrary orders. Scripts expect the exact actions in the [fixture catalogue](packages/contracts/src/fixtures/index.ts). Use exported now for the frozen fixture clock. M08gap deliberately injects a duplicate and gap.

## Test access once deployed

Set `ENABLE_EVAL=true` in the server environment for judging or local evaluation. The default is disabled. Configure `TRUST_PROXY_HOPS` to match the trusted reverse proxy path when one is used (default zero). The public mint accepts the profile below without authentication and also accepts omitted budget. Evaluation credentials expire after 24 hours.

Set BASE to the public HTTPS API origin. Each invocation creates a new isolated simulated customer.

```sh
curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Copy the returned token privately. In MCP Inspector choose Streamable HTTP, URL `$BASE/mcp` (expand BASE), custom header `Authorization: Bearer <token>`. Connect, list tools, try get_menu with restaurant_id R001 and add_to_cart with dish_id D0001 and quantity 1. View, preview and read back the exact cart before asking for yes. Use the returned confirmation_id only after approval. See [tool contract](docs/05-MCP-CONTRACT.md). No real payments or delivery.

### Read-only commerce discovery (Phase 01)

With the server running against the seeded local PostgreSQL database and `ENABLE_EVAL=true`, set BASE to its local HTTP origin and TOKEN to a freshly minted evaluation credential. These authenticated endpoints are available for the token's selected city.

```sh
curl -fsS "$BASE/api/restaurants?veg=true&maxPrice=350&quantity=1" -H "Authorization: Bearer $TOKEN"
curl -fsS "$BASE/api/restaurants/R001/menu" -H "Authorization: Bearer $TOKEN"
curl -fsS "$BASE/api/cart" -H "Authorization: Bearer $TOKEN"
```

An unfiltered menu includes all 25 source dishes with eligibility and reason codes. Searches return up to three matching dishes per restaurant. Explicit `openOnly=false` permits closed restaurant browsing with blocked eligibility. All discovery operations respect the saved profile and selected address.

### Priced cart commands (C09)

For a fresh Bengaluru vegetarian evaluation profile with a ₹500 budget, the following adds D0001 at the audited ₹343 unit price. Set `KEY` to a fresh UUID for the action and retain it for an identical retry.

```sh
curl -fsS "$BASE/api/cart/items" -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -H "Idempotency-Key: $KEY" \
  -d '{"dishId":"D0001","quantity":1,"expectedVersion":0}'
curl -fsS "$BASE/api/cart" -H "Authorization: Bearer $TOKEN"
```

Mutation responses carry `X-Cart-Committed-Version` for the committed action receipt and a fresh Cart body with its current version and prices. The same key and canonical command return the original committed version and refresh current cart state. See the [HTTP contract](docs/04-COMMERCE-API.md) for all command paths and constraints.

## Planned reproduction

Follow [environment and scripts](docs/12-DEPLOYMENT.md), then [evaluation protocol](docs/10-EVALUATION-STRATEGY.md). Before submission publish measured results here with commit, model, failures, costs and report links. Public visibility and post-unlock creation remain release gates.

### Verify compiled lifecycle recovery

Build first, then run the opt-in Phase 02 smoke against the marker-authorized disposable PostgreSQL database.

```sh
pnpm build
pnpm smoke:phase02
```

The smoke clears disposable identity/order data, launches the compiled server in explicit demo mode, observes the original ETA and durable lifecycle, stops the process across a scheduled milestone, restarts, reconnects with the last event cursor and verifies cancellation and shutdown. It takes about one minute. Normal simulation freezes each order's ETA-derived duration. DEMO_CLOCK=true freezes new orders at a 60-second duration independently of the original displayed ETA.
