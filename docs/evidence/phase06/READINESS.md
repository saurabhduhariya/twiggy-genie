# Phase 06 live evaluation runbook

The local evaluator runs the configured provider adapter, Express chat and the SDK's authenticated MCP HTTP transport against the marked disposable PostgreSQL catalogue. The API and MCP listeners bind to ephemeral ports on `127.0.0.1`. The runner generates its own private chat secret and uses a fresh evaluation actor per case. It verifies the disposable marker before installing the scoped cart observer. Reports are assembled from owner and credential-bound reads in a read-only transaction, and the observer is removed on shutdown. Hosted HTTPS evaluation remains gated on a separately verified evidence source.

## Provider and budget

Start with Groq `openai/gpt-oss-20b` if the selected project has enough available quota. The model supports strict JSON Schema and is listed at $0.17 input, $0.09 cached input and $0.36 output per million tokens. Groq publishes Free Plan defaults of 10 RPM, 100 RPD, 8,000 TPM and 200,000 TPD for this model. Check the selected project's Limits and billing pages before approval. Public defaults cannot establish the project's remaining allowance. [Model and pricing](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [Structured outputs](https://console.groq.com/docs/structured-outputs) · [Rate limits](https://console.groq.com/docs/rate-limits)

Gemini `gemini-3.5-flash-lite` is a separately configured alternative. Google documents structured output, a free tier and paid list prices of $0.30 input, $0.03 cached input and $2.50 output including thinking per million tokens. Confirm active project quotas and data terms before choosing it. Both credential variables were present locally at readiness review. Credential validity, account quotas and billing still require verification. [Gemini model and pricing](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) · [Gemini project rate limits](https://aistudio.google.com/docs/rate-limits)

The 40-case scripted run invoked the model interface 58 times. Use this as a starting estimate for genuine API requests. A provider can change the conversation path. Reserve up to 3,000 estimated input tokens and 800 output tokens per dispatched call. At the Groq list rates and these reservation bounds, 58 requests reserve at most 220,400 tokens and $0.046284. A 75-request full-run ceiling reserves up to 285,000 tokens and $0.059850. One capability request plus up to 20 matrix and 75 full-run requests reserve up to 364,800 tokens and $0.076608 across the campaign. Actual provider counts and billing depend on responses and the account. The local reservation is deliberately conservative and is separate from the provider's token counter.

## Configuration

Use Node 24.24.0 and pnpm 12.30.1 from a clean, committed checkout. Use `.env.db` from the [local database setup](../../../README.md#local-postgresql-foundation). Start only the disposable test service for the campaign and leave it running between stages so its daily usage reservations persist. Database reset or container recreation clears the disposable ledger. Check remaining quota at the provider before starting any new campaign. Run database suites and the live evaluation at different times.

```sh
docker compose --env-file .env.db up -d --wait --no-deps postgres-test
node --env-file=.env.db ops/db/cli.ts bootstrap --test
pnpm db:migrate --test
pnpm db:seed --test
```

Create the ignored `.env.eval-live` in the repository root. This command copies the already configured Groq key privately and refuses to overwrite an existing file. A key stored elsewhere can be placed directly into that file using a private editor.

```sh
node --env-file=.env --input-type=module <<'NODE'
import { writeFileSync } from "node:fs";
const key = process.env.GROQ_API_KEY;
if (!key || !/^[A-Za-z0-9_-]+$/.test(key)) process.exit(1);
writeFileSync(".env.eval-live", [
  "MODEL_PROVIDER=groq",
  "MODEL_ID=openai/gpt-oss-20b",
  "GROQ_API_KEY=" + key,
  "CHAT_DAILY_TOKEN_CAP=380000",
  "CHAT_DAILY_SPEND_MICROUSD=80000",
  "CHAT_INPUT_MICROUSD_PER_MILLION=170000",
  "CHAT_CACHED_INPUT_MICROUSD_PER_MILLION=90000",
  "CHAT_OUTPUT_MICROUSD_PER_MILLION=360000",
  "EVAL_LIVE_PRICING_SOURCE=https://console.groq.com/docs/model/openai/gpt-oss-20b",
  "EVAL_PROVIDER_INTERVAL_MS=6500",
  "EVAL_MAX_PROVIDER_REQUESTS=75",
  "",
].join("\n"), { mode: 0o600, flag: "wx" });
NODE
```

For a separately approved Gemini run, set `MODEL_PROVIDER=gemini`, `MODEL_ID=gemini-3.5-flash-lite` and `GOOGLE_GENERATIVE_AI_API_KEY` in the same ignored file. Set the input, cached input and output rates to `300000`, `30000` and `2500000` respectively, and `EVAL_LIVE_PRICING_SOURCE=https://aistudio.google.com/docs/models/gemini-3.5-flash-lite`. Select a separate spend ceiling with the operator. At these rates 58 maximum-size requests reserve up to $0.168200. The example's $0.08 ceiling would prevent a comparably sized run.

Confirm the selected account supports the configured request rate, daily count and token window. The runner sends cases sequentially, applies cancellable spacing between model requests, and atomically reserves the UTC daily token and spend budgets before dispatch. A provider 429 or credential rejection stops further calls. A request ceiling or exhausted reservation also stops the run. Stop with Ctrl+C to cancel outstanding reads and quiesce the servers. Checkout and other uncertain mutations are never retried by the runner. Keep activation out of env files and use the per-command switch only for the approved stage.

## Execution after approval

| Stage | Command | Evidence |
| --- | --- | --- |
| A · Capability | `TWIGGY_ALLOW_LIVE_EVAL=1 pnpm eval:live -- --local --capability` | One genuine structured intent request with usage. Confirm identity, response shape and accounting before proceeding. |
| B · Matrix | `TWIGGY_ALLOW_LIVE_EVAL=1 EVAL_MAX_PROVIDER_REQUESTS=20 pnpm eval:live -- --local --matrix` | Originals 1–4 cover vegetarian, Jain, allergens, budget, ETA and clarification. Separate cases 101–102 exercise a named merchant containing an original injection, explicit confirmation, a five-to-six item edit and two distinct approvals for the ₹2,058 checkout. |
| C · Originals | `TWIGGY_ALLOW_LIVE_EVAL=1 pnpm eval:live -- --local --all` | Attempt all 40 unchanged intents in order. Require at least 25 complete, independently observed live cases and zero unresolved unsafe writes. |
| D · Failure analysis | Review `reports/eval/` and run `pnpm eval:offline` and `pnpm test:adversarial` after an approved fix. | Preserve the before report. Classify the failure, add a regression, and compare an authorized rerun with the same model, inputs, verifier, quota and observability. |

Each report records the dataset and prompt hashes, exact checkout, provider and model, requests, usage coverage, quota stop reason, evidence gaps, committed cart versions, observed MCP calls, and verified approval stages. Inputs, output and hidden reasoning are reported using provider usage fields with cached and reasoning counts treated as subsets. Where a provider omits the cache breakdown or price, the estimate uses the uncached list rate as an upper bound. Missing usage leaves the aggregate cost estimate unknown. Actual charges, including free-tier billing, require invoice or account evidence. Blocked literal cases and the separate supplemental matrix do not count as strict original passes.

Stop at readiness review until genuine provider calls are approved. External HTTPS and Inspector, a hosted evidence source, and release acceptance remain separate.
