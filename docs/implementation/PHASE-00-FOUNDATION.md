# Phase 00 · Reproducible catalogue and toolchain

**Objective** — Reproducible catalogue and toolchain. Engineering and M2.

**Dependencies and prerequisites** — Explicit approval, Node and Docker available, v1 archive.

Use [REQUIREMENTS](../00-REQUIREMENTS.md), [DATASET-ANALYSIS](../01-DATASET-ANALYSIS.md), [DEPLOYMENT](../12-DEPLOYMENT.md) as specifications.

## Implementation

1. Create pnpm workspace, exact pins, ESM strict configs, lint, typecheck, environment validation and ignored local secrets. Resolve peer warnings and record lock.
2. Add compose DB, migration ledger with advisory lock, catalogue schema and read-only projection. Bind disposable test DB guard.
3. Implement digest and schema audits, CSV parity, intent audit and transactional seed. Produce machine-readable counts and fail on drift.
4. Create Express health endpoints and offline CI building empty web/server shells. Check SDK imports and typecheck transport constructor against pins.

**Expected paths** — pnpm-workspace.yaml, apps/server/src/config, apps/web, packages/contracts, packages/catalogue, db/migrations/001, .github/workflows/ci.yml.

**Public interfaces** — auditDataset(path), seed(client), GET /healthz and /readyz, db:up and db:migrate.

**Database and security** — Catalogue and ledger only. No runtime seed privilege or secret-bearing fixtures.

## Exit gate

Validate spice 0, repeated names, missing fields and corrupt ZIP. Two seeds preserve all IDs and exact 120/3000/40 counts.

Run from workspace root in addition to earlier offline checks. Live or remote commands require appropriate authorization.

```sh
pnpm install --frozen-lockfile
pnpm db:up
pnpm db:migrate
pnpm db:seed
pnpm db:seed
pnpm test
pnpm build
```

GO only after the listed outcomes and checks are evidenced in [progress](../PROGRESS.md). NO-GO for failures or missing evidence. Fix and rerun before dependent work.

**Risks and deferrals** — Engine drift or managed DB mismatch. Defer auth and search.
