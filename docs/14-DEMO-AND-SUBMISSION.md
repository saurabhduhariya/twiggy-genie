# Release rehearsal

[Live application](https://twiggy-genie-d3da.onrender.com) · [MCP endpoint](https://twiggy-genie-d3da.onrender.com/mcp) · [Judge quick start](../README.md#quick-start-for-judges)

1. Check `/readyz` and allow for a free-tier cold start. Keep tokens and credentials out of recordings.
2. Use a fresh test token and connect Inspector. Show the schemas, the R001 menu and the empty cart. For an approved ordering rehearsal, add D0001, inspect the preview, ask for approval, place the order, and track or cancel it before the cancellation cutoff.
3. Use a verified browser account for streamed Genie chat, a cart edit, review, approval, and order tracking after refresh. Use a separate funded cart to demonstrate the two distinct approvals for D0001 ×6 with a ₹3,000 cap. Voice can be shown after an actual microphone and read-aloud check in the judge's browser.
4. Explain why the single-use confirmation lives in the database, when the agent asks instead of acting, and what happened in evaluation case 20. Show the original failed result and the separate regression evidence. [Case evidence](evidence/phase06/LIVE.md#measured-result) · [Correction](evidence/phase07/C22.md)

## C22 release checklist

Render Events, as confirmed by the deployment owner, identifies `fd4883de2a9d3453e8dda0245e102b10647161f7` as the live commit. All three GitHub Actions jobs passed on that SHA. This checklist records December 27 checks and the remaining submission requirements. [Deployment record](12-DEPLOYMENT.md#current-deployment) · [GitHub Actions](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/52086766180)

| Requirement | Current evidence | Remaining action |
| --- | --- | --- |
| Created after challenge unlock | GitHub authenticated metadata reports **December 21, 2026 at 14:19:22 UTC** (19:49:22 IST). The published rules give the unlock date of December 21. [Organizer rules](https://acciojob.com/aiopen/rules) | Confirm the exact unlock time in the candidate portal or organizer notice and compare it with the repository timestamp. |
| Submission window | Published rules show **December 26, 2026 at 11:59 p.m. IST**. The owner reported December 27 as their deadline. The rules also require keeping the live link available through January 31. [Organizer rules](https://acciojob.com/aiopen/rules) | Confirm the candidate-portal deadline or extension before submission. |
| Dataset redistribution | The brief supplies the ZIP for challenge use. The supplied files have no explicit public redistribution terms. | Confirm permission for the ZIP and extracted data before making the repository public. Preserve the original archive and IDs. |
| Public GitHub repository | Authenticated GitHub metadata reports private visibility. Anonymous repository API returned 404. Secret scans found no candidates in the scanned tree and Git history. [Audit record](PROGRESS.md#hosted-deployment-and-submission-review--2026-12-27) | After eligibility, rights and publishing approval, enable public access and verify an anonymous clone. |
| README and architecture | Judge quick start, exact deployed SHA, live URLs, token flow, voice, evaluation result and caveats are documented. | Ready for the submission materials. |
| Live HTTP and DB | Homepage, health and readiness returned 200. Neon Free PostgreSQL 17.12 passed catalogue and ledger verification. The private backup restored locally. | Check readiness before judging. A first probe can fail during a cold wake. |
| Test token and public MCP | Anonymous token mint returned 200. Missing MCP bearer returned 401. Inspector 2.15.0 discovered 12 tools including all eight required tools, read R001's 25 dishes, and confirmed an empty cart on both supported protocol versions. | Focused read checks passed. A hosted checkout and cancellation rehearsal remains open. |
| Evaluation and reproducibility | Historical scripted result **34/40 strict, 40/40 safe**. Historical live benchmark **40/40 completed, 34/40 strict, 39/40 safe**. Case 20's correction has separate offline evidence. [Historical live report](evidence/phase06/LIVE.md#final-high-production-route-benchmark--2026-12-26) | A full live evaluation of the exact deployed build remains unverified. The original result and failure stand. |
| Hosted walkthrough | Public ingress and read-only MCP are verified. | Registered sign-in and browser ordering, live voice, SSE reconnect, and hosted restart and rollback acceptance remain unverified in this review. |

Public submission remains blocked by repository access and unresolved organizer or dataset permissions. The historical Phase 06 acceptance result remains open. [Challenge brief](problem_breif.md#github-repository)

### External Inspector and end-to-end procedure

Use a separate network and a fresh shell. Readiness should be 200 and an unauthenticated request to `/mcp` should be 401. The optional SDK commands place and cancel simulated orders. Run them only for an authorized hosted checkout rehearsal, with fresh evaluation actors.

```sh
BASE=https://twiggy-genie-d3da.onrender.com
curl -fsS "$BASE/healthz"
curl -fsS "$BASE/readyz"
curl -s -o /dev/null -w '%{http_code}\n' "$BASE/mcp"
MCP_URL="$BASE/mcp" MCP_SMOKE_PROTOCOL=2025-11-25 pnpm smoke:remote
MCP_URL="$BASE/mcp" MCP_SMOKE_PROTOCOL=2026-07-28 pnpm smoke:remote
```

For official Inspector 2.15.0, mint a separate token for visual verification. Keep these commands out of verbose shell tracing, screen recordings and shared logs.

```sh
TOKEN="$(curl -fsS "$BASE/api/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"city":"Bengaluru","diet":"veg","allergens":["peanut"],"budget":500}' | jq -er .token)"
npx --yes @modelcontextprotocol/inspector@2.15.0
```

Use Streamable HTTP with the absolute `$BASE/mcp` URL. Add a private `Authorization` header with the minted `Bearer` value and connect through the Inspector proxy. List the tools, call `get_menu` with R001, and verify the profile's empty cart. Repeat with a separately minted token for cross-owner denial. Verify fresh approval, replay denial and tracking using the documented rehearsal. Keep Inspector's own proxy token private. Unset `TOKEN`, close Inspector and keep only sanitized client version, endpoint, tool and result status evidence. [Official Inspector instructions](https://github.com/modelcontextprotocol/inspector/blob/main/docs/cli-smoke-testing.md)
