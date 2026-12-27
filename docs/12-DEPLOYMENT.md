# Build and operations

```mermaid
flowchart LR
  Clients -->|TLS| Edge[Public HTTPS ingress]
  Edge --> App[Render Free Docker web service]
  App -->|Delegated MCP over loopback| App
  App -->|TLS pool| PG[(Neon Free PostgreSQL 17)]
  App --> Auth[Supabase Auth]
  App --> Provider[Selected model API]
  CI[GitHub Actions] --> Image[Versioned build]
  Image -->|approved release| App
```

## Dependency baseline checked 2026-12-21

Exact planning pins from public npm package metadata and [Node LTS](https://nodejs.org/en/download). Engine/peer ranges intersect on Node 24.24.0, including Inspector ≥24.22.1 on 24.x, Vite ≥22.12 on newer Node, Vitest 24.x, Express 5 and Zod 4. No installation, resolution, security audit or runtime compatibility test yet. Recheck advisories, peer install, typecheck and freeze lock before coding features.

* pnpm 12.30.1, typescript 7.1.2, express 5.3.0, pg 8.23.1, @supabase/supabase-js 2.121.0, zod 4.6.7. SQL migrations via pg and checksum ledger. [Transactions require one client](https://node-postgres.com/features/transactions).
* react and react-dom 19.3.1, vite 8.4.5, @vitejs/plugin-react 6.3.1, tailwindcss and @tailwindcss/vite 4.3.5. [Static build](https://vite.dev/guide/build), [CSS plugin](https://tailwindcss.com/docs/installation/using-vite). No SSR need. Use semantic controls and local components. Avoid second deploy and unnecessary UI CLI.
* [Official SDK](https://github.com/modelcontextprotocol/typescript-sdk) @modelcontextprotocol/server and @modelcontextprotocol/client 2.6.0, @modelcontextprotocol/node 2.1.3 and @modelcontextprotocol/express 2.0.3 (server ^2.6.0). @modelcontextprotocol/inspector 2.20.0 dev only. Stable v2 supports [both eras](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/protocol-versions.md). Test typed structured results on both before selecting defaults.
* ai 7.1.16, @ai-sdk/google 4.0.147, @ai-sdk/groq 4.0.100. [AI SDK structured output](https://ai-sdk.dev/docs/ai-sdk-core/overview) for proposals, no autonomous provider tools. Probe schema support first, fall back to validated JSON with same refusal policy. [Vitest](https://vitest.dev/guide/) 5.1.2 and [Playwright](https://playwright.dev/docs/best-practices) @playwright/test 1.66.1. Pin remaining dev types, linter and image digests when creating lock.

## Model and platform checks

Production uses Gemini `gemini-3.5-flash-lite` with `HIGH` thinking followed by Groq `openai/gpt-oss-120b` with low reasoning effort. Each model gets at most one attempt per proposal. Transport failures, timeouts, endpoint 404s, rate limits, quota exhaustion for one model or provider, and upstream 5xx can advance the route. Refusal, invalid output, credential rejection, exhausted shared budgets and cancellation end the proposal. The existing agent turn runs validation and uses authenticated MCP for tool calls. [Model comparison](evidence/phase06/LIVE.md#hydrogen-and-helium-comparison)

Each request atomically reserves model and provider requests and tokens, plus shared spend and tokens. A quota denial rolls back the whole reservation. Shared and aggregate provider limits use UTC. Model limits use Pacific days for Gemini and UTC for Groq. An upstream 429 pauses the affected model across server processes using Retry-After when present and a 60-second default otherwise. Set the aggregate provider caps from known project-wide limits, including other clients on the account. Provider logs include requested and returned model, status, usage when available and the fallback reason. Compare provider-reported usage with billing separately. [Phase 06 runbook](evidence/phase06/READINESS.md#provider-and-budget)

The controlled failover check injected a Gemini 503 at the provider boundary. One genuine Groq GPT-OSS 120B request returned a valid proposal and recorded the expected fallback reason. The probe made zero commerce writes. The local primary benchmark and separate Groq stage are documented in the [Phase 06 evidence](evidence/phase06/LIVE.md).

The preferred release target uses Render Free, Neon Free PostgreSQL 17, the existing Supabase Free Auth project, the existing Gemini and Groq free API allowances, and GitHub with Actions. Check account-level headroom and plan selection before release. [Hosting and network](#hosting-and-network)

## Runtime contract

Expose only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the browser build. Server configuration uses `.env.example` or a secret manager. Set the server-only `GOOGLE_GENERATIVE_AI_API_KEY` and `GROQ_API_KEY` and use the ordered route below. Migration 006 adds operational provider counters and retains all reservations already made in the shared ledger. The daily reservation is scoped to this database. Provider accounts may have consumption from other clients.

To configure the ordered form, set `CHAT_MODEL_ORDER=gemini-3.5-flash-lite,openai/gpt-oss-120b`, the shared `CHAT_DAILY_*` ceilings, the aggregate `CHAT_GEMINI_DAILY_*` and `CHAT_GROQ_DAILY_*` caps, and the per-model caps and list rates shown in [.env.example](../.env.example). Migration 007 adds model reservations and 429 backoff state. Existing provider and shared ledger rows continue to enforce their original windows. Model rows count only reservations made after the migration, so consult provider quotas for prior or external usage.

Keep `EVAL_RUNNER_SECRET` scoped to the server and authorized evaluator. Use `MIGRATION_DATABASE_URL` for migrations and `TEST_DATABASE_URL` only for marked disposable tests. `--local --all --production-route` uses the production provider factory and the real chat and MCP routes. Single-model stages select via `MODEL_ID` or the fallback selectors. [Live runbook](evidence/phase06/READINESS.md)

Migration 008 supports the 68-second production turn lease. Flash-Lite reserves 6,000 input and 4,096 generated tokens per request and has a 22-second response deadline. Groq retains a 3,000-input ceiling, 800 generated tokens and a 4.3-second response deadline. The proposal deadline is 32 seconds for the whole route. The production browser and live evaluator each use a 75-second chat deadline. Set the ingress timeout to accommodate that window and allow streaming. A disconnected read or proposal is cancelled. A mutation already sent to MCP is reconciled through the owner-bound receipt and is never replayed. Approval and credential expiry rules still apply within the turn lease.

## Runbook

1. Use Docker Compose PostgreSQL 17 for local parity. The compiled Express entry serves the Vite SPA, API and MCP on one origin. Follow the [local integrated runbook](../README.md#run-the-integrated-application-locally).
2. GitHub Actions pull request with minimal read permissions, SHA-pinned actions, clean install, dependency audit, lint, typecheck, ephemeral Postgres migration/seed twice, all available [offline tests](11-TESTING-STRATEGY.md), build. No live secrets on forks. Separate manual authorized smoke and model jobs.
3. Backup, apply backward-compatible expand migrations once under lock, verify seed, deploy immutable build only after authorization. /healthz process, /readyz bounded DB, schema and catalogue check, no public details or provider dependency. Drain HTTP on SIGTERM, stop scheduler and pool safely. Validate public endpoint from outside and self-call. Test stream first byte, heartbeat and reconnect.
4. Structured request IDs, route/tool, duration, redacted code, pool wait, simulator lag, model usage and 429 counters. No bodies, cookies, tokens, addresses or secrets. On 401 check audience/expiry and proxy headers, 502 check sleep/self-call DNS, stalled SSE check buffering, late events check due index/pool saturation. Roll back image to last compatible release, leave additive schema intact, forward-fix data using reviewed backup procedure. Never reseed over user orders.

## C22 release runbook

Run hosted steps only after separate approval for deployment and resources. Managed-platform compatibility remains pending.

### Hosting and network

Use one Git-backed Render Free Docker web service for the SPA, REST, MCP, Genie and order simulator. Locate the service near the Neon project. Supabase Auth provides registered identity and Render terminates public TLS. External MCP uses the canonical origin’s `/mcp`. Genie uses the same SDK handler at `http://127.0.0.1:10000/mcp`. The internal Host is admitted only from a loopback socket with a turn-bound delegated bearer. [Render Docker](https://render.com/docs/docker) · [Web services](https://render.com/docs/web-services)

- **Render capacity.** A Free instance has 0.1 CPU and 512 MB, spins down after 15 idle minutes and can take about one minute to wake. There are 750 Free instance-hours per workspace per month, plus workspace bandwidth and build limits. Check the workspace’s usage and billing settings and stay within the included allowances. Measure real memory and concurrency under chat, MCP and order streams. The earlier 0.5 CPU image rehearsal does not establish performance at 0.1 CPU. The filesystem is ephemeral. [Render Free](https://render.com/docs/free) · [Compute plans](https://render.com/docs/compute-plans)
- **Chat, order streams and MCP.** Keep one replica and one public origin, and forward the canonical Host. Set Render’s health check to credential-free `/healthz` and check `/readyz` separately before opening the browser or connecting a judge client. A cold first request can miss the browser or MCP deadline. Verify cold wake, early SSE frames, buffering, disconnect, order replay with `Last-Event-ID`, both MCP protocol eras and the internal delegated call through hosted ingress. Allow at least 90 seconds for upstream chat reads at any added proxy. Keep `TRUST_PROXY_HOPS=0` until the ingress chain is verified. [Render health checks](https://render.com/docs/health-checks) · [Render SSE](https://render.com/articles/sse-vs-websockets-llm-streaming)
- **Neon quota.** The documented Free allowance is 100 CU-hours, 1 GB storage and 5 GB public transfer per project per month. Compute suspends after five minutes idle. The simulator queries every second while the app is up, even with an empty queue. Probing `/readyz` also uses the DB. At 0.25 CU, 100 CU-hours buys about 400 active hours before autoscaling, compared with 180–186 CU-hours for a continuously awake 30–31-day month. Avoid synthetic keep-alives and measure compute, egress and scale-to-zero between demo sessions. Test the existing 1-second runtime connect and statement limits and 2-second readiness deadline across Neon wake. If measured usage cannot cover the judging window, resolve that before declaring deployment GO. [Neon plans](https://neon.com/docs/introduction/plans) · [Scale to zero](https://neon.com/docs/introduction/scale-to-zero)

### Managed database and Auth

Select PostgreSQL **17** in a dedicated Neon Free project. Create `twiggy_release` with the designated Neon admin as database owner. Verify the admin can create roles and manage the `public` schema. Create the two application logins with `ops/release/roles.sql`. Console- or API-created roles can receive `neon_superuser` membership. The guarded SQL roles must have no memberships and no elevated attributes. The database owner can administer the migrator, which owns the two private application schemas. Runtime has only explicit grants. Leave Neon’s Data API disabled. [Neon PostgreSQL compatibility](https://neon.com/docs/reference/compatibility) · [Neon security](https://neon.com/docs/security/security-overview)

Use the same **direct** Neon DNS endpoint for administration, migrations and the existing five-connection runtime pool. Use `sslmode=verify-full` and the platform’s trusted CA bundle. The Node parser permits only `sslmode` as a URL parameter, so use the direct host and the proper role credentials with that single parameter in place of a generated Neon URL query string. The release commands require that host, database and role and refuse a disposable marker. Keep admin and migration credentials on the operator machine. [Neon verified TLS](https://neon.com/docs/connect/connect-securely)

Neon terminates TLS at its proxy for direct and pooled connections. `psql` reconnects with full certificate and hostname verification before role provisioning, and the Node release commands verify the authorized TLS socket and peer hostname. Standalone release connections also require PostgreSQL to report TLS for the backend session. Use `\conninfo` to record the negotiated protocol without logging connection details. [Neon TLS verification](https://neon.com/docs/connect/connect-securely#check-that-a-connection-is-encrypted)

| Operator variable | Value |
| --- | --- |
| `RELEASE_DATABASE_HOST` | Exact direct Neon PostgreSQL DNS name |
| `RELEASE_ADMIN_DATABASE_URL` | Managed admin URL on `/twiggy_release?sslmode=verify-full`, bootstrap only |
| `MIGRATION_DATABASE_URL` | Dedicated `twiggy_migrator` URL with the same host, database and TLS |
| `DATABASE_URL` | Dedicated `twiggy_runtime` URL with the same host, database and TLS |

Set libpq `PGHOST=$RELEASE_DATABASE_HOST`, `PGPORT=5432`, `PGDATABASE=twiggy_release`, `PGUSER` to the managed admin, `PGSSLMODE=verify-full` and `PGSSLROOTCERT` to a trusted CA bundle. Keep a private mode-0600 `PGPASSFILE`. On standalone PostgreSQL, supply strong, distinct SCRAM passwords at the role script's secure prompts. Use the role script on initial provisioning and use deliberate rotation for existing credentials. Leave application schemas outside any managed data API.

For initial Neon provisioning, `roles.sql` creates and grants the restricted roles. Before assigning any password, set both roles to `NOLOGIN`. With sign-in disabled, use a separate randomly generated throwaway value for each role to initialize its password through verified TLS. Then use the Neon Console or management API to reset each password. Wait for the provider to apply both changes, store the direct URLs with the generated passwords in separate private files, and reenable `LOGIN`. This keeps usable passwords out of SQL and query history. Verify both restricted logins before migration. [Neon managed password procedure](https://neon.com/docs/manage/roles#create-a-restricted-role-without-exposing-its-password)

```sh
pnpm install --frozen-lockfile
psql -X -v ON_ERROR_STOP=1 -f ops/release/roles.sql
# For Neon, complete the managed password procedure before continuing.
node ops/release/db.ts bootstrap
node ops/release/db.ts migrate
node ops/release/db.ts seed
node ops/release/db.ts verify
```

Verify the eight ledger checksums and 120/3,000 persisted catalogue digest through the runtime role. Seed validates all 40 original intents and rejects conflicting rows. Before later releases, back up first, apply only reviewed migrations, and use `verify` for the existing catalogue.

In the approved Supabase project, enable Email/password and confirmation, set Site URL to the canonical HTTPS origin, and allow the exact /reset destination and approved confirmation redirect. Confirm an approved no-cost custom SMTP route for external signups and password recovery. The built-in service is restricted to project-team addresses. Test signup, verification, sign-in, refresh, password recovery and logout with dedicated test accounts. Build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for that same project. The browser needs only the public key. [Supabase redirects](https://supabase.com/docs/guides/auth/redirect-urls) · [Auth email setup](https://supabase.com/docs/guides/auth/auth-smtp)

### Service environment

| Variable | Release setting |
| --- | --- |
| `NODE_ENV`, `BIND_HOST`, `PORT` | `production`, `0.0.0.0`, `10000` |
| `PUBLIC_ORIGIN` | Exact canonical HTTPS origin without a trailing slash |
| `ALLOWED_ORIGINS`, `TRUST_PROXY_HOPS` | Omit extra origins and start at `0` |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Same project and public key as the build |
| `DATABASE_URL` | Restricted runtime URL from the database step |
| `MCP_URL` | `http://127.0.0.1:10000/mcp` |
| `ENABLE_EVAL`, `DEMO_CLOCK` | `true` for authorized judge token minting, `false` for the ordinary clock |
| `EVAL_RUNNER_SECRET` | Omit until a separate approved live chat evaluation needs it |
| `CHAT_MODEL_ORDER` | `gemini-3.5-flash-lite,openai/gpt-oss-120b` |
| `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY` | Server-only secrets in the service's secret settings |
| `CHAT_MODEL_GEMINI_3_5_FLASH_LITE_THINKING_LEVEL`, `CHAT_MODEL_OPENAI_GPT_OSS_120B_THINKING_LEVEL` | `HIGH`, `LOW` |
| `CHAT_DAILY_TOKEN_CAP`, `CHAT_DAILY_SPEND_MICROUSD` | Approved shared UTC token and list-price reservation limits |
| `CHAT_GEMINI_DAILY_REQUEST_CAP`, `CHAT_GEMINI_DAILY_TOKEN_CAP` | Approved Gemini provider UTC limits |
| `CHAT_GROQ_DAILY_REQUEST_CAP`, `CHAT_GROQ_DAILY_TOKEN_CAP` | Approved Groq provider UTC limits |
| `CHAT_MODEL_GEMINI_3_5_FLASH_LITE_DAILY_REQUEST_CAP`, `CHAT_MODEL_GEMINI_3_5_FLASH_LITE_DAILY_TOKEN_CAP` | Approved Flash-Lite Pacific-day limits |
| `CHAT_MODEL_OPENAI_GPT_OSS_120B_DAILY_REQUEST_CAP`, `CHAT_MODEL_OPENAI_GPT_OSS_120B_DAILY_TOKEN_CAP` | Approved GPT-OSS 120B UTC limits |
| `CHAT_MODEL_GEMINI_3_5_FLASH_LITE_INPUT_MICROUSD_PER_MILLION`, `CHAT_MODEL_GEMINI_3_5_FLASH_LITE_CACHED_INPUT_MICROUSD_PER_MILLION`, `CHAT_MODEL_GEMINI_3_5_FLASH_LITE_OUTPUT_MICROUSD_PER_MILLION` | `300000`, `30000`, `2500000` |
| `CHAT_MODEL_OPENAI_GPT_OSS_120B_INPUT_MICROUSD_PER_MILLION`, `CHAT_MODEL_OPENAI_GPT_OSS_120B_CACHED_INPUT_MICROUSD_PER_MILLION`, `CHAT_MODEL_OPENAI_GPT_OSS_120B_OUTPUT_MICROUSD_PER_MILLION` | `330000`, `170000`, `710000` |

Use the ordered configuration and leave the legacy selectors unset. Set explicit caps below the remaining account allowances after outside use. The approved historical ledger ceilings applied to that campaign. Keep the previously verified request bounds and timeouts. On hosted ingress, confirm unauthenticated requests, forged Host and Origin, cross-account access and throttling. Keep provider keys out of build arguments, archives and logs. [Campaign bounds](evidence/phase06/LIVE.md#quota-and-ledger)

### Build, deployment and rollback

After approval, connect the private GitHub repository to one **Free** Render web service with Docker runtime and auto-deploy disabled. Use the repository-root Dockerfile and its default command. Deploy the CI-verified commit and set the Docker build argument `RELEASE_SHA` to the same full Git SHA in Render’s environment settings. Configure the two Vite build values for the existing Supabase project. Only those public values and the SHA are consumed by the Dockerfile. Supply database and provider credentials only in the service’s secret settings. Git-backed builds avoid publishing a container to a registry. [Docker environment settings](https://render.com/docs/docker#environment-variable-translation) · [Deploys](https://render.com/docs/deploys)

Verify the deploy commit and image revision, `/healthz`, `/readyz`, latency and memory before judging. Record the successful deploy and settings to support rollback. Use Render’s dashboard to roll back to a previously verified deploy compatible with the current migrations. Review the environment after rollback and reverify readiness, auth and streaming. Keep applied migrations in place and use a forward fix or the separately rehearsed restore when needed. [Render rollbacks](https://render.com/docs/rollbacks)

### Backup, restore and verify externally

With the verified TLS libpq configuration for the managed admin, take a pre-migration logical backup. For a verified empty database with no application schemas, omit the schema filters for this first backup. Store it encrypted and privately. Verify the Free plan’s available restore window and retain a private logical backup. Verify that the admin can restore object ownership through its migrator membership. Supabase Auth recovery is separate from application PostgreSQL.

```sh
umask 077
pg_dump --format=custom --schema=twiggy --schema=twiggy_meta --file="$RELEASE_BACKUP_PATH"
pg_restore --list "$RELEASE_BACKUP_PATH" > "$RELEASE_BACKUP_PATH.toc"
sha256sum "$RELEASE_BACKUP_PATH"
```

Restore into a different, authorized PostgreSQL 17 instance named `twiggy_release`, with release roles created and the two application schemas absent. Use that server's distinct TLS and operator settings. Run `pg_restore --exit-on-error --single-transaction --dbname=twiggy_release "$RELEASE_BACKUP_PATH"` to preserve ownership and ACLs, then run `node ops/release/db.ts verify` through the restored runtime role. Compare orders, statuses and all quota rows with the snapshot before an approved cutover. Keep the protected local campaign outside release operations.

From a separate network exercise host TLS, readiness, registered Auth, browser chat and internal MCP, order-status replay, restart and application rollback. Follow the [Inspector and release checklist](14-DEMO-AND-SUBMISSION.md#c22-release-checklist). Run a new live 40-intent evaluation on the release build only after separate approval and with a verified owner-scoped evidence source.
