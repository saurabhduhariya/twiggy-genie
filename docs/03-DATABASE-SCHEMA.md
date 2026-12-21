# PostgreSQL design

Private schema outside exposed Data API, revoke public/anon/authenticated access. Migration role owns DDL and seed. Runtime has select on serving catalogue projection, scoped DML elsewhere, insert/select only on immutable lines/events, update only status and due fields on orders. Purge via separate maintenance role. Use parameterized owner predicates even for UUIDs.

```mermaid
erDiagram
  Users ||--|| Profiles : has
  Users ||--o{ Addresses : owns
  Users ||--o{ Tokens : grants
  Users ||--|| Carts : owns
  Restaurants ||--|{ Dishes : lists
  Carts ||--o{ CartItems : contains
  Dishes ||--o{ CartItems : references
  Carts ||--o{ Confirmations : previews
  Addresses ||--o{ Confirmations : targets
  Confirmations ||--o| Orders : authorizes
  Users ||--o{ Orders : owns
  Orders ||--|{ OrderItems : freezes
  Orders ||--|{ Events : emits
  Users ||--o{ Conversations : starts
  Conversations ||--o{ Turns : records
  Turns ||--o{ Calls : audits
  Users ||--o{ Receipts : deduplicates
```

## Migration specification

Lower snake case tables. Unless overridden id UUID PK random, owner = user_id UUID FK users.id, time = timestamptz UTC, v = version bigint ≥0 default 0, i = int, s = text, ? nullable, remaining fields required. Each owned table indexes owner and has UNIQUE(owner,id) where id exists. All cross-owned FKs include owner and reference that pair. Index each FK unless covered by leading index columns. Default deletion RESTRICT. Cascade only cart_items with cart, calls with turn and turns with conversation. Soft disable registered users, archive addresses. Eval purge after expiry +24h in reverse FK order, including snapshots and evidence, isolated by kind. Keep no dependency on live auth rows for history.

Table | Fields, checks and additional keys/indexes
---|---
users | kind s registered/eval, auth_sub uuid? unique required iff registered, created_at time, disabled_at time?, expires_at time? required iff eval, index(kind,expires_at)
profiles | owner PK replaces id, diet s in four values, allergens text[] unique members from known set, budget_paise i? 0…100000000, address_id uuid? FK addresses, v. Missing address blocks ordering until setup
addresses | owner, label s 1…160, city s six values, lat/lng numeric(10,7) within ±90/180, simulated boolean eval only, archived_at time?, v
tokens | owner, digest bytea unique 32 bytes, kind s external/delegated/eval, expires_at time > issued_at time, revoked_at time?, conversation_id uuid? FK conversations required iff delegated, index(expires_at). Scopes derived from kind
restaurants | id text PK regex ^R[0-9]{3}$, name s, city s, cuisine s, description s, lat/lng as above, rating numeric(2,1) 0…5, open_hours s, is_open boolean, price_band i 1…4, index(city,is_open,cuisine)
dishes | id text PK ^D[0-9]{4}$, restaurant_id s FK restaurants, name s, veg_type s veg/egg/nonveg, jain_friendly boolean implies veg, spice_level i 0…5, allergens as profiles, price_paise i 1…100000, prep_minutes i 1…240, rating as above, unique(restaurant_id,id)
carts | owner unique, restaurant_id s? FK restaurants, constraints jsonb strict object, v, unique(id,restaurant_id). Empty can retain request limits
cart_items | cart_id uuid, restaurant_id s, dish_id s, qty i 1…50, PK(cart_id,dish_id) replaces id, composite FKs to carts and dishes by restaurant. Owner through cart
confirmations | owner, cart_id uuid FK carts, cart_version bigint, profile_version bigint, address_id uuid FK addresses, address_version bigint, snapshot jsonb, hash bytea 32, total_paise i positive, channel s web/delegated/external/eval, credential_id uuid?, created_at time, expires_at time > created_at, invalidated_at/approved_at/extra_at/consumed_at time?, extra_at requires approved_at and high total, index(cart_id,cart_version). credential_id records issuing token ID for bearer, no secret
orders | owner, confirmation_id uuid unique FK confirmations, placed_at time, total_paise i positive, delivery jsonb, restaurant jsonb, eta_minutes i positive, status s lifecycle enum, next_due time?, duration_seconds i positive, index(owner,placed_at desc,id), partial index(next_due) where nonnull
order_items | order_id uuid FK orders, dish_id s, name s, qty as cart, unit_paise i positive, facts jsonb diet/allergens/spice/prep, PK(order_id,dish_id) replaces id. Historical IDs intentionally independent of live catalogue
events | order_id uuid FK orders, seq i ≥1, status as orders, occurred_at time, recorded_at time, PK(order_id,seq) replaces id, unique(order_id,status). Order children inherit owner
conversations | owner, state s controller enum, context jsonb bounded references and proposed filters, confirmation_id uuid? FK confirmations, v, updated_at time, index(owner,updated_at)
turns | owner, conversation_id uuid FK conversations, request_id uuid, input s ≤2000, result jsonb?, status s pending/done/failed/unknown, created_at time, lease_until time, unique(conversation_id,request_id), unique partial(conversation_id) where pending
calls | turn_id uuid FK turns, seq i positive, tool s allowlist, evidence jsonb redacted, elapsed_ms i ≥0, code s, unique(turn_id,seq), owner through turn
receipts | owner, operation s, key uuid, request_hash bytea, result jsonb redacted resource/version, expires_at time, PK(owner,operation,key) replaces id, index(expires_at)

Use SQL checks for enums, bounds, array subset/no NULL members and JSON object shape. Validate uniqueness of array elements and nested JSON with shared strict schemas on write/read. Check sum of line quantities ≤50, nonempty cart restaurant consistency, approval sequence, snapshot sums and timeline inside locked service operations. Create addresses before profiles, confirmations before conversations and conversations before tokens. [Transaction protocol](06-SECURITY-AND-THREAT-MODEL.md).
