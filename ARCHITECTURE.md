# Twiggy Genie architecture

One TypeScript service on Render Free serves the compiled React SPA, Express REST and SSE, authenticated Streamable HTTP MCP, the Genie controller and the order simulator. Neon Free PostgreSQL 17.12 stores the catalogue and owner-scoped state. External assistants use public HTTPS. Genie enters the same SDK handler over loopback with a restricted credential tied to the current turn.

[Live application](https://twiggy-genie-d3da.onrender.com) · [MCP endpoint](https://twiggy-genie-d3da.onrender.com/mcp) · [Deployment record](docs/12-DEPLOYMENT.md#current-deployment)

|Question|Authoritative design|
|---|---|
|Which rules matter?|[Scope](docs/00-REQUIREMENTS.md), [matrix](docs/REQUIREMENTS-TRACEABILITY.md), [trade-offs](docs/DECISIONS.md)|
|Where does truth live?|[Audit](docs/01-DATASET-ANALYSIS.md), [flows](docs/02-SYSTEM-DESIGN.md), [tables](docs/03-DATABASE-SCHEMA.md)|
|What may callers do?|[HTTP and policies](docs/04-COMMERCE-API.md), [MCP](docs/05-MCP-CONTRACT.md), [security](docs/06-SECURITY-AND-THREAT-MODEL.md)|
|How do users interact?|[Controller](docs/07-AGENT-DESIGN.md), [events](docs/08-ORDER-LIFECYCLE.md), [UI](docs/09-FRONTEND-DESIGN.md)|
|What counts as proof?|[Runner](docs/10-EVALUATION-STRATEGY.md), [tests](docs/11-TESTING-STRATEGY.md), [operations](docs/12-DEPLOYMENT.md), [walkthrough](docs/14-DEMO-AND-SUBMISSION.md)|

The [verification summary](docs/PROGRESS.md) records deployed checks, evaluation results and known limitations.

## Release topology

```mermaid
flowchart LR
  Browser[Browser] -->|HTTPS REST and SSE| App[Render Free web service]
  Client[MCP client] -->|HTTPS Streamable HTTP and bearer| App
  App -->|Verified TLS and restricted runtime role| DB[(Neon Free PostgreSQL 17.12)]
  Browser -->|Auth SDK| Auth[Supabase Free Auth]
  App -->|Verified user lookup| Auth
  App -->|Bounded structured proposals| Models[Gemini Flash-Lite and Groq GPT-OSS]
  App -->|Authenticated voice transcription| STT[Groq Whisper]
  App -->|Delegated SDK call over loopback| App
  CI[GitHub and Actions] -->|Approved commit and build| App
```

The deployed commit is `fd4883de2a9d3453e8dda0245e102b10647161f7`. The operator applies migrations and seeds the catalogue with a separate role. The app connects with restricted runtime grants. `/healthz` checks the process. `/readyz` checks database access, the full migration history and the catalogue digest. [Deployment and rollback](docs/12-DEPLOYMENT.md#c22-release-runbook)

## How a request becomes an order

1. **Identity and scope.** Supabase provides registered browser sessions. Evaluators obtain a 24-hour bearer on a separate profile. Registered users can create and revoke MCP grants. Server-side authentication derives the owner and credential scope once per request.
2. **Chat and discovery.** The release route is configured for bounded structured proposals from Gemini 3.5 Flash-Lite with HIGH thinking and Groq GPT-OSS 120B as fallback on eligible failures. The controller validates intent and grounded references, asks when a target is ambiguous, and uses delegated MCP for catalogue, cart and order actions. Streaming is delivered over SSE.
3. **Commerce and approval.** The server prices the cart and enforces diet, recorded allergens, availability, budget and quantity. Checkout uses a single-use preview tied to owner, credential and cart version. A fresh user response is required to approve. High-value checkout needs a second approval. Postgres commits order, confirmation consumption and initial event atomically.
4. **Orders and recovery.** Durable events drive simulated order tracking. The browser can resume with the last event cursor. An uncertain mutation is reconciled against receipt or order state, and scheduled lifecycle work resumes from persisted state after restart.
5. **Voice.** The browser records a short clip for the signed-in transcription route. Express validates and rate-limits the request, then sends WAV audio to Groq Whisper. The transcript goes into an editable draft and follows the normal send and approval flow. Read-aloud uses browser speech synthesis. [Voice contract](docs/04-COMMERCE-API.md#voice-transcription)

The intended ordering surface is the supplied catalogue and simulation. Delivery ETAs are computed estimates and allergen checks use the recorded fields. [Dataset limitations](docs/01-DATASET-ANALYSIS.md) · [Evaluation evidence](docs/evidence/phase06/LIVE.md)
