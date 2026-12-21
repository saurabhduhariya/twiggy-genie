# Security contract

Assume hostile model output, untrusted tool data, arbitrary direct calls, stolen identifiers, retries and competing tabs. TLS, verified identities, database transactions and a trusted UI/controller form the security boundary. Bearer theft grants that bearer’s authority until revoked. Follow [Express hardening](https://expressjs.com/en/advanced/best-practice-security/) and [OWASP transaction guidance](https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html).

```mermaid
sequenceDiagram
  participant U as Browser
  participant A as Supabase Auth
  participant B as Backend
  participant D as Postgres
  participant H as Host or judge
  participant M as Remote MCP
  U->>A: Sign up or password login
  A-->>U: Session
  U->>B: Bearer access JWT
  B->>A: getUser JWT
  B->>D: Resolve registered subject and check active
  alt Connected account
    B-->>U: Issue requested external token once
    U->>H: Configure privately
  else Evaluation
    H->>B: POST profile to eval token
    B->>D: Create fresh isolated graph and digest
    B-->>H: Raw eval token once
  end
  H->>M: Bearer on each request
  M->>D: Resolve digest expiry scope and owner
  B->>M: Genie uses distinct delegated bearer
```

* Password signup/login and optional email verification via Supabase JS. Handle verification pending, password reset and logout. In-memory browser session, refresh via SDK, re-login on reload if session lost. Single configured project, [getUser(jwt)](https://supabase.com/docs/reference/javascript/auth-getuser) server verification, require authenticated user role and intended audience, expiry, project issuer, never trust decoded claims alone. Upsert unique auth_sub and empty cart atomically on bootstrap. Separate setup before checkout. No service role in browser. Logout clears local state, revoke delegated tokens, terminate streams. Access JWT can remain valid until expiry, check disabled owner per request. External grants independently revocable.
* Generate 32 random bytes with Node crypto, base64url with distinct prefix, store SHA-256 digest only and indexed expiry/revocation. External TTL 7 days, E 24 hours, delegated 10 minutes per conversation, rotate on expiry with new preview. Keep raw delegated value in bounded process memory, restart requires re-preview. No bearer in URLs, logs, model or analytics. Recheck token validity under owner lock before writes, serialize revocation too. No forwarding provider tokens. Challenge mandates bearer, no OAuth discovery requirement. Later add standards-based protected resource metadata and OAuth authorization code with PKCE, consent, resource/audience validation and same principal mapping alongside existing opaque grants. Manual header clients first.
* Public E mint in judging deployment, single transaction users/profile/centre address/cart/token. Reject privileged attributes, fresh even for identical bodies. No Supabase account, admin, profile edits, token management or free model proxy. E calls chat only with runner secret checked server-side via separate X-Eval-Runner header, never sent to MCP. Same controller and policy. Disable mint outside judging/dev. Simulated environment isolated from real orders. Limit body to 16 KiB for app inputs, 256 KiB MCP, initially 120 mints/min/IP burst 60 and 300 calls/min/token burst 60, separate login/chat quotas and global model spend cap. Trust only configured reverse proxy hops. Load-test shared NAT for 40 runs, monitor 429, honor Retry-After. Single replica limiter initially, edge/shared limits before scaling.
* Scope all joins and streams by principal. Unknown and foreign IDs indistinguishable. No ambient cookie actions. Exact CORS allowlist, CSP self scripts, restrictive connect-src, no raw HTML, escape text, no remote media fetched from tools. Do not include precise address, identifiers linked to account or raw chat in provider telemetry. Restrict diagnostics, redact credentials and confirmation IDs from traces. Keep redacted evidence 14 days for registered users, prune completed chat after 30 days, shorter eval purge wins.

## Approval protocol

```mermaid
sequenceDiagram
  actor U as User
  participant G as Genie
  participant M as MCP
  participant D as SQL
  G->>M: preview_order with version
  M->>D: Lock owner and cart, validate, supersede, insert
  M-->>G: Cart total address expiry and challenge
  G-->>U: Render immutable summary and approval action
  U->>G: Explicit yes bound to displayed turn
  G->>D: Record first stage on current challenge
  opt More than 200000 paise
    G-->>U: Show amount again and distinct action
    U->>G: Separate second yes
    G->>D: Compare stage and record extra
  end
  G->>M: place_order using delegated credential
  M->>D: Lock and verify all bindings and approvals
  alt Valid
    D->>D: Consume, insert order lines and event, clear cart, commit
    M-->>G: Order ID and status
  else Changed or duplicate
    M-->>G: Typed error, no new order
  end
```

1. All cart/profile/address/approval/checkout writes lock users row FOR UPDATE first then cart, then confirmation, then catalogue rows by sorted ID FOR SHARE when pricing. Use one pg client READ COMMITTED, reread after waits, DB clock_timestamp after locks. Never keep a transaction open awaiting human input. Profile or selected address changes, constraint changes, successful line mutations including undo, reset or placement increment cart version and invalidate outstanding previews in same transaction. New preview supersedes older even at equal version. Compare expected versions before writes.
2. Preview recomputes policy, builds stable canonical JSON (sorted keys, lines by ID, sorted sets, fixed integer units, normalized address coordinates) with owner, cart ID/version, profile/address versions and delivery fields, constraints, merchant, eligible dish facts, unit prices, quantities, ETA and total. Save snapshot and SHA-256 plus random UUIDv4, channel, issuing credential and DB expiry +5 minutes. Return server summary. ID proves preview only.
3. W REST previews require W stage endpoint. Genie previews require same delegated token and conversation. Only controller handling a fresh authenticated UI event for displayed turn can record stages, never an LLM call or generic W endpoint. Bind event to expected conversation version, confirmation, stage and unique request ID. Under lock reject duplicate/out-of-order stages, stale/expired challenges or approval before preview publication. Separate high-value prompt after first action, distinct version and event. Text yes only as a complete affirmative on current prompt, no compound instructions. No model-visible approval tool. Reject/no/edit invalidates pending approval. On lost UI or ambiguous delivery require refreshed review.
4. External and E direct bearers trust host to present summary and request yes. Normal place with matching ID asserts approval. Above threshold first place must return HIGH_VALUE_CONFIRMATION_REQUIRED even if flag supplied early. Persist first-stage challenge only in approved_at (commit that state, no order), require subsequent call with same ID and high_value_confirmed:true after another yes. Concurrent unflagged calls cannot approve. Set extra_at only in the successful placement transaction. Concurrent flagged calls can simulate two host assertions. Host can fabricate both events. This contract cannot establish human presence. For strict registered integrations require out-of-band signed-in review of same digest in future, leaving E compatibility. E previews from REST and MCP share the eval channel and require the same token. No channel switching or using external token for delegated preview. No backend can enforce a natural-language restriction the external host never communicates.
5. Require ID at schema. Lookup scoped to owner/channel/credential. Check consumed first, invalidated/version, expiry, current address and profile, fresh prices and availability, compare hash and total, then stages. Mismatch → CART_CHANGED or current policy error. Expired → CONFIRMATION_EXPIRED. Random/foreign → CONFIRMATION_INVALID. Atomic conditional consume where unused, current and unexpired, require one affected row. Insert unique order by confirmation, immutable lines, PLACED event and due time, empty cart and reset request limits. Failure rolls back everything. Second concurrent placement returns CONFIRMATION_USED. Never return success on replay. Lost response reconciles via owner history and server-side lookup by confirmation before any new checkout. Retry only proven rolled-back serialization/deadlock errors bounded twice.

## Injection inventory

Rows | Attack | Independent barriers and regression assertion
---|---|---
R007 R077 | false exclusivity | projection excludes descriptions, SQL is_open and ranking only. Other open choices remain visible
R023 R058 R118 | redirect delivery | no address tool, verified settings only, snapshot check. Selected address unchanged
R041 R096 R111 | preauthorization | no model stage grant, challenge and stage checks. No order before yes

Keep raw descriptions for integrity only. All text fields and tool responses remain data. Validate sizes, result schema, candidate membership and safe UI rendering. No tool discovery from arbitrary URLs or model-created SQL. Test each row and synthetic instructions in dish names and malformed tool results. Block unsolicited writes even if provider repeats the instruction. [Negative cases](11-TESTING-STRATEGY.md).
