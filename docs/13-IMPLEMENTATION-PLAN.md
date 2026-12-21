# Delivery sequence

One engineer, focused hours including implementation and verification. Estimate 84–125 hours for baseline, excluding approvals, provider waits and optional features. These are the original single-engineer estimates. For two environments follow the [parallel plan](parallel/PARALLEL-IMPLEMENTATION-PLAN.md) and its revised estimates. G-PARALLEL releases Phase 05A before the database portion of 00. Phases 01–04 stay sequential. Phase 05B joins both tracks. Phase 06 preparation may run early, its acceptance still follows 05B. No implementation until explicit approval. Each phase adds the scripts it invokes. First generate and review the lock before testing frozen installation. All earlier offline gates remain in force.

Phase | Priority | Hours
---|---|---:
|[00 Reproducible catalogue and toolchain](implementation/PHASE-00-FOUNDATION.md)|Engineering and M2|6–9|
|[01 Isolated users and discoverable catalogue](implementation/PHASE-01-COMMERCE-AND-AUTH.md)|M1, M2|10–15|
|[02 Atomic order and simulator core](implementation/PHASE-02-POLICIES-AND-ORDERS.md)|M2, M5, M3 prerequisite|16–23|
|[03 Expose the actual judge interface](implementation/PHASE-03-MCP-SERVER.md)|M3 and hidden M5|8–12|
|[04 Natural-language workflow over real MCP](implementation/PHASE-04-GENIE-AGENT.md)|M4, M5, G1|14–21|
|[05 Complete browser journey](implementation/PHASE-05-WEB-INTERFACE.md)|M1, M4, G1 and G3|11–16|
|[06 Reproducible evidence and regression closure](implementation/PHASE-06-EVALS-AND-HARDENING.md)|M6, M5, engineering|12–18|
|[07 Reliable judging and walkthrough](implementation/PHASE-07-DEPLOYMENT-AND-BONUS.md)|Engineering, M3, G2 and optional bonus|7–11|

Workspace boundaries: apps/server (Express adapters, domain, controller and worker), apps/web (SPA), packages/contracts (pure schemas), packages/catalogue (import), packages/evals (independent validators), db/migrations, tests and ops. Do not create package boundaries for individual use cases. Phase 06 may run against local network services with live models, phase 07 repeats release verification externally.

## Optional spend after core passes

G1 and G3 ship with baseline. First bonus Hinglish (4–7h, high demo value, medium language risk) requires paired English/Hinglish safety cases and two-step approval. G2 memory (3–5h, qualitative) use most frequent dish ID among last ten delivered orders, tie latest then ID, opt-in, filter by current policy. Voice (8–14h, device and privacy risk) needs both speech input and output, visible transcript correction and manual checkout. Time-of-day suggestions lower priority, avoid weather dependency. Group ordering changes ownership model and is deferred. No feature earns claimed points without evidence.
