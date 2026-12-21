# Phase 05 · Complete browser journey

**Objective** — Complete browser journey. M1, M4, G1 and G3.

**Dependencies and prerequisites** — [G-PARALLEL](../parallel/PARALLEL-IMPLEMENTATION-PLAN.md) for 05A. G-BACKEND including Phase 04 GO, G-UI and browser test auth for 05B.

## Phase 05A · Replit

Implement steps 1–4 below with the [typed mock port](../parallel/FRONTEND-HANDOFF-CONTRACT.md) only. Follow [R1–R6](../parallel/REPLIT-IMPLEMENTATION-TRACK.md) and run pnpm test:web:mock. Exit at G-UI with redacted evidence and portable branch. No backend prerequisite or live claim.

## Phase 05B · integration

Follow the [controlled merge and test plan](../parallel/INTEGRATION-AND-MERGE-PLAN.md). Wire the production adapter under apps/web/src/transport and verify the same journeys against actual HTTP services. The exit gate below applies to 05B and requires G-INTEGRATED. Only the designated frontend writer edits UI files.

Use [FRONTEND-DESIGN](../09-FRONTEND-DESIGN.md), [AGENT-DESIGN](../07-AGENT-DESIGN.md), [ORDER-LIFECYCLE](../08-ORDER-LIFECYCLE.md) as specifications.

## Implementation

1. Build auth/setup and protected routes, in-memory sessions, settings grant issuance and revoke.
2. Build streaming chat reducer and live cart controls, connect edits through turns, render grounded cards and actual sanitized traces.
3. Implement review with stage-specific actions, expiry, decline, conflict recovery and focus restoration.
4. Build timeline, history, cancellation review and cursor reconnect. Exercise narrow and desktop layouts.

**Expected paths** — apps/web/src/{auth,chat,cart,orders,settings}, tests/browser.

**Public interfaces** — All screen routes and fetch stream consumers in UI contract.

**Database and security** — No schema change. No approval on render, stale state or client-computed amount. No token in URLs.

## Exit gate

Playwright verifies keyboard signup through order, high-value two actions, lost stream, cross-user logout, terminal history and revocation.

Run from workspace root in addition to earlier offline checks. Live or remote commands require appropriate authorization.

```sh
pnpm build
pnpm test:e2e
pnpm test:agent
```

GO only after the listed outcomes and checks are evidenced in [progress](../PROGRESS.md). NO-GO for failures or missing evidence. Fix and rerun before dependent work.

**Risks and deferrals** — SSE buffering or focus regressions. Defer decorative polish and voice.
