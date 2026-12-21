# Request paths and trust

```mermaid
flowchart LR
  Browser -->|login| Auth[Supabase Auth]
  Browser -->|JWT over TLS| API[Express REST]
  Browser -->|turn or approval| Genie
  Genie -->|minimal proposal input| LLM
  Genie -->|HTTPS bearer| MCP
  Host[Inspector or assistant] -->|HTTPS bearer| MCP
  Judge -->|fresh profile| API
  API --> Domain
  MCP --> Domain
  Domain --> Policy
  Domain --> PG[(Postgres)]
  Genie -->|conversation only| PG
  Worker -->|due transitions| PG
  PG --> Events -->|SSE| Browser
```

One Node process with separate adapters. Ingress validates host, origin when present, size, media type, rate and credential. Build immutable Principal with userId, channel, credentialId, scopes and expiry. Parse strict DTO, authorize action, invoke domain service, project through output schema. Browser reads profile/cart/history/status via REST. Chat and chat cart controls use Genie → official Client → fixed public /mcp URL → same service, including edits, checkout and conversational tracking. Never forward browser JWT to MCP. Outbound URL configured at boot, HTTPS except loopback tests, no redirects or model-controlled headers.

The controller persists user turns and approval receipts through a narrow repository. It releases connections before model or HTTP calls. MCP reloads authoritative policy and approval records. No long-running locks across self-requests. Reserve HTTP capacity for nested MCP calls, avoid a global semaphore shared with chat. REST and MCP writes serialize through the same owner lock. Return cart versions, discard older UI responses and refetch on focus or reconnect. Only order events are replayable SSE. Chat reconnect reads persisted turn status and refreshes cart.

Supabase owns credentials. SQL owns catalogue, profile, cart, constraints, approvals, receipts, order snapshots, progress and evidence. Model output and browser caches confer no rights. See [schema](03-DATABASE-SCHEMA.md), [authentication](06-SECURITY-AND-THREAT-MODEL.md) and [deployment](12-DEPLOYMENT.md).
