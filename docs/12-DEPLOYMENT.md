# Build and operations

```mermaid
flowchart LR
  Clients -->|TLS| Edge[Public HTTPS ingress]
  Edge --> App[Always-on Node container]
  App -->|remote self-call| Edge
  App -->|TLS pool| PG[(Supabase PostgreSQL)]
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

Prefer one always-on container with TLS ingress, outbound self-access and SSE, close to DB, on already authorized compute or approved non-sleeping Render instance. [Render Free](https://render.com/docs/free) sleeps after 15 idle minutes, cold starts risk judge timeouts. [Vercel duration](https://vercel.com/docs/functions/configuring-functions/duration) Hobby 300s limit makes indefinite streams and background scheduling unsuitable. Static-only Vercel optional after checking plan eligibility. [Supabase Free](https://supabase.com/pricing) 500 MB DB, pause after one inactive week. Verify awake, capacity and backups before judging. Prefer [direct TLS or session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits) for persistent process, start max 5 clients per replica within project limits, migrations direct. Check certificate, IPv4 reachability and proxy buffering in staging.

## Runtime contract

Expose only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the browser build. Server configuration uses `.env.example` or a secret manager. Set `MODEL_PROVIDER=gemini`, `MODEL_ID=gemini-3.5-flash-lite`, `MODEL_FALLBACK_PROVIDER=groq`, `MODEL_FALLBACK_ID=openai/gpt-oss-120b`, `GOOGLE_GENERATIVE_AI_API_KEY` and `GROQ_API_KEY`. Configure the `CHAT_PROVIDER_*` and `CHAT_FALLBACK_*` daily limits, the shared `CHAT_DAILY_*` limits and the appropriate list rates. Migration 006 adds operational provider counters and retains all reservations already made in the shared ledger. The daily reservation is scoped to this database. Provider accounts may have consumption from other clients.

To configure the ordered form, set `CHAT_MODEL_ORDER=gemini-3.5-flash-lite,openai/gpt-oss-120b`, the shared `CHAT_DAILY_*` ceilings, the aggregate `CHAT_GEMINI_DAILY_*` and `CHAT_GROQ_DAILY_*` caps, and the per-model caps and list rates shown in [.env.example](../.env.example). Migration 007 adds model reservations and 429 backoff state. Existing provider and shared ledger rows continue to enforce their original windows. Model rows count only reservations made after the migration, so consult provider quotas for prior or external usage.

Keep `EVAL_RUNNER_SECRET` scoped to the server and authorized evaluator. Use `MIGRATION_DATABASE_URL` for migrations and `TEST_DATABASE_URL` only for marked disposable tests. `--local --all --production-route` uses the production provider factory and the real chat and MCP routes. Single-model stages select via `MODEL_ID` or the fallback selectors. [Live runbook](evidence/phase06/READINESS.md)

Migration 008 supports the 68-second production turn lease. Flash-Lite reserves 6,000 input and 4,096 generated tokens per request and has a 22-second response deadline. Groq retains a 3,000-input ceiling, 800 generated tokens and a 4.3-second response deadline. The proposal deadline is 32 seconds for the whole route. The production browser and live evaluator each use a 75-second chat deadline. Set the ingress timeout to accommodate that window and allow streaming. A disconnected read or proposal is cancelled. A mutation already sent to MCP is reconciled through the owner-bound receipt and is never replayed. Approval and credential expiry rules still apply within the turn lease.

## Runbook

1. Docker Compose PostgreSQL 17 for local parity target, verify managed major. pnpm install --frozen-lockfile, pnpm db:up, pnpm db:migrate, pnpm db:seed, pnpm dev (SPA proxy to API, loopback MCP). pnpm build packages static assets and server, pnpm start serves both. Register API and MCP before SPA fallback. No filesystem order storage.
2. GitHub Actions pull request with minimal read permissions, SHA-pinned actions, clean install, dependency audit, lint, typecheck, ephemeral Postgres migration/seed twice, all available [offline tests](11-TESTING-STRATEGY.md), build. No live secrets on forks. Separate manual authorized smoke and model jobs.
3. Backup, apply backward-compatible expand migrations once under lock, verify seed, deploy immutable build only after authorization. /healthz process, /readyz bounded DB, schema and catalogue check, no public details or provider dependency. Drain HTTP on SIGTERM, stop scheduler and pool safely. Validate public endpoint from outside and self-call. Test stream first byte, heartbeat and reconnect.
4. Structured request IDs, route/tool, duration, redacted code, pool wait, simulator lag, model usage and 429 counters. No bodies, cookies, tokens, addresses or secrets. On 401 check audience/expiry and proxy headers, 502 check sleep/self-call DNS, stalled SSE check buffering, late events check due index/pool saturation. Roll back image to last compatible release, leave additive schema intact, forward-fix data using reviewed backup procedure. Never reseed over user orders.

## C22 release runbook

Run hosted commands only after separate approval for the release, registry and resources.

### Hosting and network

Use one Render Starter image-backed web service and one Render Basic PostgreSQL **17** database in the same region. One image serves the React SPA, REST, MCP, Genie and the order simulator. Supabase Auth supplies registered identity. Render terminates public TLS. External MCP uses the canonical origin's /mcp. Genie uses the same SDK handler over `http://127.0.0.1:10000/mcp`. The internal Host is admitted only from a loopback socket using a turn-bound delegated bearer while a public origin is configured. [Render web services](https://render.com/docs/web-services) · [Image deployment](https://render.com/docs/deploying-an-image)

Budget **$14.50/month** at list prices for one $7 Starter web service and a $7.50 Basic database with 5 GB storage. Supabase Auth can use a qualifying Free project. SMTP, registry costs, egress, overages, taxes and model usage are separate. Start with one app replica, 0.5 CPU and 512 MB. Free Render compute sleeps and free databases expire. [Render prices](https://render.com/pricing) · [Database pricing](https://render.com/hosting/postgresql) · [Supabase prices](https://supabase.com/pricing)

Use the database's external DNS name with `sslmode=verify-full`. Render's internal database certificate is self-signed. Limit external access to the operator IP and the service's dashboard-listed egress CIDRs. The ranges are shared, so retain TLS and credential checks. The runtime pool allows five connections and has 1-second connect and statement limits. Readiness is bounded to two seconds. Verify actual egress and latency on the authorized host. [Render database networking](https://render.com/docs/postgresql-creating-connecting) · [Outbound ranges](https://render.com/docs/outbound-ip-addresses)

Forward the canonical public Host unchanged. Use same-origin REST, chat and order SSE. For additional proxy layers, disable buffering and caching for chat SSE, order SSE and MCP. Allow at least 90 seconds for upstream chat reads and verify early frames over HTTPS. Order SSE uses heartbeats and replay by `Last-Event-ID`. Check /readyz for deployment readiness and /healthz for liveness. Keep the graceful shutdown window at least 30 seconds and exercise reconnect across restart. Use one replica for the in-process rate limiters. Keep `TRUST_PROXY_HOPS=0` until the trusted ingress chain is demonstrated. That default can group public mint traffic behind the proxy. Only allow verified additional browser origins. Inspector can use its local proxy. Keep access and application logs free of credentials, request bodies and address details. [Render deploy lifecycle](https://render.com/docs/deploys)

### Managed database and Auth

In Render, select PostgreSQL **17**, database **twiggy_release**, and a dedicated managed admin. Initially allow the operator IP. Use a PostgreSQL 17 client for administration. The app never receives admin or migration credentials. The release commands require the exact TLS hostname, database name and role. They refuse a disposable database marker. The migrator owns both private schemas. Runtime can use only the explicitly granted projections and commerce operations.

| Operator variable | Value |
| --- | --- |
| `RELEASE_DATABASE_HOST` | Exact external PostgreSQL DNS name |
| `RELEASE_ADMIN_DATABASE_URL` | Managed admin URL on `/twiggy_release?sslmode=verify-full`, bootstrap only |
| `MIGRATION_DATABASE_URL` | Dedicated `twiggy_migrator` URL with the same host, database and TLS |
| `DATABASE_URL` | Dedicated `twiggy_runtime` URL with the same host, database and TLS |

Set libpq `PGHOST=$RELEASE_DATABASE_HOST`, `PGPORT=5432`, `PGDATABASE=twiggy_release`, `PGUSER` to the managed admin, `PGSSLMODE=verify-full` and `PGSSLROOTCERT` to a trusted CA bundle. Keep a private mode-0600 `PGPASSFILE`. Supply strong, distinct SCRAM passwords at the role script's secure prompts. Use the role script on initial provisioning. Use deliberate rotation for existing credentials. Leave application schemas outside any managed data API.

```sh
pnpm install --frozen-lockfile
psql -X -v ON_ERROR_STOP=1 -f ops/release/roles.sql
node ops/release/db.ts bootstrap
node ops/release/db.ts migrate
node ops/release/db.ts seed
node ops/release/db.ts verify
```

Verify the eight ledger checksums and 120/3,000 persisted catalogue digest through the runtime role. Seed validates all 40 original intents and rejects conflicting rows. Before later releases, back up first, apply only reviewed migrations, and use `verify` for the existing catalogue.

In the approved Supabase project, enable Email/password and confirmation, set Site URL to the canonical HTTPS origin, and allow the exact /reset destination and approved confirmation redirect. Configure production SMTP for external signups. Test signup, verification, sign-in, refresh, password recovery and logout with dedicated test accounts. Build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for that same project. The browser needs only the public key. [Supabase redirects](https://supabase.com/docs/guides/auth/redirect-urls) · [Auth email setup](https://supabase.com/docs/guides/auth/auth-smtp)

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

Build from the approved clean checkout with the public Auth settings exported. The Dockerfile pins the base digest, pnpm and frozen dependencies. The non-root runtime carries the built SPA, server and migration files. Store the image archive outside the repo. CI builds a smoke image with inert public Auth values.

```sh
test -z "$(git status --porcelain)"
release_sha="$(git rev-parse HEAD)"
image="ghcr.io/saurabhduhariya/twiggy-genie:$release_sha"
docker build --platform linux/amd64 --tag "$image" \
  --build-arg "RELEASE_SHA=$release_sha" \
  --build-arg VITE_SUPABASE_URL --build-arg VITE_SUPABASE_PUBLISHABLE_KEY .
bash ops/release/smoke-image.sh "$image"
umask 077
docker save "$image" | gzip -n > "$RELEASE_ARCHIVE_PATH"
sha256sum "$RELEASE_ARCHIVE_PATH"
```

With registry and deployment approval, configure a private pull credential, select an image-backed web service, disable auto-deploy, set /readyz as the health path and apply the runtime settings. Use the image default command. Publish and pin the manifest digest. Keep both the new digest and last verified digest available.

```sh
docker push "$image"
docker pull "$image"
RELEASE_IMAGE_DIGEST="$(docker image inspect "$image" |
  jq -er '.[0].RepoDigests[] | select(startswith("ghcr.io/saurabhduhariya/twiggy-genie@sha256:"))')"
```

Set that digest when creating the first service. For later deploys and rollback use a privately supplied scoped `RENDER_API_TOKEN` and the approved `RENDER_SERVICE_ID`. Keep auto-deploy disabled for both operations. API commands return the new deploy ID. Wait for live status and verify the resolved digest.

```sh
jq -nc --arg imageUrl "$RELEASE_IMAGE_DIGEST" '{imageUrl:$imageUrl}' |
  curl -fsS -X POST --header @<(printf 'Authorization: Bearer %s\n' "$RENDER_API_TOKEN") \
    -H 'Content-Type: application/json' --data-binary @- \
    "https://api.render.com/v1/services/$RENDER_SERVICE_ID/deploys" | jq '{id,status}'
```

For rollback set `RENDER_PREVIOUS_DEPLOY_ID` from the service's Deploys list. Use the last verified deploy whose image supports the applied migration history. Review saved environment values before rolling back. Keep additive migrations installed. Use a forward fix or rehearsed restore to a separate database if an older image cannot pass readiness. [Deploy endpoint](https://api-docs.render.com/reference/create-deploy) · [Rollback endpoint](https://api-docs.render.com/reference/rollback-deploy)

```sh
jq -nc --arg deployId "$RENDER_PREVIOUS_DEPLOY_ID" '{deployId:$deployId}' |
  curl -fsS -X POST --header @<(printf 'Authorization: Bearer %s\n' "$RENDER_API_TOKEN") \
    -H 'Content-Type: application/json' --data-binary @- \
    "https://api.render.com/v1/services/$RENDER_SERVICE_ID/rollback" | jq '{id,status}'
```

### Backup, restore and verify externally

With the verified TLS libpq configuration for the managed admin, take a pre-migration logical backup. Store it encrypted and privately. Enable the selected managed backup and recovery controls. Supabase Auth recovery is separate from application PostgreSQL.

```sh
umask 077
pg_dump --format=custom --schema=twiggy --schema=twiggy_meta --file="$RELEASE_BACKUP_PATH"
pg_restore --list "$RELEASE_BACKUP_PATH" > "$RELEASE_BACKUP_PATH.toc"
sha256sum "$RELEASE_BACKUP_PATH"
```

Restore into a different, authorized PostgreSQL 17 instance named `twiggy_release`, with release roles created and the two application schemas absent. Use that server's distinct TLS and operator settings. Run `pg_restore --exit-on-error --single-transaction --dbname=twiggy_release "$RELEASE_BACKUP_PATH"` to preserve ownership and ACLs, then run `node ops/release/db.ts verify` through the restored runtime role. Compare orders, statuses and all quota rows with the snapshot before an approved cutover. Keep the protected local campaign outside release operations.

From a separate network exercise host TLS, readiness, registered Auth, browser chat and internal MCP, order-status replay, restart and application rollback. Follow the [Inspector and release checklist](14-DEMO-AND-SUBMISSION.md#c22-release-checklist). Run a new live 40-intent evaluation on the release build only after separate approval and with a verified owner-scoped evidence source.
