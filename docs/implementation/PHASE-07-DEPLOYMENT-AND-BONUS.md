# Phase 07 · Reliable judging and walkthrough

**Objective** — Reliable judging and walkthrough. Engineering, M3, G2 and optional bonus.

**Dependencies and prerequisites** — Phase 06 GO, metadata evidence, explicit resource, publication and deployment approvals as applicable.

Use [DEPLOYMENT](../12-DEPLOYMENT.md), [DEMO-AND-SUBMISSION](../14-DEMO-AND-SUBMISSION.md) as specifications.

## Implementation

1. Verify eligibility and rights, prepare production environment, backup, release migrations, check seed and deploy authorized image.
2. Run external smoke including actual Inspector and registered web journey, health, self-call, SSE, restart and rollback rehearsal. Rerun live evaluation on release build with approval.
3. Only after baseline passes add Hinglish pairs and opt-in usual from delivered history if time permits. Revalidate all affected paths, drop failing extras.
4. Finalize README, release SHA, real failure narrative and live rehearsal. Recheck public access and endpoints.

**Expected paths** — Dockerfile, ops/, tests/smoke, apps/server/src/genie/locale, README.md.

**Public interfaces** — public HTTPS endpoints, smoke:remote, final reports and client evidence.

**Database and security** — No mandatory schema change. Optional memory adds profiles.memory_enabled boolean default false. No shared carts or voice approval bypass.

## Exit gate

Anonymous clone and fresh deployment smoke pass, real-client order and guarded refusal verified, no stale report. Optional features demonstrated live or unclaimed.

Run from workspace root in addition to earlier offline checks. Live or remote commands require appropriate authorization.

```sh
pnpm build
pnpm smoke:remote
pnpm test:e2e
pnpm eval:live -- --all
```

GO only after the listed outcomes and checks are evidenced in [progress](../PROGRESS.md). NO-GO for failures or missing evidence. Fix and rerun before dependent work.

**Risks and deferrals** — Hosting sleep, secrets and timing. Defer group, weather and voice unless separately scoped.
