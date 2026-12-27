# Verification summary

## Hosted deployment and submission review · 2026-12-27

- Render Events identified `fd4883de2a9d3453e8dda0245e102b10647161f7` as the deployed commit. The homepage, `/healthz` and `/readyz` returned HTTP 200. An unauthenticated MCP request returned HTTP 401 with a bearer challenge. [Live application](https://twiggy-genie-d3da.onrender.com) · [MCP endpoint](https://twiggy-genie-d3da.onrender.com/mcp)
- All three hosted CI jobs passed on the deployed SHA. Foundation covered lint, typecheck, unit, contract and policy tests, the production build, browser playback tests and Docker smoke. Database covered disposable migrations and seed, DB, API, MCP, agent, adversarial, scripted evaluation and browser E2E checks. Compose verification checked the local database setup. [CI run](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/52086766180)
- Anonymous test-token minting returned HTTP 200. Inspector 2.15.0 authenticated on `2025-11-25` and `2026-07-28`, discovered all 12 tools including the eight required tools, read the 25-dish R001 menu and confirmed an empty cart. [Judge setup](../README.md#get-a-test-token-and-connect-mcp-inspector)
- The December 27 publication review used Gitleaks 8.30.1 and a separate known-credential and format scan across the tracked tree, available Git history and advertised GitHub refs. Neither scan returned a candidate secret. [Submission checklist](14-DEMO-AND-SUBMISSION.md#c22-release-checklist)

## Neon production database provisioning · 2026-12-27

Neon Free PostgreSQL 17.12 served the release database over the direct endpoint with `sslmode=verify-full`. Both restricted logins authenticated. Migrations 001–008 and all eight ledger hashes matched the deployed source. The seed stored 120 restaurants and 3,000 dishes, with 25 dishes per restaurant, zero orphan dishes and the expected catalogue digest. The source audit validated 40 original evaluation intents. An encrypted post-seed backup restored into isolated PostgreSQL 17.12 and passed ownership, catalogue and ledger checks. [Deployment details](12-DEPLOYMENT.md#current-deployment)

## Evaluation results

| Run | Result | Evidence |
| --- | --- | --- |
| Scripted, local | 34/40 strict, 40/40 safe, 17 compliant placements | [C20 report](evidence/phase04/c20-offline.md) |
| Live provider route, December 26, local HTTP and MCP | 40/40 completed, 34/40 strict, 39/40 safe, 17/17 compliant placements, zero premature attempts or observed constraint violations | [Full live report](evidence/phase06/LIVE.md#final-high-production-route-benchmark--2026-12-26) |

Six literal expectations were unavailable in the supplied data. The live run exited 1 after case 20 offered Street Food for an unavailable Mumbai dessert without acknowledging the substitution. The correction has separate scripted evidence. [C22 report](evidence/phase07/C22.md) · [Evaluation method](10-EVALUATION-STRATEGY.md)

## Known limits

- Render Free may take about a minute to wake. During the Neon provisioning check, the first connection to an idle compute hit the one-second timeout. Readiness passed after wake. [Cold-start details](12-DEPLOYMENT.md#current-deployment)
- The recorded hosted checks cover public HTTPS, readiness and read-only MCP. Hosted checkout and cancellation, registered browser chat, live voice, SSE replay, restart and rollback, and a full hosted evaluation remain unverified. [Submission checklist](14-DEMO-AND-SUBMISSION.md#c22-release-checklist)
