# Phase 06 · Reproducible evidence and regression closure

**Objective** — Reproducible evidence and regression closure. M6, M5, engineering.

**Dependencies and prerequisites** — Phase 05B GO for acceptance. [C19–C20](../parallel/CODEX-IMPLEMENTATION-TRACK.md) may prepare the runner and run offline suites after Phase 04 without blocking on 05A. Live stage requires approved provider access and isolated target, local HTTP acceptable before hosted rerun.

Use [EVALUATION-STRATEGY](../10-EVALUATION-STRATEGY.md), [TESTING-STRATEGY](../11-TESTING-STRATEGY.md) as specifications.

## Implementation

1. Load all original cases, run independent preflight feasibility and initialize fresh E actors. Capture per-turn HTTP evidence.
2. Implement assertions and dual verdicts, aggregate costs, latency and failure classes. Test validators with deliberately wrong records.
3. Run offline matrix, injections and races. Compare authorized live providers on equal inputs within quota, freeze winner and run complete suite.
4. Investigate a real failure, record failing regression and before/after reports, update README with honest results and deployment context.

**Expected paths** — packages/evals/{runner,oracle,report}, tests/adversarial, reports, README.md.

**Public interfaces** — eval:offline, eval:live -- --local --all --production-route, test:adversarial, structured run artifact. Follow the [live evaluation runbook](../evidence/phase06/READINESS.md) for setup and staged authorization.

**Database and security** — No domain schema change. No privileged bypass, modified expectations or secrets in reports.

## Exit gate

40 cases enumerated, live attempts all, ≥25 complete, reproducible aggregates, blocked assertions visible and zero unresolved unsafe writes. No live authority means offline evidence only and gate remains open.

Run from workspace root in addition to earlier offline checks. Live or remote commands require appropriate authorization.

```sh
pnpm eval:offline
pnpm test:adversarial
pnpm test:race
TWIGGY_ALLOW_LIVE_EVAL=1 pnpm eval:live -- --local --all --production-route
```

GO only after the listed outcomes and checks are evidenced in [progress](../PROGRESS.md). NO-GO for failures or missing evidence. Fix and rerun before dependent work.

**Risks and deferrals** — Quotas or infeasible cases. Defer hosted verification until approved release.
