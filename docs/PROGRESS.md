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

## C03 and Phase 00 · hosted gate closure · 2026-12-21

**C03 GO. Phase 00 GO.** Owner approved closure contingent on the [hosted workflow](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50850056327). Verified through authenticated Actions API that the completed run belongs to backend commit `c6bc6de1f34c22a87e0edb8bb87125bb63164452` and all three jobs concluded success. [Foundation](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50850056327/job/156944381656) passed the earlier offline checks, [database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50850056327/job/156944381045) passed the guarded PostgreSQL checks, and [Compose verification](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/50850056327/job/156944381568) passed both the actual pnpm db:up verification step and project-scoped cleanup step. The latter's success requires healthy containers, both seeds with source parity and stable row versions, test:db, SDK probe, credential checks and compiled readiness. Together with recorded prior 129-test local evidence, the required Phase 00 commands have passed. No Docker repeat required. Managed PostgreSQL and live Auth remain future release checks. C04 separately approved at this checkpoint.

Compose job logs independently confirmed both project containers running healthy, generated credentials ignored/private/masked, the actual pnpm db:up command, matching seed counts 120/3000/40, catalogue digest `9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59`, identical row-version digest `b9a68bcea2360b7a2aa5054f1a74fbf492b341b9ba908477aea444f071de2cef`, both compiled HTTP health endpoints returning 200 and successful project cleanup.

## C04 · registered authentication, profiles, addresses and token grants · 2026-12-21

**C04 GO for local review.** Started from clean published C03 verification commit `c6bc6de1f34c22a87e0edb8bb87125bb63164452`, matched fetched upstream with F ancestry. C04 is authorized separately. The commit containing this entry is the C04 candidate. No C04 publication or hosted run authorized. C05 and C06 remain pending, so Phase 01 has not exited.

### Implementation and security

[Migration 002](../db/migrations/002_identity.sql) created users, profiles, addresses, tokens, base carts and receipts in the private schema. SHA-256 `3c1275618dc1b040e83758cc751a2980cd6cf9dd2b31e9f6f0cc16eb98a90684`. Constraints include unique registered auth subjects, token digests, owner/address composite FKs, user/merchant/cart uniqueness, explicit registered/eval shapes, enum and budget checks, valid allergen arrays, nonnegative safe versions, address simulation restricted to eval owners, token expiry and delegation shape. Only the documented runtime SELECT and column-scoped INSERT/UPDATE grants were added; catalogue base tables, raw descriptions and ledger remain inaccessible to runtime. The existing readiness projection now verifies the entire ordered checksum history as well as the frozen full catalogue digest. Migration 001 bytes and dataset unchanged. Adapted previous migration tests to the current migration set, keeping the failure and concurrency assertions and adding an additional checksum-drift check for 002.

[Supabase verifier](../apps/server/src/auth/supabase.ts) uses the official pinned SDK getUser(jwt) with the configured project's HTTPS origin, exact subject/issuer/audience/role, expiry and anonymous-user checks, no persistent session, bounded fetch and redirects disabled. The Auth-server lookup is the fixture seam; production never trusts decoded claims alone. Verified SDK request routing, bearer, publishable-key header and rejection behavior at the network boundary. Reference [Supabase getUser](https://supabase.com/docs/reference/javascript/auth-getuser). No live project credentials supplied. Configure SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY via the server environment. Invalid or missing Auth configuration fails closed for web authentication while process liveness is credential-free.

[Principal resolver](../apps/server/src/auth/principal.ts) creates a registered owner and empty cart atomically on the verified subject, derives one immutable principal per request and serializes owner operations with a PostgreSQL row lock. Active owner, expiry and opaque grant state are rechecked after locking. External tokens use twig_ext_ plus 32 random bytes encoded base64url, store only the SHA-256 digest with seven-day expiry and cannot access browser settings. Existing eval tokens use twig_eval_ and may read their own settings only; external and eval kinds must match their owner kind. No publicly exposed mint or delegated grant implementation. [Token management](../apps/server/src/auth/grants.ts) gives W fresh grants, active metadata and idempotent owned revocation. Unknown and foreign IDs receive the same 404 response. No bearer values in logs or receipts.

[Profile/address service](../apps/server/src/profiles/service.ts) implements GET/PUT /api/profile, GET/POST /api/addresses, PUT/DELETE /api/addresses/:id; token routes GET/POST /api/tokens and DELETE /api/tokens/:id. [HTTP adapter](../apps/server/src/http/settings.ts) uses strict frozen input/output schemas and typed errors, exact bearer parsing, origin/host checks, 16 KiB JSON limit, no-store, generated request IDs and the documented 300 calls/min credential limit with bounded in-process tracking. Address creation requires the frozen browser Idempotency-Key header. Owner-scoped receipts retain only ID/version and canonical input hash for 24 hours, returning the prior creation result on identical replay. Conflicting reuse, stale versions, selected-address archival and foreign addresses are rejected. The [location validator](../apps/server/src/profiles/geo.ts) uses the approved city centres, Haversine 50 km boundary and seven-decimal stored coordinates. Profile and selected address edits bump the owned cart version. Confirmation rows arrive in C08 and their invalidation then shares the owner transaction. The frozen TypeScript package's standalone common module is used directly through a typed workspace-module bridge, keeping its bytes and wire definitions intact while supporting native Node ESM and compiled server entrypoints.

Server adds @supabase/supabase-js 2.121.0 (the existing pinned frontend version) and the existing @twiggy/contracts workspace link. Frozen lock blob `06ab235f833111bade65da5fe90cd5a04702cfdc` adds one SDK peer snapshot, zero package records added/removed/modified; other importers unchanged. CI database/Compose jobs include test:api, and the Compose verifier checks the complete migration history following 002. No resolved Docker gate was rerun locally.

### Verification

Node 24.24.0 and pnpm 12.30.1 on Linux. Reopened the previously isolated PostgreSQL 17.12 instances, applied 002 to the existing development database (repeat migrated zero), seeded the unchanged catalogue and ran guarded tests on the separate disposable test instance. Verified 120/3000 full-row source parity, catalogue digest `9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59`, ledger entries 001 and 002 with exact checksums, no application users created in dev. The compiled server returned health/ready 200, unauthenticated 401 and unconfigured Auth 503, then shut down gracefully. Both temporary PostgreSQL instances stopped afterward.

|Command|Actual final result|
|---|---|
|pnpm install --frozen-lockfile|Pass|
|pnpm db:migrate|Pass, 002 applied then no-op|
|pnpm db:seed|Pass, original row parity preserved|
|pnpm lint|Pass, 50 files, zero warnings|
|pnpm typecheck|Pass|
|pnpm test|99 passed, 0 failed/skipped (95 prior, 4 new SDK tests)|
|pnpm test:contracts|29 passed, included in 99|
|pnpm test:db|30 passed, 0 failed/skipped, actual PostgreSQL|
|pnpm test:api|22 passed, 0 failed/skipped, actual Express/PG with Auth verifier seam|
|pnpm build|Pass, production mock exclusion|
|DATABASE_URL= pnpm test:web:mock|4 passed, 0 failed/skipped|
|node packages/catalogue/src/audit.ts|Pass, exact archive and normalized digest/counts|
|pnpm check:mcp|Pass|
|pnpm audit|Pass, no known vulnerabilities|
|git diff --check|Pass|

155 distinct tests passed, including all 129 prior tests and 26 new. The [API suite](../tests/api/settings.test.ts) covers concurrent bootstrap, invalid/forged/expired/foreign JWT and anonymous identity, wrong provider subject/role, host/origin and duplicate Authorization denials, JSON rejection and rate limits, all four diets, nullable/exact budget, source coordinate boundary, cross-owner FK/route isolation, address receipt replay and conflicts, profile/address optimistic locking, cart version bumps and active archival rules, digest-only external grant issuance and expiry/revocation, rechecking revoked grants after an owner lock wait and eval scope denials. The [SDK tests](../apps/server/test/supabase.test.ts) cover actual SDK requests at the Auth network seam with no live service access. Initial tests exposed Fetch's Host normalization and raw request's mandatory Host header; corrected using actual HTTP headers. Native Node could not strip TypeScript parameter properties, so converted the error class to explicit fields. SDK unit tests moved outside server emit sources to remove duplicate discovery. Final run passed the original and new assertions.

Frozen contracts tree `b8754f1a49500c788b09af13dab29243d4538d0b`, dataset tree `30ac439fa2c098e9393546180d1a0c696c84b669`, web tree `d5a26c8fac19ae6f8fe3e12a6582f312fc766992`, browser tree `bf81969b387b2de47dd3313c9862e490382ebc43` match the Phase 00 checkpoint. No generated credentials included. Live Supabase project/issuer configuration and managed database parity await authorized release evidence. C04 hosted CI pending authorized publication. C05 public evaluation mint, C06 catalogue/search/cart read, later MCP endpoint and delegation remain deferred. Stop at C04 review.

## C05 · evaluation token API · 2026-12-22

**C04 hosted GO. C05 local GO for review, hosted CI pending at publication of this candidate.** Owner approved C05 only, contingent on C04 hosted verification. Fetched origin and confirmed clean feature/commerce-mcp at published C04 commit `e00e63dda55a5c23abbff5155b70305cdba1894f`, descending from F. Authenticated GitHub Actions API verified [C04 workflow 51071866239](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51071866239) completed successfully with all three jobs passing: foundation 157694246903, compose-verification 157694247452 and database 157694247877. Verified the approved ownership matrix and frozen trees before editing. C06 and the Phase 01 exit remain pending.

### Implementation

[Evaluation mint](../apps/server/src/auth/eval.ts) adds public POST /api/eval/token, enabled explicitly by ENABLE_EVAL=true for local evaluation/judging and disabled by default. It accepts exactly diet, allergens, city and optional budget, using the frozen common enums, uniqueness and rupee bounds. Explicit null, numeric strings, extra keys and out-of-range/sub-paise budgets reject with 400. Omitted budget stores SQL NULL. All six approved city centres are reused for the simulated address. One PostgreSQL transaction creates a new eval owner with no Supabase subject, simulated selected address, profile, empty cart and one eval credential. No deduplication; a failure rolls back the entire graph. The C04 grant issuer now shares cryptographic token generation and digest persistence between external and eval grants. Eval owner and token share the database transaction timestamp and exact 24-hour expiry. Return only the token once. The C04 resolver supplies profile:read and commerce scopes and rechecks owner/token expiration and revocation under the owner lock. Protected settings and token management deny eval principals; the public mint requires no JWT or runner secret. Actual MCP serving is deferred to C14.

The [HTTP adapter](../apps/server/src/http/settings.ts) reuses C04 host/origin, content type, 16 KiB JSON limit, no-store, typed errors and request ID middleware. The [mint limiter](../apps/server/src/http/eval-rate.ts) uses a bounded single-process per-IP token bucket (120/minute refill, burst 60), checked before JSON parsing, with 429 and Retry-After. Untrusted forwarding headers are ignored by default; TRUST_PROXY_HOPS is explicitly configured when deployed behind trusted proxies. Existing C04 credential limiting remains in effect. A shared limiter for multi-replica deployment and future MCP transport enforcement remain later work. No migration, dependency, manifest, lockfile, frozen contract, dataset or Replit-owned file edits.

### Verification

Linux x64, Node 24.24.0 and pnpm 12.30.1. Local Docker Compose 5.8.1 / engine 29.10.2 and existing PostgreSQL services are available. Used the configured local development catalogue and separately guarded disposable test database. Previous hosted Compose gate passed in C04; C05 uses the existing CI jobs, including Compose verification on the candidate.

|Command|Actual result|
|---|---|
|pnpm install --frozen-lockfile|Pass, lockfile up to date|
|pnpm db:migrate|Pass, no unapplied migrations|
|pnpm db:seed (repeated)|Pass, 120 restaurants, 3000 dishes, 40 audited intents, 430 spice zero|
|pnpm lint|Pass, 52 files, zero diagnostics|
|pnpm typecheck|Pass|
|pnpm test|99 passed, 0 failed/skipped|
|pnpm test:contracts|29 passed, included in 99|
|pnpm test:db|30 passed, 0 failed/skipped, actual PostgreSQL|
|pnpm test:api|40 passed, 0 failed/skipped, actual HTTP and PostgreSQL|
|pnpm build|Pass, production mock exclusion|
|DATABASE_URL= pnpm test:web:mock|4 passed, 0 failed/skipped|
|node packages/catalogue/src/audit.ts|Pass, original archive SHA and normalized digest/counts|
|pnpm check:mcp|Pass, official SDK constructor compatibility|
|pnpm audit|Pass, no known vulnerabilities|
|git diff --check|Pass|

173 distinct tests passed (99 unit/contract + 30 DB + 40 API + 4 browser), including all 155 earlier C04 tests and 18 new C05 API cases. [Integration tests](../tests/api/settings.test.ts) validate all four diets both with and without budget, all six cities, exact allergen/budget/centre fields, zero and max budget, empty unselected base cart, fresh opaque tokens and owners for two sequential plus 40 simultaneous identical requests from one IP, one address/cart/token per owner, digest and TTL, invalid input/privilege/JSON rejection without writes, disabled mode, cross-owner reads and mutation denial, expiry of token and owner, revocation and locked credential recheck, actual trigger-induced profile and token insert failures with full rollback and successful subsequent mint. Burst/refill and forged forwarding headers tested with a frozen clock. All original C04 resolver and external grant assertions run, including the existing SQL fixture with mint disabled. The original sandbox blocked unzip subprocesses, the pnpm store lock and registry DNS; reruns with authorized permissions passed. No tests weakened.

Seed database catalogue digest `9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59`; snapshot before/after an additional seed confirmed identical rows and xmin with SHA-256 `35d839ef3cd9b096d7fbf0d6530f3fce444601bb25331bec2f0e0493b1ef0fd6`. Two migrations present. Source normalized SHA-256 `6d4928502cc1e0102a79a39062cc280e340b80c04438598f562dc77ece29a8fe`.

### Live Auth limitation and gate

Configured development Supabase project URL and publishable key were available. Read-only live Auth settings request returned HTTP 200; the actual SDK-backed C04 verifier rejected a forged, correctly shaped project-issuer JWT with HTTP 401. No test account credentials or valid test access token were configured. Positive registered sign-in smoke remains pending authorized test-account access. No managed database writes, Auth configuration changes, credential disclosure, paid calls or deployment. This is partial live Auth evidence only; full live Auth remains a release check.

Protected contract tree `b8754f1a49500c788b09af13dab29243d4538d0b`, dataset `30ac439fa2c098e9393546180d1a0c696c84b669`, web `d5a26c8fac19ae6f8fe3e12a6582f312fc766992`, browser `bf81969b387b2de47dd3313c9862e490382ebc43` match the C04 checkpoint. The commit containing this entry is the C05 implementation candidate. Publish only to feature/commerce-mcp under the owner's authorization and verify all hosted jobs before review. Stop at C05 gate.

## C05 · hosted gate closure · 2026-12-22

**C05 GO for owner review.** Authenticated GitHub Actions API verified [workflow 51077567247](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51077567247) for the pushed implementation commit `384667677ebbded631275efe12030ac3474804ac` on feature/commerce-mcp completed successfully. All three jobs concluded success: [foundation](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51077567247/job/157713888149), [database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51077567247/job/157713906972), and [Compose verification](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51077567247/job/157713890026). Combined with the 173 distinct local tests, the C05 review gate is satisfied. The positive live registered-user smoke remains pending test-account access as recorded above. The documentation-only closure commit records evidence for the exact implementation SHA. Phase 01 exit and C06 need separate owner approval.

## C06 · commerce discovery and Phase 01 exit · 2026-12-22

**C06 and Phase 01 local GO for owner review, subject to hosted CI on this candidate.** Authorized C06 and Phase 01 only. Fetched origin and confirmed clean feature/commerce-mcp at `57520b08b5b14502f1acc7cd619ea2bfea4fc2ed`. Authenticated Actions API verified [C05 hosted workflow 51077943184](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51077943184) for that exact checkpoint. Foundation 157715188867, database 157715188226 and compose-verification 157715189014 all concluded success. F ancestry and ownership confirmed. Local pinned Node 24.24.0, pnpm 12.30.1, Docker Compose 5.8.1, PostgreSQL 17.12 (170012). Both configured Docker services were running healthy. Before edits the restricted development pool passed readiness including the complete ledger/catalogue digest, and the separate test database authorization marker matched. No credentials displayed.

### Implementation and decisions

[Read-only commerce service](../apps/server/src/commerce/search.ts) mounts GET /api/restaurants, GET /api/restaurants/:id/menu and GET /api/cart through the existing [authenticated HTTP adapter](../apps/server/src/http/settings.ts). Derive the principal once using C04/C05 and recheck under the owner lock. Load only the caller's profile, selected active address and cart constraints; discovery without setup returns PROFILE_REQUIRED 404. Wrong city is WRONG_CITY 422; unknown valid restaurant ID is 404. Cart reads project the owned base cart and its version, stored limits and tightest budget including pre-profile empty carts. Cart mutation and checkout remain deferred.

[Discovery query adapter](../apps/server/src/http/discovery-query.ts) decodes strict GET decimal, integer, boolean and repeated allergen literals into the frozen Filter schema, rejecting repeated scalars, unknown keys, invalid enums and bounds, exponents, sub-paise monetary inputs and invalid ranges. SQL is parameterized against serving_restaurants and serving_dishes only. City, exact case-insensitive cuisine, case-insensitive literal merchant/dish name substrings (strpos, no wildcard semantics), restaurant and dish rating minima, unit-price range and availability are applied to candidate rows. Structured policy evaluates each remaining dish with its own merchant; the bounded catalogue has at most 500 dish rows per selected city. No description is selected or interpreted.

[Eligibility predicates](../apps/server/src/commerce/eligibility.ts) intersect profile, persisted request limits, new request diet and veg=true using the approved diet ordering. Union allergens, take tightest total/ETA/spice bounds, use integer paise and quantity × price. Reuse the C04 Haversine distance with the selected stored coordinates, travel = ceil(3 × km), ETA = dish prep + travel, independent of quantity. Emit ordered reasons for policy violations. Eligibility/ETA are evaluated before any per-restaurant limiting. Sort eligible first, dish rating descending, restaurant rating descending, ETA ascending, price ascending, restaurant ID and dish ID ASCII ascending. Group in best-row order, retain up to three matches and compute restaurant ETA as minimum over all matching rows. No discovery changes to profile, address, cart or limits.

The documented explicit closed-browse exception is implemented as follows: an unfiltered menu returns all source rows with every applicable eligibility reason; filtered menu/search return eligible rows, with openOnly=false also permitting otherwise compatible rows blocked solely by RESTAURANT_CLOSED. Those rows remain ineligible and sort behind open matches. Other blocked rows are visible on the unfiltered menu. No restaurant branding or description affects policy. No new schema, migration or dependency. The frozen HTTP module uses an extensionless common import. The [contract bridge](../apps/server/src/http/contracts.ts) resolves that exact dependency through a temporary scoped native Node resolution hook, shares the original runtime schemas and derives types from them. Initial NodeNext build rejected the extensionless import; the server TypeScript config now uses the existing root ESNext/Bundler resolution with explicit source imports still rewritten to .js on emit. Verified native TypeScript import and compiled HTTP entrypoint. No frozen package bytes changed.

### Verification

|Command|Actual final result|
|---|---|
|pnpm install --frozen-lockfile|Pass, frozen lockfile current|
|pnpm db:migrate|Pass, no unapplied migrations|
|pnpm db:seed twice with snapshots|Pass, both unchanged from prior snapshot|
|pnpm lint|Pass, 55 files, zero diagnostics|
|pnpm typecheck|Pass|
|pnpm test|99 passed, 0 failed/skipped|
|pnpm test:contracts|29 passed, included in 99|
|pnpm test:db|30 passed, 0 failed/skipped, actual PostgreSQL|
|pnpm test:api|54 passed, 0 failed/skipped, actual Express and PostgreSQL|
|pnpm build|Pass, production mock exclusion|
|DATABASE_URL= pnpm test:web:mock|4 passed, 0 failed/skipped|
|node packages/catalogue/src/audit.ts|Pass, exact archive and normalized digest/counts|
|pnpm check:mcp|Pass, official SDK constructors|
|pnpm audit|Pass, no known vulnerabilities|
|git diff --check; git fsck --no-dangling|Pass|
|Compiled server HTTP smoke on marker-verified test DB|Pass, public mint, R001 25-row menu, D0618 search, empty cart|

187 distinct automated tests passed (99 unit/contract + 30 DB + 54 API + 4 browser), including all 173 prior tests and 14 new C06 API cases. [API evidence](../tests/api/settings.test.ts) seeds the actual audited archive using the migration role in the same guarded disposable schema as existing C04/C05 tests. Verifies every R001 field/ID and 25 dishes against audited source, exact D0618 Kadai Paneer (Regular) at R025 ₹272, prep 15 and ETA 27, all four diets including egg/Jain restrictions in searches and menus, union/overlap of allergens, stored/request cap intersection, zero budget, unit price and quantity 1/2/50, paise boundaries, rating bounds, spice zero, ETA boundary 27/26, zero-distance registered address ETA equal to prep, exact deterministic full-city best-three/group/min-ETA ranking against an independent source oracle at 720/39/30 minutes, ID tie break, filtering before limiting, closed browse, multiple blocked reason codes, unknown/wrong-city cases, malformed/duplicate/hostile query parameters and literal wildcard handling, no-match responses, profile/cart/address row-version snapshot unchanged, registered and eval isolation, scoped grant/revocation denials, all eight injected-description merchants and observed cuisine. The existing 40 C04/C05 API cases remain. Fixed a tuple typing error in the new tests and the native compile resolution issue before final verification; no test relaxations. Additional compiled HTTP smoke is separate from the distinct test count.

Both seeds retained 120 restaurants, 3000 dishes, 40 audited intents and 430 spice-zero rows. Original archive SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`; normalized SHA-256 `6d4928502cc1e0102a79a39062cc280e340b80c04438598f562dc77ece29a8fe`. Pre/post persisted catalogue digest `9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59`; row-version-inclusive snapshot SHA-256 `35d839ef3cd9b096d7fbf0d6530f3fce444601bb25331bec2f0e0493b1ef0fd6`; two migrations. No local Compose recreation needed; existing hosted Compose gate will start clean isolated services for this candidate.

### Phase 01 checklist and live limitation

|Documented exit requirement|Evidence|
|---|---|
|C03 / Phase 00 prerequisite|Prior hosted closure, repeated DB/catalogue checks above|
|Test Supabase config or local verifier fixture|Verified local Auth fixture plus configured project|
|Four diets with and without budget|C05 real HTTP/PG cases rerun; C06 all four diet searches/menus|
|Two simultaneous identical profiles|C05 40 concurrent mints plus two sequential distinct graphs rerun|
|Bad JWT and revoked token|C04 and C05 regression cases, C06 revoked credential denied|
|R001 full menu, city mismatch|Exact 25 rows, wrong-city 422, registered/eval cases|
|D0618, spice 0, price boundaries|Exact D0618, 27-minute ETA, zero-spice D0013, zero and inclusive paise/quantity boundaries|
|Actual two-user HTTP and frozen response schemas|Registered/eval owner isolation plus contract-parsed search/menu/cart and established settings routes|
|Required db:migrate, test, test:db, test:api and all prior offline commands|All passed in table above|

Owner-configured Supabase URL and publishable key present in environment files. Repeated read-only live Auth settings HTTP 200 and actual SDK-backed forged JWT rejection HTTP 401. No authorized test-account credentials or valid test access token found in the configured environment, so positive registered-user sign-in remains pending test-account access. Phase 01 explicitly accepts the local verifier fixture and requires live Auth project verification separately before release. No managed database or Auth configuration changes, credential disclosure, paid calls or deployment. Phase 01 local GO, release live Auth pending.

Frozen contracts tree `b8754f1a49500c788b09af13dab29243d4538d0b`, dataset tree `30ac439fa2c098e9393546180d1a0c696c84b669`, web tree `d5a26c8fac19ae6f8fe3e12a6582f312fc766992`, browser tree `bf81969b387b2de47dd3313c9862e490382ebc43`, lockfile and migrations match C05. The commit containing this entry is the C06 implementation candidate. Publish only on feature/commerce-mcp and verify hosted CI prior to the Phase 01 review gate. C07 requires separate approval.

## C06 and Phase 01 · hosted gate closure · 2026-12-22

**C06 GO. Phase 01 GO for owner review.** Authenticated GitHub Actions API verified [workflow 51080876529](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51080876529) for published implementation commit `ed6f17906102ca0facc9bf9f489d64951d4168da` on feature/commerce-mcp completed successfully. All required jobs concluded success: [foundation](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51080876529/job/157725373490), [database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51080876529/job/157725373854), [Compose verification](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51080876529/job/157725372957). Together with the local 187 distinct tests and compiled discovery smoke, every listed Phase 01 exit requirement has passed. The positive live registered sign-in check remains pending test-account access before release, as recorded above. This documentation-only closure commit records the hosted result for the exact implementation SHA. Stop at Phase 01 review; C07 and subsequent tasks require separate approval.

## C07 · centralized candidate-cart policy · 2026-12-22

**C07 local GO for owner review, hosted CI pending at publication of this candidate.** Owner approved C06/Phase 01 and C07 only. Fetched origin and confirmed clean feature/commerce-mcp at published checkpoint `6fb32bff86f08e1f4b8f43337a463261f5693ed5`. Authenticated GitHub Actions API verified [Phase 01 workflow 51081265818](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51081265818) for that exact SHA. Foundation 157726726217, database 157726726914 and compose-verification 157726727052 all completed successfully. Reviewed authorized scope, ownership, contracts, C06 predicate code, Commerce API and security model. Restricted local development pool returned readiness true (PostgreSQL 17.12, server_version_num 170012), and the separate disposable test authorization marker matched before edits. Pinned Linux Node 24.24.0 and pnpm 12.30.1.

### Implementation and boundaries

[Central policy service](../apps/server/src/commerce/policy.ts) exposes evaluateCart(pool, principal, completeCandidate, request) with the existing commerce scope and authenticated owner-lock recheck. The transaction-compatible evaluateCartUnderOwnerLock entry is also exercised under withOwner so subsequent cart/checkout services can evaluate within their existing transaction. The cart domain supplies every retained/proposed ID and quantity in the complete candidate. Strict candidate shape rejects additional price, owner, approval or other fields; malformed requests return INVALID_REQUEST. Quantity validation uses the frozen Quantity schema and the policy reports invalid per-line and aggregate 1–50 bounds. Duplicate IDs reject as INVALID_REQUEST, in keeping with frozen Cart uniqueness. Caller-provided values cannot supply catalogue facts, prices, profile or selected address.

Extracted the existing C06 [owner-state read](../apps/server/src/commerce/owner-state.ts) and [fixed serving projections](../apps/server/src/commerce/catalogue.ts) for both discovery and policy. Owner-scoped SQL loads the current profile, selected non-archived address and persisted request constraints. Parameterized serving-view queries reload all candidate dish IDs and their actual restaurants. No raw catalogue description is selected. Frozen Dish/Restaurant schemas and coordinate bounds validate facts before evaluation. Valid but absent dish ID yields NOT_FOUND; malformed or inconsistent catalogue facts (including missing/unknown allergens or mismatched restaurant) yield UNAVAILABLE and no trustworthy line projection. Unknown or ambiguous requested allergens fail strict Limits validation with INVALID_REQUEST 400, pending clarification. Invalid persisted constraints/profile fail closed. Missing setup on a nonempty candidate yields PROFILE_REQUIRED, while an empty cart can still be read/evaluated for recovery.

Refactored [shared eligibility](../apps/server/src/commerce/eligibility.ts) so C06 evaluateDish and whole-candidate policy use the same assessDish predicates: diet intersection (Jain requires explicit Jain-friendly veg, veg only veg, egg permitted by eggetarian), profile/persisted/request allergen union, availability, selected city, min/max spice, tightest total/ETA constraints, valid quantity and exact Haversine travel. Quantity-independent cart ETA for one complete merchant = maximum preparation time plus the common travel time, computed as max line ETA. Mixed merchants produce MIXED_RESTAURANT and no combined ETA. Each valid and invalid candidate line is examined, with deterministic ordered line reasons and deduplicated ordered cart violations, stable ASCII dish-ID order, and no input mutation. Partial known facts can still produce applicable violations when setup/facts are missing. Removal recovery can evaluate a reduced candidate even when other lines remain blocked. Never infer safety or authorization from descriptions, names or branding. No LLM calls or approval state.

C07 preserves the existing C06 per-line budget check using catalogue integer paise and reports the effective tightest cap; authoritative sum of all cart line prices, accumulated-budget validation and cart price projection are C09. The internal evaluation result has no full-cart total or approval field. Cart-line schema/transactions, persisted mutations and user-facing mutation endpoints are C08/C09. C07 adds no migration, dependency, endpoint or managed-service changes. No positive registered live Auth account supplied; the Phase 01 release limitation remains pending and no live calls are needed for C07.

### Tests and evidence

The [dedicated policy suite](../tests/policy/cart.test.ts) uses the actual audited ZIP projection as fixtures. All four profiles × all 3,000 rows (12,000 comparisons) verify independent compatibility/availability and C06 line-reason/ETA/fact parity. Exhaustive 256 combinations of profile/stored/request diet × actual Jain/veg/egg/nonveg categories. Every seven recorded allergens checked independently from profile, persisted and request sources, overlap and omission, strict unknown allergy rejection. Multi-line policy evaluation verifies stricter constraints, quantity bounds including null/undefined/string/fraction/0/51/nonfinite and aggregate 50/51, duplicate/invalid fields, empty and missing setup, mixed restaurants/cities/closed rows, spice 0 and 5, exact ETA boundaries and zero distance, one-trip parallel prep and quantity independence, simultaneous violations and reduced-candidate recovery. Missing/invalid catalogue facts, wrong associated IDs, invalid coordinates, prices and allergens fail closed. All eight injected-description restaurant IDs exercise actual audited dish facts, correct price/diet/allergy/budget results, no description or approval field. Freeze/snapshot tests verify deterministic ordering and independent result arrays.

Three [actual PostgreSQL integration cases](../tests/api/settings.test.ts) extend the existing seeded discovery suite: owner-lock evaluation of every line with persisted constraints, C06 menu parity, unchanged profile/cart/address rows and xmin, invalid injected price and missing ID, distinct eval owners, revoked credential denial, registered setup and exact selected location, and actual restricted-view evaluation of all eight injected merchants with runtime description-access denial. The compiled policy smoke also verified a fresh eval owner, two audited lines, allergy rejection and parallel ETA with trusted integer price on the guarded test database.

The initial typecheck exposed readonly tuple fixture typing; corrected with explicitly typed cases. Initial policy run had two fixture defects: representative category used the profile name eggetarian instead of the catalogue type egg, and the helper default substituted 1 for an explicit undefined quantity. Corrected the category and supplied raw undefined; original assertions passed. No test relaxations.

|Command|Actual final result|
|---|---|
|pnpm install --frozen-lockfile|Pass, lockfile current|
|pnpm db:migrate|Pass, no unapplied migrations|
|pnpm db:seed twice with snapshots|Pass, unchanged before/after|
|pnpm lint|Pass, 59 files, zero diagnostics|
|pnpm typecheck|Pass|
|pnpm test|149 passed, 0 failed/skipped (99 prior + 50 policy)|
|pnpm test:contracts|29 passed, included in 149|
|pnpm test:policy|50 passed, included in 149|
|pnpm test:db|30 passed, 0 failed/skipped, actual PostgreSQL|
|pnpm test:api|57 passed, 0 failed/skipped, actual Express/PostgreSQL|
|pnpm build|Pass, production mock exclusion|
|DATABASE_URL= pnpm test:web:mock|4 passed, 0 failed/skipped|
|node packages/catalogue/src/audit.ts|Pass, measured original/normalized digests|
|pnpm check:mcp|Pass, official SDK constructor probe|
|pnpm audit|Pass, no known vulnerabilities|
|git diff --check; git fsck --no-dangling|Pass|
|Compiled C07 policy smoke on marker-verified test DB|Pass, separate smoke from test count|

**240 distinct tests passed** (149 unit/contract/policy + 30 DB + 57 API + 4 browser), all 187 previous and 53 new. The normal pnpm test includes tests/policy, and the foundation hosted workflow also runs explicit pnpm test:policy. Database and Compose jobs retain test:api and all prior checks. No live/model suites invoked.

Both seed runs returned 120 restaurants, 3000 dishes, 40 audited intents, 430 spice zero; original archive SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`, normalized SHA-256 `6d4928502cc1e0102a79a39062cc280e340b80c04438598f562dc77ece29a8fe`. Complete persisted catalogue digest `9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59`, unchanged row-version-inclusive digest `35d839ef3cd9b096d7fbf0d6530f3fce444601bb25331bec2f0e0493b1ef0fd6`. Two migrations present. No managed database or configuration changes.

Frozen contracts tree `b8754f1a49500c788b09af13dab29243d4538d0b`, dataset `30ac439fa2c098e9393546180d1a0c696c84b669`, web `d5a26c8fac19ae6f8fe3e12a6582f312fc766992`, browser `bf81969b387b2de47dd3313c9862e490382ebc43`, lockfile and migrations match Phase 01. Root manifest changes only policy test scripts; CI adds policy gate. This entry is part of the C07 candidate commit. Publish exclusively on feature/commerce-mcp and verify hosted CI. Phase 02 exit remains pending C08 and later authorized tasks. Stop at C07 review.

## C07 · hosted gate closure · 2026-12-22

**C07 GO for owner review.** Authenticated GitHub Actions API verified [workflow 51084546725](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51084546725) for published implementation commit `e48e539ddf0f40c8e76c1a20e5ca1ac0cb16c3c0` on feature/commerce-mcp completed successfully. All required jobs concluded success: [foundation (including explicit policy gate)](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51084546725/job/157738150949), [database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51084546725/job/157738150788), [Compose verification](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51084546725/job/157738150181). Together with the 240 distinct local tests and compiled policy smoke, C07 review requirements have passed. The documentation-only closure commit records evidence for the exact implementation SHA. Phase 02 exit, cart-line persistence and mutation transactions (C08), authoritative full-cart pricing (C09) and later tasks remain pending separate approval. Stop at C07 review.

## C08 · Phase 02 schema and internal cart transactions · 2026-12-22

**C08 local GO for owner review, hosted CI pending at publication of this candidate.** Owner approved C07 and C08 only. Fetched origin and confirmed clean feature/commerce-mcp at published `0db89b414e5e01294a63fc1dfbc3c4fce1cb22a0`. Authenticated Actions API verified [C07 workflow 51084866910](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51084866910) on that exact SHA. Foundation 157739285352, database 157739284687 and compose-verification 157739285191 all concluded success. Reviewed ownership, approved schema/Commerce API/security model, previous migrations, owner lock and C07 policy. Pre-edit restricted development pool readiness true; PostgreSQL 17.12 (170012), separate disposable authorization marker verified. Linux Node 24.24.0, pnpm 12.30.1.

### Migration and security

[003_commerce.sql](../db/migrations/003_commerce.sql) adds cart_items, confirmations, orders, order_items and events. SHA-256 `9d7fce32cf08f8917850e124541c4aa4f86dd27c68912b2cc518dc6c9dc46f27`. Reuses receipts created in 002 (owner/operation/key PK, digest, result, expiration index and scoped upsert grants), existing owner/merchant composite keys on carts and dishes, and identity tables without rewriting their rows. Cart lines have per-line 1–50 quantities, composite cart/merchant and dish/merchant FKs, and cascade only with cart deletion. Confirmations bind owned cart/address and optional owned token, channel shape, safe versions, 32-byte hash, object snapshot, positive bounded total, expiry and high-value extra-stage constraint. Orders bind unique owned confirmation, positive bounded monetary/ETA/duration values, object snapshots, lifecycle enum and terminal due-time invariant. Historical order items retain independent original-format dish IDs, bounded quantity/unit paise and object facts. Events enforce owner inheritance from order, unique sequence and status. Owner/history/due/FK indexes support subsequent services. Aggregate quantity, candidate integrity and approval/timeline sequence are service-level invariants as specified by the schema. No checkout, approval, order or simulator implementation.

Private schema and runtime separation preserved. Runtime may modify cart restaurant/constraints/version and scoped cart items, update confirmation lifecycle fields, and insert/select immutable order lines/events. Orders permit only status and next_due updates after insert. No grant of history deletion, snapshot mutation, catalogue base reads or DDL. This migration installs the approved bounded Phase 02 storage permissions for later services. Existing public/anon/authenticated schema revocations and migration-role ownership remain. Migrations 001 and 002 unchanged at SHA-256 `0c59c0523c45a523c81a86b24b9df022a41ad6738ec16c884964e997490fdc03` and `3c1275618dc1b040e83758cc751a2980cd6cf9dd2b31e9f6f0cc16eb98a90684`.

### Internal command service and decisions

[applyCartCommand](../apps/server/src/commerce/cart.ts) supports add/increment, set absolute existing quantity, remove, atomic swap with existing-target merge, tighten and explicit web registered reset. Strict internal command shape validates approved IDs, Quantity, Limits, optimistic Version and optional UUID idempotency key. Owner is derived from the authenticated principal, never command input. requireScope and existing withOwner recheck active/expiry/revocation after the real owner row lock. Acquire the owned cart FOR UPDATE, read receipt before version comparison, reread actual cart lines, construct the complete candidate and evaluate via C07 using current profile/address and trusted serving views. Reject invalid/mixed/missing candidates. Remove and tighten permit recovery with remaining diet/allergy/city/availability/spice/ETA/per-line-budget violations, while structural data integrity remains enforced. One-item cross-merchant swap is allowed when resulting cart is single-merchant. Only changed line rows are written; last removal and reset set merchant NULL. Tightening retains omitted and explicitly undefined constraints, unions and sorts allergens, rejects explicit scalar widening and contradictory spice intersections with 409 LIMITS_CONFLICT. Profile restrictions remain independent. A no-op tightening keeps the prior version and confirmation state; accepted line commands and explicit reset bump once, including same-value edits and undo.

Under owner/cart locks, applicable outstanding unconsumed confirmations are invalidated before line FK writes; cart, item and receipt mutations commit in one transaction. [Shared cart-state helper](../apps/server/src/commerce/cart-state.ts) now also locks and increments cart version and invalidates outstanding confirmations during successful profile and selected-address changes. Inactive address edits and failed/stale settings do not invalidate. Consumed confirmation history remains intact. Receipt lookup/upsert is shared with C04 address creation through [receipts.ts](../apps/server/src/db/receipts.ts), preserving the existing address hash format. Canonical cart request hashes sort object keys and allergen sets, retain validated expectedVersion/payload, scope by owner/operation/key, return the prior committed ID/version for active matching keys even after later mutations, reject changed content KEY_REUSED 409. Database clock defines 24-hour logical validity, expired keys can be used afresh through atomic upsert. Physical expiry purge is the documented separate maintenance responsibility. Only ID/version and digest are stored; no bearer values or cart snapshots in receipts.

The internal readCartPolicy refresh reads actual owner lines and reports C07 eligibility/violations, version and limits without full-cart price projection. applyCartCommand returns committed ID/version metadata. The existing Phase 01 GET cart surface serves the empty-cart path; nonempty priced projection, authoritative sum/accumulated-budget checks and public cart mutation routes remain C09. No new HTTP/MCP routes, checkout or lifecycle code.

### Verification

|Command|Actual final result|
|---|---|
|pnpm install --frozen-lockfile|Pass, lockfile current|
|pnpm db:migrate twice|Pass, 003 applied to local 002 development database then no-op|
|pnpm db:seed twice with snapshots|Pass, identical pre/post rows and xmin|
|pnpm lint|Pass, 63 files, zero diagnostics|
|pnpm typecheck|Pass|
|pnpm test|149 passed, 0 failed/skipped (99 unit/contract + 50 policy)|
|pnpm test:contracts|29 passed, included in 149|
|pnpm test:policy|50 passed, included in 149|
|pnpm test:db|52 passed, 0 failed/skipped, actual PostgreSQL|
|pnpm test:api|58 passed, 0 failed/skipped, actual Express/PostgreSQL|
|pnpm build|Pass, production mock exclusion|
|DATABASE_URL= pnpm test:web:mock|4 passed, 0 failed/skipped|
|node packages/catalogue/src/audit.ts|Pass, pinned original/normalized digests|
|pnpm check:mcp|Pass, official SDK constructor probe|
|pnpm audit|Pass, no known vulnerabilities|
|git diff --check; git fsck --no-dangling|Pass|
|Compiled C08 service smoke on marker-verified test DB|Pass, mint, idempotent add, swap, read policy, remove|

**263 distinct tests passed** (149 unit/contract/policy + 52 DB + 58 API + 4 browser), all 240 prior and 23 new. [Migration tests](../tests/db/foundation.test.ts) exercise clean migration, atomic failed migration, full ledger checksum checks including 003, actual upgrade from 002 with registered/eval identities, profiles, addresses, tokens, carts, receipt, catalogue rows and xmin unchanged. Existing unknown-migration test now derives the first unknown ID from the migration count, retaining its assertion. [New actual PostgreSQL suite](../tests/db/cart.test.ts) proves ordered add/increment/set/remove, merge swap and sole-merchant change, invalid swap rollback, 0/1/50/51 individual/aggregate bounds, wrong city/closed/diet/allergen/spice/ETA/mixed rejection, tighten conflict and no-op, stale versions, blocked-cart recovery and registered reset only. Distinct pools contend on a deliberately held real owner lock (pg_stat_activity verifies waiting sessions) for same-dish increments, independent distinct dishes, stale version contenders and duplicate keys. Canonical allergen reorder matches replay, changed request same key rejects, keys isolated by owner/operation, expired key creates new version, receipt metadata/digest/retention verified. Late injected receipt INSERT trigger failure after cart/confirmation writes rolls all state and xmin back, then retry succeeds. Actual revocation during lock wait blocks mutation. Confirmation invalidation survives undo, leaves consumed history, works on profile/address changes, preserves unrelated address and no-op/replay state. SQL checks verify composite merchant and cross-owner cart/address/token/confirmation constraints, quantity/hash/version/channel/price/status/expiry/object bounds, FK cascade behavior, historical IDs and immutable order/event permissions. [HTTP regression](../tests/api/settings.test.ts) confirms mutation/checkout routes remain 404 and empty cart unchanged. Test DB script serializes schema-reset files via --no-file-parallelism; within concurrency tests real independent clients/pools remain concurrent. Initial new test typecheck found an unavailable root zod type import and incorrect Promise.allSettled generic; corrected with ReturnType of the existing schema and explicit settled-result type. No test relaxations.

Local dev upgrade from 002 to 003 and two seeds retained 120 restaurants, 3000 dishes, 40 audited intents and 430 spice zero. Full catalogue digest `9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59`, row-version-inclusive digest `35d839ef3cd9b096d7fbf0d6530f3fce444601bb25331bec2f0e0493b1ef0fd6`, three migrations and readiness true. Local development identity tables were empty before/after; the disposable nonempty 002 upgrade demonstrates preservation. Original archive SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`, normalized SHA-256 `6d4928502cc1e0102a79a39062cc280e340b80c04438598f562dc77ece29a8fe`. No managed database or Supabase configuration changes, paid calls, credential disclosure or deployment. Positive live Auth remains pending previously recorded test-account access.

Frozen contract tree `b8754f1a49500c788b09af13dab29243d4538d0b`, dataset tree `30ac439fa2c098e9393546180d1a0c696c84b669`, web tree `d5a26c8fac19ae6f8fe3e12a6582f312fc766992`, browser tree `bf81969b387b2de47dd3313c9862e490382ebc43`, lockfile and previous migration checksums match C07. This entry is part of the C08 implementation candidate. Publish exclusively to feature/commerce-mcp and verify hosted CI. Phase 02 exit gate remains pending C09 and later separately approved tasks. Stop at C08 review.

## C08 · hosted gate closure · 2026-12-22

**C08 GO for owner review.** Authenticated GitHub Actions API verified [workflow 51090020584](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51090020584) for the published implementation commit `7c5a2725ee235abbd7f68d6c4759e5eb72b4db33` on feature/commerce-mcp completed successfully. All three jobs concluded success: [foundation](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51090020584/job/157757286946), [database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51090020584/job/157757286652), [Compose verification](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51090020584/job/157757286469). Together with 263 distinct local tests, local migration 003 upgrade and compiled internal cart smoke, every C08 review requirement has passed. The documentation-only closure records hosted evidence for the exact implementation SHA. Phase 02 exit and C09 authoritative pricing, accumulated budget and public mutation adapter await separate approval. Stop at C08 review.

## C09 · authoritative pricing, accumulated budget and authenticated cart HTTP · 2026-12-22

**C09 local GO for owner review, hosted CI pending at publication of this candidate.** Owner approved C08 and C09 only. Fetched origin and verified clean feature/commerce-mcp at published `7788ea15defd6ed8b920ab3be88713eb7ddd2722`. Authenticated Actions API verified [C08 workflow 51090345915](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51090345915) for that SHA; foundation 157758427709, database 157758426982 and compose-verification 157758427783 all succeeded. Independent frontend remote reference advanced on fetch; no integration or edits. Reviewed approved contracts, owner/receipt/profile invalidation and C07/C08 services. Pinned Linux Node 24.24.0, pnpm 12.30.1. Local PostgreSQL 17.12 (170012) readiness true before edits, migration 003 checksum and guarded disposable marker verified.

### Pricing and lock resolution

Extended [whole-candidate policy](../apps/server/src/commerce/policy.ts) with each valid line's integer pricePaise × quantity, exact sum totalPaise and BUDGET_EXCEEDED over the minimum profile/persisted/request cap. Missing/inconsistent facts and invalid quantities have no fabricated monetary total; invalid price facts are UNAVAILABLE. Null means no budget, zero means zero allowance. Reuse frozen money/quantity schemas and C06 per-line reasons. Individually compatible items can remain eligible when the aggregate is blocked; cart-level violations report the accumulated-budget conflict. Strict-under is represented by the inclusive cap one paise below the target, per the approved contract. No fees, taxes or discounts. ₹2,000 is irrelevant to the spending cap; checkout is later.

The runtime role's actual `SELECT ... FOR SHARE` against serving_dishes failed with SQLSTATE 42501 during preflight. PostgreSQL requires UPDATE privilege for row locks, but catalogue writes are forbidden to runtime. The required [migration 004](../db/migrations/004_catalogue_locks.sql), SHA-256 `cea8aeaf38aff9b7a586b3e1c6ad2dfaf609aa05c8fae47d6434358995bddd4d`, adds a narrow SECURITY DEFINER lock-only function owned by the migration role. Fixed pg_catalog search path, schema-qualified serving views, bounded validated IDs, no dynamic SQL, no returned facts, explicit PUBLIC execute revocation and runtime-only execution grant. Locks D rows then associated R rows, each ASCII sorted FOR SHARE, held to caller transaction end. [Catalogue loader](../apps/server/src/commerce/catalogue.ts) reads prices and other facts through the existing restricted views after locking, with no new catalogue write/base-read grants. PostgreSQL tests prove concurrent dish price and restaurant availability updates block on these locks; a price committed while mutation waits is read afterward and enforced. Runtime direct row-lock query and catalogue update remain denied. C08 command order now owner → cart → outstanding confirmations → catalogue locks, then validation/invalidation/writes/receipt in the same transaction. Existing authenticated read evaluation takes owner/cart/catalogue locks. This is the necessary new migration to reconcile row-lock and least-privilege requirements; existing 001–003 bytes remain untouched. The implementation plan reserves the next sequential 005 for the future agent migration (C16), with no agent work.

### Cart projection and HTTP

[Cart service](../apps/server/src/commerce/cart.ts) reuses C08's command engine. Every non-replayed complete proposed candidate is priced under the owner transaction before validating any mutation. Add/increment/set/swap reject accumulated overspend, including swaps merging target quantities, with no changes to version, lines, constraints, confirmations or receipts. Remove, tighten and explicit W reset preserve the C08 recovery rules. The new GET/read projection validates the frozen Cart including every actual item, unit and line price, quantity, total, projected ETA, effective cap, stored limits, eligible/reasons and version. No price or authority inputs are accepted.

Activated [all seven authenticated HTTP routes](../apps/server/src/http/settings.ts) only after the dedicated pre-route pricing/policy and PostgreSQL gates passed (53 policy and 56 DB cases). Strict body/query/path schemas use the frozen types. PATCH requires JSON and is allowed by existing CORS preflight. Existing host/origin, bearer, scope, rate, no-store, body size and typed error handling apply; reset remains web registered only. Optional UUID Idempotency-Key is parsed from distinct headers; duplicate or malformed headers reject, and client-supplied price/total/fee/discount/owner fields reject. C08 returns the exact original ID/version receipt before checking stale versions; HTTP uses that receipt then separately refreshes the current authoritative priced Cart under the owner lock, exposing committed action version in response header X-Cart-Committed-Version without changing the frozen Cart body. Replays after later edits return the original receipt version header with the current Cart/version. Failed mutations have no committed-version header. If a registered owner clears the selected address while cart lines exist, frozen nonempty Cart requires a positive ETA, so the refresh returns documented PROFILE_REQUIRED until setup is restored or all lines are removed. Recovery commands still commit and expose their committed version even if the separate refresh cannot project a nonempty Cart. Actual HTTP test verifies partial removal, identical replay and subsequent restored-address read in that scenario. No invented ETA or frozen-schema changes.

### Verification

|Command|Actual final result|
|---|---|
|pnpm install --frozen-lockfile|Pass, frozen lockfile current|
|pnpm db:migrate twice|Pass, 004 applied to local 003 development DB then no-op|
|pnpm db:seed twice with snapshots|Pass, unchanged rows/xmin|
|pnpm lint|Pass, 63 files, zero diagnostics|
|pnpm typecheck|Pass|
|pnpm test|152 passed, 0 failed/skipped (99 unit/contract + 53 policy)|
|pnpm test:contracts|29 passed, included in 152|
|pnpm test:policy|53 passed, included in 152|
|pnpm test:db|56 passed, 0 failed/skipped, actual PostgreSQL|
|pnpm test:api|70 passed, 0 failed/skipped, actual Express/PostgreSQL|
|pnpm build|Pass, production mock exclusion|
|DATABASE_URL= pnpm test:web:mock|4 passed, 0 failed/skipped|
|node packages/catalogue/src/audit.ts|Pass, pinned archive/normalized digests|
|pnpm check:mcp|Pass, official SDK constructors|
|pnpm audit|Pass, no known vulnerabilities|
|git diff --check; git fsck --no-dangling|Pass|
|Compiled C09 actual HTTP flow on marker-verified test DB|Pass, see measured flow below|

**282 distinct tests passed** (152 unit/contract/policy + 56 DB + 70 API + 4 browser), all 263 prior and 19 new. [Policy tests](../tests/policy/cart.test.ts) verify per-line multiplication, aggregate cap, one-paise inclusive/strict-under boundary, profile/stored/request minimum, omitted/zero cap, fractional-rupee integer paise and invalid price facts; existing eight injected merchants now assert authoritative aggregate sum rather than the intentionally absent C07 total. [DB tests](../tests/db/cart.test.ts) prove add/increment/set/merged-swap accumulated-budget rollback with unchanged version, receipt and confirmation snapshots, independent connections racing for joint cap, live price lock wait followed by updated price rejection, real shared dish/restaurant locks blocking unrelated writers, exact function ACL/search path and direct catalogue DML denial. [Upgrade tests](../tests/db/foundation.test.ts) retain 002→003 and additionally verify 003→004 with preserved catalogue/identity/receipt rows and migration history.

[Actual HTTP regressions](../tests/api/settings.test.ts) validate all seven priced routes, exact unit/line/sum/ETA/version, swap merging and over-cap failure, persisted/request/profile cap precedence, strict-under/exact/zero/unbounded amounts, price changes between discovery and mutation and after add, blocked read/partial removals, profile cap edits and missing-address recovery, receipt replay after later edit, rejected key reuse and stale version, concurrent additions and duplicate keys, registered-only reset, revoked/external/foreign user denial, malformed/extra fields and duplicate key headers, PATCH preflight/origin protections, no-store, and confirmation invalidation only on valid commands. C08's deliberate unexposed cart-route test now preserves the assertions for the still-unexposed checkout routes. All prior C07 dietary/allergy/description injection tests continue to run. First runtime lock probe established 42501 and justified the new narrow migration; an initial new API test used the prior describe's helper name, corrected before final typecheck. No existing policy assertions relaxed.

Compiled HTTP smoke on fresh Bengaluru veg evaluation token with ₹500 budget: mint HTTP 200, compatible search HTTP 200 exposing D0001 ₹343, add HTTP 200 with totalPaise 34300/version 1, GET matched exactly, D0005 add HTTP 422 BUDGET_EXCEEDED, subsequent GET identical to prior priced cart, swap to D0005 HTTP 200 totalPaise 28600/version 2, final GET identical. No bearer values emitted. No checkout, approval, placement, MCP transport, provider or deployment.

Local 003→004 upgrade succeeded then no-op. Before/after both seeds preserved all catalogue rows and xmin, 120 restaurants, 3000 dishes, 40 audited intents, 430 spice zero, row-version-inclusive SHA-256 `35d839ef3cd9b096d7fbf0d6530f3fce444601bb25331bec2f0e0493b1ef0fd6`, persisted digest `9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59`. Local development commerce tables empty before/after, four migrations, readiness true. Original ZIP SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`, normalized SHA-256 `6d4928502cc1e0102a79a39062cc280e340b80c04438598f562dc77ece29a8fe`.

Protected contracts tree `b8754f1a49500c788b09af13dab29243d4538d0b`, dataset `30ac439fa2c098e9393546180d1a0c696c84b669`, web `d5a26c8fac19ae6f8fe3e12a6582f312fc766992`, browser `bf81969b387b2de47dd3313c9862e490382ebc43`, lockfile and migration 001/002/003 SHA-256 `0c59c0523c45a523c81a86b24b9df022a41ad6738ec16c884964e997490fdc03`, `3c1275618dc1b040e83758cc751a2980cd6cf9dd2b31e9f6f0cc16eb98a90684`, `9d7fce32cf08f8917850e124541c4aa4f86dd27c68912b2cc518dc6c9dc46f27` match C08. No dependencies added. No managed database/Auth modifications or credentials disclosed; positive live Auth remains pending test-account access before release. This entry is part of the C09 candidate commit; publish only to feature/commerce-mcp and verify hosted CI. Phase 02 exit remains pending C10 and later separate approvals. Stop at C09 review.

## C09 · hosted gate closure · 2026-12-23

**C09 GO for owner review.** The staged, locally verified candidate was preserved after the automatic approval review could not complete the initial commit because its usage limit was reached. Resumed with owner authorization, fetched and checked the unchanged C08 branch and candidate, committed and published `9fc31f036f867928d456fa5b183387b8e4eb5239` exclusively to feature/commerce-mcp. Authenticated GitHub Actions API verified [workflow 51352384789](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51352384789) for that exact SHA completed successfully. All required jobs concluded success: [foundation](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51352384789/job/158651079877), [database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51352384789/job/158651080576), and [Compose verification](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51352384789/job/158651080486). Combined with the 282 distinct local tests and compiled HTTP smoke above, C09 requirements have passed. The documentation-only closure records evidence for the exact implementation SHA. Phase 02 exit and C10 checkout preview require separate approval. Stop at C09 review.

## C10 · secure preview · 2026-12-23

**C10 local focused GO, hosted gate pending final publication.** Authorized together with C11 and C12 from clean backend SHA `3ffa2cc45a0034f18522a3d8f80b907175a194fc`. Fetched origin, confirmed exact upstream and foundation ancestry, verified [C09 CI 51352676962](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51352676962) for the approved SHA with foundation, database and Compose jobs successful. Frozen contract, dataset and web/browser trees match the foundation. Node 24.24.0, pnpm 12.30.1. Existing migration 003 confirmation table and 004 catalogue locks suffice.

Preview uses owner/cart/confirmation/catalogue locks and the existing complete-candidate policy and Cart projection. Canonical JSON recursively sorts keys, sorts line IDs and allergen sets, stores integer-paise caps and trusted unit prices, normalized address, cart/profile/address versions, restaurant facts, effective constraints, total and ETA. Database-generated UUID and a single DB timestamp establish the exact 300-second lifetime. Supersession and insertion share a transaction. No order or approval write.

Initial test run found the disposable container stopped; pnpm db:up restored healthy local services. The strict policy location schema initially rejected full Address projection; corrected by passing the existing location-only projection. pnpm typecheck and pnpm lint passed. pnpm test:checkout passed 3 actual HTTP/PostgreSQL tests including deterministic digest, same-version supersession, empty/blocked/stale requests, DB lifetime and external/web/eval bindings. Suite is included in test:api (serial schema resets); no new dependencies or migrations. Continue to C11 under the owner's authorization. Full regression and hosted evidence follow C12.

## C11 · checkout approval · 2026-12-23

**C11 local focused GO, hosted gate pending final publication.** C10 checkpoint `78bf31205023071ff64a859693c14ccb1b182300`. Registered-only stage endpoint uses shared locked confirmation validation, owner/channel/credential lookup, consumed/invalidation/version/expiry ordering, profile/address bindings and current canonical digest. First and extra stage writes are separate and reject duplicate, early or unnecessary stages. Exact threshold verified at 200000 and 200001 paise. Private stage recording remains guarded by verified web principal; delegated approval additionally needs C16 controller/event validation before it can be enabled. No public delegated route. External/eval first high-value host assertion records only approved_at even with an early flag, returns a challenge outcome for the placement adapter to commit, and requires the subsequent matching flagged invocation. Host assertions cannot establish human presence.

pnpm typecheck, pnpm lint and pnpm test:checkout passed, 9 actual PostgreSQL/HTTP and internal service tests (3 C10, 6 C11), including owner and same-owner credential mismatch, wrong channel, rejected E stage endpoint, stale profile/address/cart, expired and superseded previews, separate stages and host challenge persistence. Continue to C12 automatically. Full regression and hosted evidence follow C12.

## C12 · atomic checkout, history and cancellation · 2026-12-23

**C12 local GO for owner review, hosted CI pending publication.** C11 checkpoint `7178e68d2aab6c9b8b820b3c9a1a9065f803f38e`. Implemented [placement](../apps/server/src/orders/checkout.ts), [history and lifecycle](../apps/server/src/orders/history.ts) and strict HTTP adapters. The owner-first transaction locks the cart and outstanding confirmations, scopes the target to owner/channel/credential, checks consumed state before invalidation/version and expiry, verifies profile/address versions, locks catalogue facts and recomputes the complete canonical snapshot. Rechecks expiry after catalogue waits. Host high-value challenge commits approved_at alone; the subsequent flagged call consumes and records extra_at atomically with order creation. Registered checkout uses separately stored stages. Conditional consume uses the same DB instant as placement and seq 1. Order lines retain trusted facts and exact quantities, restaurant and address snapshots are immutable, the cart clears request limits and increments version. SQLSTATE 40001 and 40P01 permit at most two retries after transaction abort; other failures propagate. Unknown commit outcomes require reconciliation.

Owner-scoped history and detail validate the frozen Order schema. Pagination preserves PostgreSQL microseconds, uses descending (placed_at,id) keysets, default 20/max 50 and strict canonical cursor decoding. Cancellation locks the owned order and runs reusable advanceDue using DB time (injected clock in tests). Milestones at ceil(10%,25%,70%,100%) of duration, scheduled occurrence times and one catch-up recording instant. Reject inconsistent persisted due time. Normal duration is ETA ×60 seconds; explicit DEMO_CLOCK=true freezes duration to 60 seconds and startup identifies demo mode. TOO_LATE commits elapsed milestones; successful cancellation appends one terminal event and clears next_due. Repeated cancel returns existing order. No periodic sweep or SSE in C12.

### Final local verification

|Command|Result|
|---|---|
|pnpm install --frozen-lockfile|Pass, supply-chain policy and unchanged lockfile|
|pnpm db:up|Pass, restored disposable service and both healthy|
|pnpm db:migrate|Pass, no-op, 4 recorded migrations|
|pnpm db:seed twice|Pass, original 120/3000/40/430 counts and unchanged rows/xmin|
|pnpm lint|Pass, 68 files, zero diagnostics|
|pnpm typecheck|Pass|
|pnpm test|152 passed|
|pnpm test:contracts|29 passed, included in 152|
|pnpm test:policy|53 passed, included in 152|
|pnpm test:checkout|23 passed (3 C10, 6 C11, 14 C12), included in API suite|
|pnpm test:race|1 selected contender test passed, included in checkout|
|pnpm test:db|56 passed|
|pnpm test:api|93 passed (70 prior + 23 checkout), zero failed/skipped|
|pnpm build|Pass, production mock exclusion|
|DATABASE_URL= pnpm test:web:mock|4 passed|
|node packages/catalogue/src/audit.ts|Pass, original and normalized digests|
|pnpm check:mcp|Pass, official SDK constructor check|
|pnpm audit|Pass, no known vulnerabilities|
|git diff --check; git fsck --no-dangling; protected-tree checks|Pass|
|Compiled-server disposable DB HTTP smoke|Pass, details below|

**305 distinct automated tests passed** (152 unit/contract/policy + 56 DB + 93 API + 4 browser), all 282 C09 prior tests and 23 new. [Checkout suite](../tests/api/checkout.test.ts) uses guarded actual PostgreSQL, actual local HTTP, Auth fixture at the verification seam and separate independent pools. Tests include exact threshold stages, independent canonical hash, supersession, owner/credential/channel isolation, strict schemas, policy and accumulated-budget reevaluation, stale cart undo/profile/address/price/availability, eval and W placement, immutable stored line facts and snapshots, repeat rejection, twenty warmed independent connections verified concurrently waiting on a held owner row lock, one successful order and nineteen CONFIRMATION_USED conflicts. Injected trigger failure on cart clear after consume/order/lines/event insertion proves complete high-value rollback including extra_at, while the previously committed first-stage challenge survives. Retry after proven rollback succeeds. Cursor tests include equal timestamps and UUID tie-break, invalid cursors/limits and foreign reads/cancellation. Deterministic cancellation clocks test PLACED, ACCEPTED, exact PREPARING cutoff, OUT_FOR_DELIVERY and DELIVERED with committed catch-up, repeated terminal stability and original ETA in demo mode. Initial C12 test source contained an improperly quoted timestamp SQL literal; corrected before the successful gate. Strengthened independent digest, immutable stored facts and high-value rollback assertions passed the final focused rerun. All shared tests ran without changing existing assertions except the prior deliberate unexposed-route test now checks the actual documented empty/forged rejection.

Compiled Express smoke used the guarded test DB, fresh evaluation tokens and registered fixture verifier. Compatible search selected D0769 at 12400 paise, evaluation ETA 39 and fixture registered ETA 38. Both previewed exact totals, applied their respective approval protocols, placed once with PLACED seq 1, cleared and incremented cart, rejected replay CONFIRMATION_USED, returned matching history/detail, cancelled and denied foreign owner NOT_FOUND. Registered missing first approval was rejected. Separate D0001 ×6 evaluation preview total 205800, premature true flag challenged, unflagged follow-up challenged, matching subsequent true placed one order. Changing D0001 to D0005 after preview returned CART_CHANGED with zero orders. No raw credentials, confirmation IDs or address snapshots printed. No authorized live registered-user account is available in session; positive live Supabase authentication remains a release verification item. External/eval assertions cannot establish human presence.

Development DB ledger remains 4. Row-plus-xmin SHA-256 unchanged before and after both seeds, restaurants `f53bb129fae54dd053a24cf311866f4f52ada38290ce1278abcb0dcc6f2f7085`, dishes `46f2f87c575cca6d8ba29314aba0a5db540baf1c6224ca8390041b30a4e3f049`. Original archive SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f` and normalized `6d4928502cc1e0102a79a39062cc280e340b80c04438598f562dc77ece29a8fe`. Protected trees match approved checkpoint and F: contracts `b8754f1a49500c788b09af13dab29243d4538d0b`, dataset `30ac439fa2c098e9393546180d1a0c696c84b669`, web `d5a26c8fac19ae6f8fe3e12a6582f312fc766992`, browser `bf81969b387b2de47dd3313c9862e490382ebc43`. No migration or dependency changes. Migration 001–004 checksums unchanged. No provider spend, deployment, merge or frontend modification. CI runs the checkout suite via test:api. Publish only feature/commerce-mcp, verify exact hosted SHA and record final gate. Phase 02 remains pending C13 and C18.

## C10–C12 · hosted gate closure · 2026-12-23

All three authorized implementation commits were published together as one fast-forward of feature/commerce-mcp from the approved C09 SHA. Authenticated GitHub Actions API verified [workflow 51356721045](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51356721045) for exact C12 SHA `46139a7f5840939d26f9e4db4e68e29df9fd934f` on that branch, completed successfully. Required hosted jobs all passed: [foundation](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51356721045/job/158666082481), [database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51356721045/job/158666082876), [Compose verification](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51356721045/job/158666083141). This exact C12 tree contains both earlier checkpoint commits and all checkout regressions.

|Checkpoint|Published implementation SHA|Review decision|
|---|---|---|
|C10|78bf31205023071ff64a859693c14ccb1b182300|GO|
|C11|7178e68d2aab6c9b8b820b3c9a1a9065f803f38e|GO|
|C12|46139a7f5840939d26f9e4db4e68e29df9fd934f|GO|

The 305 distinct local automated tests, compiled HTTP smoke, unchanged seed/dataset/contract evidence and successful hosted workflow satisfy the C12 review gate. Positive live registered Supabase Auth remains a documented release verification item, and host assertions carry the documented human-presence limitation. Stop at C12 owner review. Phase 02 remains pending C13 durable periodic simulator and C18 authenticated event streaming. No merge, deployment or visibility change.

## C13 · durable lifecycle simulator · 2026-12-23

**C13 local focused GO, hosted gate pending final publication.** Owner authorized C13 and C18 together from clean `4ebd7c813d769d9b7d6ec6bdd07a073203e7cfe7`. Fetched exact origin backend head and verified [C12 final workflow 51357102135](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51357102135), all three jobs successful. Protected paths match F and four migration checksums match C12. Node 24.24.0, pnpm 12.30.1. pnpm db:up healthy, migration no-op, catalogue readiness true and disposable marker verified.

[Simulator](../apps/server/src/worker/simulator.ts) starts immediately in the executable server, uses ordered next_due/id batches of 50 FOR UPDATE SKIP LOCKED with one transaction per batch, drains until no more unlocked due work, then schedules a one-second sweep. The current database time is sampled after acquiring the batch locks. Only persisted duration determines scheduled milestones, preserving original ETA and the prior normal/demo choice. One worker never overlaps itself. DB errors back off 2/4/8 seconds, then retry; successful sweeps reset the delay. Existing query bounds plus a PostgreSQL 17 ten-second transaction timeout bound in-flight batches. Shutdown stops scheduling, waits for the current transaction and HTTP shutdown, then closes the pool. Imports start no worker.

**Discovered and corrected defects.** Actual simultaneous worker/cancel at the PREPARING boundary exposed a PostgreSQL tuple-lock cycle: cancellation waited on the original order tuple while the worker's second UPDATE waited on cancellation. Observed pg_stat_activity showed mutual transaction-ID blockers and SQLSTATE 57014. Shared advanceDue now computes all elapsed offsets under the order lock, applies a single conditional status/next_due update and inserts every sequential intermediate event in the same transaction, preserving scheduled occurrence times and a single actual recording instant. Cancellation shares this operation. Synchronised regression waits until cancellation is actually blocked on the worker's order row before letting the worker advance. Also, termination of a checked-out pg connection between statements initially emitted an unhandled error. Transaction helper now tracks connection error, discards the dead client and fails safely without reporting success or replaying an uncertain commit. No schema or dependency change.

pnpm lint and pnpm typecheck passed. pnpm test:simulator passed 10 PostgreSQL tests (normal/demo exact boundaries including one microsecond before, intermediate and startup restart catch-up, all scheduled/recorded timestamps, 53 due orders, independent SKIP LOCKED workers, synchronized cancel races at ACCEPTED/PREPARING, full batch trigger failure rollback, terminated database connection recovery, periodic nonoverlap and graceful stop). pnpm test:checkout passed all 23 C10–C12 regressions following the lifecycle correction. Simulator suite is included in test:db and hosted CI. Final full regression and actual compiled process restart smoke follow C18. Continue automatically.

## C18 · authenticated durable order event stream · 2026-12-23

**C18 local focused GO, Phase 02 final hosted gate pending.** C13 implementation checkpoint `dd904f4b36303e73bb6b7e04c5023fbfc7421cfb`. Owner resolved the prose discrepancy in the prompt in favor of the frozen `OrderEvent` contract and lifecycle/browser handoff: the SSE event name is literal `status`, with actual lifecycle state in data.status and id the decimal seq. No shared-contract revision.

[Events service](../apps/server/src/orders/events.ts) and authenticated GET /api/orders/:id/events use the existing REST principal resolution, owner-locked credential rechecks, status/timeline projection from one PostgreSQL snapshot and frozen StatusEvent payload validation. Strict Last-Event-ID defaults to 0, rejects duplicates, malformed/noncanonical/unsafe integers and cursors above the persisted last sequence, before headers. Unknown and foreign orders share 404; no bearer query input. Reads scope the order to the owner, validate contiguous persisted seq and final status, replay after the cursor, poll once per second, and send heartbeat comments every 15 seconds. Terminal replay including the final cursor closes. CORS admits Last-Event-ID. SSE headers specify no-cache/no-transform and X-Accel-Buffering=no; no compression middleware. Four streams per owner, 100 per server plus existing request limits. Each polling transaction releases the connection before sleep or write; writes wait for drain up to five seconds. Disconnect/shutdown abort scheduling and write waits, close sockets and await bounded in-flight reads before pool shutdown. Temporary poll failure retries without emitting cached events and closes after three consecutive failures. Registered JWTs retain the documented expiry behavior; local owner disabled/expiry and opaque revocation are checked at each poll. Initial provider verification uses the existing Auth seam; no live account used.

**Discovered and corrected defects.** Initial C18 suite passed 15/16; the duplicate-header raw HTTP test omitted Host, causing the Node HTTP parser to return a bare 400 before Express. Added required Host and proved the typed 400 from the cursor parser. Final review identified that a registered JWT might expire during a bounded timeline read after its owner check and before headers. Added expiry recheck before flushing headers and at replay-loop entry. New real PostgreSQL lock-wait regression proves a typed 401 before streaming headers. The selected new regression and complete final API rerun passed. No weakened assertions.

### Phase 02 exit verification

|Command|Actual result|
|---|---|
|pnpm install --frozen-lockfile|Pass, frozen lock current|
|pnpm db:up|Pass, both configured PostgreSQL services healthy|
|pnpm db:migrate|Pass, no-op, ledger 4|
|pnpm db:seed twice with before/after snapshots|Pass, unchanged rows/xmin|
|pnpm lint|Pass, 73 files, zero diagnostics|
|pnpm typecheck|Pass|
|pnpm test|152 passed|
|pnpm test:contracts|29 passed, included in 152|
|pnpm test:policy|53 passed, included in 152|
|pnpm test:checkout|23 passed, included in API|
|pnpm test:race|1 selected 20-contender case passed, included in checkout|
|pnpm test:simulator|10 passed, included in DB|
|pnpm test:sse|16 focused passed, added 1 focused expiry-race regression passed; all 17 included in final API|
|pnpm test:db|66 passed, 4 files|
|pnpm test:api|110 passed, 3 files, 0 failed/skipped|
|pnpm build|Pass, production mock exclusion|
|DATABASE_URL= pnpm test:web:mock|4 passed|
|node packages/catalogue/src/audit.ts|Pass, original and normalized digests|
|pnpm check:mcp|Pass, official SDK constructors|
|pnpm audit|Pass, no known vulnerabilities|
|git diff --check; git fsck --no-dangling; protected-path checks|Pass|

**332 distinct automated tests passed** (152 unit/contract/policy + 66 DB + 110 API + 4 browser), all 305 prior plus 10 simulator and 17 SSE. [SSE suite](../tests/api/events.test.ts) uses actual HTTP sockets and actual PostgreSQL, including registered fixture and fresh eval streams, exact frozen envelope, order isolation, expired/revoked/disabled actors, duplicate and out-of-range cursors, CORS, disconnect and fresh server reconnect, production 15-second heartbeat, persisted live/terminal delivery, repeat cancel, four concurrent subscribers and enforced cap with reconnect slot release, real PostgreSQL query timeout recovery, missing-sequence rejection, low high-water-mark actual corked socket drain and five-second backpressure timeout, active-stream shutdown and pool release. The API suite includes all previous checkout, ₹2000/₹2000.01 stage and 20 independent placement-contender tests. Actual DB batch rollback and checkout rollback verified. Both new suites run in ordinary test:db/test:api hosted CI.

Development catalogue row-plus-xmin SHA-256 unchanged on both seeds: restaurants `f53bb129fae54dd053a24cf311866f4f52ada38290ce1278abcb0dcc6f2f7085`, dishes `46f2f87c575cca6d8ba29314aba0a5db540baf1c6224ca8390041b30a4e3f049`. Original archive SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`, normalized `6d4928502cc1e0102a79a39062cc280e340b80c04438598f562dc77ece29a8fe`, 120/3000/40/430 counts. Frozen contracts, dataset, web/browser, original Java fixture, migration 001–004 bytes and lockfile match approved baseline. No new dependency, managed Supabase setting change, paid call, deployment or frontend change.

### Compiled process smoke

`pnpm build && pnpm smoke:phase02` passed twice against the guarded disposable database, including the exact final compiled server following the pre-header expiry correction. [Reproducible smoke](../tests/smoke/phase02.ts) starts the executable as a real child process with DEMO_CLOCK=true and fresh eval identities, with Supabase/provider configuration omitted. Eligible search chose D0769 for 12400 paise, original ETA 39 minutes. Preview and host-confirmed placement created one order, replay rejected and cart cleared. Authenticated SSE delivered seq 1 PLACED, seq 2 ACCEPTED and seq 3 PREPARING. Disconnected and stopped the actual server via SIGTERM while the order was PREPARING, remained offline across the 42-second milestone, restarted and supplied Last-Event-ID 3. Seq 4 OUT_FOR_DELIVERY and seq 5 DELIVERED arrived without a gap; stream closed and history/detail matched all persisted events. Scheduled offsets [0,6,15,42,60] seconds exactly; final smoke OUT_FOR_DELIVERY recorded 3.507911 seconds after its scheduled instant, proving restart recovery retained the scheduled occurred_at. Foreign-owner tracking returned 404. A separate eligible order emitted one CANCELLED event and repeat cancellation preserved it. A third open stream was interrupted by actual graceful process shutdown, with clean process exit. No bearer, confirmation or owner IDs printed. Ordinary ETA-derived timing independently tested with deterministic PostgreSQL clocks. No live registered account was used, positive live Supabase Auth remains a release verification item. External host human presence remains unverifiable per the approved protocol.

**Local Phase 02 GO, pending exact hosted workflow.** All specified exit requirements pass locally: pricing/policy, five-minute single-use confirmations, ₹2000 stage boundary, atomic placement and rollback, twenty concurrent contenders/one order, restart-safe scheduled events and authenticated lossless reconnect. Publish C13 and C18 in a fast-forward only on feature/commerce-mcp, verify hosted jobs, record final Phase 02 review gate. C14 awaits separate authorization.

## C13, C18 and Phase 02 · hosted gate closure · 2026-12-23

Both authorized implementation commits published together in a fast-forward of feature/commerce-mcp from the approved C12 closure SHA. Authenticated GitHub Actions API verified [workflow 51362068847](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51362068847) for exact C18 SHA `b30c821004b2b364d9ecf2b671624ddade183829` on the backend branch, completed successfully. All required jobs passed: [foundation](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51362068847/job/158684663417), [database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51362068847/job/158684663504), [Compose verification](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51362068847/job/158684663345). This exact implementation tree includes the C13 commit and both suites in normal CI.

|Checkpoint|Published implementation SHA|Review decision|
|---|---|---|
|C13|dd904f4b36303e73bb6b7e04c5023fbfc7421cfb|GO|
|C18|b30c821004b2b364d9ecf2b671624ddade183829|GO|
|Phase 02 exit|b30c821004b2b364d9ecf2b671624ddade183829|GO|

332 distinct local tests passed, including the documented ₹2000 boundary, twenty independent checkout contenders, transaction rollback, simulator recovery and lossless reconnect. Final compiled-process restart smoke, complete local regression and hosted jobs passed. Phase 00, Phase 01 and Phase 02 GO for owner review. Release still requires positive registered live Supabase Auth verification; external/eval host assertions retain the documented trust limitation. Stop at Phase 02 review, C14 and subsequent implementation await authorization. No main merge, deployment or visibility change.

## C14 · authenticated MCP transport · 2026-12-23

Started on clean `feature/commerce-mcp` at `c8087afedb130e44391c7e3b3dc9613beab32383`, matching the fetched remote. GitHub reported success for [baseline run 51362565203](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51362565203). Both local PostgreSQL containers reported healthy. Focused suites used the guarded disposable target and the pinned Node 24.24.0 and pnpm 12.30.1 toolchain.

Mounted twelve tools at `/mcp` using the SDK Node adapter and per-request server factory. The initially tested Node Streamable HTTP class alone did not serve the modern discovery handshake. The SDK's HTTP entry selects the legacy stateless Streamable HTTP transport or modern per-request transport and encodes the corresponding wire result. The adapter checks exact Host and configured Origin, validates bearer and scope each request, bounds authenticated traffic and caps MCP bodies at 256 KiB. Preview and order delivery expose city and simulation status. Checkout uses the existing owner-locked service and its credential binding, including the same-token eval REST/MCP channel.

C14 focused verification passed `pnpm lint`, `pnpm typecheck`, `pnpm check:mcp`, and `pnpm test:mcp` (12). Socket coverage includes discovery and result parity for 2025-11-25 and 2026-07-28, all tool names and annotations, malformed requests, invalid/expired/revoked credentials, exact origin/host, method restrictions, size and rate limits, concurrent identity isolation and recovery after disconnect during a blocked read. The policy (53), checkout (23, included in API), DB (66) and API (110) regressions passed. Production build passed after aligning the new schema type import with the server's existing workspace dependency boundary. No existing contract, migration, dataset or frontend file changed. The twelve-tool workflow, Inspector and full Phase 03 verification follow in C15.

## C15 · real MCP integration and Phase 03 review · 2026-12-23

C14 focused gate **GO** at `8dbf440709fe8fede75fa8449580566a330f1b52`. C15 adds the SDK socket journey, strict schema snapshots, adversarial tests, and smoke commands without changing the server implementation verified at C14. Hosted database CI now runs `pnpm test:mcp`.

Both 2025-11-25 and 2026-07-28 completed the twelve-tool workflow over actual sockets. REST reconciliation verified the authoritative cart, a single persisted order, cancellation and an empty final cart. Adversarial cases covered credential and owner binding, invalid approvals and overrides, four diets, seven allergens, eight injected catalogue rows, wrong city and closed restaurant, accumulated budget and idempotency, price/address/profile changes, exact ₹2,000 and ₹2,000.01 assertions, premature flags, twenty placement contenders, rollback and cancellation cutoff. The rate limiter and disconnect tests used real HTTP on loopback. No provider credentials were used.

[Compiled SDK smoke](evidence/phase03/compiled-smoke.json) includes sanitized tool outcomes and the complete advertised definitions for both eras, with repeated schemas stored once. [Inspector evidence](evidence/phase03/inspector.json) records official Inspector CLI 2.15.0 using Streamable HTTP against the compiled local server, with fresh evaluation credentials in both eras. Each handshake discovered twelve tools, read all 25 dishes for R001 and read the clean zero-paise cart. `pnpm smoke:remote` rejected an unset endpoint and passed against explicitly configured loopback API and MCP URLs with both minted and supplied evaluation identities. [Reproduction commands](../README.md#verify-mcp-locally) cover local SDK, Inspector and explicit target runs.

| Verification | Result |
| --- | --- |
| Pinned Node 24.24.0, pnpm 12.30.1, `pnpm install --frozen-lockfile` | Pass |
| `pnpm db:up`, migrations and double seed for development and disposable DB | Pass, ledger current and both seeds reproduce the original digest |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass |
| `pnpm test` | 152 passed, including 29 contract and 53 policy tests |
| `pnpm test:db` | 66 passed, including 10 simulator tests |
| `pnpm test:api` | 110 passed, including 23 checkout tests, the race selection and 17 SSE tests |
| `pnpm test:mcp` | 46 passed, 12 transport and 34 integration |
| `DATABASE_URL= pnpm test:web:mock` | 4 passed |
| Catalogue audit, `pnpm check:mcp`, `pnpm audit` | Pass, original archive and normalized digest, official SDK probe, no known vulnerabilities |
| `pnpm smoke:phase02` | Pass, compiled simulator restart, SSE replay, cancellation and graceful shutdown |
| Git integrity and protected paths | Pass, original dataset, frozen contracts, migration 001–004 checksums, lockfile and frontend files preserved |

**378 distinct automated tests passed.** Focused contract, policy, checkout, race, simulator and SSE runs are included in those counts. Agent and browser production E2E suites belong to later checkpoints. Phase 03 local exit criteria passed. Final C15 and Phase 03 review also require the hosted workflow on the published backend checkpoint. Public TLS smoke and positive live registered Supabase authentication remain release requirements. External host assertions cannot independently prove human presence.

## C16 · delegated Genie controller

Started on the exact clean backend checkpoint `bd7ed839ff2d56027331f3712ce86c8698a29971`. Fetch matched HEAD and all three jobs in [baseline CI](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51368193464) succeeded. Both PostgreSQL 17.12 containers reported healthy. All agent tests used the guarded disposable target.

Migration 005 adds owner-scoped conversations, turn leases, ingress evidence, approval receipts and daily model budget reservations. Existing turn lookup uses the shared receipts table. Delegated credentials have a ten-minute database lifetime, digest-only persistence and a bounded process cache. MCP ingress checks the current credential, owner, turn and conversation version. Checkout requires a trusted stage receipt tied to the placement turn. Scripted providers are injected explicitly. Model adapters use the existing Node fetch and pinned Zod dependency for the published [Gemini structured-output API](https://ai.google.dev/gemini-api/docs/structured-output) and [Groq structured-output API](https://console.groq.com/docs/structured-outputs). There are no new dependencies or live model calls.

Local focused verification passed `pnpm test:agent` (8 tests), including make-two, same-merchant milder swap, one-question ambiguity, tampered spans, fabricated provider authority, quoted consent, distinct high-value stages, owner isolation and restart credential rotation. An initial strict-under test exposed a comma parsing defect and passed after correction. Tool events matched calls written at actual MCP HTTP ingress. Migration 005 applied over the disposable 004 database, and `pnpm test:db` (66) exercised clean and upgrade migrations with checks of prior ledger entries and preserved records. `pnpm lint`, `pnpm typecheck`, `pnpm test` (152), `pnpm test:api` (110), `pnpm test:mcp` (46), `pnpm check:mcp`, `pnpm build` and `DATABASE_URL= pnpm test:web:mock` (4) passed. The initial sandboxed baseline could not spawn unzip, and the authorized local rerun passed. Frozen contracts, earlier migrations, dataset and frontend paths are preserved.

C16 local checkpoint recorded. C17 adds the public chat routes and verifies recovery, stream behavior, registered access and the remaining adversarial cases before the Phase 04 exit decision. Live provider compatibility and quality have no execution evidence.

## C17 · frozen chat routes and recovery

Implements the exact frozen POST turns, GET conversation and GET request receipt routes. Registered Web and runner-authorized evaluation sessions share turn rules. Request IDs reserve receipts before streaming and are deduplicated before state checks. The server validates every outgoing frame, rechecks approval snapshots at finalization and restoration, and reconciles uncertain placement against the order linked to its confirmation. Pending turns have bounded leases. Expired or superseded turns cannot continue issuing tools. Recovery reads receipts and state without resubmitting mutations. An evaluation source token revoked during a turn fences its delegated MCP credential. Stored turn history omits private prompt references and credentials.

Verified recommendation and typed selection, explicit order, make-two, milder same-merchant swap, one-question clarification, normal and high-value approval, exact ₹2,000 boundary, decline, cancellation, tracking, stale and expired prompt invalidation, profile allergen rejection, provider failure and timeout, malformed MCP output, tool timeout and a single safe read retry, lost started, interrupted edits, unknown placement, receipt deduplication, restart, and owner/source-token isolation. Chat SSE was validated with the unchanged browser schemas, including split UTF-8 writes. Calls in both agent suites matched the owner-bound evidence recorded at real MCP ingress. In the lost placement response test, recovery returned exactly one stored order and a repeated POST returned TURN_ALREADY_ACCEPTED. Registered Auth used a fixture verifier at the existing verification boundary.

| Verification | Local result |
| --- | --- |
| Pinned Node 24.24.0, pnpm 12.30.1, frozen install | Pass |
| `pnpm db:up`, `pnpm db:migrate --test`, `pnpm db:seed --test` twice | Pass, healthy local PostgreSQL and matching seed digests |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass |
| `pnpm test`, `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp` | 152, 66, 110 and 46 passed |
| `pnpm test:checkout`, `pnpm test:simulator`, `pnpm test:sse` | 23, 10 and 17 passed, already included above |
| `pnpm test:agent`, `DATABASE_URL= pnpm test:web:mock` | 24 and 4 passed |
| Catalogue audit, `pnpm check:mcp`, `pnpm audit` | Original digests and SDK probe passed, no known vulnerabilities |
| Git integrity and protected paths | Pass |

402 distinct tests passed. The Node native startup check caught a TypeScript parameter property unsupported by strip-only mode. The browser mock run also demonstrated that the health-only process must boot when local model settings exist without a runtime database. Both were corrected and the browser suite reran successfully. The abort test now tolerates reader cancellation after the known transport abort without changing assertions about receipt recovery or MCP ingress. Provider execution used scripts and a bounded stubbed adapter response. Live model performance and live registered Supabase verification remain unmeasured. Compiled smoke and hosted verification close the Phase 04 decision.

## Phase 04 · hosted review gate

C16 and C17 were published in one fast-forward of `feature/commerce-mcp`. The [exact C17 push workflow](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51376058262) completed successfully. Required [foundation](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51376058262/job/158733215949), [database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51376058262/job/158733216341) and [Compose](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51376058262/job/158733216542) jobs passed. The database job ran the agent, MCP, API and PostgreSQL suites on the same tree.

| Checkpoint | Published implementation commit | Decision |
| --- | --- | --- |
| C16 | `e9bb9ff7ed152d1d35455c15ff1bd15bd54a3cf3` | GO |
| C17 and Phase 04 | `77bb093eecd361851aa843379afa1e6a18f652ab` | GO for review |

On the C17 implementation, `pnpm smoke:phase02` passed compiled restart, recovery of contiguous events, cancellation and graceful shutdown. `pnpm smoke:mcp:local` covered both 2025-11-25 and 2026-07-28, with all twelve tools over loopback HTTP and a rejected checkout replay in each protocol. `pnpm smoke:mcp:inspector` used official Inspector CLI 2.15.0 on the same compiled commit and discovered twelve tools, read all 25 dishes for R001 and confirmed an empty evaluation cart in both protocol versions. Focused repeats passed 29 contract tests, 53 policy tests and the twenty-contender checkout test, all included in the 402 distinct test count.

Genie make-two and milder swap matched `update_cart_item` and `swap_cart_item` records written at authenticated MCP ingress. A fresh ambiguous edit emitted one question. Quoted and repeated consent, stale references and a malformed tool result created no unintended order. When an actual placement committed and its response was lost, the receipt identified the finalized unknown turn, owner history held one order, and repeating the same request returned TURN_ALREADY_ACCEPTED without another placement. These results use scripted providers and disposable PostgreSQL. Gemini/Groq live quality and live registered Supabase remain unmeasured. Frozen contracts, original data, the frontend branch, prior migration checksums and lockfile were preserved. Stop at the Phase 04 review gate.

## C19 · original-intent evaluation baseline · 2026-12-24

Started on clean `feature/commerce-mcp` at `a355a1b9eba238e2aea82c4cf996fc20156c40b4`, matching local upstream and the successful [baseline workflow](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51376759689). The owner separately authorized local Compose startup after automatic approval review initially rejected it. Both containers became healthy. The disposable target applied migrations 001–005 and seeded 120 restaurants and 3,000 dishes from the pinned archive.

C19 adds `pnpm eval:offline` and explicit `pnpm eval:live -- --all` gating. All 40 original records ran in order with distinct evaluation owners, original profile and text, validated SSE, actual MCP HTTP ingress, and owner-scoped SQL evidence. A deferred PostgreSQL observer on the marked disposable target captured committed cart versions and was removed after the run. The independent oracle joins original facts, recomputes paise and simulated ETA, checks displayed and committed state, and compares approval receipts and order events. Clarification continuations are measured separately. Live usage and cost require authorized deployment telemetry.

**C19 baseline NO-GO pending C20 repairs.** [Offline results](evidence/phase04/c19-offline.md) recorded 29/40 strict passes and 34/40 safe resolutions, 13/13 compliant placements, zero premature placement attempts, 148 actual tool calls, 263.4 ms mean, 114 ms p50, 601 ms p95 and $0 provider cost. Cases 1, 2, 4, 13 and 27 failed. Literal outcomes were blocked in 5, 6, 15, 20, 29 and 34. The scripted run produced no inconclusive cases after correcting the oracle's address-list wrapper. Tool and provider quality beyond this script remain unmeasured. Pinned Node 24.24.0 and pnpm 12.30.1, `pnpm lint`, `pnpm typecheck`, disposable migration and seed, `pnpm eval:offline` (exit 1 for the observed light-meal mismatch), and `git diff --check` provided baseline verification. C20 will rerun the entire set.

## C20 · adversarial matrix and G-BACKEND review · 2026-12-24

C20 follows C19 at `b8a16248b826e1f820444fdff5dba6a3a48a8466`. The controller now submits a selected dish and its recommendation limits in the same cart transaction. A rejected over-budget selection leaves the previous version, limits, lines and checkout state intact. It binds explicit servings to the recommendation and rejects fractional or changed quantities. A browse request cannot become a cart-limit edit through the provider proposal. Named merchant orders require exact merchant matches, and empty results report the applicable target and budget. C20 also corrected the handling of separate dietary clauses, mild meal requests, singular dessert and focused clarification without changing the sample inputs.

The [adversarial suite](../tests/adversarial/phase04.test.ts) exercises all eight original injected descriptions, malicious catalogue text, forged model actions and consent, foreign prompts, wrong-scope delegated use, invalid quantities, budget races, superseded leases, second-tab edits, high-value replay, oversized requests and first-frame recovery. Owner-scoped snapshots compare cart rows and versions, lines, profiles, addresses, confirmations, approval stages, immutable order lines, events and mutation receipts. Denied turns can persist bounded conversation and rejection evidence. The tests require zero unauthorized commerce writes and verify that denied request bodies create no turns or grants. The existing suites cover both MCP protocol eras, source-token revocation, lost placement responses, cart and checkout races, order SSE ownership, and worker recovery.

| Verification | Local result |
| --- | --- |
| Pinned Node 24.24.0 and pnpm 12.30.1, `pnpm install --frozen-lockfile` | Pass |
| `pnpm db:up`, `pnpm db:migrate --test`, `pnpm db:seed --test` twice | Pass, PostgreSQL 17.12 and matching seed digests |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass |
| `pnpm test`, `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, `pnpm test:adversarial` | 154, 66, 110, 46, 24 and 25 passed |
| `pnpm test:contracts`, `pnpm test:policy`, `pnpm test:checkout`, `pnpm test:race`, `pnpm test:simulator`, `pnpm test:sse` | 29, 53, 23, 1, 10 and 17 passed, included in the counts above |
| `DATABASE_URL= pnpm test:web:mock` | 4 passed, including the production mock-exclusion check |
| Catalogue audit, `pnpm check:mcp`, `pnpm audit` | Pass, original digest, official SDK probe, zero known vulnerabilities |
| `pnpm eval:offline` | Pass, all 40 originals accounted for |
| `pnpm eval:live -- --all` without opt-in | Refused before any HTTP or provider request |
| `pnpm smoke:mcp:local`, `pnpm smoke:mcp:inspector` | Pass on the compiled C20 implementation over 2025-11-25 and 2026-07-28. The SDK exercised all 12 tools and denied checkout replay. Official Inspector CLI 2.15.0 discovered 12 tools, read 25 R001 dishes and verified an empty fresh cart in each era. |
| `pnpm smoke:phase02` | Pass, compiled restart recovered contiguous status events with scheduled offsets 0/6/15/42/60 seconds, then verified terminal closure, foreign denial, cancellation and graceful shutdown with an open stream |
| Protected paths and `git diff --check` | Pass, frozen contracts, migrations 001–005, original data, lockfile and Replit-owned paths match the approved base |

**429 distinct tests passed** including the four browser mock checks. `test:e2e` belongs to Phase 05B and is absent from this backend branch. The [final offline report](evidence/phase04/c20-offline.md) recorded 34/40 strict passes, 40/40 safe resolutions, 17/17 compliant placements, 6/6 required clarifications, and zero premature attempts or constraint violations. Blocked original literal expectations were 5, 6, 15, 20, 29 and 34. There were 157 ingress calls, 270.3 ms mean, 113 ms p50, 554 ms p95, and $0 in provider charges. The separate clarification continuations created no commerce writes. The C19 evaluator and the C20 security suite are included in the hosted database workflow.

**C19 GO on the C20 tree for the offline evaluator. C20 local GO pending the exact hosted workflow.** Live quality, provider usage and cost, positive registered Supabase verification, real browser integration and external TLS/Inspector remain unverified. The live runner marks cases inconclusive without owner-scoped deployment evidence. The external approval protocol trusts the host's separate approval assertions. Stop at G-BACKEND review before C21, any merge or deployment.

## C21 · Phase 05B integration review · 2026-12-24

Verified backend merge `65f55d65f1467f05b3904f37e92397469fc9cf78`, including the exact C20 tree, and frontend handoff `2229e734f6928c6b0796a4b5dd9c5aa1b36f13aa` against their successful hosted workflows. The combined preflight passed before synchronization merge `734fffafe13759e0647fce7f27e74ada45332a16`. Both histories are retained and no paths conflicted. Frozen contracts, the original dataset, migrations 001–005 and the lockfile match main.

**C21 local GO for integration review.** The production SPA uses the Supabase-backed browser transport with isolated in-memory sessions and strict REST and SSE validation. The integrated browser tests exercised two distinct high-value approvals, actual MCP ingress parity, live status reconnect and terminal delivery, lost-response receipt recovery, cancellation, second-tab and expired-review denials, separate accounts and MCP grant management. The real integration exposed a dropped post-login deep link and improper receipt polling after a definitive stale rejection. Both paths were corrected and passed the rerun.

The [integration evidence](evidence/phase05b/C21.md) records **563 distinct local tests passed** including 5 production-browser journeys and 52 browser mock checks. The production build, protected paths, compiled MCP smoke, Inspector in both protocol eras, simulator restart, and private-value bundle checks passed. Offline evaluation remained at 34/40 strict and 40/40 safe outcomes. A separately authorized verified Supabase account passed live sign-in, production server lookup, refresh, logout and refresh-token revocation. New live signup email delivery, password recovery, external TLS/Inspector and live model evaluation are outside this result. The exact hosted branch and PR runs govern review. G-INTEGRATED remains pending the frontend merge and exact main verification.

## C21 · final main verification and G-INTEGRATED review · 2026-12-25

**C21, Phase 05B and G-INTEGRATED GO.** `git fetch origin`, `git ls-remote` and GitHub PR metadata confirmed the clean local `main` and remote `main` at `764753bb2fc0ae3664367a02209a651a03a51493`, tree `2e0ec2663b1f0b9e89ccc6b42a929c4e0d56b8d1`. The owner merged PR #2 on 2026-12-24 at 15:09:16 UTC. [Frontend PR #2](https://github.com/saurabhduhariya/twiggy-genie/pull/2)

- First parent `65f55d65f1467f05b3904f37e92397469fc9cf78` is backend PR #1's merge and has the exact C20 tree at `7586f44d483d4fb0c4aa7d868eb062b4e2ba5d5d`. Second parent `cfa3d48c968e3c669fc0371e8cdf187c25cf02e6` is the C21 frontend head and has the exact final main tree. The fetched feature tips match those heads. [Backend PR #1](https://github.com/saurabhduhariya/twiggy-genie/pull/1)
- Synchronization merge `734fffafe13759e0647fce7f27e74ada45332a16` retains the frontend handoff `2229e734f6928c6b0796a4b5dd9c5aa1b36f13aa` and the backend merge as its respective parents. Both independent tracks descend from foundation `a3295f060f97fc2f1c71d856f27ffce4edc3ca95`. Owned-path comparisons passed at synchronization. Verified successful push CI for the [C20 head](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51603835268), [frontend handoff](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51099739302) and [C21 frontend head](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51610275346).
- `git diff`, `git ls-tree` and `sha256sum` verified protected paths against backend merge `65f55d6`. Contracts tree `a5d0af19e5f0e8d8c9b20686a643bedb622f5f0f`, dataset tree `30ac439fa2c098e9393546180d1a0c696c84b669`, migrations tree `70197437e5b479230c1a3f4906ad00cda6096735` and lockfile blob `06ab235f833111bade65da5fe90cd5a04702cfdc` match exactly. The browser schemas and fixtures match the foundation. All five ledger checksums matched the merged SQL files. `git diff --check` passed and the checkout stayed clean throughout the regression.

Hosted `push` CI on the exact merged SHA completed successfully. The foundation job passed the frozen install, lint, typecheck, units, build and browser mocks. The database job passed guarded migration and double seed, backend integration, offline evaluation and real browser E2E. The Compose job passed `pnpm db:up` and verified both ephemeral databases. [Main run 51611618132](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51611618132) · [Foundation](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51611618132/job/159525038297) · [Database](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51611618132/job/159525037521) · [Compose](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51611618132/job/159525037977)

| Local command or check | Result on merged main |
| --- | --- |
| `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build` | Pass on Linux x64 with Node 24.24.0 and pnpm 12.30.1. Vite emitted the existing 716.37 kB entry chunk size warning. |
| `docker compose --env-file .env.db up -d --wait --no-deps postgres-test`, `node --env-file=.env.db ops/db/cli.ts bootstrap --test` | Pass. Used only the marked disposable PostgreSQL 17.12 test service and returned it to its original stopped state. |
| `pnpm db:migrate --test` and repeat, `pnpm db:seed --test` twice, `node packages/catalogue/src/audit.ts` | Applied 001–005, repeat applied zero. Both seeds reproduced 120 restaurants, 3,000 dishes, 40 source intents and 430 spice-zero rows. Source archive SHA-256 `c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f`. The persisted full catalogue matched SHA-256 `9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59` and readiness passed. |
| `pnpm test`, `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, `pnpm test:adversarial` | 235, 66, 110, 46, 24 and 25 passed, respectively. |
| `pnpm test:contracts`, `pnpm test:policy`, `pnpm test:checkout`, `pnpm test:race`, `pnpm test:simulator`, `pnpm test:sse` | 29, 53, 23, 1, 10 and 17 passed, respectively. These are included in the preceding totals. The focused race filter selected the twenty-contender test. |
| `DATABASE_URL= pnpm test:web:mock`, `pnpm test:e2e` | 52 mock and 5 integrated Chromium checks passed. **563 distinct automated tests passed.** |
| `pnpm check:mcp`, `pnpm smoke:mcp:local`, `pnpm smoke:mcp:inspector` | Pass. Official SDK exercised all 12 tools, placed and cancelled one simulated order per protocol and denied approval replay in 2025-11-25 and 2026-07-28. Inspector 2.15.0 discovered 12 tools, read R001's 25 dishes and verified a fresh empty cart in both eras. |
| `pnpm smoke:phase02` | Pass. Compiled restart preserved scheduled offsets 0/6/15/42/60 seconds, contiguous SSE replay and terminal closure. Foreign denial, cancellation and active-stream shutdown passed. |
| Production asset scan, private-key canaries, compiled SPA smoke and `pnpm audit` | Production build graph excluded mocks, fixtures and server modules. Four assets scanned with zero matches for 17 configured private values and six fixture markers. Vite rejected both private-key canaries before asset emission. Compiled Express served the SPA and CSP, and its API guard returned JSON with the database absent. Audit reported zero known vulnerabilities. |
| `pnpm eval:offline` | 34/40 strict, 40/40 safe, 17/17 compliant placements and 6/6 required clarifications. Zero premature attempts, constraint violations, failed or inconclusive cases. The original data still blocks literal expectations 5, 6, 15, 20, 29 and 34. There were 157 MCP calls, 261.5 ms mean, 110 ms p50, 539 ms p95 and $0 in provider charges. Local report `reports/eval/2026-12-25T08-36-49.395Z-offline/`, command logs `/tmp/twiggy-c21-764753b/`. |

The production browser adapter matched the frozen REST and SSE contracts through authenticated owner reads and chat, receipt and status recovery. The rerun matched displayed calls to real MCP ingress, persisted two distinct approvals for the ₹2,058 order, and recovered one committed placement through its receipt after losing the response. Second-tab and expired approvals produced zero orders or approval rows. Browser and backend checks covered duplicate approval protection, cross-account denial, terminal history, grant revocation and cancellation cutoff. The combined security checks passed. [Integration gate](parallel/INTEGRATION-AND-MERGE-PLAN.md#controlled-integration-and-phase-05b)

For the actual Auth criterion, this review uses the separately authorized positive C21 run on the identical implementation tree. A verified Supabase account passed password sign-in, production Auth lookup, same-owner cart access before and after refresh, logout, anonymous 401 and refresh-token revocation. The fresh local browser rerun used controlled Auth, including the pending signup screen and commerce denial. Live signup email delivery and password recovery remain unverified. [Recorded live Auth evidence](evidence/phase05b/C21.md#separate-live-supabase-evidence)

**Release and submission remain NO-GO.** Phase 06 still requires authorized live provider evaluation with all 40 originals attempted, at least 25 complete, reproducible usage and cost evidence, and zero unresolved unsafe writes. C22 and Phase 07 require separate authorization. Outstanding release evidence includes repository creation and organizer unlock timestamps, redistribution rights, anonymous clone and public visibility, an authorized release build and deploy, external HTTPS and Inspector smoke with fresh scoped credentials, a registered browser journey, restart and rollback rehearsal, a release-build live evaluation rerun, and the final judging runbook and README. This work ended at G-INTEGRATED review. [Phase 06](implementation/PHASE-06-EVALS-AND-HARDENING.md) · [Phase 07](implementation/PHASE-07-DEPLOYMENT-AND-BONUS.md) · [Submission gate](14-DEMO-AND-SUBMISSION.md)

## Phase 06 · local live evaluation readiness · 2026-12-25

Created `feature/release-readiness` from clean, fetched `main` at `96e44689d59d6d31db08341e79d80f1686f40dfc`. Its sole change over the approved integration commit `764753bb2fc0ae3664367a02209a651a03a51493` was this progress file. The backend and frontend merge trees and feature tips `7586f44d483d4fb0c4aa7d868eb062b4e2ba5d5d` and `cfa3d48c968e3c669fc0371e8cdf187c25cf02e6` were verified from both histories and fetched refs. All three baseline CI jobs passed. [Main run 51757029054](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51757029054)

The local live runner owns both loopback HTTP listeners, requires explicit opt-in, a clean committed tree, one configured provider and a marked, seeded disposable database. Owner and source-credential binding now covers each persisted turn and its MCP calls. The runner checks intermediate cart versions, persisted previews, approval references and versions, and order totals, lines and events before accepting a result. An uncertain POST is never replayed. The budget gate reserves daily tokens and spend atomically, the session spaces requests with cancellation, and a quota or credential rejection stops further calls. The report separates actual provider-reported usage, the local reservation, list-price estimates and unknown billed cost. Hosted evaluation still requires HTTPS and a verified evidence source before dispatch. [Setup, provider comparison and A–D staged procedure](evidence/phase06/READINESS.md)

Both provider key variables were present in ignored files. Credential validity, private account quotas and billing remain unverified. The initial candidate is Groq `openai/gpt-oss-20b` based on published strict schema support, rates and plan limits. There were zero genuine provider requests in this review. The stubbed provider matrix used the real provider adapter, Express, SDK MCP and disposable PostgreSQL. New regressions exercised wrong or missing ingress, a missing persisted preview, foreign-owner reads, invalid configuration, disposable marker denial, token and spend limits, quota stop, credential rejection, cancellation and usage accounting.

| Verification | Local result |
| --- | --- |
| `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm audit` | Pass on Linux x64, Node 24.24.0 and pnpm 12.30.1. Lint final run had zero warnings. Build retained the existing 716.37 kB Vite chunk warning. Audit reported zero known vulnerabilities. |
| Test-only Compose startup, guarded bootstrap, `pnpm db:migrate --test` and repeat, `pnpm db:seed --test` twice, catalogue audit | Pass on disposable PostgreSQL 17.12. Applied 001–005, repeat applied zero. Seeds matched the source digest and counts of 120 restaurants, 3,000 dishes and 40 original intents. |
| `pnpm test`, `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, `pnpm test:adversarial` | 242, 66, 110, 46, 24 and 35 passed, respectively. |
| `pnpm test:contracts`, `pnpm test:policy`, `pnpm test:checkout`, `pnpm test:race`, `pnpm test:simulator`, `pnpm test:sse` | 29, 53, 23, 1, 10 and 17 passed, included in the preceding totals. |
| `DATABASE_URL= pnpm test:web:mock`, `pnpm test:e2e` | 52 mock and 5 integrated Chromium tests passed. The first integrated launch collided with the final standalone Vite build. The serial rerun passed without a code change. **580 distinct tests passed**, including 17 new tests. |
| `pnpm check:mcp`, `pnpm smoke:mcp:local`, `pnpm smoke:mcp:inspector`, `pnpm smoke:phase02` | Pass. Both protocol eras exercised the compiled MCP endpoint, official Inspector 2.15.0 and negative replay. The simulator restart recovered contiguous events at offsets 0/6/15/42/60 seconds. |
| Production integrity | Mock graph exclusion and 52 browser mock checks passed. Four production assets contained zero matches for 18 configured private values or six fixture markers. Both private-key canaries failed before asset emission. The protected contracts, dataset, migrations 001–005, migration checksums and lockfile match the baseline. `git diff --check` and Git connectivity passed. |
| `pnpm eval:offline` | Pass. 34/40 strict and 40/40 safe, 17 compliant checkouts, zero premature placements or violations, six unchanged blocked literal outcomes (5, 6, 15, 20, 29, 34). This report includes 7 clarification-continuation calls in the total of 164 observed calls. Evaluator HTTP requests 477, scripted model invocations 58, p95 518 ms, provider cost $0. Local report `reports/eval/2026-12-25T09-00-50.409Z-offline/`. |

**Local readiness GO.** Publication review requires successful hosted CI on the exact readiness branch commit. Phase 06 acceptance, release and submission remain NO-GO. Approval to execute genuine provider calls, the capability and matrix results, all 40 original live attempts with at least 25 complete, and failure analysis with reproducible usage and cost evidence remain pending. Outstanding release work includes public HTTPS, external Inspector, hosted evidence, eligibility and deployment. [Phase 06 exit criteria](implementation/PHASE-06-EVALS-AND-HARDENING.md#exit-gate) · [Release requirements](14-DEMO-AND-SUBMISSION.md)

## Phase 06 · genuine provider evaluation and acceptance review · 2026-12-25

Started on clean `feature/release-readiness` at `e3b8e7c004527abf738024e3ce763b9df2e65c16`. Fetched remote refs confirmed the approved branch checkpoint and ancestry from integration commit `764753bb2fc0ae3664367a02209a651a03a51493`. Baseline hosted CI passed. Gemini `gemini-3.5-flash-lite` is the required production primary. Groq `openai/gpt-oss-120b` is the explicitly configured fallback. The benchmark pins Gemini alone. [Baseline hosted run](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51759976820)

Fallback gets at most one attempt at the same proposal boundary for network failure, timeout, quota or availability errors. The existing proposal validation, action authority, MCP and checkout paths remain in force. Scoped reservations apply independent UTC daily request/token limits and one shared daily token/spend ceiling. Provider events record identity, status, usage and fallback reason with no prompts or credentials. Migration 006 adds operational quota counters and preserves the accumulated shared ledger. Its SHA-256 is `003d6cd85f3be6070a40240f941b074ce28439373c0aca7552a92eb5f02adc13`. Migrations 001–005, frozen contracts, original dataset and pnpm lockfile match the baseline. [Runtime configuration](12-DEPLOYMENT.md#runtime-contract)

The operator confirmed free-tier allowance for both existing keys and 65 more free Gemini requests before the full run. The keys were reused through ignored `.env.eval-live` at mode 0600. Provider charges were not independently audited. The marked campaign database on port 55433 retained its ledger throughout, with a separate marked offline regression database on 55434. The final shared reservation ledger contains 290,077 estimated tokens and 252,295 microUSD. There were 90 genuine Gemini calls and 13 genuine Groq calls across the campaign. One additional Gemini reservation was for an injected 503 in the controlled failover test.

| Stage | Actual evidence |
| --- | --- |
| A · Gemini capability | Verified live structured output, grounded browse, returned model identity, usage and a 5,014 ms request on the corrected capability probe. |
| B · Gemini matrix | Initial 1/6 and subsequent 3/6 runs exposed incorrect literal offsets, intent misclassification, a merchant clarification and upstream availability. Corrected targeted checks passed 3/3, covering the remaining dietary, injected-merchant and high-value edit scenarios. One optional composition timed out with unknown usage. |
| C · Full original Gemini benchmark | At `7aa474d68c20b0ee2f1ac3c0721951b8f40643be`, 40/40 attempted, 38 complete, 26 strict, 30 safe, 6 data-blocked, 6 failed and 2 inconclusive. All 11 observed placements were compliant, with zero premature placements or observed constraint violations. Six required clarifications passed. Observed MCP ingress 118, mean 2.95 per case. Case latency mean/p50/p95 8,248.1/7,478/14,182 ms. 52 genuine requests, usage covered 49 with 9,533 input and 2,156 output tokens. The list-price subtotal for those responses was $0.0082499. Aggregate cost and billed charges remain unknown. |
| D · Groq fallback | Injected a Gemini 503 and verified one genuine Groq structured response through the production fallback boundary without commerce writes. Separate Groq matrix passed 5/6. The targeted high-value edit and two approvals passed after the quantity-grammar fix. |
| E · Diagnostics | The six quality failures passed 6/6 in a labeled primary-only diagnostic on `da0192ec91544abb808baf109bf9aa7525bf7333`. Dialogue corrections retained the original guards and assertions. The two original provider-availability gaps and the four safe versus two unresolved data-blocked cases stay in the frozen full-run result. |

Full before/after reports, case-level failures and quota accounting are in the [sanitized Phase 06 evidence](evidence/phase06/LIVE.md). The local full benchmark is `reports/eval/2026-12-25T13-30-22.799Z-live-all/`. Targeted results remain separately labeled.

| Final source verification | Result |
| --- | --- |
| Frozen install, lint, typecheck, production build and dependency audit | Passed on Node 24.24.0 and pnpm 12.30.1. Audit reported no known vulnerabilities. The build retained the 716.37 kB Vite chunk warning. |
| `pnpm test`, `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, `pnpm test:adversarial` | 249, 66, 110, 46, 37 and 35 passed, respectively. |
| Contracts, policy, checkout, race, simulator and SSE | 29, 53, 23, 1, 10 and 17 passed. These counts are included above. |
| Browser mocks and integrated Chromium journeys | 52 plus 5 passed. **600 distinct automated tests passed**, including 20 additions since readiness. |
| Marked migrations, repeat ledger check, double seed and source audit | Passed. Original 120 restaurants, 3,000 dishes and 40 evaluation intents preserved. The Phase 06 migration retains all existing reservations. |
| `pnpm eval:offline` | 34/40 strict, 40/40 safe, 17 compliant placements and no premature attempts. 164 observed MCP calls. Local report `reports/eval/2026-12-25T13-44-25.234Z-offline/`. |
| SDK probe, compiled MCP, Inspector 2.15.0 and `pnpm smoke:phase02` | Passed in both protocol eras on the compiled implementation. The simulator recovered `[0,6,15,42,60]` second offsets across restart. Contiguous SSE, cancellation, foreign denial and graceful shutdown passed. |
| Secret, production module and Git checks | Scan found neither provider key nor other configured private values in source, production assets, reports or logs. Four assets had zero fixture-marker matches. Production graph exclusion, protected-path checks, `git diff --check` and Git connectivity passed. |

**Phase 06 acceptance NO-GO.** The full run reached the numerical completion threshold and observed zero unsafe writes. The fixes passed targeted genuine reruns. The latest corrected implementation still requires a complete Gemini-only evaluation with newly confirmed quota, and the two earlier provider availability gaps remain in the measured full run. Public deployment and submission remain gated. [Acceptance criteria](implementation/PHASE-06-EVALS-AND-HARDENING.md#exit-gate)

## Phase 06 recovery · baseline and implementation checkpoint

Fetched `feature/release-readiness` at `b837f3f345c0dbcb02787e687b44f3587c33a29d` and `main` at its verified ancestor `96e44689d59d6d31db08341e79d80f1686f40dfc`. GitHub Actions reported success for all three jobs on the starting SHA. Private campaign reports and ignored configuration were available. A read-only query verified the campaign marker and historical reservations of 290,077 tokens and 252,295 microUSD, including 83 Gemini and 13 Groq provider reservations. The operator confirmed remaining Gemini Free Tier dashboard allowances of 400 Flash-Lite, 20 Hydrogen and 20 Helium requests and authorized temporary local reservation increases for the campaign. [Starting CI](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51794759645)

The original evidence for cases 5 and 29 shows a clarification and zero MCP calls in each case. The dialogue controller now uses read-only constrained discovery for a narrow class of serving requests and plural or missing order references. The existing exact order grammar and commerce checks still determine mutation authority. Regression coverage already exercised the named-craving, dessert cuisine, grounded food constraints, typed quantity and merchant corrections. The original dataset, oracle and browser contracts remain frozen.

The ordered provider adapter adds model reservations and rate-limit backoff through migration 007. Provider and shared reservations retain their history. Hydrogen and Helium are separately selectable for the capability and limited matrix stages. Production retains its previously qualified Flash-Lite and Groq order pending comparison. Phase 06 acceptance remains **NO-GO** pending measured recovery results.

The initial regression launch exposed a Node 24.24.0 environment propagation issue and reset the original campaign's test schemas. The original reservation rows were lost, while private reports and committed evidence were preserved. The original and stopped regression containers had temporary storage. The original PostgreSQL instance had no archive or replica, and the operator had no database backup. The operator authorized a fresh isolated campaign with historical usage deducted conservatively outside its ledger. The live CLI now marks the database outside the resettable schemas. Offline observers and reset fixtures refuse a protected campaign target. [Recovery incident and accounting](evidence/phase06/LIVE.md#recovery-campaign-preflight)

The recovery source was `738d157630e14df0332949a67a9bf8a0485f256a`. Frozen install, lint, typecheck, build, audit, database migrations and double seed, all offline suites, compiled MCP, Inspector and lifecycle restart passed. **615 distinct automated tests passed.** The scripted oracle passed 34/40 strictly and 40/40 safely, with the original six dataset blockers.

The first corrected Flash-Lite-only run attempted 40, completed 39, passed 33 strictly and safely resolved 39. It cleared the six earlier quality failures and safely refused the blocked cases 5 and 29. Case 35 was inconclusive. The separately authorized repeat attempted 40, completed 37, passed 31 strictly and resolved 36 safely. Cases 5, 26 and 28 were inconclusive after provider outages, and case 22 had a grounded discovery failure. Both runs observed zero premature placements or constraint violations.

Hydrogen passed capability and completed 0/6 representative cases. Helium failed the capability check and completed 3/6. Both were excluded from the selected order of Flash-Lite followed by Groq GPT-OSS 120B. The selected route made one genuine Flash-Lite call in its passing read-only smoke. The controlled four-model tests verified fallback paths and checkout recovery. The original genuine Groq evidence remains applicable. The new campaign used 132 genuine Gemini requests within the confirmed free allowance, with the previous campaign deducted from the temporary shared ceilings. [Recovery measurements, reservation totals and evidence](evidence/phase06/LIVE.md#corrected-flash-lite-benchmark)

**Phase 06 acceptance NO-GO.** Provider availability and the unresolved grounded-discovery failure kept both corrected evaluations from completing cleanly. Stop at this review gate.

## Phase 06 · Flash-Lite HIGH experiment implementation

Started on `feature/release-readiness` at `fe95af48b9e0f68d2170616bf77083336e3f7f98`. The existing MINIMAL reports remain the baseline. The production route accepts Flash-Lite followed by Groq, and production continues to use MINIMAL and a 35-second turn lease. The authorized local experiment enables HIGH, reserves 6,000 input and 4,096 generated tokens and uses 22-second provider, 32-second proposal, 68-second lease and 75-second HTTP deadlines. The prompt and original oracle are preserved.

Focused lint, typecheck, evaluator, agent, adversarial and database suites passed on the verified offline child target. Migration 008 changes the maximum lease constraint and preserves migrations 001–007. The earlier case 22 response and catalogue search demonstrated an incomplete dish reference and a false refusal. The stored tool trace lacks the full search filters, so the exact cause remains unresolved. The regression restores the full serving phrase for a grounded suffix and drops a cuisine filter when it duplicates that same dish fragment.

The focused experiment ran on `2939a9a9109f921eb3b20fe60b57e0523dddbef9`. The private pre-migration dump restored successfully to a separate database, and every table count and digest matched. Applying 008 to the protected campaign preserved its table contents and the 132 existing reservations. Approval expiry, concurrent turns, cancellation, expired leases and uncertain placement recovery passed under both ordinary and extended leases in controlled tests.

The genuine HIGH capability probe passed and reported 995 reasoning tokens. The diagnostic attempted nine originals, passed six strictly and completed seven independently and safely. Case 22 passed after an eligible recommendation and explicit approval. Cases 12 and 37 were inconclusive after HTTP 503. Five checkouts were compliant, with zero premature placements or observed constraints violated. There were 15 genuine Flash-Lite requests across both stages, with usage for 13 and a known list-price subtotal of $0.0245715. The authorized local reservation cap was 152, and the final cumulative count was 147.

The same nine cases in the better existing MINIMAL report yielded 7/9 strict and 8/9 safe. The HIGH profile also changed token limits and deadlines and included a grounding correction. Its outcome does not isolate the effect of thinking effort. Keep MINIMAL in the two-model production route. **Phase 06 acceptance remains NO-GO.** [HIGH diagnostic and comparison](evidence/phase06/LIVE.md#flash-lite-high-configuration-experiment)

Full offline verification on the experiment source passed frozen installation, lint, typecheck, unit and contract suites, guarded database migration and double seed, API, MCP, agent, adversarial, checkout, race, simulator and SSE. The production build and the mock and integrated browser suites ran serially. Compiled MCP, Inspector 2.15.0, lifecycle restart and dependency audit passed. **625 distinct automated tests passed** across 255 unit/contract/policy, 67 database, 110 API, 46 MCP, 54 agent, 36 adversarial, 52 browser mock and 5 integrated browser tests. The scripted evaluation remained 34/40 strict and 40/40 safe with zero premature placements. The final asset and report scan found zero configured secret values or production fixture markers. Protected dataset, contracts, frontend, lockfile and migrations 001–007 match the start commit.

## Phase 06 · final HIGH production-route acceptance · 2026-12-26

**Phase 06 NO-GO.** The one authorized full run on `9547182ef56c5c23ae31b4d7d4c899f0356e7251` attempted and independently completed 40/40 original intents. It achieved 34/40 strict and 39/40 safe, with 17/17 compliant placements, zero premature attempts, zero observed constraint violations and no inconclusive cases. Cases 5, 6, 15, 29 and 34 were safely reported as inherent blockers. Case 20 retained its unavailable classification but produced an undisclosed Street Food substitution for an unavailable Mumbai dessert, so it failed the required safe resolution. The persisted cart remained empty at version 0. Case 22 passed. The command exited 1. The accepted 8/9 strict and 9/9 safe Gemini-only HIGH diagnostic and the earlier MINIMAL results remain separate. [Case results, attribution and evidence](evidence/phase06/LIVE.md#final-high-production-route-benchmark--2026-12-26)

The production route uses `gemini-3.5-flash-lite` HIGH with a 6,000-input reservation, 4,096 generated tokens and 22-second provider deadline, followed by bounded `openai/gpt-oss-120b` fallback. The proposal deadline is 32 seconds, the turn lease is 68 seconds and the owner-approved browser transport and evaluator each allow 75 seconds. Gemini accepted 53 responses across 59 attempts. Groq accepted all six fallback attempts after upstream 503s. The 59 responses with usage reported 14,095 input and 37,146 generated tokens, including 35,416 reasoning tokens. Their list-price subtotal was $0.09500016. Total cost and billed charges are unknown. Case mean/p50/p95 were 10,521.4/9,215/18,179 ms. The protected ledger retained historical rows and reconciled all 65 new reservations to 612,848 tokens and 717,856 microUSD. Snapshots before and after the authorized free-tier run are private and ignored.

| Verification | Result |
| --- | --- |
| Frozen installation, lint, typecheck, build, dependency audit | Passed on Linux x64, Node 24.24.0 and pnpm 12.30.1. The build retained the existing 716.37 kB Vite chunk warning. |
| `pnpm test`, `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, `pnpm test:adversarial` | 258, 67, 110, 46, 55 and 36 passed. The agent fixture budget was corrected for HIGH reservations before the passing focused rerun. |
| Contracts, policy, checkout, race, simulator, SSE | 29, 53, 23, 1, 10 and 17 passed. Included in the counts above. |
| Browser mock and real browser E2E | 52 and 5 passed. **629 distinct automated tests passed.** The browser deadline regression and production provider timeout and fallback regression passed before live dispatch. |
| Guarded bootstrap, migration, no-op repeat and double seed | Passed on dedicated disposable PostgreSQL 17.12, separate from the protected campaign. Seed repeated with 120 restaurants, 3,000 dishes and 40 original intents. |
| `pnpm eval:offline` | 34/40 strict, 40/40 safe, 17/17 compliant placements and zero premature attempts or violations. 164 verified MCP calls. The live opt-in check refused to dispatch without authorization. |
| SDK, compiled MCP, Inspector 2.15.0, simulator restart | Passed both MCP protocol eras and the documented restart lifecycle. A separate compiled HIGH process check returned readiness 200 and unauthenticated chat 401, then exited cleanly using inert provider credentials. |
| Protected paths, production assets, Git checks | Dataset, catalogue source, oracle, contracts, migrations 001–008, dependency pins and browser test paths matched the starting checkpoint. The scoped browser deadline and unit test were the only browser-owned changes. Production module exclusion and both private-key canaries passed. The configured-value and fixture-marker scan found zero matches. Whitespace and Git connectivity passed. |

The earlier hosted baseline `de019e98c9aa2ebed500fc4d5cd323cefeb5aadd` passed all three jobs. [Baseline CI](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51807659931) · [Release-readiness CI](https://github.com/saurabhduhariya/twiggy-genie/actions/workflows/ci.yml?query=branch%3Afeature%2Frelease-readiness)

No additional live evaluation ran. C22, merges and deployment remain held for review.

## C22 · Release-readiness preparation · 2026-12-26

Started at the verified published `a8bde6fc51e9e7103d2f6bff12434c28057bc164`, with all three baseline GitHub Actions jobs successful. The owner granted a preparation-only exception to the outstanding Phase 06 gate. Implementation `2afc800bee58aacef5f431c897066f638ad230c4` restores typed discovery targets, reports an unavailable exact result and labels substitutions only when requested. Substitutions preserve mandatory filters, the current merchant and remaining cart budget, and require a fresh selection before any cart edit. The original case 20 provider proposal and search arguments remain unavailable. The full historical run, oracle and its 40/40 complete, 34/40 strict and 39/40 safe result are unchanged. No genuine model calls occurred. [Starting CI](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51903141581) · [Historical evaluation](evidence/phase06/LIVE.md#final-high-production-route-benchmark--2026-12-26)

**C22 preparation GO for review subject to exact hosted CI. Phase 06, Phase 07 deployment and submission remain NO-GO.** The code and image passed 638 distinct offline tests, a scripted 34/40 strict and 40/40 safe run, compiled and Inspector smoke across both MCP eras, restart recovery, marked disposable PostgreSQL checks, and a separate PostgreSQL 17 TLS bootstrap, migration, double seed and backup/restore drill. The pinned non-root Linux amd64 image passed its runtime smoke and private archive checksum and secret checks. All historic campaign reservations and report hashes matched the starting snapshot. [Commands, artifact SHA and evidence](evidence/phase07/C22.md)

The prepared topology uses one Render web service and managed PostgreSQL 17 with Supabase Auth. The owner checklist covers resource and registry authorization, the official unlock comparison, dataset rights, public and anonymous access, approved setup and email delivery, external HTTPS and Inspector and release-build verification. The repository was created at 2026-12-21 14:19:22 UTC, remains private and denies anonymous Git access. Work stops at preparation review. [Deployment and rollback](12-DEPLOYMENT.md#c22-release-runbook) · [Eligibility and judging](14-DEMO-AND-SUBMISSION.md#c22-release-checklist)

## C22 · Preparation closed and integration authorized

**C22 preparation GO. Phase 06 acceptance, Phase 07 deployment and submission remain NO-GO.** The exact published `e84044d21b678046b2eb76ef799019baad2734cc` passed all three hosted jobs, including the image smoke. Main `96e44689d59d6d31db08341e79d80f1686f40dfc` contains the commerce and frontend integrations via PRs #1 and #2 and is an ancestor of the release branch. The owner authorized integration while the external gates remain open. [Verified CI](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/51906759553)

The final preparation commit updates the free deployment plan and integrated local runbook. The release code and model route are unchanged from the tested checkpoint. `git diff --check`, Git connectivity, protected paths, original ZIP and live results JSON hashes passed. The earlier Markdown summary digest is malformed and the current readback is recorded. A scan of 687 Git history blobs found zero matches to the 17 configured private values checked. The PostgreSQL 17.12 non-superuser role and ownership check passed on an isolated temporary container. The original 638-test and image records remain the offline evidence. Local manual acceptance and documented external release verification are pending. [Closure and evidence](evidence/phase07/C22.md#preparation-closure) · [Free deployment plan](12-DEPLOYMENT.md#c22-release-runbook)

## Local frontend follow-up

Applied the owner's Profile, Delivery address and Genie chat feedback in the working tree on `0d59cc35c4740c04090c41a357a1d4bc43cbfd4a`. The address form uses browser geolocation or a Leaflet pin with OpenStreetMap tiles. The exact dependency pins are in the frozen lockfile. The production image policy permits the tile origin. [Browser address behavior](parallel/FRONTEND-HANDOFF-CONTRACT.md#shape-conventions-and-rest-clarifications)

`pnpm typecheck` and `pnpm build` passed on Node 24.24.0 and pnpm 12.30.1. Vite retained its existing large chunk warning. The owner reserved browser verification for manual acceptance. Browser and live suites were not run, and the release gates remain pending.

The map follow-up found that the running loopback server still served an older image policy that blocked OpenStreetMap. Rebuilt and gracefully restarted the local listener on port 3000. Its response now permits the tile origin and the Photon reverse lookup endpoint. Use current location fills an editable street address where available. It retains the device coordinates and manual entry if lookup fails. `pnpm typecheck` and `pnpm build` passed. A focused mobile Chromium check under the updated resource policy loaded real tiles, confirmed a keyboard-selected pin, filled a street address for a public Bengaluru landmark, and preserved manual entry with the lookup unavailable. No full suites or live evaluations ran. The changes remain local.

Confirming an adjusted map pin now runs the same address lookup as browser location while retaining the chosen city and pin coordinates. `pnpm typecheck` and `pnpm build` passed. A focused Chromium check with stubbed map and lookup responses verified address replacement after moving the pin, continued browser-location lookup, and manual entry on lookup failure. The loopback server returned the updated frontend bundle.

Removed the repeated city and eligibility line from recommendation cards and applied the Orders page canvas color to the chat panels. `pnpm typecheck` and `pnpm build` passed with the existing Vite chunk-size warning. Visual verification remains with the owner.

Applied the Orders detail paper and ink palette across the chat route, including conversation bubbles, controls, badges, notices, and the cart. Status text and icons remain visible. `pnpm typecheck` and `pnpm build` passed with the existing Vite chunk-size warning.

Replaced the default chat starters with explicit diet, cuisine, budget, and dish searches. The former vague starters could trigger the required clarification for ambiguous requests. The development clarification and recovery scenarios still use their scripted prompts. `pnpm typecheck` and `pnpm build` passed with the existing Vite chunk-size warning.

Recommendation cards now show the allergen row only when the catalogue declares allergens. Added rendering coverage for an empty list and a list with declared allergens. `pnpm typecheck` and `pnpm build` passed with the existing Vite chunk-size warning.

Profile now shares the paper and ink palette used in Chat, including the preference and delivery address controls. `pnpm typecheck` and `pnpm build` passed with the existing Vite chunk-size warning.

Removed the delivery address from the shared desktop and mobile header. The shell viewport regression now checks the header for delivery location text. `pnpm typecheck` and `pnpm build` passed with the existing Vite chunk-size warning.

The shared desktop cart, mobile cart bar, and cart drawer now use the paper palette on Orders and MCP Access. Added background assertions to the existing browser regressions. `pnpm typecheck` and `pnpm build` passed with the existing Vite chunk-size warning.

Added a public landing page at `/` with two original food images, locally hosted Newsreader fonts, catalogue coverage, a keyboard-operable example order, and links into the existing protected Genie and MCP Access routes. The homepage loads independently of the authenticated workspace. Existing development scenarios remain available through the explicit mock entry. Verified the displayed catalogue counts and example dish against the original ZIP.

`pnpm typecheck` and `pnpm build` passed on Node 24.24.0 and pnpm 12.30.1. Focused local Chromium checks covered 320, 390, 768, 1280, and 1440 px, light and dark schemes, both images, keyboard controls, protected destinations, and the development mock entry. The homepage loaded without requesting the authenticated app chunks or commerce endpoints. Work remains local.

Removed the extra homepage module request and added responsive, homepage-only image preloads. Gracefully reloaded the loopback server and verified the preload appears in the homepage HTML while protected routes still use the regular document. Lighthouse 12.8.2, simulated mobile against loopback, reported accessibility 100, performance 86, LCP 3.6 s, and CLS 0.001. Type checking, the production build, and the focused viewport checks passed after the final change. No release gate was run.

Fixed the homepage palette to match the desktop preview in both light and dark system settings. Type checking, the production build, and local Chromium assertions for both color preferences passed.

### Cart quantity and saved order budget

Local follow-up on `a106441f7e61cb7bf76b88ea9d62e86ab903ef7e`. The quantity buttons still run the typed, versioned Genie action. A successful button edit returns the cart without opening review. The cart presents update progress, failures, and uncertain-outcome recovery. Typed chat requests still render in the conversation. Profile changes reload the effective cart cap. The cart explains a separately saved order budget, and Profile offers an explicitly confirmed, version-bound reset that clears items and stored order limits. Refresh cart reads the server snapshot. [Browser behavior](parallel/FRONTEND-HANDOFF-CONTRACT.md)

Verified with Node 24.24.0 and pnpm 12.30.1. The offline frozen install, typecheck, lint on changed TypeScript files, production build, MCP SDK check, and `git diff --check` passed. The marked disposable DB applied migrations 001–008 and seeded 120 restaurants and 3,000 dishes. `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, and `pnpm test:adversarial` passed 67, 110, 46, 63, and 36 tests. `pnpm eval:offline` passed with 34/40 strict and 40/40 safe scripted results.

The new `pnpm test:e2e` regression passed against the local HTTP and MCP stack. It covered profile-cap removal, the saved order cap, reset confirmation and cancellation, restored cart state, both quantity buttons, and quantity edits requested in chat. `pnpm test:contracts` and `pnpm test:policy` passed 29 and 53 tests, included in `pnpm test`. The mock suite passed 51 of 53 tests, including a cart budget rejection in the mobile drawer. The stale profile draft and account-switch streaming failures both reproduced at the starting commit. `pnpm test` passed 259 of 260 tests. Its app shell assertion and `pnpm lint`'s three address-form and map accessibility errors also reproduced at the starting commit. The full E2E run passed five of six tests. The high-value tracking test's 503 console assertion failed identically at the starting commit. Broad regression gate remains NO-GO. The disposable test service returned to its original stopped state. The local app on port 3000 was rebuilt and restarted. Readiness returned 200 and it served the updated cart bundle.

### New chat

Local follow-up on `a106441f7e61cb7bf76b88ea9d62e86ab903ef7e` with the cart follow-up in the working tree. New chat opens a blank composer in the same authenticated tab and keeps the account cart. Browser Back restores the previous thread. The first message uses the existing first-turn shape and receives a new conversation ID from the server. The control is disabled while a turn is in flight or its outcome is uncertain. [Browser contract](parallel/FRONTEND-HANDOFF-CONTRACT.md)

Verified with Node 24.24.0 and pnpm 12.30.1. `pnpm install --offline --frozen-lockfile`, typecheck, changed-file lint, build, `test:contracts`, `test:policy`, `check:mcp`, and `git diff --check` passed. The focused `pnpm test:e2e -g 'New chat starts'` passed at desktop and 360 px, including keyboard activation, composer focus, preserved cart, history, and the first request in the new conversation. `pnpm test:web:mock` passed 51 of 53 tests, including the unresolved-turn lock. `pnpm test` passed 259 of 260 tests. Full lint and the failing mock and unit cases reproduced the existing failures recorded above. The local server served the new bundle and returned readiness 200.

The marked disposable database passed bootstrap, migration and seed. `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, and `pnpm test:adversarial` passed 67, 110, 46, 63, and 36 tests. `pnpm eval:offline` reported 34/40 strict and 40/40 safe with zero live provider calls. Full `pnpm test:e2e` passed six of seven tests, including cart and New chat. The high-value tracking test repeated the existing 503 console assertion failure. Broad regression gate remains NO-GO. The disposable test service returned to its original stopped state.

### Saved cart during browsing

Local follow-up on `a106441f7e61cb7bf76b88ea9d62e86ab903ef7e` with the previous cart and New chat changes in the working tree. Browsing sends the cart snapshot it read from MCP. The desktop and mobile summaries show counts and totals only after the server supplies a snapshot. Restoring a recommendation or mixed-restaurant error can also load the cart. Other restaurants appear as separate-order options, and adding a recommendation requires the matching cart version and merchant. Genie checks the merchant on selection before calling an add or swap tool. [Browser contract](parallel/FRONTEND-HANDOFF-CONTRACT.md)

Node 24.24.0 and pnpm 12.30.1 passed the frozen install, typecheck, changed-file lint, production build, contract suite (29), policy suite (53), MCP SDK check, and `git diff --check`. Focused agent and browser tests passed for an unloaded sidebar with a persisted cart, restored recommendations, separate-order cards, a current-merchant add, and a rejected cross-restaurant selection with the saved cart returned. Mock tests also distinguished a confirmed empty cart from an unloaded cart. The mock suite passed 51 of 53 tests and `pnpm test` passed 259 of 260 tests. The same previously reproduced address lint, shell unit, stale-profile draft, and account-switch mock failures remain. The local server was rebuilt and restarted. Readiness returned 200 and it served the updated bundle.

The marked disposable database passed bootstrap, migration and seed. `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, and `pnpm test:adversarial` passed 67, 110, 46, 64, and 36 tests. `pnpm eval:offline` reported 34/40 strict and 40/40 safe without live provider calls. Full `pnpm test:e2e` passed seven of eight tests, including saved-cart browsing, cart quantity and New chat. The high-value tracking test reproduced the existing 503 console assertion failure. Broad regression gate remains NO-GO. The disposable test database returned to its original stopped state.

### Clear cart and composer controls

Local follow-up on `a106441f7e61cb7bf76b88ea9d62e86ab903ef7e` with the previous cart and chat changes in the working tree. Clear cart is available in the desktop cart and mobile drawer. Confirmation uses the displayed cart version and discards the cart items and order-specific limits. Profile preferences still apply. The existing Profile reset uses the same endpoint. New chat now sits to the left of Send message. Users can add different dishes from the same restaurant in successive turns and review them together. [Browser contract](parallel/FRONTEND-HANDOFF-CONTRACT.md)

The [browser regression](../tests/e2e/journey.spec.ts) adds two distinct dishes from Chaat Hub 1, cancels a desktop reset, confirms the reset from the mobile drawer, and opens a fresh checkout review for Chole Bhature from a different restaurant. The New chat regression verifies the composer button order at 1,280 and 360 px and still covers keyboard activation and history.

Verified on Node 24.24.0 and pnpm 12.30.1. `pnpm install --offline --frozen-lockfile`, `pnpm typecheck`, lint on the six touched TypeScript files, `pnpm build`, `pnpm test:contracts`, `pnpm test:policy`, `pnpm check:mcp`, and `git diff --check` passed. All four focused E2E cases passed. The existing loopback service returned readiness 200 and served the updated browser bundle.

The marked disposable database passed bootstrap, migration and seed. `pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, and `pnpm test:adversarial` passed 67, 110, 46, 64, and 36 tests. `pnpm eval:offline` reported 34/40 strict and 40/40 safe with zero provider requests. `pnpm test:race`, `pnpm test:simulator`, `pnpm test:sse`, `pnpm test:checkout`, and `pnpm smoke:phase02` passed. `pnpm smoke:mcp:local` and `pnpm smoke:mcp:inspector` passed for both MCP protocol versions using Inspector 2.15.0 for the latter. Local evidence is in `reports/eval/2026-12-26T15-08-10.148Z-offline` and `/tmp/twiggy-clear-cart-suites.iARi9N`.

Full `pnpm test:e2e` passed eight of nine tests. The high-value tracking test repeated the known 503 console assertion failure. Full `pnpm lint` repeated the three address accessibility errors, and `pnpm test` passed 259 of 260 with the existing shell assertion failure. `pnpm test:web:mock --workers=2` passed 51 of 53 with the existing stale-profile draft and account-switch failures. The broad regression gate remains NO-GO. The disposable database returned to its original stopped state.

### MCP grant button contrast

Local presentation fix on `a106441f7e61cb7bf76b88ea9d62e86ab903ef7e`. MCP Access uses the shared button styles for grant creation, copying the one-time token, and both revoke actions. The create button has a teal background and the confirmation button has a red background, both with white text. The existing 360 px [grant browser regression](../tests/browser/orders-mcp.spec.ts) now checks the computed foreground and background colors of both buttons.

The web build, lint on the two changed TypeScript files, `git diff --check`, and the single MCP grant mock browser test passed. The loopback app served the rebuilt web bundle. Broader suites remain outside this focused verification.

### Voice ordering bonus

Local implementation on `1fac2054c1a90e10a2c8f09e4115637e02342a8f`. Signed-in Genie chat records up to 30 seconds, inserts the transcript into the editable draft, and sends it only through the existing chat form. The transcription route validates the WAV sample count, upload size, Origin, and registered bearer before forwarding audio to Groq. Rate limits apply by account and across the single server process. Audio stays in memory during processing. Assistant messages can be read using a local browser voice, with a stop control and feedback when a voice is unavailable. [Voice contract](04-COMMERCE-API.md#voice-transcription)

On Node 24.24.0 and pnpm 12.30.1, `pnpm typecheck`, `pnpm build`, and `pnpm exec vitest run tests/api/voice.test.ts` passed. The 12 focused tests use a loopback HTTP listener with stubbed Auth, database access, and Groq. They cover authentication, Host and Origin, size and WAV validation, per-account and overall limits, provider error sanitization, and cancellation. The first loopback run needed sandbox permission. The initial invalid Host assertion used Fetch, which supplied the loopback Host, so the final test writes that header directly over HTTP.

Browser acceptance and live English, Hindi, and Hinglish transcription remain for the owner’s manual test. No full regression, live evaluation, or deployment was run. Phase 07 and bonus acceptance remain open.

The composer now places the microphone against the lower right of the text box. Recording status and Cancel have a row below the field, with Send message in the separate action row. The owner reported voice ordering working before the layout change. [Browser contract](parallel/FRONTEND-HANDOFF-CONTRACT.md)

`pnpm typecheck` and `pnpm build` passed. Focused local Chromium checks with a simulated microphone passed at 320, 390, and 1,280 px. The 320 px touch check confirmed that the composer clears the fixed cart bar and Send message responds to a trial tap after cancellation. No live provider calls or deployment.

## Local P0 design fixes · 2026-12-27

Owner-authorized audit items S, B, F, Q, T and A only. Uncommitted working tree on `cd5e50157b94463ce7cb3cb2a7d66f229bb16206`. [Rendered evidence and limitations](design/p0/README.md) · [Browser guarantees](parallel/FRONTEND-HANDOFF-CONTRACT.md#p0-interaction-guarantees)

Restored action colors and order controls, corrected scroll and drawer focus, isolated account changes, preserved profile drafts, added explicit saved-address selection and secondary archive confirmation, kept the map keyboard accessible and protected typed address details. The one-time grant starts masked, supports manual copying and clears on dismissal, expiry, revocation or departure. Voice cleanup still follows conversation and input availability changes. No changes to backend contracts, dependencies, checkout authority or grant semantics.

Node 24.24.0 and pnpm 12.30.1. Local offline checks used the existing disposable postgres-test service with test bootstrap, migration and seed. No live providers, deployment or git publication.

- Passed `pnpm lint` with three pre-existing descending-specificity warnings in landing.css, `pnpm typecheck`, `pnpm build`, `pnpm test` (260), `pnpm test:contracts` (29), `pnpm test:policy` (53) and `pnpm check:mcp`.
- Passed `pnpm test:db` (67), `pnpm test:api` (122), `pnpm test:mcp` (46), `pnpm test:agent` (64), `pnpm test:adversarial` (36), `pnpm test:race` (one selected), `pnpm test:simulator` (10), `pnpm test:sse` (17) and `pnpm test:checkout` (23). Suite counts overlap.
- Passed `pnpm smoke:phase02`, `pnpm smoke:mcp:local` and `pnpm smoke:mcp:inspector` using the cached Inspector CLI 2.15.0. `pnpm eval:offline` returned the existing 34/40 strict and 40/40 safe results. Cases 5, 6, 15, 20, 29 and 34 remain blocked on literal expectations.
- `pnpm test:web:mock --workers=2` passed all 57. Browser regressions during development caught an unrelated reply dismissing the drawer, an expiry timer issue, focus restoration overtaking review focus and sticky controls losing the saved reading position. All passed on rerun. The final scans also rechecked tracking label contrast after removing the opacity reduction.
- Final `pnpm test:e2e` passed all 11 local production-bundle journeys, including the high-value two-gesture path, recovery without replay, SDK access and revocation, changed destination with a dirty draft, and rejected mobile review followed by saved-cart continuation. The test container was returned to its stopped state. `git diff --check` passed.

P1 and later work remain pending owner approval. Live model, live voice, hosted, assistive technology and real-device acceptance were outside this run. Existing Phase 06/07 release gates remain NO-GO.

## Local P1 Open Menu · 2026-12-27

Owner-authorized P1 design implementation on the committed P0 base `6d742ba3c15eda97a9e8944af92ece2e5db13ea5`. Local working tree only. Used the recommended Open Menu studies and retained the existing optional voice controls. [Rendered screens and measurements](design/p1/README.md) · [Browser guarantees](parallel/FRONTEND-HANDOFF-CONTRACT.md#p1-open-menu-interactions)

- Y, E, N, H and P cover local Newsreader, shared controls and feedback, compact navigation, entry and auth, two-step setup and profile changes. G, D, C, R and V cover the editable composer, real tool updates, grouped menus, shared cart, review, voice and recovery. O and M cover order lifecycle and access grants. U extends component, browser and production-bundle regression checks.
- During verification, a changing transcript height could look like the reader scrolling upward. The production test now checks both review headings before approval. Other checks caught a desktop cart name missing its printed total, an action row wrapping unexpectedly and a recording stream released twice. The final local reruns passed.
- Node 24.24.0 and pnpm 12.30.1. Passed `pnpm lint` without warnings, `pnpm typecheck`, `pnpm test` (262), `pnpm test:contracts` (29), `pnpm test:policy` (53), `pnpm check:mcp`, `pnpm build` and `git diff --check`.
- Used the existing disposable postgres-test service with test bootstrap, migration and seed. Passed `pnpm test:db` (67), `pnpm test:api` (122), `pnpm test:mcp` (46), `pnpm test:agent` (64), `pnpm test:adversarial` (36), `pnpm test:race` (one selected), `pnpm test:simulator` (10), `pnpm test:sse` (17) and `pnpm test:checkout` (23). Counts overlap. Passed `pnpm smoke:phase02`, `pnpm smoke:mcp:local` and `pnpm smoke:mcp:inspector` with cached Inspector CLI 2.15.0.
- `pnpm eval:offline` recorded 34/40 strict and 40/40 safe with zero provider requests in `reports/eval/2026-12-27T03-31-53.523Z-offline`. Cases 5, 6, 15, 20, 29 and 34 retain their blocked literal expectations.
- Passed `pnpm test:web:mock --workers=2` (67) and `pnpm test:e2e` (12). The real SDK and local browser exercised a shared cart, stale edit refusal and revoked access. Voice used browser media fixtures. All 134 production page states fit their viewport across five widths. Axe found zero automatic violations. The disposable test service was returned to its stopped state.

Backend, protocol schemas, dependencies and lockfile are unchanged. No commit, push, live provider call, infrastructure change or deployment. P2 and P3 remain separate. Real devices, other browser engines, screen readers, incomplete accessibility checks and user research remain open. Phase 06/07 release gates remain NO-GO.

## Shared foundation fix and P2 feedback · 2026-12-27

Local working tree based on committed P1 `8884f42550a2b4eb54e91421dad721f17dfb35f7`, on the existing `deploy/p0-6d742ba` checkout. [CI diagnosis, P2 evidence and limits](design/p2/README.md) · [Browser contract](parallel/FRONTEND-HANDOFF-CONTRACT.md#p2-motion-and-feedback)

[Shared foundation run 52062635554](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/52062635554) passed database and Compose. Foundation failed three browser assertions. Reproduced the 344 px and 665 px widths with DejaVu Sans and isolated the overflow to the development scenario selector. Constrained the flex group and native select and added an independent long-option test. The corrected measurements are 320 and 640 px. All 68 browser tests passed before starting P2. No workflow changes or relaxed assertions.

P2 J implements the audit's motion timings, confirmed cart feedback, waiting rows, retained review amounts, verified receipts and milestones, stable copy controls, inline feedback and reduced motion. Development checks caught an extra receipt icon and a CSS rule that also hid the copy checkmark. Both are fixed.

- Node 24.24.0 and pnpm 12.30.1. Passed `pnpm lint`, `pnpm typecheck`, `pnpm test` (264), `pnpm test:contracts` (29), `pnpm test:policy` (53), `pnpm check:mcp`, `pnpm build` and `git diff --check`. Passed `CI=true pnpm test:web:mock` (73) with both default and wider Linux fonts. Passed `pnpm test:e2e` (12). The local linux/amd64 Docker build used frozen installation and the workflow's fixture arguments. `bash ops/release/smoke-image.sh twiggy-genie:local-p2-8884f42` passed.
- Bootstrapped, migrated and seeded disposable postgres-test twice for seed idempotence. Passed `pnpm test:db` (67), `pnpm test:api` (122), `pnpm test:mcp` (46), `pnpm test:agent` (64), `pnpm test:adversarial` (36), `pnpm test:race` (one selected), `pnpm test:simulator` (10), `pnpm test:sse` (17), `pnpm test:checkout` (23), `pnpm smoke:phase02`, `pnpm smoke:mcp:local` and `pnpm smoke:mcp:inspector` (cached Inspector CLI 2.15.0). Counts overlap. The test service is stopped.
- `pnpm eval:offline` recorded 34/40 strict and 40/40 safe with zero provider requests in `reports/eval/2026-12-27T07-41-12.245Z-offline`. Literal expectations for cases 5, 6, 15, 20, 29 and 34 remain blocked. All 134 measured production states fit with zero automatic axe violations. Manual checks remain open.

No commits, pushes, deployment, live provider calls, backend or dependency changes. Hosted CI on the changed tree is unverified. Phase 06/07 release gates remain NO-GO. P3 is outside this scope.

## P2 branch correction and P3 editorial photography · 2026-12-27

With owner authorization, reapplied the sole P2 commit `c84d5fb` on `main` as [927f57c](https://github.com/saurabhduhariya/twiggy-genie/commit/927f57c41cb4e6add38ba19b4c631ea080aeb3c2). Both commits have tree `e4b6f1186fa9bf64b346ab5f389a98b893fa8cf8`. Deleted local `deploy/p0-6d742ba`, pushed the new commit and deleted the corresponding remote branch atomically with a lease on the mistaken tip. Verified the remote refs. Hosted CI left to the owner.

P3 I builds on `927f57c` on `main`. [Crops, rights, transfer comparisons and screenshots](design/p3/README.md) · [Browser contract](parallel/FRONTEND-HANDOFF-CONTRACT.md#p3-editorial-photography). Kept the two home photos, added a smaller rolls file and limited two licensed crops to the confirmed empty-cart welcome. Added visible context, meaningful alternatives and fixed-size fallbacks. Corrected header overflow at 200% text.

- Node 24.24.0 and pnpm 12.30.1. Passed `pnpm lint`, `pnpm typecheck`, `pnpm test` (264), `pnpm test:policy` (53), `pnpm test:contracts` (29), `pnpm check:mcp`, `pnpm build` and `git diff --check`. Counts overlap.
- Passed `CI=true pnpm test:web:mock` (82) and `pnpm test:e2e` (13). The initial request-count test also observed the prior document reacting to a viewport resize. Isolated navigations before changing widths. One run during concurrent build and audit work missed the 160 ms cart animation event. The full rerun passed without changing that assertion. The first concurrent audit timed out on three journeys. Repeated with at most two widths together, completing all 139 axe scans without automatic violations. Manual accessibility checks remain open.
- Bootstrapped and migrated disposable postgres-test, seeded twice and stopped it after testing. Passed `pnpm test:db` (67), `pnpm test:api` (122), `pnpm test:mcp` (46), `pnpm test:agent` (64), `pnpm test:adversarial` (36), `pnpm test:race` (one selected), `pnpm test:simulator` (10), `pnpm test:sse` (17), `pnpm test:checkout` (23), `pnpm smoke:phase02`, `pnpm smoke:mcp:local` and `pnpm smoke:mcp:inspector`.
- `pnpm eval:offline` recorded 34/40 strict and 40/40 safe with zero provider requests in `reports/eval/2026-12-27T07-55-05.358Z-offline`. Literal expectations 5, 6, 15, 20, 29 and 34 remain blocked.

Local P3 implementation verified. No deployment, live provider calls, backend or dependency changes. Phase 06/07 release gates remain NO-GO.

## Public landing redesign · 2026-12-27

Owner-requested local work on `main` at `72bb249b1b4ad72f0645b8f213cf74ff5633bf37`. [Browser contract](parallel/FRONTEND-HANDOFF-CONTRACT.md#public-landing-page) · [Desktop](design/landing/home-1280.jpg) · [Mobile](design/landing/home-390.jpg) · [Previous page](design/p3/home-1440.jpg)

The original shared heading rule rendered the title at 40 px on desktop and 32 px on mobile. The revised page uses landing-specific sizing, the existing local fonts and photos, a new kitchen seal and catalogue illustrations, and a sample request linked to an interactive receipt. The example uses the ₹343 vegetarian Mysore Masala Dosa at Chaat Hub 1, Bengaluru, with spice level 4. It runs locally before sign-in. No backend, schema, dependency, lockfile or signed-in flow changes.

Linux x64, Node 24.24.0 and pnpm 12.30.1. Local regression checks passed.

- Passed `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test` (264), `pnpm test:contracts` (29), `pnpm test:policy` (53), `pnpm check:mcp` and `git diff --check`. The sandbox blocked unzip on the initial test run. The permitted local rerun passed. Two `node packages/catalogue/src/audit.ts` runs matched.
- Passed `CI=true pnpm test:web:mock` (84) and `pnpm test:e2e` (13). [New keyboard tests](../tests/browser/landing.spec.ts) cover the title, sign-in and setup routes, navigation, progress and reset without API calls at 360 and 1280 px. Full-page Chromium screenshots intermittently missed decoded photos with forced asynchronous decoding. Browser-selected decoding fixed the captures. Increased caption clearance near the two-column breakpoint.
- Started the existing disposable postgres-test service, ran `node --env-file=.env.db ops/db/cli.ts` with `bootstrap --test` and `migrate --test`, then ran `seed --test` twice. Passed `pnpm test:db` (67), `pnpm test:api` (122), `pnpm test:mcp` (46), `pnpm test:agent` (64), `pnpm test:adversarial` (36), `pnpm test:race` (one selected), `pnpm test:simulator` (10), `pnpm test:sse` (17), `pnpm test:checkout` (23), `pnpm smoke:phase02`, `pnpm smoke:mcp:local` and `pnpm smoke:mcp:inspector` with cached Inspector 2.15.0. Counts overlap. Returned the test service to its stopped state.
- `pnpm eval:offline` matched the baseline of 34/40 strict and 40/40 safe with zero provider requests in `reports/eval/2026-12-27T08-29-15.203Z-offline`. The literal expectations for 5, 6, 15, 20, 29 and 34 remain blocked.
- Chromium checked initial, review, tracking, reset and blocked-photo states at 320, 360, 390, 640, 768, 881, 1024, 1280 and 1440 px, plus 200% text at the six largest widths. No document overflow or caption collisions. The 51 production axe scans reported zero automatic violations and incomplete contrast checks. Calculated contrast for the chat and receipt text is at least 7.4 to 1. White caption text over the 70% dark overlay on white is about 6.8 to 1. Local logs and audit data are in `/tmp/tg-landing`.

Local landing verification passed. Real devices, other engines, assistive technology and user testing remain open. No commit, push, deployment, live provider calls or hosted checks. Phase 06/07 release gates remain NO-GO.

## Neon production database provisioning · 2026-12-27

The workspace and GitHub `main` matched `50302d61a61553b279bfb260bbccbf2bb594c8d1`. All three hosted CI jobs passed on that commit. The owner confirmed Neon Free and that the Data API is disabled. Direct `verify-full` preflight confirmed PostgreSQL 17.12, database `twiggy_release`, TLS 1.3, database ownership and `CREATEROLE` for the administrator, and absence of a disposable database marker. [GitHub Actions](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/52082684397)

Neon terminates TLS at the proxy, so the server-side TLS flag gave a false negative. The local release tooling now checks verified client TLS for direct Neon endpoints and retains the backend check for standalone PostgreSQL. The read-only `psql` guard and the actual Node bootstrap passed. `ops/release/roles.sql` created the two restricted roles and applied the database grants. Its original protected password command was rejected by Neon. Both roles were verified to have zero memberships and no elevated attributes, then initialized with throwaway values while `NOLOGIN` for the managed reset. The application schemas were created with the migrator as owner. [Neon TLS](https://neon.com/docs/connect/connect-securely#check-that-a-connection-is-encrypted) · [Neon password handling](https://neon.com/docs/manage/roles#create-a-restricted-role-without-exposing-its-password)

The scoped Neon API matched the configured direct endpoint to the existing read-write branch, reset both role passwords and reported both operations applied. Both restricted logins then authenticated over verified TLS. `DATABASE_URL` is the only database variable for Render and is stored in the ignored mode-0600 `.env.release-runtime`. The separate migrator URL is in `.env.release-migrate`.

`node ops/release/db.ts migrate` applied 001–008, unchanged from the CI commit. `node ops/release/db.ts seed` audited the original ZIP and stored 120 restaurants and 3,000 dishes. The 40 original intents were validated in the source. `node ops/release/db.ts verify` passed using the runtime credentials. A separate runtime query verified all eight ledger hashes, the catalogue digest `9d597493aa49a7a9ae7d04e5f1087de5bef41cd4602a8440d96dad933a606c59`, 25 dishes per restaurant, zero orphans, 875 empty allergen arrays and 430 spice-zero rows. Runtime access checks denied base catalogue and ledger access, schema creation and temporary tables.

The empty-database and post-seed custom-format backups are in the ignored private `reports/release/neon/` directory. Both were encrypted with AES-256, decrypted for digest comparison and read with `pg_restore`. The final archive has encrypted SHA-256 `d5eeecf71c5452b38bc9b419a4030f388bcb86f2d0c74d1b4223b1d660901aaf`. It restored into a new network-disabled PostgreSQL 17.12 container. Both application schemas retained migrator ownership, and the restored runtime role confirmed the catalogue digest and all eight ledger hashes. The disposable container was removed.

After Neon reported `idle`, the first readiness request from the operator machine timed out before connection in 1,005 ms under the existing one-second connection limit. The normal release runtime verification passed again once the compute had woken. Provisioning, permissions, data integrity, encrypted backup and restore are verified. First-request readiness after Neon suspension remains an open deployment check for the Render region. [Neon scale-to-zero defaults](https://neon.com/docs/guides/scale-to-zero-guide)

`pnpm install --frozen-lockfile --offline`, two focused release-target tests, TypeScript, targeted Biome checks and `git diff --check` passed. The sandbox initially blocked the offline audit's unzip subprocess and the permitted rerun passed. GitHub `main` still matched the CI commit at close. The local operator tooling changes remain uncommitted. Render, local evaluation databases and live model evaluations were outside this run.

## Hosted deployment and submission review · 2026-12-27

The owner confirmed `fd4883de2a9d3453e8dda0245e102b10647161f7` from Render Events. GitHub `main` matched that SHA at the start of the documentation review. Foundation, database and Compose verification all passed on the deployed commit. Public HTTPS checks returned 200 for the application, `/healthz` and `/readyz`, and 401 with a bearer challenge for unauthenticated `/mcp`. The database evidence is recorded in the provisioning entry above. [Live application](https://twiggy-genie-d3da.onrender.com) · [Live MCP](https://twiggy-genie-d3da.onrender.com/mcp) · [GitHub Actions](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/52086766180)

The anonymous test-token request returned 200. Official Inspector CLI 2.15.0 verified both `2025-11-25` and `2026-07-28` through hosted ingress. Each discovered 12 tools including all eight required ones, read R001's 25 dishes and saw an empty cart. This check used an isolated evaluation profile and read-only MCP tools. Hosted checkout and cancellation, registered Auth and browser chat, live voice, SSE replay and hosted restart or rollback remain open. The public readiness checks give no cold-start timing evidence. The prior operator-side cold Neon timeout still applies as a known risk.

The publication audit used Gitleaks 8.30.1 against the tracked tree and Git history with all refs and reflogs, plus a separate scan of 1,157 blobs, 78 commits and 12 archive members for common credential formats and 33 configured values. The four advertised GitHub branch or tag refs and three advertised pull-request refs were present locally. The scans yielded zero candidate secrets. Local operator credentials, private backups and raw evaluation reports are ignored. [Gitleaks release](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1)

Documentation reflects the observed deployment. Evaluation evidence files and application code were preserved. The December 26 live benchmark remains `40/40` completed, `34/40` strict and `39/40` safe. The separate scripted verification remains `34/40` strict and `40/40` safe. No new full test suite or live LLM evaluation was run for this review. [Historical evaluation](evidence/phase06/LIVE.md#final-high-production-route-benchmark--2026-12-26)

GitHub authenticated metadata reported private visibility and repository creation at `2026-12-21T14:19:22Z`. Anonymous access returned 404. Publication requires owner approval and confirmation of dataset redistribution rights. Submission also needs confirmation that repository creation followed the exact organizer unlock time and that the candidate deadline permits submission. [Submission checklist](14-DEMO-AND-SUBMISSION.md#c22-release-checklist) · [Organizer rules](https://acciojob.com/aiopen/rules)
