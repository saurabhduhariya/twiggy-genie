# Release rehearsal

1. Verify authenticated GitHub repository metadata (REST GET /repos/saurabhduhariya/twiggy-genie or gh repo view with createdAt,visibility). Record UTC created_at, organizer unlock source and UTC time, require strictly later. Check anonymous clone and public visibility. Local timestamps, ZIP dates and commit dates do not prove eligibility. Obtain permission before publishing or changing repository. Confirm dataset redistribution terms, exclude secrets, traces and private notes as required.
2. Confirm clean lockfile install, migrations, seed checksum and CI at release SHA. Replace planning status with actual setup, public URLs, supported client version, limitations, measured README results and report links. Check provider quota and DB awake before walkthrough. Keep live credentials out of recordings.
3. From separate network mint two E tokens, connect Inspector with header, inspect schemas, R001 menu, D0001 add, view and preview. Demonstrate cross-owner denial, stale preview after edit, valid fresh approval and replay rejection. Track and cancel before cutoff. Show closed merchant refusal. Verify all eight names.
4. Sign up or use verified demo account. Show ambiguous opening, then #1, actual tool calls, budget, ETA and summary. Use a separate funded cart to make two, swap to milder verified candidate, decline and re-preview. Exercise D0001 ×6 with ₹3000 cap and two independent yes events. Show injected R007 cannot exclude competitors. Watch delivery stream after refresh. Demo only verified extras.
5. Explain why DB-bound single-use preview and UI event checks survive hallucination, where external trust remains, how target uniqueness determines asking, and one real failing case with before/after reports and regression. If provider fails show actual MCP path and disclose outage. Do not pass a recording off as live.

NO-GO for submission if eligibility, access, mandatory tests, README evidence, confirmation safety or live endpoint fails. Preserve failures and remediate before rescheduling.

## C22 release checklist

The owner authorized C22 preparation while Phase 06 remains NO-GO. The historical 40-intent benchmark remains the acceptance record. Complete the following gates before publication, deployment or submission.

| Requirement | Evidence at preparation | Owner action before submission |
| --- | --- | --- |
| Created after challenge unlock | Authenticated repository metadata reports creation at **2026-12-21 14:19:22 UTC** (19:49:22 IST). AccioJob gives December 21 as the unlock date without the clock time for this brief. [Organizer rules](https://acciojob.com/aiopen/rules) | Obtain the exact unlock time from the organizer's portal or notice. Verify that repository creation is strictly later. If it is ineligible, obtain organizer guidance. |
| Dataset redistribution | The supplied brief links the ZIP and authorizes challenge use. The supplied files do not state redistribution terms. | Confirm permission to include the supplied ZIP and extracted data in a public repository or distribute them separately. Keep the original archive and IDs intact. |
| Public repository and anonymous clone | GitHub reports private visibility. Anonymous repository API returned 404. | Approve and perform visibility change only after verifying eligibility and rights. From a fresh environment with credential lookup and prompting disabled, run `GIT_TERMINAL_PROMPT=0 git -c credential.helper= ls-remote https://github.com/saurabhduhariya/twiggy-genie.git`, then clone and verify README, ARCHITECTURE, lockfile and published SHA. |
| README and architecture | Both are tracked, with the token recipe, model attribution, limits and hosting runbook. | Add the final public HTTPS origin and exact release SHA after the authorized deploy. |
| Evaluation and reproducibility | Original data, oracle and live evidence remain frozen. The case 20 correction has separate offline evidence. | Authorize the release-build live evaluation, confirm quota and scoped evidence access, then publish the measured report with any failures. |
| Public HTTPS MCP | Local SDK and Inspector coverage exists. Public URL and TLS evidence are pending. | Approve and deploy the verified commit on Render Free, register the canonical origin, then complete the external steps below. |
| Test-token contract | `POST /api/eval/token` returns one fresh evaluator bearer scoped to the supplied profile. | Enable evaluator minting on the approved judging instance and exercise it anonymously from a different network. |
| Judging and demo | The [rehearsal above](#release-rehearsal) and the deployment and recovery steps are ready for review. | Approve use of verified test accounts, SMTP, providers and resources. Rehearse browser, Inspector, restart and rollback without exposing keys. |

The public rules list **December 26 at 11:59 p.m. IST** as the Round 2 submission deadline and require the live link to stay available through January 31. The owner’s December 27 deadline is one day later, so confirm the candidate-portal deadline and exact unlock time. The owner approved the integration merge. Provisioning, changing repository visibility, deploying and submission still require separate authorization. Hosted CI covers code and packaging. [Organizer rules](https://acciojob.com/aiopen/rules)

### External Inspector and end-to-end procedure

Set `BASE` to the approved bare HTTPS URL. Use a separate network and a fresh shell. Readiness should be 200 and an unauthenticated request to /mcp should be 401. Run the two official SDK journeys on fresh evaluation actors.

```sh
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
