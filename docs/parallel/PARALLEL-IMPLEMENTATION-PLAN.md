# Parallel delivery decision

**Planning only.** The approved architecture is commit `042c74fcd1bf2b6c5d31a829cccd4d0e34782cf4` (A). Both main and the local origin/main tracking ref matched A at inspection. No local modifications. The unrelated OrderConfirmation.java is tracked in A. Leave it out of builds and changes. No application workspace exists yet. [Decisions](../DECISIONS.md), [brief](../problem_breif.md) and [scoring matrix](../REQUIREMENTS-TRACEABILITY.md) still apply.

Split the schedule at a tested browser boundary. Codex owns one shared foundation on main after approval. Phase 00 continues with database work on the backend branch. Phase 05A can start as soon as the shared gate passes. Phase 05B requires both tracks. Backend evaluation development can start before browser integration. Final Phase 06 acceptance still requires 05B. Keep the existing stack and domain authority.

|When|Codex|Replit|Dependency|
|---|---|---|---|
|First available hours|C01 only, prioritize frozen browser inputs|Prepare import access, no independent scaffold|Explicit approval|
|Day 1 after handoff|C02–C03 target, start C04 if available|R1 shell and R2 identity/profile, first browser smoke|Verified F|
|Day 2|C04–C06, start policy tests|R3 stream and R4 cart, review and two-stage assent|Fixtures only|
|Day 3|C07–C09 target if prior gates pass|R5 orders/grants, R6 responsive and failure coverage, export work early|Fixtures only|
|After subscription if necessary|C10–C20, help finish any handed-back UI tasks separately|Local continuation of 05A if unfinished|Track gates|
|Integration|C21 then C22|05B real adapter and E2E|[Merge plan](INTEGRATION-AND-MERGE-PLAN.md)|

Targets assume focused work and may slip. The subscription clock includes foundation time. If handoff is late, prioritize usable login → profile → chat → preview → extra approval → receipt, then reconnect and negative tests. Cut visual refinements first. Unfinished R tasks stay open locally. Never cut a gate to fit the clock.

## G-PARALLEL · permission to diverge

After explicit authorization, finish [C01](CODEX-IMPLEMENTATION-TRACK.md) and establish **F**, one exact tested commit on main descending from A and including approved planning changes. A alone is insufficient. F is unknown until built. Record F externally in the handoff and in the next backend progress entry to avoid a commit containing its own hash.

All boxes require evidence on the same candidate tree.

- [ ] Root workspace, private package manifests, strict shared TypeScript, ESM, exact package manager and engines, lockfile, lint/test/build scripts, ignores, sample environment and offline CI. apps/server boots a minimal Express health route with no commerce claims. apps/web builds a Tailwind Vite shell. packages/contracts exports pure browser-safe schemas, port and fixture entry points. No server imports or secrets in browser graph.
- [ ] Use the [approved pins](../12-DEPLOYMENT.md), including React/DOM, Vite and React plugin, Tailwind and plugin, Supabase JS, Zod, Vitest and Playwright. Resolve matching React/Node types and lint tooling once. No UI kit, router, icon or mock service dependency required. Native history and fetch suffice. Local inspection found Node 24.22.2 and pnpm 10.30.0 versus approved 24.24.0 and 12.30.1. Verify exact versions and peer/engine compatibility on clean Linux before sealing. Verify Replit can reproduce or use an equivalent portable runtime there before R1. Never regenerate the lock in Replit.
- [ ] All browser-relevant HTTP requests, success and error forms, action unions, snapshots, both SSE streams and test-only fixtures in the [handoff](FRONTEND-HANDOFF-CONTRACT.md) are executable strict Zod schemas with inferred types. Export shared port and compile a minimal fixture consumer. Validate sample scripts, IDs, totals, transition ordering, expiry and invalid inputs. Freeze contract revision 1 and record package content tree ID. No parallel handwritten interface copies.
- [ ] Clean checkout, no DB, model, MCP, Supabase credentials or external service required for the following checks after installing dependencies and matching browser. Commands are future script contracts.

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm lint
pnpm typecheck
pnpm test
pnpm test:contracts
pnpm build
pnpm test:web:mock
git status --porcelain
git rev-parse HEAD HEAD:packages/contracts
```

- [ ] Confirm pnpm dev:web:mock starts the shell with clearly labeled fixture data, mock browser smoke passes, pnpm dev:server serves /healthz without DB, production build excludes mocks and fails closed when real configuration is absent. Verify with a build graph assertion and a negative browser test. Codex supplies initial smoke, adapter seam and fixture playback example before handing over. Missing Playwright browser is an explicit setup failure.
- [ ] Record versions, commands and outcomes, clean tree, F and contracts tree ID, reviewed diff, no secrets. A failed check or uncommitted foundation means NO-GO. After explicit branch authorization create both refs at F before any track changes. Check both tips equal F, record evidence, import only feature/genie-frontend into Replit. Verify its HEAD before edits. Remote access or export requires approval. No merge or push is implied by passing this gate.

**Deferred from F** — Docker, DB roles and migrations, catalogue loader, full MCP and provider packages, external Auth setup, actual commerce, real adapter implementation, simulator and model runs. The shared root shell build must work without them. Pin backend-only packages when their phases start, under Codex ownership.

## Cost and routing

Planning estimate in focused person-hours. C01 5–8, C02–C20 64–96, R1–R6 16–24, C21/05B combined 6–10, C22 5–9. Combined 96–147 excluding approval latency, provider throttling, optional work and unexpected platform setup. Parallel work shortens the frontend wait, without promising a three-day delivery. The incremental cost covers contract fixtures and integration testing.

Use the [ownership rules](FILE-OWNERSHIP-MATRIX.md), [backend checklist](CODEX-IMPLEMENTATION-TRACK.md), [frontend checklist](REPLIT-IMPLEMENTATION-TRACK.md) and [starter prompt](REPLIT-STARTER-PROMPT.md). Preserve local Git history before subscription expiry. Deployment and eligibility remain separate [release gates](../14-DEMO-AND-SUBMISSION.md).
