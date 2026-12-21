# Phase 03 · Expose the actual judge interface

**Objective** — Expose the actual judge interface. M3 and hidden M5.

**Dependencies and prerequisites** — Phase 02 GO, pinned SDK and local Inspector.

Use [MCP-CONTRACT](../05-MCP-CONTRACT.md), [SECURITY-AND-THREAT-MODEL](../06-SECURITY-AND-THREAT-MODEL.md) as specifications.

## Implementation

1. Mount guarded transport at /mcp, route both protocol families. Keep actor request-local.
2. Register eight required tools and four edits with schema conversion, annotations and sanitized success/error mapping.
3. Write SDK socket harness minting distinct users, snapshot discovery, call each tool and replay negative checkout tests over wire.
4. Use Inspector locally with manual bearer, save sanitized evidence and repeatable remote smoke command.

**Expected paths** — apps/server/src/mcp/{transport,tools,projection}, packages/contracts/mcp, tests/mcp.

**Public interfaces** — POST /mcp, registerTools, typed SDK client fixture and smoke:remote.

**Database and security** — No schema change expected. No protocol state as identity, no permissive fallback or SQL tools.

## Exit gate

Both eras round-trip typed successes and errors over HTTP, missing bearer rejected, full order and cancellation with isolated actors, Inspector connects.

Run from workspace root in addition to earlier offline checks. Live or remote commands require appropriate authorization.

```sh
pnpm test:mcp
pnpm test:policy
pnpm test:checkout
```

GO only after the listed outcomes and checks are evidenced in [progress](../PROGRESS.md). NO-GO for failures or missing evidence. Fix and rerun before dependent work.

**Risks and deferrals** — Proxy header stripping remains for phase 07. Defer agent UI.
