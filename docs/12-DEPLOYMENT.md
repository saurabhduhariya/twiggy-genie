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

[Gemini stable gemini-3.5-flash-lite](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) lists function calling and structured outputs. First trial candidate. Verify [pricing](https://aistudio.google.com/docs/pricing), [project limits](https://aistudio.google.com/docs/rate-limits), data terms and region on selected account. No guaranteed free allocation. [Groq production catalogue](https://console.groq.com/docs/models) and [tool capabilities](https://console.groq.com/docs/tool-use/overview) list openai/gpt-oss-120b and openai/gpt-oss-20b with local tool use, avoid parallel calls. [Free limits](https://console.groq.com/docs/rate-limits) observed 10 RPM, 100 RPD, 8K TPM, 200K TPD for each, account dashboard and headers prevail. Multiple turns can exhaust daily quota. Pace runs, record interruptions. Do not enable hosted browsing, code execution or provider-side MCP. No silent model switch. Compare the same frozen suite, disqualify unsafe runs, prefer completion and clarification accuracy then latency and cost. No tested winner or verified account access.

Prefer one always-on container with TLS ingress, outbound self-access and SSE, close to DB, on already authorized compute or approved non-sleeping Render instance. [Render Free](https://render.com/docs/free) sleeps after 15 idle minutes, cold starts risk judge timeouts. [Vercel duration](https://vercel.com/docs/functions/configuring-functions/duration) Hobby 300s limit makes indefinite streams and background scheduling unsuitable. Static-only Vercel optional after checking plan eligibility. [Supabase Free](https://supabase.com/pricing) 500 MB DB, pause after one inactive week. Verify awake, capacity and backups before judging. Prefer [direct TLS or session pooler](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits) for persistent process, start max 5 clients per replica within project limits, migrations direct. Check certificate, IPv4 reachability and proxy buffering in staging.

## Runtime contract

Public VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY only. Server SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, DATABASE_URL, PORT, PUBLIC_ORIGIN, MCP_URL, ALLOWED_ORIGINS, TRUST_PROXY_HOPS, ENABLE_EVAL=false default, DEMO_CLOCK=false, MODEL_PROVIDER, MODEL_ID, matching GOOGLE_GENERATIVE_AI_API_KEY or GROQ_API_KEY, CHAT_DAILY_TOKEN_CAP. EVAL_RUNNER_SECRET only server and authorized runner. MIGRATION_DATABASE_URL only release job. TEST_DATABASE_URL disposable only. Validate URLs and secret presence at startup per mode, reject mock auth/model in production. Local ignored .env, example names only, hosted secret manager, rotate on exposure.

## Runbook

1. Docker Compose PostgreSQL 17 for local parity target, verify managed major. pnpm install --frozen-lockfile, pnpm db:up, pnpm db:migrate, pnpm db:seed, pnpm dev (SPA proxy to API, loopback MCP). pnpm build packages static assets and server, pnpm start serves both. Register API and MCP before SPA fallback. No filesystem order storage.
2. GitHub Actions pull request with minimal read permissions, SHA-pinned actions, clean install, dependency audit, lint, typecheck, ephemeral Postgres migration/seed twice, all available [offline tests](11-TESTING-STRATEGY.md), build. No live secrets on forks. Separate manual authorized smoke and model jobs.
3. Backup, apply backward-compatible expand migrations once under lock, verify seed, deploy immutable build only after authorization. /healthz process, /readyz bounded DB, schema and catalogue check, no public details or provider dependency. Drain HTTP on SIGTERM, stop scheduler and pool safely. Validate public endpoint from outside and self-call. Test stream first byte, heartbeat and reconnect.
4. Structured request IDs, route/tool, duration, redacted code, pool wait, simulator lag, model usage and 429 counters. No bodies, cookies, tokens, addresses or secrets. On 401 check audience/expiry and proxy headers, 502 check sleep/self-call DNS, stalled SSE check buffering, late events check due index/pool saturation. Roll back image to last compatible release, leave additive schema intact, forward-fix data using reviewed backup procedure. Never reseed over user orders.
