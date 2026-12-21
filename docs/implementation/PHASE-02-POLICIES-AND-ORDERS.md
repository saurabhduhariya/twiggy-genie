# Phase 02 · Atomic order and simulator core

**Objective** — Atomic order and simulator core. M2, M5, M3 prerequisite.

**Dependencies and prerequisites** — Phase 01 GO, controllable clock and disposable PostgreSQL.

Use [DATABASE-SCHEMA](../03-DATABASE-SCHEMA.md), [COMMERCE-API](../04-COMMERCE-API.md), [SECURITY-AND-THREAT-MODEL](../06-SECURITY-AND-THREAT-MODEL.md), [ORDER-LIFECYCLE](../08-ORDER-LIFECYCLE.md) as specifications.

## Implementation

1. Add cart lines, confirmation, order, frozen lines and events. Define canonical snapshot and ownership checks.
2. Implement cart command service and REST adapters, version and key checks, invalidation on every change including profile. Reprice from SQL.
3. Implement preview, W approval, host extra step and transactional consumption. Roll back on injected failure after order insert.
4. Implement history, status, locked cancellation, due sweep and authenticated cursor stream. Verify demo acceleration separately.

**Expected paths** — apps/server/src/commerce/cart, orders/checkout, orders/events, worker/simulator, db/migrations/003.

**Public interfaces** — applyCartCommand, preview, approve, place, cancel, advanceDue and remaining commerce REST routes.

**Database and security** — Unique confirmation per order. Disallow all unapproved delegated writes until controller stage receipts exist. No successful replay.

## Exit gate

Run policy, checkout, concurrency and restart matrices. Confirm ₹2000 boundary, ≥20 contenders produce one order, no events missing on reconnect.

Run from workspace root in addition to earlier offline checks. Live or remote commands require appropriate authorization.

```sh
pnpm db:migrate
pnpm test:api
pnpm test:policy
pnpm test:checkout
pnpm test:race
pnpm test:db
```

GO only after the listed outcomes and checks are evidenced in [progress](../PROGRESS.md). NO-GO for failures or missing evidence. Fix and rerun before dependent work.

**Risks and deferrals** — Lock inversion or elapsed cancellation window. Defer protocol exposure.
