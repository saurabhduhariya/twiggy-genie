# Remote tool surface

Mount official SDK v2 Node Streamable HTTP on exactly /mcp. Authenticate every request before dispatch, including discovery. Use stateless per-request server/transport, no cookies or application session IDs, close on response end. POST accepts MCP JSON-RPC, support application/json and text/event-stream negotiation per SDK. Return 405 for unsupported standalone GET/DELETE in stateless mode. Preserve protocol, routing, Accept and auth headers at proxy. Validate Origin when supplied, allow known UI/Inspector origins only, allow originless bearer clients. Validate Host. Delegate handshake, method/header agreement and wire errors to SDK. Test both legacy initialize/initialized and modern server/discover using [version guidance](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/protocol-versions.md).

## Schemas and examples

Register strict Zod inputSchema and outputSchema on each tool. Map [REST types, validators and errors](04-COMMERCE-API.md) recursively to snake_case with the same units, stripping address coordinates and private fields. IDs remain strings. F = optional Filter fields flattened (e.g. max_price, max_eta_minutes, dish_name). M = optional expected_version, idempotency_key UUID and nested limits. Use exact lower-case snake_case, document defaults in discovery. No arbitrary writes, owner, prompt, URL, status, amount override or auto-approval input.

Tool | Example arguments and schema | Success data type and illustrative excerpt | Mode, effect and specific tests
---|---|---|---
search_restaurants | F e.g. {city:"Bengaluru",veg:true,max_price:350} | Search {restaurants:[…]} | R discover, test same-row filtering, ties and empty result
get_menu | restaurant_id required + F e.g. {restaurant_id:"R001"} | Menu {restaurant:{id:"R001",…},dishes:[{id:"D0001",…},…]} | R inspect all 25, closed marked, wrong city blocked
add_to_cart | dish_id required, quantity default 1 + M e.g. {dish_id:"D0001",quantity:1} | Cart {total_paise:34300,…} | A increment, test key dedup, allergen, quantity, full budget
view_cart | {} | Cart {items:[],total_paise:0,…} | R own lines only, two tokens isolated
preview_order | optional expected_version e.g. {} | Preview {confirmation_id:"<uuid>",requires_extra:false,cart:…,expires_at:…,address:…} | P create fresh challenge, empty blocked, re-preview supersedes
place_order | confirmation_id UUID required, high_value_confirmed optional literal true e.g. {confirmation_id:"<uuid>"} | Order {id:"<uuid>",status:"PLACED",…} | X consume once, test stale, extra, concurrent and forged
track_order | {order_id:"<uuid>"} required | Order {status:"PREPARING",events:[…],…} | R timeline and foreign 404
cancel_order | {order_id:"<uuid>"} required | Order {status:"CANCELLED",…} | I cancel once, cutoff race
update_cart_item | {dish_id:"D0001",quantity:2} both required + M | Cart {total_paise:68600,…} when funded | X set absolute, stale and over-cap
remove_cart_item | {dish_id:"D0001"} required plus optional expected_version,idempotency_key | Cart {items:[],…} | X delete, absent and blocked recovery
swap_cart_item | {from_dish_id:"D0001",to_dish_id:"D0005"} required + M | Cart {items:[{dish:{id:"D0005",…},…}],…} | X preserve qty, validate target before mutation
set_cart_limits | {expected_version:0,limits:{max_total:300}} required | Cart {limits:{max_total:300},…} | X tighten only, omission cannot relax

Every tool requires owner bearer E, external or delegated. R annotations readOnlyHint and idempotentHint true, destructiveHint false. A non-destructive additive, P supersedes old preview, X changes or consumes, I repeat-safe cancellation. For writes readOnlyHint false, destructiveHint true except A, idempotentHint true only I. All openWorldHint false. Hints convey no authority. M and explicit keys use HTTP receipt rules. Never retry preview or placement automatically. External approval contract in [security](06-SECURITY-AND-THREAT-MODEL.md) must be in tool descriptions, including high-value retry.

Logical result union per tool {ok:true,data:T} or {ok:false,error:{code,message,retryable,request_id}}. Example error {ok:false,error:{code:"ALLERGEN_CONFLICT",message:"Item conflicts with your allergy list",retryable:false,request_id:"r1"}}. Validate both projections. Supply structuredContent plus equivalent JSON text content for legacy clients, isError on tool failure. Use SDK era-specific encoding and normalize back on client. Protocol/schema failures may be JSON-RPC errors before handler. Invalid bearer HTTP 401 with WWW-Authenticate Bearer, scope 403. No stacks, raw descriptions or other owners' existence.

Over actual sockets list and snapshot all names, types, annotations, required fields and example round trips with SDK clients. Include malformed calls, auth on subsequent calls, protocol mismatch and no default identity. Repeat through public TLS from outside with Inspector. Retain sanitized transcript, version and timestamps. No claim of universal assistant support.

## Minimal wire examples

For an empty newly minted cart, the legacy tools/call arguments and logical structuredContent can be as follows. UUIDs here illustrate schema shape only.

```json
{"name":"view_cart","arguments":{}}
```

```json
{"ok":true,"data":{"id":"8ed629bf-f4ac-4101-a264-9b1c31aa3a1c","version":0,"restaurant_id":null,"items":[],"total_paise":0,"eta_minutes":null,"limits":{},"budget_paise":50000,"violations":[]}}
```

```json
{"name":"add_to_cart","arguments":{"dish_id":"D0001","quantity":1,"expected_version":0,"limits":{"max_total":500}}}
```

For the README actor this yields ₹343. A second identical add at the new version exceeds ₹500 and must leave quantity 1. Calls without a supplied expected_version still validate the entire resulting cart inside the owner lock. A named tool result, even success, cannot act as a subsequent user message.
