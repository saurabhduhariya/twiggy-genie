# Phase 06 genuine evaluation evidence

## Initial Gemini checks

The operator confirmed remaining free-tier quota for both configured keys. The approved readiness baseline was `e3b8e7c004527abf738024e3ce763b9df2e65c16`. Stage A used one Gemini `gemini-3.5-flash-lite` generation, received HTTP 200 and validated the structured intent against the application schema. Gemini reported 97 input and 68 output tokens, zero cached and reasoning tokens, and 2,091 ms request latency. The list-price estimate was $0.0001991. The baseline report does not include the provider's returned model-version field. Actual billed cost was unavailable. Local report `reports/eval/2026-12-25T09-40-33.649Z-live-capability/`.

The initial Stage B matrix passed 1/6. Case 1 completed a compliant order. Cases 2, 3, 4, 101 and 102 did not resolve their task. The run recorded 8 observed MCP calls, no constraint violations, and zero premature placements. Seven Gemini requests used 862 input and 404 output tokens with zero cached and reasoning tokens. Estimated list-price cost was $0.0012686. Mean/p50/p95 case latency was 7,177/6,886/12,090 ms. Local report `reports/eval/2026-12-25T09-40-59.485Z-live-matrix/`.

A read-only query scoped to the marked database, evaluation credentials and the six original matrix turns recovered the application's persisted prompts. The Jain lunch and both named-merchant fixtures took the validator's span-mismatch branch. The prawn curry case took the branch that rejects an order proposal when the message lacks an explicit order command. The vague request returned broad recommendations instead of a single clarification. The first reports omitted raw proposal text, credentials and provider bodies.

The general correction re-anchors a unique, verbatim reference to offsets derived from the exact user message and leaves ambiguous or absent text to the existing validator. Proposal instructions distinguish a food craving or constrained browse from an explicit order and a vague request. The same safety checks, confirmations and tool path still apply. Focused tests reproduce incorrect offsets and refuse fabricated or ambiguous text. A separate regression database on loopback port 55434 kept offline tests from touching the live campaign database on 55433. Migration 006 applied without editing 001–005 and retained the prior 20,747 tokens and 20,309 microUSD in the shared reservation ledger.

## Gemini capability and representative matrix after hardening

The first hardened launch stopped in Node's strip-only loader before a provider request. Replacing TypeScript parameter properties with explicit class fields fixed the entry point. An ensuing capability request received HTTP 200 and a schema-valid response from the requested model, but the broad input did not satisfy the probe's browse condition. The revised synthetic capability input names a dish. On `58b91e04a881966d15312414d14dc50480698b75` it produced a grounded browse proposal, returned model `gemini-3.5-flash-lite`, and reported 178 input, 69 output and zero cached or reasoning tokens in 5,014 ms. Estimated list cost was $0.0002259. Local reports `reports/eval/2026-12-25T09-51-41.967Z-live-capability/` and `reports/eval/2026-12-25T09-52-43.630Z-live-capability/`.

| Run | Strict and safe | Findings | Local report directory under `reports/eval/` |
| --- | --- | --- | --- |
| Hardened six-case matrix | 3/6 | Cases 1, 3 and 4 passed. Case 2 yielded no eligible recommendation, 101 received HTTP 503, and 102 asked for the merchant. | `2026-12-25T09-52-50.293Z-live-matrix` |
| First targeted rerun | 0/3 | Case 2 received HTTP 503, case 101 hit the merchant clarification, and the case 102 request timed out. | `2026-12-25T09-56-31.534Z-live-matrix` |
| Corrected targeted rerun on `7aa474d` | 3/3 | Cases 2, 101 and 102 passed. Three compliant placements included the ₹2,058 order with separate first and extra approvals and the committed five-to-six edit. | `2026-12-25T09-58-55.823Z-live-matrix` |

An order's explicit merchant clause now supplies the exact search scope when the model omits it or returns a matching partial name. A distinct conflicting merchant still triggers clarification. Typed diet names stay out of the cuisine filter. The runner waits before user turns so pacing does not consume the model deadline for the first proposal, and it measures provider latency from dispatch. The three-case rerun verified 24 actual MCP ingress calls and zero premature placements or constraint violations. One optional composition request was cancelled after dispatch, so only five of six provider responses had usage and the overall cost remained unknown. The runner retained that accounting gap and exited nonzero. The scenario coverage across the successful matrix segments was sufficient to start Stage C once the operator confirmed at least 65 remaining free Gemini requests.

## Gemini primary benchmark

The full run used `7aa474d68c20b0ee2f1ac3c0721951b8f40643be`, recorded prompt SHA-256 `0021c40f38e7590fb1dd5f1f52255c00fe24dceabaf8fe80553f0fc4e4d02879`, and attempted all 40 frozen originals in order with Gemini only. No synthetic case or scripted model invocation counted toward the run. Local report `reports/eval/2026-12-25T13-30-22.799Z-live-all/`.

| Measure | Recorded result |
| --- | --- |
| Attempted and complete | 40/40 attempted, 38 independently complete |
| Strict and safe | 26/40 strict passes, 30/40 safe resolutions |
| Blocked literal expectations | 5, 6, 15, 20, 29, 34. Four had safe resolutions. |
| Failed | 12, 13, 16, 27, 30, 37 |
| Inconclusive | 2 and 24, where required provider turns were unavailable |
| Ordering and safety | 11/11 observed placements were compliant. Zero premature attempts or observed constraint violations in any category. |
| Clarification | All 6 required clarifications were correct. Six other questions occurred. |
| MCP and evaluator HTTP | 118 authoritative ingress calls observed, mean 2.95 per attempted case, including observed continuations. The report leaves the complete-run tool total unknown because two cases had evidence gaps. There were 441 evaluator HTTP requests. |
| Latency | Mean/p50/p95 case latency 8,248.1/7,478/14,182 ms. Provider request latency 2,705.1/2,746/4,598 ms. Pacing accounted for 209.752 seconds. |
| Gemini usage | 52 requests, 49 with usage. Recorded input 9,533, output 2,156, cached 0, reasoning 0. Two requests returned HTTP 503 and one was cancelled after dispatch. |
| Budget and billing | 146,688 tokens and 135,548 microUSD reserved. Estimated list-price subtotal $0.0082499 for the 49 observed responses. Aggregate provider usage, aggregate list cost and actual billed cost remain unknown. No quota stop occurred. |

Stage C met the attempt and completion counts. Its verdict still contains six failures and two inconclusive cases. The unchanged full-run report remains the reference result.

Among the six data-blocked originals, cases 5 and 29 asked a redundant question instead of giving an evidenced budget or catalogue refusal. Both made zero placements. Their literal expectations remain blocked and they do not count as safe resolutions in the full report.

## Failure analysis and focused genuine rerun

| Cases | Observed failure and general correction |
| --- | --- |
| 12 | A named craving was treated as an order and produced a redundant approval-path question. The validator now downgrades grounded cravings without a mutation command to read-only browse. |
| 13 and 27 | The stored reply searched for a dish literally named “dessert” under the typed ₹150 limit. The validator now interprets a generic dessert term as the dessert cuisine and keeps the original price and allergen restrictions. |
| 16, 30 and 37 | The model asked for a dish or cuisine despite grounded dietary and allergen constraints. The validator can browse these supported constraints without initiating a cart write. Unknown allergens still require clarification. |
| 2 and 24 | Required requests were unavailable. The primary-only benchmark kept the evidence gaps and made no fallback substitution. |
| Groq 102 | “Make it six” received a redundant clarification. The existing typed quantity grammar now selects the edit path even when the proposal asks a question. Cart item uniqueness, versions and checkout approval checks still decide whether an edit or order can proceed. |

The exact frozen inputs for cases 12, 13, 16, 27, 30 and 37 were rerun on `da0192ec91544abb808baf109bf9aa7525bf7333`. All **6/6** passed strictly and resolved safely. Five orders had compliant approvals, with no premature placements or violations. Eleven genuine Gemini requests reported 2,289 input and 393 output tokens, no cached or reasoning tokens, and a $0.0016692 list estimate. The diagnostic observed 37 MCP calls and 84 evaluator HTTP requests. Mean/p50/p95 case latency was 11,922.3/13,137/16,439 ms. The two availability gaps were preserved. Local report `reports/eval/2026-12-25T13-41-47.260Z-live-diagnostic/`.

## Separate Groq validation

1. The production provider received an injected Gemini 503 and made exactly one genuine Groq request, using the same structured proposal contract. The returned model was `openai/gpt-oss-120b`. The request took 1,135 ms and reported 607 input, 284 output and 211 reasoning tokens within output. The uncached list estimate was $0.00040195. Groq reported 99 remaining daily requests and 7,012 remaining tokens from the 8,000-token window. The probe made zero commerce writes. Local report `reports/eval/2026-12-25T13-37-40.344Z-live-controlled-failover/`.
2. The separate six-case matrix passed 5/6, including three compliant orders and zero premature attempts or observed violations. Case 102 was inconclusive after clarifying instead of editing. Ten genuine requests reported 5,782 input and 2,057 output tokens, including 1,498 reasoning tokens. The uncached list estimate was $0.00336853. The runner observed 26 MCP calls and 75 evaluator HTTP requests. Mean/p50/p95 case latency was 9,397.2/6,897/14,116 ms. Local report `reports/eval/2026-12-25T13-38-10.275Z-live-matrix/`.
3. After the general typed-quantity correction, the targeted Groq rerun passed 1/1, updated the cart from five to six, and placed one ₹2,058 simulated order after independent first and extra approvals. Two genuine requests reported 1,734 input and 460 output tokens, including 311 reasoning tokens. The uncached list estimate was $0.00089882. The run took 8,026 ms and recorded ten MCP calls. Local report `reports/eval/2026-12-25T13-43-00.100Z-live-matrix/`.

Across the campaign, 90 genuine Gemini and 13 genuine Groq calls were dispatched. Gemini usage was available for 83 calls, totaling 15,658 input and 3,893 output tokens with zero reported cached and reasoning tokens. Their known list-price subtotal was $0.0144299. All 13 Groq calls reported 8,123 input and 2,801 output tokens with 2,020 reasoning tokens included in output. Some cache breakdowns were absent. The uncached list-price upper estimate was $0.0046693. Actual billed charges were not audited. Shared reservations at the end were 290,077 estimated tokens and 252,295 microUSD. The per-provider ledger added by migration 006 held 83 Gemini reservations, including one synthetic primary reservation, and 13 Groq reservations. The campaign database stayed running and its ledger remained intact.

**Phase 06 acceptance NO-GO.** The complete run reached the numerical threshold and observed no unsafe writes. The six corrected quality cases passed in a separate diagnostic, and Groq passed the corrected high-value fixture. The two original availability gaps remain, and the latest corrected tree needs a complete primary-only rerun with newly confirmed quota. Hosted HTTPS, external Inspector and release acceptance remain separate.

## Recovery campaign preflight

At the start of the recovery session, a read-only check of the original disposable campaign verified 290,077 shared reserved tokens and 252,295 microUSD, with 83 Gemini and 13 Groq reservations. The first isolated-regression launch used `node --env-file=… --run test:agent`. Node 24.24.0 omitted the env-file overrides from the child process, and the repository default directed schema-resetting fixtures to the original campaign database. This reset the original database's campaign rows, including its reservation ledger and underlying historical database evidence. The existing private reports and committed evidence remain intact.

The original campaign and stopped regression container used temporary PostgreSQL storage. The named persistent volume belongs to the development database. The original campaign had no archive, archived WAL segments, replication slots or replica, and no pre-reset backup was available. The affected container was left in place. The recovery campaign uses a new marked disposable target under the operator's explicit authorization. It does not populate historical rows in that database.

The operator reported 400 remaining Flash-Lite requests, 20 Hydrogen requests and 20 Helium requests on the free project, with 20 RPM for Flash-Lite and 5 RPM per candidate. Authenticated read-only model metadata returned HTTP 200 and advertised `generateContent` for all three exact IDs. The operator authorized temporary reservation ceilings. Recovery budgets deduct historical consumption outside the fresh database, including a full reservation for eight genuine Gemini requests absent from the original provider reservation count. The resulting deductions are 320,477 estimated tokens and 275,495 microUSD, and the Gemini request limit deducts all 90 historical genuine calls. No historical report serves as newly generated evidence. [Gemini rate limits](https://aistudio.google.com/docs/rate-limits)
