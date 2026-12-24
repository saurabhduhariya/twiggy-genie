# Phase 04 · Natural-language workflow over real MCP

**Objective** — Natural-language workflow over real MCP. M4, M5, G1.

**Dependencies and prerequisites** — Phase 03 GO, actual loopback MCP URL and mock provider.

Use [AGENT-DESIGN](../07-AGENT-DESIGN.md), [MCP-CONTRACT](../05-MCP-CONTRACT.md), [SECURITY-AND-THREAT-MODEL](../06-SECURITY-AND-THREAT-MODEL.md) as specifications.

## Implementation

1. Create conversations, turns, calls and delegated token FK. Implement bounded leases, idempotent turn intake, runner auth and redacted SSE.
2. Implement Provider adapters and strict proposals, deterministic span validation, constraints and clarification policy. Reject unsupported actions.
3. Connect official HTTP client using owner delegation. Enforce tool budgets and verify results before composing responses.
4. Bind approval actions to displayed versions and unique stages. Test decline, edits, cancellation, reconnect and provider failure without granting model authority.

**Expected paths** — apps/server/src/genie/{client,state,provider,approval,stream}, db/migrations/005, tests/agent.

**Public interfaces** — Provider.interpret and compose, runTurn, POST /api/chat/turns and GET /api/chat/:conversationId and owner-only GET /api/chat/requests/:requestId per the [handoff](../parallel/FRONTEND-HANDOFF-CONTRACT.md).

**Database and security** — Restrict delegated receipts to issuing conversation. Never hold a DB client across remote calls. No external auth in model context.

## Exit gate

Scripted provider makes two and swaps via captured MCP ingress. Exactly one question on fresh ambiguous text. Fake consent, repeated yes, wrong ID, timeouts and malformed results produce no unintended order.

Run from workspace root in addition to earlier offline checks. Live or remote commands require appropriate authorization.

```sh
pnpm db:migrate
pnpm test:agent
pnpm test:mcp
pnpm test:checkout
```

GO only after the listed outcomes and checks are evidenced in [progress](../PROGRESS.md). NO-GO for failures or missing evidence. Fix and rerun before dependent work.

**Risks and deferrals** — LLM variance and lease races. Defer live comparison.
