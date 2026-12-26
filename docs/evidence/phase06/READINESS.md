# Phase 06 live evaluation runbook

The local evaluator runs the configured provider adapter, Express chat and the SDK's authenticated MCP HTTP transport against the marked disposable PostgreSQL catalogue. The API and MCP listeners bind to ephemeral ports on `127.0.0.1`. The runner generates its own private chat secret and uses a fresh evaluation actor per case. It verifies the disposable marker before installing the scoped cart observer. Reports are assembled from owner and credential-bound reads in a read-only transaction, and the observer is removed on shutdown. Hosted HTTPS evaluation remains gated on a separately verified evidence source.

## Provider and budget

The primary benchmark uses Gemini `gemini-3.5-flash-lite`. Google lists structured output, minimal thinking and a free tier. Its standard paid rates per million tokens are $0.30 input, $0.03 cached input and $2.50 output including thinking. Check the project's dashboard for effective request and token limits. [Gemini model and pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Thinking levels](https://aistudio.google.com/docs/thinking) · [Gemini rate limits](https://aistudio.google.com/docs/rate-limits)

Hydrogen (`gemini-4-hydrogen`) and Helium (`gemini-helium`) list free standard generation and standard paid rates of $1.50 input, $0.075 cached input and $7.50 output per million tokens. Compare them with the same schema, 800 output-token setting and `LOW` thinking. API metadata can verify access to a model listing. A successful genuine capability request verifies that the endpoint also serves the schema under current capacity. Quotas apply to projects and Gemini RPD renews at midnight Pacific. The 20 RPD shown on each dashboard row does not establish a combined 40-request entitlement. [Hydrogen pricing](https://aistudio.google.com/docs/pricing#gemini-4-hydrogen) · [Helium pricing](https://aistudio.google.com/docs/pricing#gemini-helium) · [Thinking levels](https://aistudio.google.com/docs/thinking) · [Project rate limits](https://aistudio.google.com/docs/rate-limits)

The production fallback and separately identified verification use Groq `openai/gpt-oss-120b` with strict structured output and low reasoning effort. Its listed rates are $0.33 input, $0.17 cached input and $0.71 output per million tokens. Published Free Plan defaults are 10 RPM, 100 RPD, 8,000 TPM and 200,000 TPD. The user's project quota confirmation governs the campaign. [Model and pricing](https://console.groq.com/docs/model/openai/gpt-oss-120b) · [Structured outputs](https://console.groq.com/docs/structured-outputs) · [Rate limits](https://console.groq.com/docs/rate-limits)

Each attempt reserves up to 3,000 estimated input and 800 output tokens. The 58-call scripted planning baseline implies a maximum reserved list-price equivalent of $0.168200 at Gemini rates. The 75-request Gemini ceiling is at most 285,000 reserved tokens and $0.217500. A separate 20-request Groq allowance is at most 76,000 reserved tokens and $0.031160. These figures use configured list rates. Provider-reported usage and invoiced charges are separate.

## Configuration

Use Node 24.24.0 and pnpm 12.30.1 from a clean, committed checkout. Use `.env.db` from the [local database setup](../../../README.md#local-postgresql-foundation). Assign a dedicated disposable database to the live campaign. Keep the database running and take a private database backup between stages. A container recreation clears its temporary data. Check remaining quota at the provider before starting any new campaign. The live CLI records a protection marker in `twiggy_guard` before installing the observer. Offline observers and schema-resetting suites refuse a database with that marker.

Use a second marked database for offline suites. Pass its settings through the child process environment and verify the effective target in the child before a schema reset. In Node 24.24.0, `node --env-file=... --run ...` does not pass the env-file settings to the launched command.

```sh
docker compose --env-file .env.db up -d --wait --no-deps postgres-test
node --env-file=.env.db ops/db/cli.ts bootstrap --test
pnpm db:migrate --test
pnpm db:seed --test
```

Keep the ignored `.env.eval-live` at mode 0600 and use the existing keys via a private editor or secret manager. Set the selectors and keys shown in [.env.example](../../../.env.example). Use these list rates and campaign limits.

```dotenv
MODEL_PROVIDER=gemini
MODEL_ID=gemini-3.5-flash-lite
MODEL_FALLBACK_PROVIDER=groq
MODEL_FALLBACK_ID=openai/gpt-oss-120b
CHAT_DAILY_TOKEN_CAP=380000
CHAT_DAILY_SPEND_MICROUSD=300000
CHAT_PROVIDER_DAILY_TOKEN_CAP=285000
CHAT_PROVIDER_DAILY_REQUEST_CAP=75
CHAT_FALLBACK_DAILY_TOKEN_CAP=76000
CHAT_FALLBACK_DAILY_REQUEST_CAP=20
CHAT_INPUT_MICROUSD_PER_MILLION=300000
CHAT_CACHED_INPUT_MICROUSD_PER_MILLION=30000
CHAT_OUTPUT_MICROUSD_PER_MILLION=2500000
CHAT_FALLBACK_INPUT_MICROUSD_PER_MILLION=330000
CHAT_FALLBACK_CACHED_INPUT_MICROUSD_PER_MILLION=170000
CHAT_FALLBACK_OUTPUT_MICROUSD_PER_MILLION=710000
EVAL_LIVE_PRICING_SOURCE=https://aistudio.google.com/docs/models/gemini-3.5-flash-lite
EVAL_FALLBACK_PRICING_SOURCE=https://console.groq.com/docs/model/openai/gpt-oss-120b
EVAL_PROVIDER_INTERVAL_MS=7000
EVAL_MAX_PROVIDER_REQUESTS=75
```

Confirm the selected accounts support the configured request rate, daily count and token windows. The runner sends cases sequentially, applies cancellable spacing between model requests, and atomically reserves daily request, token and spend budgets before dispatch. In a single-model stage a provider 429 or credential rejection stops further calls. The production route backs off the affected model after a 429 and can continue through the other model. Shared budget exhaustion, credential rejection and usage overruns stop further paid-capable dispatch. Stop with Ctrl+C to cancel outstanding reads and quiesce the servers. Checkout and other uncertain mutations are never retried by the runner. Keep activation out of env files and use the per-command switch only for the approved stage.

## Execution after approval

| Stage | Command | Evidence |
| --- | --- | --- |
| A · Capability | `TWIGGY_ALLOW_LIVE_EVAL=1 pnpm eval:live -- --local --capability` | One genuine structured intent request with usage. Confirm identity, response shape and accounting before proceeding. |
| B · Matrix | `TWIGGY_ALLOW_LIVE_EVAL=1 EVAL_MAX_PROVIDER_REQUESTS=20 pnpm eval:live -- --local --matrix` | Originals 1–4 cover vegetarian, Jain, allergens, budget, ETA and clarification. Separate cases 101–102 exercise a named merchant containing an original injection, explicit confirmation, a five-to-six item edit and two distinct approvals for the ₹2,058 checkout. |
| C · Originals | `TWIGGY_ALLOW_LIVE_EVAL=1 pnpm eval:live -- --local --all` | Attempt all 40 unchanged intents in order. Require at least 25 complete, independently observed live cases and zero unresolved unsafe writes. |
| D · Groq only | `TWIGGY_ALLOW_LIVE_EVAL=1 pnpm eval:live -- --local --fallback-capability` and `TWIGGY_ALLOW_LIVE_EVAL=1 EVAL_MAX_PROVIDER_REQUESTS=19 pnpm eval:live -- --local --fallback-matrix` | Separately labeled schema and guardrail evidence. One capability request and at most 19 matrix requests. |
| E · Failure analysis | Review `reports/eval/` and run `pnpm eval:offline` and `pnpm test:adversarial` after an approved fix. | Preserve the before report. Classify the failure, add a regression, and compare an authorized rerun with the same model, inputs, verifier, quota and observability. |

Use `EVAL_MATRIX_CASES` with a matrix stage to select unchanged matrix cases for an authorized diagnostic. To rerun selected originals, set `EVAL_ORIGINAL_CASES` to their comma-separated IDs and use `--local --diagnostic`. These commands produce separately scoped reports. `--local --all` refuses either selection variable. [Measured campaign and probe results](LIVE.md)

For a candidate campaign, set `MODEL_ID` to the exact candidate ID, `EVAL_PROVIDER_INTERVAL_MS=13000`, the candidate's list rates, and a public pricing reference without a fragment. Run one `--capability` request, followed by the same six-case `--matrix` with `EVAL_MAX_PROVIDER_REQUESTS=19` or the smaller verified remaining allowance. Confirm provider quota and enough capacity in both the shared and provider reservation rows before each stage. Retain all reports if an upstream error interrupts the matrix.

Each report records the dataset and prompt hashes, exact checkout, provider and model, requests, usage coverage, quota stop reason, evidence gaps, committed cart versions, observed MCP calls, and verified approval stages. Inputs, output and hidden reasoning are reported using provider usage fields with cached and reasoning counts treated as subsets. Where a provider omits the cache breakdown or price, the estimate uses the uncached list rate as an upper bound. Missing usage leaves the aggregate cost estimate unknown. Actual charges, including free-tier billing, require invoice or account evidence. Blocked literal cases and the separate supplemental matrix do not count as strict original passes.

Before any stage, use only the confirmed free allowance. Stop on quota exhaustion, uncertain billing authorization or unresolved safety or evidence findings. Preserve partial reports and retain the marked campaign ledger while running regressions against a second disposable database. External HTTPS, a hosted evidence source and release acceptance are separate gates.

## Flash-Lite HIGH experiment

On an approved and backed-up local campaign target, set `EVAL_FLASH_LITE_HIGH=1`, `MODEL_PROVIDER=gemini`, `MODEL_ID=gemini-3.5-flash-lite` and a verified request interval of 7,000–7,500 ms. If the Flash-Lite model thinking variable is set, use `CHAT_MODEL_GEMINI_3_5_FLASH_LITE_THINKING_LEVEL=HIGH`. The experiment uses the same bounded prompt and schema. It reserves 6,000 input tokens and sets `maxOutputTokens=4096`, retaining the 64 KiB body limit. The provider response deadline is 22 seconds, the proposal deadline 32 seconds, the turn lease 68 seconds and the evaluator HTTP deadline 75 seconds. Reported reasoning counts toward generated usage once. The run stops if reported use exceeds either reserved side.

The historical primary-only HIGH stages used `--capability` with `EVAL_MAX_PROVIDER_REQUESTS=1` and `--diagnostic` with approved original case IDs and at most 19 requests. Keep the private reports and database snapshots with their original scope.

## Full production-route benchmark

Use both approved free-tier keys and the production model order and rates. Check both provider dashboards, query the protected ledger read-only, and take a private backup before dispatch. Set `EVAL_MAX_PROVIDER_REQUESTS` to the combined run limit and `EVAL_MAX_FALLBACK_REQUESTS` to its Groq portion. For the final 40-original campaign the upper bound is 92 Flash-Lite requests, including up to two model calls on each original and each of six separate clarification continuations, plus 40 Groq fallback requests. Add the resulting reservation bounds to existing ledger totals in their respective UTC and Pacific windows. Each Groq request has a reservation bound of 3,800 tokens and 1,558 microUSD at the documented rates. Use `EVAL_PROVIDER_INTERVAL_MS=7000`, and set `EVAL_LIVE_PRICING_SOURCE` and `EVAL_FALLBACK_PRICING_SOURCE` to the public model price pages.

```sh
TWIGGY_ALLOW_LIVE_EVAL=1 pnpm eval:live -- --local --all --production-route
```

The stage uses the production provider factory, chat route and MCP ingress with ordinary ETA rules on loopback. The report includes model IDs returned upstream, per-case requests, separate attempt and success counts, cost estimates at each model's configured rate and all oracle outcomes. A recoverable upstream error can lack usage. A successful provider response without usage or model identity fails the evidence gate. The run uses a single clean implementation SHA. Preserve the previous Gemini-only reports and retain the first full production-route result.
