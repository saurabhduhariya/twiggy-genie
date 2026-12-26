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
