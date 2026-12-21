# Review status · 2026-12-21

At the original design review local main was unborn with untracked source docs and dataset. No application, manifest, tests or previous implementation found. Reviewed full brief, extracted and compared ZIP, audited all intent expectations, checked registry metadata and official references. Documentation only. Phase 00 awaiting explicit authorization. Phases 01–07 pending. No runtime verification, deployment or scores.

**Submission NO-GO.** At the original review the GitHub connector reported saurabhduhariya/twiggy-genie private, size 0. Metadata projection lacked created_at, unauthenticated REST returned 404 and gh unavailable. Brief lacks unlock timestamp. Require authenticated creation evidence and organizer time plus public access per [release gate](14-DEMO-AND-SUBMISSION.md). No visibility changes made.

For each authorized phase record SHA, environment, commands, evidence paths, failed cases, GO/NO-GO and follow-up. Remaining uncertainties include account quotas, host cost, client protocol, assumptions in [decisions](DECISIONS.md) and blocked sample expectations. No bonus claimed.

Documentation review checked 29 planned Markdown files, relative link targets, eight Mermaid diagrams by parser, eight mandatory names and a nonoverlapping partition of 40 samples. Diagram layout was not visually verified. Design review GO only. No phase exit gate has been run.

## Parallel plan review · 2026-12-21

Verified the approved baseline 042c74fcd1bf2b6c5d31a829cccd4d0e34782cf4 on main and local origin/main with a clean initial tree. OrderConfirmation.java is tracked and untouched. No remote metadata refresh or change to eligibility status. Local Node 24.22.2 and pnpm 10.30.0 differ from planned pins.

[Parallel planning](parallel/PARALLEL-IMPLEMENTATION-PLAN.md) documented. Await explicit approval for C01 only. G-PARALLEL, F, branch creation, G-BACKEND, G-UI, G-INTEGRATED and release are pending. No application work, executable schemas, installation, runtime tests or branch operations in this planning pass. Record actual F and contract tree hash after the shared gate, never substitute the architecture SHA.

## C01 · shared foundation verification

Authorized from 18da508f3a87827a340c4faee9e5f3ccb658c9bb on main. Browser contract revision 1, 21 fixture scripts in M01–M09, health endpoint and development-only Vite playback. Use the [bootstrap and reproduction commands](../README.md). Supersedes the planning-only status for C01. Record F and the contracts tree ID from the commit in the handoff and next backend entry.

Local Linux x64 verification with the pinned portable Node 24.24.0 and pnpm 12.30.1 succeeded. pnpm install --frozen-lockfile, pnpm lint, pnpm typecheck, pnpm test (34), pnpm test:contracts (29 included in 34), pnpm build and pnpm test:web:mock (4 Chromium checks including health, keyboard play at 360/1280 and production failure state). The production module check excludes fixture and development modules. Early type errors and generated-file lint scope were fixed. Loopback tests required sandbox permission. No database, account or provider credentials used.

Replit workspace execution and hosted CI remain unverified. Recheck runtime, SHA and port visibility on import before R1. No permission to create branches or push. Phase 00 database work and all later implementation gates remain pending.

## C02 · catalogue audit and seed preparation · 2026-12-21

**C02 GO for review.** Approved G-PARALLEL and C02. Started on clean feature/commerce-mcp at F `a3295f060f97fc2f1c71d856f27ffce4edc3ca95`, matching its fetched upstream. Main and both foundation branch CI runs succeeded ([backend](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50837944883), [frontend](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50837944974), [main](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50837183729)). Contract revision 1, tree `b8754f1a49500c788b09af13dab29243d4538d0b`. The commit containing this entry is the local C02 candidate. Remote publication and C03 are pending owner approval.

**Measured source audit.** All six ZIP members match the extracted workspace files byte-for-byte. SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`. JSON/CSV parity passed for 120 restaurants and 3,000 dishes (25 per restaurant), with 40 original intents validated separately. Six cities have 20 restaurants and 500 dishes each. 111 restaurants open, 9 closed. Eight observed cuisines as listed in the [dataset analysis](01-DATASET-ANALYSIS.md). Price bands 1/2/3 count 29/56/35, hours 108 daytime and 12 overnight. Dish prices ₹92–706, prep 10–30 minutes, restaurant ratings 3.2–4.8 and dish ratings 3.0–4.9. Diet counts 2,032 veg, 193 egg and 775 nonveg, with 768 Jain-friendly veg rows. Spice levels 0–5 count 430/535/648/698/502/187. Allergen counts dairy 860, gluten 732, soy 375, peanut 372, tree_nut 348, egg 255 and shellfish 191, with 875 empty arrays. Zero duplicate IDs, missing required fields, null fields, broken references or invalid official records. Preserve 739 repeated restaurant/name groups and two pairs with identical non-ID content (D0763/D0774 and D2284/D2286). Eight nonstandard restaurant descriptions retained verbatim. Thirty-nine intent budgets absent, #5 ₹400. No inferred defaults, categories beyond cuisine, ingredients, cross-contact guarantees, item-level availability, customer addresses or travel times. Empty allergen arrays represent recorded data, while missing/null/unknown allergens reject the dataset. Spice zero follows the actual records despite the dataset README. Intent feasibility conflicts remain as previously documented.

**Implementation and invariants.** [Catalogue entry](../packages/catalogue/src/index.ts) exports auditDataset(path), normalizeDataset and seed(client). The pinned archive is checked before extraction. Local Info-ZIP unzip lists the six allowed members and streams the contents from a verified temporary copy without extracting paths. Strict source validation rejects type, key, enum, precision, ID, relationship, Jain/veg, time syntax, price and allergen errors before staging. CSV comparison handles quoted text, exact decimal equivalence, explicit True/False and semicolon lists. Stage by original ID and convert each rupee price to integer paise without accepting sub-paise input. Preserve source facts and intent expectations. Native source validators reuse the frozen Zod schemas for city, diet, allergens and rupee budgets. Root TypeScript allows explicit .ts imports for the Node audit CLI with existing dependencies, preserving strictness. No package or lock change.

The C02 checklist requires preparing a seed transaction. seed(client) audits before any query, uses a transaction advisory lock, checks staged data for existing conflicts/extras, inserts absent parents then children in sorted order, rechecks values/counts/FK coverage and commits or rolls back. SQL parameters carry staged data. C03 must supply a dedicated migration-role client scoped to the private schema, validate composite row types and execute the real disposable PostgreSQL migration, double seed and rollback tests. The approved schema defines restaurant and dish tables, with no intent table. Keep all 40 intents in the audited source and staged representation for the oracle, and resolve whether physical intent persistence is needed during C03 review. Unit checks exercise the query boundary only. Actual idempotency, locks, least privilege and transaction semantics are C03 evidence. Quantity, eligibility, cart pricing, ETA and user policy are assigned to later tasks. No full Phase 00 acceptance or live eval claim.

**Verification on Linux x64, Node 24.24.0, pnpm 12.30.1.** Commands executed against the final implementation.

|Command|Result|
|---|---|
|pnpm install --frozen-lockfile|Pass, lockfile current|
|pnpm lint|Pass, 29 files, zero warnings|
|pnpm typecheck|Pass|
|pnpm test|Pass, 95 tests (34 baseline, 61 new), 0 failed/skipped|
|pnpm test:contracts|Pass, 29 included in baseline 34|
|pnpm build|Pass, production mock exclusion graph check|
|pnpm test:web:mock|Pass, 4 baseline Chromium tests, 0 failed/skipped|
|pnpm exec vitest run packages/catalogue|Pass, 61 included in 95|
|node packages/catalogue/src/audit.ts (twice)|Pass, same counts and normalized SHA-256 `6d4928502cc1e0102a79a39062cc280e340b80c04438598f562dc77ece29a8fe`|
|git diff --check|Pass|

99 distinct tests passed (38 C01 + 61 C02). [Catalogue tests](../packages/catalogue/test/catalogue.test.ts) verify official records, repeatability including reversed input, corrupt digest, CSV allergen and monetary drift, missing/duplicate/invalid fields, paise boundaries and seed command failure handling. Initial sandbox denied Node subprocess launch, so local unzip and browser checks ran with authorized permissions. Initial typecheck needed explicit TS-extension support and first test run expected the wrong duplicate row; corrected before final run. Later lint warnings resolved. No live suites or database scripts available/required during C02. Source dataset, contracts, apps/web and browser paths, all manifests and lockfile match F. Dataset tree `30ac439fa2c098e9393546180d1a0c696c84b669`, lock blob `936a1ae00787f1c87a97832bc398a00f82fa758f`. No secrets or provider calls. Review C03 separately before any database setup.

## C03 · PostgreSQL foundation and Phase 00 review · 2026-12-21

**C03 NO-GO. Phase 00 NO-GO.** Implementation and actual PostgreSQL checks passed. The required Compose startup command remains blocked by the local Docker environment, so no C03 completion commit was made. All changes are preserved in the backend working tree. Hosted C03 CI awaits authorized publication after the gate is resolved.

### Preflight and runtime

Owner approved C02 `41aee7cbc0bfb1ed407b4c29afe0555a99ab9635`. The clean backend branch and fetched upstream matched that commit, directly descending from F `a3295f060f97fc2f1c71d856f27ffce4edc3ca95`. Contract revision 1, tree `b8754f1a49500c788b09af13dab29243d4538d0b`. [C02 hosted CI](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50842818395) completed successfully. The independent frontend tracking reference advanced on fetch, with no merge or frontend changes.

Linux x64, Node 24.24.0, pnpm 12.30.1, Docker CLI 29.10.2. Available disk 23 GiB, temporary filesystem 2.8 GiB at preflight. No local PostgreSQL binaries or psql initially present. Docker Compose is absent and the daemon socket /var/run/docker.sock does not exist, confirmed outside the sandbox. The required pnpm db:up exits 1 with `docker: unknown command: docker compose`. The official PostgreSQL 17.12 image registry manifest digest `sha256:1b1eb5b6a5814539681da4115da7c68dba070af277f94e0a771b05d3b2ff4b3a` was verified and pinned. Compose YAML parses, but image pull, container startup and health checks could not execute.

To obtain actual database evidence, unpacked the temporary Linux binary archive @embedded-postgres/linux-x64@17.12.0-beta.19 under /tmp/twiggy-c03-pg, hydrated its packaged symlinks and confirmed the running engine PostgreSQL **17.12**. Initialized two password-authenticated clusters on 127.0.0.1 ports 55432 and 55433, bootstrapped the same local roles and schemas and exercised the public commands against them. No system package, Docker setting, OS permission, repository dependency or hosted infrastructure was changed for this temporary runtime. Both clusters stopped gracefully after verification, freeing their ports. Their data remains under /tmp for inspection. Generated local credential files are ignored with mode 0600. The runtime file contains only the restricted runtime URL.

### Database implementation and privileges

[Compose](../compose.yaml), [local runbook](../README.md#local-postgresql-foundation) and [migration 001](../db/migrations/001_catalogue.sql) implement the documented catalogue foundation. The only catalogue tables are twiggy.restaurants and twiggy.dishes. Required identifiers, relationships, indexes, non-null fields, bounds, enums, Jain/veg rule, array integrity, quantity-independent integer paise prices, deletion restrictions and original descriptions are preserved. twiggy.serving_restaurants excludes descriptions, twiggy.serving_dishes contains structured dish facts. The narrowly scoped twiggy.catalogue_readiness view supplies counts, migration checksum/count and full persisted data digest. Readiness returns only generic HTTP 200/503 statuses. Credential-free health remains HTTP 200.

|Role|Permitted local responsibilities|Restrictions verified|
|---|---|---|
|twiggy_bootstrap|Database administration, role/schema bootstrap, disposable marker ownership|Used only for local bootstrap and authorized test setup|
|twiggy_migrator|Private schema ownership, DDL, ledger and seed transaction|Non-superuser, no database or role creation, no elevated membership|
|twiggy_runtime|SELECT on two serving views and integrity view|Base-table reads, raw descriptions, inserts, updates, deletes, truncation, DDL, temporary tables, ledger/marker access and SET ROLE denied|
|PUBLIC, anon, authenticated where present|No private schema grant|Bootstrap revokes database/public schema access and relevant private grants; platform roles absent in the local standalone clusters|

[Pool and transaction](../apps/server/src/db/pool.ts) validates role-aware URLs, caps connections at five, bounds queries and connection waits, rolls back on failure and releases clients. Runtime statements are bounded to one second, readiness has a two-second deadline. Runtime credentials are separated from bootstrap and migration credentials. [Migration engine](../apps/server/src/db/migrate.ts) reads contiguous ordered files, computes SHA-256, takes a transaction advisory lock and records each applied migration with identifier, filename, checksum and timestamp in twiggy_meta.migrations. Wrong checksum or divergent history reject the operation; failed SQL rolls back DDL and ledger together. Actual clean, repeated, simultaneous and rollback migration tests passed. Ledger contains one entry, `001_catalogue.sql`, SHA-256 `0c59c0523c45a523c81a86b24b9df022a41ad6738ec16c884964e997490fdc03`.

[Disposable guard](../ops/db/targets.ts) requires explicit authorization, dedicated loopback target, separate role URLs on the same port, a 256-bit token and a matching bootstrap-owned database marker. Tests verify identity inside the transaction before dropping only the two private test schemas. Reject ambiguous, missing, remote and overlapping development targets. The development catalogue was never reset. Actual restricted-role denials and marker mismatch tests passed.

### Seed and SDK evidence

Initial migration applied 001 on the clean development database. Both seed runs returned exactly 120 restaurants, 3,000 dishes, 40 validated source intents and 430 spice-zero rows. Full stored-row comparison against the normalized archive passed for every field and ID. Matching row-version-inclusive SHA-256 hashes on both seeds and the final reruns prove zero catalogue row changes on identical reseeding:

|Evidence|SHA-256|
|---|---|
|Full persisted catalogue digest|9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59|
|Restaurant rows plus xmin|70bff079c9d7ed40968b42d0f6c2f95961e63310dd8276f509f1b34f43e5263b|
|Dish rows plus xmin|548317f3af227153d8c29fb552b56a63a45488c3d3a78be5bccb5efef5a7ee6c|
|Normalized source representation|6d4928502cc1e0102a79a39062cc280e340b80c04438598f562dc77ece29a8fe|

Every restaurant has 25 dishes. All 875 empty allergen arrays are preserved. No intent table was added, per owner decision. Simultaneous seeds succeeded. Conflicting and extra rows caused failure with the prior snapshot intact. A real failing child trigger rolled back parent inserts, readiness stayed unavailable and recovered after correction. Initial database tests exposed slow C02 conflict comparison, with a PostgreSQL nested-loop plan scanning 8,997,000 unmatched pairs in 2,925 ms. Removing the unnecessary LIMIT allowed a merge join of the same rows in 12.3 ms. The original C02 tests and original database test bounds passed after this correction.

Exact backend additions pg 8.23.1, @types/pg 8.23.1 (development), @modelcontextprotocol/server 2.6.0, @modelcontextprotocol/client 2.6.0, @modelcontextprotocol/node 2.1.3 and @modelcontextprotocol/express 2.0.3; server also directly uses the existing Zod 4.6.7 pin. Lockfile adds 35 package records, removes none, modifies no existing package records, adds 36 snapshots and replaces one Vitest 5.1.2 peer snapshot due to @opentelemetry/api 1.9.1. Frontend and contracts importers unchanged. Lock blob `7042642a355b20cd0115cf90ff5ea8cf9608a93a`. Frozen install passed both in the workspace and in a fresh temporary manifest workspace with 182 packages installed. pnpm audit reported no known vulnerabilities.

[SDK probe](../apps/server/src/checks/mcp.ts) compiles and executes with McpServer and Client constructors accepting implementation metadata, NodeStreamableHTTPServerTransport(options?: StreamableHTTPServerTransportOptions), StreamableHTTPClientTransport(url: URL, opts?: StreamableHTTPClientTransportOptions), and createMcpExpressApp(options?: CreateMcpExpressAppOptions). The probe connects the server to its transport locally without a listener, constructs the client transport, checks Zod and closes the objects. No production MCP route, tools, authentication or provider requests.

### Verification and gate

|Command|Actual final result|
|---|---|
|pnpm install --frozen-lockfile|Pass, fresh installation also passed|
|pnpm db:up|Blocked, exit 1, Compose plugin absent and daemon socket missing|
|pnpm db:migrate|Pass, initially applied 001, repeat applied zero|
|pnpm db:seed (twice)|Pass, exact counts and identical full-row/row-version digests|
|pnpm lint|Pass, 39 files, zero warnings|
|pnpm typecheck|Pass, strict TS and SDK declarations|
|pnpm test|Pass, 95 tests, 0 failed/skipped|
|pnpm test:contracts|Pass, 29 included in 95|
|pnpm test:db|Pass, 30 tests, 0 failed/skipped, actual PostgreSQL 17.12|
|pnpm build|Pass, production mock exclusion preserved|
|DATABASE_URL= pnpm test:web:mock|Pass, 4 Chromium tests, 0 failed/skipped|
|node packages/catalogue/src/audit.ts|Pass, pinned digest and counts|
|pnpm check:mcp|Pass, official SDK imports/constructors|
|pnpm audit|Pass, no known vulnerabilities|
|git diff --check|Pass, new file whitespace reviewed|

129 distinct automated tests (99 prior, 30 C03). Database suite includes 16 real integration cases and 14 guard/config cases. The built server returned health and ready responses on a real loopback listener and exited cleanly on SIGTERM. CI adds an ephemeral pinned PostgreSQL service, generated per-run role credentials, explicit guarded setup, migration, two seeds, database tests, audit and probe. The same CI commands ran successfully from a clean guarded test schema on temporary PostgreSQL. Hosted C03 CI is unexecuted.

Reviewed all changed paths. Contracts tree `b8754f1a49500c788b09af13dab29243d4538d0b`, dataset tree `30ac439fa2c098e9393546180d1a0c696c84b669`, web tree `d5a26c8fac19ae6f8fe3e12a6582f312fc766992` and browser test tree `bf81969b387b2de47dd3313c9862e490382ebc43` match C02. No generated credentials or secret patterns found in changed files. No frontend-owned changes or future migrations. No publication, branch merge or hosted service changes.

Remaining gate requirement is successful pnpm db:up with the actual local Compose environment. The standalone engine evidence does not establish Compose startup or managed Supabase parity, and the hosted C03 workflow remains pending. Keep the implementation uncommitted until mandatory verification passes. Stop before C04.

## C03 · focused Compose gate closure preparation · 2026-12-21

**C03 NO-GO. Phase 00 NO-GO until hosted Compose verification passes.** Owner published implementation checkpoint `ba8302f095b6f16edb8017938bb7980eaf3092d3` and authorized preparation of the focused verification change. Clean local feature/commerce-mcp and fetched upstream matched that SHA with F ancestry. Contract revision 1 and frozen tree `b8754f1a49500c788b09af13dab29243d4538d0b`. [Hosted checkpoint workflow](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50848194175) completed successfully, including the [foundation job](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50848194175/job/156937907580) and [database job](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50848194175/job/156937907891). The latter uses a service container. Actual Compose startup remains the sole missing gate evidence.

[CI](../.github/workflows/ci.yml) adds the dedicated compose-verification job on a fresh Ubuntu 24.04 hosted runner, with pinned toolchain, frozen install and a per-run Compose project name. Both previous jobs are preserved verbatim. [Compose verifier](../ops/db/verify-compose.ts) checks the actual Docker CLI, daemon and Compose plugin, executes the unmodified pnpm db:up command, verifies generated credential files are ignored/untracked and mode 0600, masks values and rejects any credential-bearing command output before printing it. No credential files or raw command logs are uploaded. It checks the two exact project containers are running and healthy, verifies the disposable marker and pinned PostgreSQL 17.12 engine, runs pnpm db:migrate and both pnpm db:seed commands with full-row source parity, ledger checksum, counts, digest and row-version equality, then pnpm test:db, pnpm check:mcp and pnpm build. The compiled server must return HTTP 200 on /healthz and /readyz and terminate gracefully. An always-run cleanup step removes only the unique project containers, networks and volumes, checks no labeled resources remain and removes the generated credential files even if verification fails.

**Actual local verification.** Rechecked Docker CLI 29.10.2 outside the sandbox, with no daemon socket and no Compose plugin. Retried pnpm db:up, exit 1 with `docker: unknown command: docker compose`. No local Compose resource was started. The dedicated job cannot run against the published checkpoint until the verification commit is authorized for publication. Its hosted service health, startup, log checks and cleanup remain unexecuted.

|Command|Actual result|
|---|---|
|pnpm install --frozen-lockfile|Pass, Node 24.24.0 and pnpm 12.30.1|
|pnpm lint|Pass, 40 files, zero warnings after verifier correction|
|pnpm typecheck|Pass|
|pnpm test|95 passed, 0 failed/skipped|
|pnpm test:contracts|29 included in 95, passed|
|pnpm test:db|30 passed, 0 failed/skipped, existing guarded temporary PostgreSQL 17.12 cluster restarted for regression and stopped afterward|
|pnpm build|Pass|
|DATABASE_URL= pnpm test:web:mock|4 passed, 0 failed/skipped|
|node packages/catalogue/src/audit.ts|Pass, same digest and 120/3000/40 counts|
|pnpm check:mcp|Pass|
|git diff --check|Pass|

129 distinct regression tests passed. Existing standalone PostgreSQL evidence remains valid and distinct from Compose acceptance. Workflow YAML parsed and existing job definitions compared equal. The generated local credential files are ignored and untracked. Contracts, original dataset, frontend paths, all tests, database implementation and lockfile match the published checkpoint. Only the verification workflow, verifier and this progress entry are in the local candidate commit. No push or merge authorized. Await authorization to publish the candidate and verify the hosted job before declaring either gate GO.
