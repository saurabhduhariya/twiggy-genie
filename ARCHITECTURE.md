# Architecture map

One TypeScript service hosts Express REST, remote MCP, the Genie controller and a persistent simulator. It serves a compiled React SPA. Postgres serializes changes per owner. A proposal from a model can narrow choices. Only validated commands can change state. External assistants and Genie cross the same HTTPS MCP boundary.

|Question|Authoritative design|
|---|---|
|Which rules matter?|[Scope](docs/00-REQUIREMENTS.md), [matrix](docs/REQUIREMENTS-TRACEABILITY.md), [trade-offs](docs/DECISIONS.md)|
|Where does truth live?|[Audit](docs/01-DATASET-ANALYSIS.md), [flows](docs/02-SYSTEM-DESIGN.md), [tables](docs/03-DATABASE-SCHEMA.md)|
|What may callers do?|[HTTP and policies](docs/04-COMMERCE-API.md), [MCP](docs/05-MCP-CONTRACT.md), [security](docs/06-SECURITY-AND-THREAT-MODEL.md)|
|How do users interact?|[Controller](docs/07-AGENT-DESIGN.md), [events](docs/08-ORDER-LIFECYCLE.md), [UI](docs/09-FRONTEND-DESIGN.md)|
|What counts as proof?|[Runner](docs/10-EVALUATION-STRATEGY.md), [tests](docs/11-TESTING-STRATEGY.md), [operations](docs/12-DEPLOYMENT.md), [walkthrough](docs/14-DEMO-AND-SUBMISSION.md)|

Implementation order and cost are in the [plan](docs/13-IMPLEMENTATION-PLAN.md). All diagrams describe targets.

## Release topology

```mermaid
flowchart LR
  Browser[Browser] -->|HTTPS REST and SSE| App[Render Free web service]
  Client[MCP client] -->|HTTPS Streamable HTTP and bearer| App
  App -->|Verified TLS and restricted runtime role| DB[(Neon Free PostgreSQL 17)]
  Browser -->|Auth SDK| Auth[Supabase Free Auth]
  App -->|Verified user lookup| Auth
  App -->|Bounded structured proposals| Models[Gemini and Groq]
  App -->|Delegated SDK call over loopback| App
  CI[GitHub and Actions] -->|Approved commit and build| App
```

The release image contains the SPA, Express routes and the order simulator. The managed database stores owner state, receipts, ordered lifecycle events and provider reservations. The release operator runs migrations with a separate role outside the app process. A restart uses durable status and approval evidence, and a disconnected browser reconciles the receipt before issuing new mutations. Managed-platform compatibility and the free compute budget still need verification. [Deployment and rollback](docs/12-DEPLOYMENT.md#c22-release-runbook)
