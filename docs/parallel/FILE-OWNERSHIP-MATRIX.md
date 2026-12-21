# Exclusive writers after F

Before F Codex creates the shared shell, including the initial web and browser smoke files. At F ownership of those UI paths transfers to the frontend branch. File ownership controls writes, both tracks can read the complete project. Do not run repository-wide auto-fixes across owned paths.

|Path|Writer|Rules|
|---|---|---|
|apps/server/**|Codex|REST, Auth, MCP, Genie, worker and redaction|
|packages/contracts/**|Codex|Zod, inferred types, browser port, transport-neutral scripts, revision and tests. Replit consumes exports only|
|packages/catalogue/**, packages/evals/**, db/**, ops/**|Codex|Seed, oracle, migrations and operations|
|tests/api/**, tests/auth/**, tests/db/**, tests/security/**, tests/policy/**, tests/mcp/**, tests/agent/**, tests/adversarial/**, tests/smoke/** and all non-browser root tests|Codex|Assertions stay independent of frontend mock scripts|
|apps/web/src/**, apps/web/public/**, apps/web/index.html, apps/web UI unit tests, apps/web/HANDOFF.md|Replit|Components, CSS tokens, dev-only playback, real port implementation in 05B, frontend notes. No shared schemas or auth policy|
|tests/browser/**|Replit|Playwright specs, journeys, non-secret test helpers and frontend-specific fixture scripts validated by shared schemas|
|All package.json including apps/web, pnpm-workspace.yaml, pnpm-lock.yaml, .npmrc, tsconfig files, root scripts, Vite/Playwright/Vitest/lint configs, .env.example, .gitignore, .github/**, Dockerfile and compose files|Codex|Explicit exception even in web or browser directories. Codex reviews and applies dependency/config changes centrally|
|AGENTS.md, README.md, ARCHITECTURE.md, docs/**, release evidence|Codex|Shared decisions and gate ledger. Replit records its evidence in apps/web/HANDOFF.md|
|dataset/**, original brief, preliminary research, OrderConfirmation.java|Neither|Reference only. Do not edit, publish independently or include Java in builds|
|Unlisted paths, generated platform config|No independent edits|Request classification. Exclude .replit, replit.nix, package-lock.json, node_modules, credentials, generated reports and platform caches from commits|

**Forbidden on the UI branch** — server endpoints, SQL, DB provisioning, MCP schemas or calls, token issuer changes, authoritative prices, dietary policy, provider integration, approval logic, scheduler, alternate package managers or platform dependencies. Browser-side display guards complement server validation.

## Change requests

Replit puts a small request in apps/web/HANDOFF.md and surfaces it to the user for relay. Include ID, blocking R task, F and current contract revision, observed input/output or missing capability, proposed minimal change, rejection test, fallback and urgency. For a dependency include exact candidate, purpose, bundle/security impact and why existing primitives fail. No direct cross-environment message delivery is assumed.

Codex triages, records accept/defer and owner in progress. Prefer existing contracts. For accepted changes prepare an isolated shared-only commit from F plus prior shared updates, with schemas, fixtures, doc delta, manifests and single generated lockfile as applicable. Verify frozen install and both consumers. Deliver the identical patch to both branches with authorization using the [sync procedure](INTEGRATION-AND-MERGE-PLAN.md). Strict schemas can reject added fields, so even additive wire changes require coordination. No local type casts, parallel DTOs or relaxed validators as workarounds. Continue unaffected tasks while waiting.

When Replit access ends, transfer the last verified frontend SHA, work log and uncommitted diff if applicable. Stop Replit writes before a designated local maintainer takes that same branch. Codex may assume UI ownership only after that explicit handoff. One writer per path throughout.
