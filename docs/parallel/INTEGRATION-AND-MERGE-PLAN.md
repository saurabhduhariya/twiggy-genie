# Git and integration runbook

## Start and maintain independent branches

A is the approved architecture. F is a later shared-foundation commit on main verified by [G-PARALLEL](PARALLEL-IMPLEMENTATION-PLAN.md). No branch exists by implication. Only after explicit approval for the relevant Git actions, record the full F SHA and create these local heads from that literal SHA in the same session, before either track edits. Never base one on a moving feature tip.

```text
main @ F
├── feature/commerce-mcp @ F
└── feature/genie-frontend @ F
```

Verify clean status, git rev-parse of both refs equal F, and git merge-base of the two equals F at launch. Remote creation, push, import into another environment, PR publication and merges require explicit authorization. A private import must preserve branch history. If import defaults to main or rewrites history, stop edits until the intended branch and SHA are verified. Use a separate clone per environment. Neither branch tracks the other.

Commit by task, e.g. feat(web): R3 render validated frames or test(checkout): C11 reject reused approval. Include gate failures in handoff notes. Keep main stable until integration. At least daily exchange tested SHA, contract tree ID, completed tasks, failures, requests and next actions through the user or authorized PR evidence. Do not merge daily, force-push, rewrite shared history or copy files across branches.

For a necessary shared fix, Codex prepares one reviewed patch on a clean isolated checkout based on the shared line. Apply the same shared-only commit to both heads under explicit authorization, e.g. cherry-pick with provenance, before dependent edits. Verify matching browser export contents, fixture revision and consumer tests. Backend-only manifests may differ. Codex reconciles lockfile inputs and regenerates once using pinned pnpm where needed. If a patch conflicts, pause affected work, keep both original tips and resolve in the owning environment. Never cherry-pick backend features into the UI branch. Any compatibility change resets relevant gates.

## Preserve work before Replit expiry

At the end of each day confirm Git status, branch and owned diff against F. Before expiry reserve at least one hour. With approval, commit owned files and transfer by approved private remote or export a Git bundle for feature/genie-frontend containing its ancestry. On a trusted local machine verify bundle, clone/check out branch, compare SHA and F ancestry, run [frozen install](https://pnpm.io/cli/install) and mock tests. A source-only export needs the exact F, a binary-safe diff plus reviewed new files and verification against the exported tree. Exclude secrets and caches. Save unfinished changes explicitly because a bundle covers committed work only. If export or commits are unauthorized, report that persistence is unverified and request the specific permission before expiry. Transfer write ownership explicitly before local work resumes.

## Independent PR gates

Use two reviewed PRs targeting main when authorized. Include F, head, task IDs, file allowlist audit, contract revision, lock changes, exact commands/results, redacted artifacts, limitations and rollback plan. Use draft status until evidence exists. Codex resolves shared files, security and server issues. UI writer resolves browser paths. Cross-owner edits require documented acceptance. No blanket conflict selection. For review use git diff --name-status F...HEAD using the recorded SHA in place of F.

**G-BACKEND** requires C02–C20 with Phase 00–04 exits, actual HTTP responses, errors, chat frames and order streams parsed by F schemas, offline eval report and all backend tests including policy, races and real socket MCP. Include auth denial, actor isolation, first-frame recovery and both protocol eras. No UI dependency. Hosted smoke can follow later.

**G-UI** requires R1–R6 at frozen or synchronized revision. Run pnpm lint, pnpm typecheck, pnpm test:contracts, pnpm test:web:mock and pnpm build. Validate all scripts and malformed-case rejections, both viewports, clean ownership diff, no production mocks, recorded reproduction and portable handoff. Mock tests are insufficient for Phase 05 exit.

## Controlled integration and Phase 05B

1. Collect both gates before integration. Compare browser schema exports and revision, run all fixture scripts against backend schemas. Inspect manifest and path drift. Use an approved disposable integration checkout for preflight where available. No merge without authorization.
2. After review merge backend PR first. Main remains unreleased. Record backend merge SHA B. Confirm main builds with fail-closed shell. Run backend regression. If blocked, preserve frontend head and fix backend through its owner.
3. After authorization synchronize B into the frontend branch once, resolving conflicts by matrix. Perform 05B there before merging its PR to main. This preserves the pristine branch until handoff and prevents shipping a mock-only UI. Re-run G-UI against combined dependencies.
4. Implement real adapter under apps/web/src/transport. Use Supabase verified registered sessions, relative fetch, strict shared schemas, streaming TextDecoder and SSE parsing across chunk boundaries, multi-line data, blank delimiters, abort and credentials refresh. Validate no service keys or mocks in build. Real transport selected by default. Keep mock entry isolated for explicit development tests.
5. Run pnpm test:e2e with real Express, disposable Postgres and actual loopback MCP. Use a controlled auth fixture and deterministic model only for repeatable CI. Separately verify genuine Supabase signup/login, verification, logout and revocation in an authorized environment. Verify trace-to-MCP correlation, edits and fresh preview versions, stale second tab, denial at expiry, two independent approvals, duplicate click and unknown placement reconciliation. Test authenticated status stream interruption, history, cancellation cutoff and receipt. Check keyboard and mobile. No model spend without approval.
6. Repeat all offline [security and contract suites](../11-TESTING-STRATEGY.md), run actual Inspector against a reachable test endpoint and inspect negative cases. Verify real remote HTTPS /mcp with fresh token from an external network when an authorized host exists. Local sockets alone cannot certify remote readiness.
7. After combined review and explicit merger authorization merge frontend PR second. Re-run combined tests from clean main, verify exact SHA and archive evidence. Revert via reviewed follow-up if regressions appear, keeping expand migrations compatible. No automatic rollback or deployment.

**G-INTEGRATED** requires both PRs integrated, clean main passing combined offline tests, real adapter, actual Auth evidence, observed synchronous and streaming parity, MCP HTTP and Inspector evidence, and zero unresolved security failures. Unavailable live Auth leaves that gate pending. Public remote verification is separately mandatory before release under [Phase 07](../implementation/PHASE-07-DEPLOYMENT-AND-BONUS.md), after Phase 06 live results. No circular deployment prerequisite for local integration.

**NO-GO** on any production mock fallback or bundled player, mismatched schema, missing approval validation, UI-direct placement, real secrets, fabricated traces, failed isolation/security case or missing gate evidence. Block the affected merge or release, add a regression, fix at source and repeat. Likely collisions are package manifests, generated locks, shared schemas, root test config and progress notes. Single ownership, isolated UI notes and a frozen F minimize these.
