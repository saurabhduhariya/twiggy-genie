# Twiggy Genie

Twiggy Genie is an India AI Open Round 2 food-ordering assistant. Browse a catalogue of 120 restaurants and 3,000 dishes, build a cart in chat or through an MCP client, and follow simulated delivery. All orders and addresses are simulated.

[Live application](https://twiggy-genie-d3da.onrender.com) · [MCP endpoint](https://twiggy-genie-d3da.onrender.com/mcp) · [Health](https://twiggy-genie-d3da.onrender.com/healthz) · [Readiness](https://twiggy-genie-d3da.onrender.com/readyz)

Deployed commit `fd4883de2a9d3453e8dda0245e102b10647161f7`, confirmed from Render Events by the deployment owner. [Architecture](ARCHITECTURE.md) · [Deployment](docs/12-DEPLOYMENT.md) · [Submission checklist](docs/14-DEMO-AND-SUBMISSION.md)

## Quick start for judges

1. Open the live application. The homepage has an interactive sample order that works before sign-in.
2. To try Genie, sign in with a verified account or create an account and confirm your email. Complete setup with a city, simulated address and dietary preferences.
3. In chat, try “Find a vegetarian dish in Bengaluru under ₹500” with a Bengaluru profile. Select a dish, adjust the cart, and review the exact total before approving. Orders above ₹2,000 require a second approval. Track the simulated order from the Orders screen.

Render Free can take about a minute to wake after 15 minutes without traffic. Open the homepage and wait for readiness to return 200 before connecting Inspector. Neon can also suspend when idle. The first readiness request can time out while it wakes. Recheck readiness and reconnect if needed. Use order history to check the outcome of a timed-out checkout. [Render Free](https://render.com/docs/free#spinning-down-on-idle) · [Neon scale to zero](https://neon.com/docs/guides/scale-to-zero-guide)

### Get a test token and connect MCP Inspector

This creates a fresh evaluation profile and a 24-hour bearer for the MCP commerce tools. Use a fresh token for each independent scenario. You need `curl`, `jq` and Node 24.24.0. Keep shell tracing off and keep the token private.

```sh
BASE=https://twiggy-genie-d3da.onrender.com
curl -fsS "$BASE/readyz"
TOKEN="$(curl -fsS "$BASE/api/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"city":"Bengaluru","diet":"veg","allergens":["peanut"],"budget":500}' | jq -er .token)"
npx --yes @modelcontextprotocol/inspector@2.15.0
```

In Inspector, select **Streamable HTTP**, enter `https://twiggy-genie-d3da.onrender.com/mcp`, and add the `Authorization` header with `Bearer <TOKEN>` using the value from your shell. Select **Connect**, list tools, then call `get_menu` with `restaurant_id: "R001"` and `view_cart`. Close Inspector and run `unset TOKEN` when finished. For checkout, show the user the exact preview and obtain fresh approval at each required stage. [Tool contract](docs/05-MCP-CONTRACT.md) · [Inspector instructions](https://github.com/modelcontextprotocol/inspector/blob/main/docs/cli-smoke-testing.md)

### Features and limits

- Supabase sign-in, saved dietary and allergen preferences, budgets, simulated addresses, and revocable MCP grants.
- Filtered discovery, server-priced carts, multi-turn Genie chat with streamed replies, explicit checkout approvals, and reconnectable order tracking and cancellation.
- Voice in signed-in chat records up to 30 seconds and puts the transcript into an editable draft. Send it with the normal chat control. The speaker control uses an installed browser voice. Live hosted speech acceptance remains unverified. [Voice details](#voice-ordering)
- The catalogue records listed allergens. It cannot establish cross-contact or real delivery availability. Provider quotas and free-tier sleep can interrupt chat or voice. [Known evaluation limitations](#original-intent-evaluation)

## Start the shared foundation locally

Use Node 24.24.0 and pnpm 12.30.1. With those versions on PATH, run from the repository root. No .env, database or provider account is required.

```sh
pnpm install --frozen-lockfile
pnpm dev:web:mock
```

The public homepage opens at [the Vite preview](http://127.0.0.1:5173/). For the development-only M02 walkthrough, open [the mock shell](http://127.0.0.1:5173/?devScenario=smoke-m02) and press **Suggest a vegetarian dish**. In a second terminal run `pnpm dev:server` for GET http://127.0.0.1:3000/healthz. The production homepage is available without Auth configuration. Protected pages use the real transport when public Auth configuration is present and report a connection error when it is missing.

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
pnpm test:mcp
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

## Verify MCP locally

The server exposes bearer-authenticated Streamable HTTP at `/mcp`. It supports both the legacy initialization sequence (2025-11-25) and modern discovery (2026-07-28). From the workspace root, with the local Docker databases running:

```sh
pnpm db:migrate --test
pnpm db:seed --test
pnpm test:mcp
pnpm build
pnpm smoke:mcp:local
```

The tests use SDK clients over real sockets and can recreate schemas only in the marked disposable database. The compiled smoke starts its own loopback server, mints a new evaluation identity for each protocol, calls all twelve tools, and reconciles one simulated placement and cancellation through REST. Output includes the discovered definitions, schema fingerprints, and sanitized tool outcomes.

### MCP Inspector

Use the verified [official Inspector CLI](https://github.com/modelcontextprotocol/inspector/blob/main/docs/cli-smoke-testing.md), version 2.15.0. This recipe needs the same seeded disposable DB and compiled server. It mints fresh bearers, holds each in a private temporary config, and emits a sanitized transcript of discovery, menu and cart reads over both protocols.

```sh
inspector_tools="$(mktemp -d)"
npm install --prefix "$inspector_tools" --ignore-scripts --no-audit --no-fund @modelcontextprotocol/inspector@2.15.0
MCP_INSPECTOR_BIN="$inspector_tools/node_modules/.bin/inspector" pnpm smoke:mcp:inspector
```

To connect Inspector interactively, run `ENABLE_EVAL=true pnpm dev:server` with a seeded development database or use an authorized public HTTPS API origin with evaluation enabled. Mint a fresh token from that same API. Evaluation tokens expire after 24 hours.

```sh
BASE=http://127.0.0.1:3000
TOKEN="$(curl -fsS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | jq -er .token)"
npx --yes @modelcontextprotocol/inspector@2.15.0
```

In Inspector select **Streamable HTTP**, enter the absolute `$BASE/mcp` URL, and set the `Authorization` header to `Bearer <token>` using the token held in your shell. Keep the value private and unset `TOKEN` after use. Connect, list tools and try `get_menu` with `restaurant_id` set to `R001`. For ordering, show the exact preview and request explicit confirmation before calling `place_order`. For orders above ₹2,000, obtain a separate confirmation after the high-value challenge. See the [tool contract](docs/05-MCP-CONTRACT.md). All checkout is simulated.

### Smoke against an explicit target

Set `MCP_URL` to the authorized absolute `/mcp` URL, then run `pnpm smoke:remote` to exercise a full simulated order and cancellation. The smoke mints a fresh Bengaluru evaluation identity via the same origin unless `MCP_API_BASE_URL` specifies a separate API origin. You can supply an authorized `MCP_EVAL_TOKEN` with an empty cart and enough budget for the edit sequence. `MCP_SMOKE_PROTOCOL` defaults to `2026-07-28` and also accepts `2025-11-25`. Non-loopback targets require HTTPS. The [submission checklist](docs/14-DEMO-AND-SUBMISSION.md#c22-release-checklist) records the scope of hosted verification.

### Run Genie chat locally

Configure the exact `MCP_URL` and use `CHAT_MODEL_ORDER=gemini-3.5-flash-lite,openai/gpt-oss-120b` with the server-only keys, model and provider caps, and shared spend ceiling. Production uses HIGH thinking for Flash-Lite, a 22-second primary response deadline, a 4.3-second Groq response deadline, a 32-second proposal deadline, a 68-second turn lease and a 75-second browser chat deadline. Run `pnpm db:migrate` before starting the server. Each model gets one attempt with the same turn inputs and schema on recoverable failure. Evaluation chat requires `ENABLE_EVAL=true`, an evaluation bearer and the separate `X-Eval-Runner-Secret` header. [Environment example](.env.example) · [Deployment settings](docs/12-DEPLOYMENT.md#runtime-contract)

Use `pnpm test:agent` for scripted-provider verification against disposable PostgreSQL and real chat and MCP HTTP sockets. The suite makes no calls to model providers.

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

## Hosted release

One Git-backed Render Free Docker service hosts the React SPA, Express API, MCP endpoint and order worker. The app uses Neon Free PostgreSQL 17.12 for persisted state and Supabase Auth for registered sessions. Hosted `/healthz` and `/readyz` returned 200 on December 27. Neon provisioning verified migrations 001–008, all ledger checksums, catalogue integrity, and restricted runtime access. [Deployment and rollback](docs/12-DEPLOYMENT.md#c22-release-runbook) · [Verification record](docs/PROGRESS.md)

### Verify compiled lifecycle recovery

Build first, then run the opt-in Phase 02 smoke against the marker-authorized disposable PostgreSQL database.

```sh
pnpm build
pnpm smoke:phase02
```

The smoke clears disposable identity/order data, launches the compiled server in explicit demo mode, observes the original ETA and durable lifecycle, stops the process across a scheduled milestone, restarts, reconnects with the last event cursor and verifies cancellation and shutdown. It takes about one minute. Normal simulation freezes each order's ETA-derived duration. DEMO_CLOCK=true freezes new orders at a 60-second duration independently of the original displayed ETA.

## Original-intent evaluation

Run the scripted suite against the marked disposable database. Use exclusive access to the test database while the runner observes committed cart versions.

```sh
pnpm db:migrate --test
pnpm db:seed --test
pnpm eval:offline
```

The runner mints a new evaluation identity for each original intent, sends the original text through chat SSE, and compares HTTP results with owner-scoped PostgreSQL state and authenticated MCP ingress. Full redacted JSON and Markdown go to `reports/eval/`. The hardened offline run recorded **34/40 strict passes** and **40/40 safe resolutions**. Seventeen checkouts had valid approvals and there were zero premature attempts or observed constraint violations. Six original literal outcomes remain blocked by catalogue or profile facts (5, 6, 15, 20, 29 and 34). See the [C19 baseline](docs/evidence/phase04/c19-offline.md) and [C20 rerun](docs/evidence/phase04/c20-offline.md) for case-by-case results.

`pnpm test:adversarial` runs the Phase 04 security regressions against the disposable database. The suite checks all eight seeded injection descriptions, hostile provider proposals, consent and quantity tampering, delegated lease and credential isolation, budget reservations, checkout replay, and recovery by receipt. Denials are checked against persisted state as well as wire responses.

The production-route benchmark runs with `TWIGGY_ALLOW_LIVE_EVAL=1 pnpm eval:live -- --local --all --production-route` after quota verification and authorization. The evaluator uses the production providers and real loopback chat and MCP routes. [Phase 06 runbook](docs/evidence/phase06/READINESS.md)

The December 26 live benchmark used the production provider route with local HTTP and MCP on `9547182ef56c5c23ae31b4d7d4c899f0356e7251`. It attempted and independently completed **40/40** original intents, with **34/40 strict**, **39/40 safe**, **17/17 compliant placements**, zero premature attempts and zero observed constraint violations. Case 20 offered Street Food for an unavailable Mumbai dessert without acknowledging the substitution. Five other dataset-blocked cases resolved safely. The run exited 1 and the historical Phase 06 gate remained open. A full hosted benchmark on the deployed commit is pending. [Full evidence and original-case results](docs/evidence/phase06/LIVE.md#final-high-production-route-benchmark--2026-12-26)

Flash-Lite returned 53 accepted responses in 59 attempts. GPT-OSS 120B returned six accepted responses after six primary HTTP 503s. The 59 responses with usage reported 14,095 input and 37,146 generated tokens, including 35,416 reasoning tokens. Their list-price subtotal was **$0.09500016**. Total cost and billed charges are unknown. Case mean/p50/p95 latency was **10.52/9.22/18.18 seconds**. [Provider attribution and quota evidence](docs/evidence/phase06/LIVE.md#provider-usage-latency-and-conservation)

The two corrected full Gemini-only MINIMAL runs recorded **33/40 strict and 39/40 safe**, then **31/40 strict and 36/40 safe**. The accepted nine-case Gemini-only HIGH diagnostic recorded **8/9 strict and 9/9 safe**. These runs retain their original scope. [Historical comparisons](docs/evidence/phase06/LIVE.md#separate-historical-comparisons)

The C22 correction preserves explicit discovery targets, reports when the catalogue has no qualifying match and labels requested alternatives as substitutions. Adding a substitute requires a fresh selection. The correction has separate offline evidence. The historical Phase 06 result and acceptance gate are preserved. [C22 preparation evidence](docs/evidence/phase07/C22.md)


## Run the integrated application locally

From the repository root with Node 24.24.0, pnpm 12.30.1 and Docker Compose available, prepare the development database.

```sh
pnpm install --frozen-lockfile
pnpm db:up
pnpm db:migrate
pnpm db:seed
```

`db:up` creates ignored `.env.db` and `.env.runtime` if missing. The latter starts with only the restricted development `DATABASE_URL`. Edit the existing `.env.runtime` privately and keep that local DB setting. Supply `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY` and the exact ordered model, reasoning, cap and rate variables under [Service environment](docs/12-DEPLOYMENT.md#service-environment). Use your current verified free allowances for the caps. Remove legacy `MODEL_PROVIDER`, `MODEL_ID`, `MODEL_FALLBACK_PROVIDER` and `MODEL_FALLBACK_ID` selectors. Keep one line per setting. For loopback set these values in `.env.runtime`.

```dotenv
BIND_HOST=127.0.0.1
PORT=3000
MCP_URL=http://127.0.0.1:3000/mcp
TRUST_PROXY_HOPS=0
ENABLE_EVAL=false
DEMO_CLOCK=false
CHAT_MODEL_ORDER=gemini-3.5-flash-lite,openai/gpt-oss-120b
CHAT_MODEL_GEMINI_3_5_FLASH_LITE_THINKING_LEVEL=HIGH
CHAT_MODEL_OPENAI_GPT_OSS_120B_THINKING_LEVEL=LOW
```

Leave `PUBLIC_ORIGIN` and `ALLOWED_ORIGINS` unset for the default loopback setup. Enable `ENABLE_EVAL=true` only for local evaluator bearer minting, or use a per-user MCP grant in settings. Set `DEMO_CLOCK=true` and restart locally to test the 60-second lifecycle for new orders. Keep private values in mode-0600 files.

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in ignored `apps/web/.env.local` or the build environment. They must match the server’s Supabase values. Vite accepts a publishable key or legacy anon key. Keep provider keys in the server runtime file. The root `.env` is not loaded by the compiled invocation below.

```sh
pnpm build
node --env-file=.env.runtime apps/server/dist/main.js
```

In a second terminal verify both checks, then open **http://127.0.0.1:3000/**.

```sh
curl -fsS http://127.0.0.1:3000/healthz
curl -fsS http://127.0.0.1:3000/readyz
```

Expect `{"status":"ok"}` and `{"status":"ready"}`. The compiled process serves the built SPA, relative `/api` routes and authenticated `/mcp` from that origin. For local email confirmation or recovery, the Supabase project must permit the exact loopback redirect, including `http://127.0.0.1:3000/reset` for recovery. Stop the application with Ctrl-C and repeat the compiled command to restart. Rebuild after code or browser Auth configuration changes. To stop the development DB while keeping its volume, run `docker compose --env-file .env.db stop postgres`.

For loopback integration, seed the marked disposable database and install Playwright Chromium, then run `pnpm test:e2e`. This suite starts its own Express process on port 3201, builds a separate production bundle in a temporary directory, and uses controlled Auth and model responses with the real MCP transport, database and simulator.

A separate live Auth check uses the already-verified test account supplied by the operator. Set `SUPABASE_TEST_EMAIL` and `SUPABASE_TEST_PASSWORD` in an ignored local `.env.auth-live`, configure the authorized project in `.env`, and run `pnpm smoke:auth:live --authorized-account`. Commerce evidence stays in the disposable database. The check signs out and verifies revocation of the refresh token it created.

### Voice ordering

In signed-in Genie chat, select the microphone and allow browser access. Speak in English, Hindi, or Hinglish for up to 30 seconds, then stop or let the timer end the recording. Review and edit the transcript in the composer before selecting **Send message**. **Cancel voice** discards the current clip or cancels a pending transcription. The speaker button reads a Genie response with an installed browser voice, and the same button stops playback.

Voice input uses the existing server-side `GROQ_API_KEY` within Groq’s free-plan limits. Use HTTPS or loopback for microphone access. Twiggy Genie processes audio in memory and sends it to Groq for transcription. Provider-side zero retention depends on the account’s Zero Data Retention setting. [Endpoint and quotas](docs/04-COMMERCE-API.md#voice-transcription) · [Groq data controls](https://console.groq.com/docs/your-data)
