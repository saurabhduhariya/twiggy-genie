# HTTP v1 and policy

Base /api. JSON camelCase, dataset values unchanged. W = verified registered Supabase bearer, E = eval bearer, U = W or E. External/delegated MCP credentials are MCP-only. E may inspect own commerce state and simulate orders, never change profile. Chat with E requires separate private runner credential (see [security](06-SECURITY-AND-THREAT-MODEL.md)). No userId or price input. No-store personalized responses. Strict Zod objects, reject extra keys, numeric strings in JSON, unsafe integers and repeated scalar query keys. GET query uses decimal literals, boolean true/false and repeated allergens. UUID path params except catalogue IDs. Examples use A address, D D0001, R R001, C confirmation, O order, V current version and ellipses for remaining output fields.

## Shapes

* Profile = {diet: veg/jain/eggetarian/nonveg, allergens: Allergen[], budget: rupees|null, addressId: UUID|null, version}. Address = {id,label,city,lat,lng,simulated,version}. Use [bounds and enums](03-DATABASE-SCHEMA.md) and [allergen list](01-DATASET-ANALYSIS.md). Address input requires label, city and paired coordinates for W. Reject coordinates >50 km from city centre (simulation boundary). E uses centre. No free-text geocoding.
* Limits = optional diet, allergens, maxTotal (₹), maxEtaMinutes (1…720), minSpice/maxSpice (0…5). Filter = Limits plus optional city, restaurantName, cuisine, dishName, veg boolean, minRating (restaurant), minDishRating, minPrice/maxPrice (unit ₹), quantity (default 1), openOnly (default true). Ratings 0…5, names 1…100. Parse ₹ as exact decimal with at most two fractional digits, 0…1,000,000. All internal arithmetic in paise. Strict "under" subtract one paise, "up to" inclusive.
* Restaurant = {id,name,city,cuisine,rating,isOpen,priceBand,openHours}. Dish = {id,restaurantId,name,vegType,jainFriendly,spiceLevel,allergens,pricePaise,prepMinutes,rating,etaMinutes,eligible,reasons[]}. Search = {restaurants:[{restaurant, matches:Dish[], etaMinutes}]} with best three matches per restaurant. Menu = {restaurant,dishes:Dish[]}. With no explicit filter return all 25 including blocked rows marked with reasons, never recommend those. With filters return matching eligible rows. Closed browse requires openOnly=false or unfiltered menu, eligibility remains false.
* Cart = {id,version,restaurantId|null,items:[{dish,quantity,linePaise}],totalPaise,etaMinutes|null,limits,budgetPaise|null,violations:Code[]}. Preview = {cart,address,confirmationId,expiresAt,requiresExtra}. Order = {id,status,items:[{dishId,name,quantity,unitPaise}],totalPaise,restaurant,delivery,etaMinutes,placedAt,events:[{seq,status,occurredAt}]}. Delivery is address snapshot. Only return full address to owner UI, MCP projects label/city for review. Times ISO UTC.
* Write metadata for cart commands = optional expectedVersion, limits and Idempotency-Key UUID header. UI supplies version and key. Inside transaction same owner+operation+key and canonical request returns prior committed version/resource (refresh current cart separately), different body 409 KEY_REUSED. Keep 24h. Without key additive calls distinct. Never blindly retry mutations. Read GET safe. All successes 200 except 204 explicitly. Error {error:{code,message,retryable,requestId}}. Common 400 invalid schema, 401 invalid credential, 403 scope/origin, 404 missing or foreign resource, 409 state/version conflict, 422 policy, 429 Retry-After, 503 unavailable. No partial writes.

## Endpoint register

Method and path | Auth and example input | Output example | Effects, retry and specific errors
---|---|---|---
POST /eval/token | public {"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500} | {"token":"generated-token"} | fresh each time, never dedup. Budget optional when absent in samples. Invalid enum 400
GET /profile | U none | Profile {diet:"veg",…} | read, 404 setup pending
PUT /profile | W full Profile e.g. {diet:"veg",allergens:[],budget:500,addressId:A,version:0} | Profile {version:1,…} | create with 0 returning version 1 or compare version, select owned active address. Identical retry with stale version 409. Invalidate checkout
GET /addresses | U none | {addresses:[{id:A,…}]} | active only
POST /addresses | W {label:"Home",city:"Bengaluru",lat:12.97,lng:77.59} | Address {id:A,…} | create, key supported, 422 location
PUT /addresses/:id | W A, same fields plus version | Address {version:2,…} | replace, stale 409, invalidate active checkout
DELETE /addresses/:id | W A?version=2 | 204 | archive, active 409, repeated 404
GET /restaurants | U ?veg=true&maxPrice=350&quantity=1 | Search {restaurants:[{restaurant:{id:R,…},…}]} | wrong city 422, no match []
GET /restaurants/:id/menu | U R, optional Filter | Menu {dishes:[{id:D,…}],…} | 404 unknown, 422 wrong city
GET /cart | U none | Cart {items:[],totalPaise:0,…} | read including violations
POST /cart/items | U {dishId:D,quantity:1} + metadata | Cart {totalPaise:34300,…} | increment, check whole candidate, 422 policy
PATCH /cart/items/:dishId | U D {quantity:2} + metadata | Cart {totalPaise:68600,…} if funded | absolute set, 404 absent, 422 budget
DELETE /cart/items/:dishId | U D?expectedVersion=V, optional key | Cart {items:[],…} | remove even if remaining invalid, repeat without key 404
POST /cart/swap | U {fromDishId:D,toDishId:"D0005"} + metadata | Cart {items:[…],…} | atomic replace preserving count, merge target, missing source 404, invalid target rollback
PUT /cart/limits | U {expectedVersion:V,limits:{maxTotal:350}} | Cart {limits:…, …} | tighten even if resulting cart blocked. Relaxation W only via explicit reviewed reset below, conflict 409
POST /cart/reset | W {expectedVersion:V} | Cart {items:[],limits:{},…} | explicitly discard whole request and cart, no MCP tool, stale 409
POST /orders/preview | U {expectedVersion:V} or {} | Preview {confirmationId:C,…} | new invalidates earlier, 409 empty/changed, 422 policy
POST /confirmations/:id/approve | W C {stage:"first"} or {stage:"extra"} | {stage:"first",requiresExtra:false} | user action only, owner and channel, duplicate stage 409, expired 409
POST /orders | U {confirmationId:C,highValueConfirmed?:true} | Order {id:O,status:"PLACED",…} | W requires stored approval, E host rules, replay 409
GET /orders/:id | U O | Order {id:O,status:"ACCEPTED",…} | read persisted timeline
POST /orders/:id/cancel | U O {} | Order {status:"CANCELLED",…} | repeat cancelled returns current, too late 409
GET /orders | U ?limit=10&cursor=opaque | {orders:[…],nextCursor:null} | keyset placedAt,id descending, limit 1…50 default 20, malformed cursor 400
GET /orders/:id/events | U O, Last-Event-ID: 2 | text/event-stream id 3 data {seq:3,status:"PREPARING",occurredAt:…} | replay after seq, invalid cursor 400
POST /tokens | W {} | {id,token,expiresAt} | fresh external grant once per call, no caching
GET /tokens | W none | {tokens:[{id,expiresAt}]} | active metadata only
DELETE /tokens/:id | W token UUID | 204 | revoke own, repeat 204 for owned revoked token

## Voice transcription

`POST /api/voice/transcriptions` requires a registered W bearer and exactly one allowed `Origin`. Send the recording directly as `audio/wav` with a canonical PCM header and mono, 16-bit samples at 16 kHz. The maximum is 30 seconds and 960,044 bytes. The endpoint accepts no query fields, compressed request encoding, or alternate audio formats. It returns `{text}` with a trimmed transcript of 1 to 2,000 characters and `Cache-Control: no-store`.

The server uses the existing `GROQ_API_KEY` for `whisper-large-v3-turbo` with automatic language detection. Audio is processed in memory and forwarded to Groq. A transcript enters the draft only when it reaches the browser and the user sends it through the existing chat endpoint. The transcription request itself has no chat, cart, or checkout effects.

The single server process allows 3 provider attempts per account per rolling minute and 20 per rolling day, with an overall allowance of 8 per minute and 80 per day. It handles up to 4 simultaneous voice uploads or transcriptions. Attempts that reach Groq count toward the limits, including upstream failures or cancellations. Errors include 400 for invalid WAV or query parameters, 401/403 for credentials or Origin, 413 for body size, 415 for media type or encoding, 422 for an empty transcript, 429 for limits, and 503 when transcription is unavailable.

## Shared policy pipeline

1. Load profile, active address and request constraints under owner context. Missing setup → PROFILE_REQUIRED. Explicit city must equal active city. SQL parameterize exact city/cuisine and normalized literal name substring (escape wildcards), exact merchant for named orders. Filter by structured flags, price, ratings and bounds on the same dish row. No prose. Search independent alternatives for a new cart using quantity × price and effective limits, label them as standalone. Genie checks remaining budget and same restaurant for additions. Never imply standalone candidates fit an existing cart.
2. Profile veg allows veg, Jain veg AND jain_friendly, eggetarian veg or egg, nonveg all. Intersect with request diet (Jain > veg > eggetarian > nonveg in strictness), veg=true adds veg, false gives no restriction. Union allergens, reject any overlap. Unknown allergy blocks pending clarification. Tightest upper bounds, greatest minima. Persist accepted order restrictions in cart before selecting, never loosen by omission. Browse filters alone do not mutate. Specific item preferences like "less spicy" bind selected ID and comparison in controller, whole-order limits apply to every line.
3. Reject WRONG_CITY, RESTAURANT_CLOSED, DIET_VIOLATION, ALLERGEN_CONFLICT, SPICE_CONFLICT, MIXED_RESTAURANT, INVALID_QUANTITY, ETA_EXCEEDED or BUDGET_EXCEEDED. Validate quantity 1…50 integer per line and aggregate. One restaurant. Recompute complete candidate from database on add/set/swap/preview/place. Remove and tighter constraints can leave blocked cart, return violations. No fees, taxes, discounts or rounding of totals. Profile budget nullable when omitted, never silently raised. Changing request cap upward requires explicit reset and rebuild from validated selections. Profile edits only via settings. High value strictly >200000 paise even with ample budget.
4. Simulated Haversine: radians, a = sin²(Δlat/2)+cos(lat1)cos(lat2)sin²(Δlng/2), km = 12742 asin(√clamp(a,0,1)), road multiplier 1.25 at 25 km/h, travel = ceil(3 × km) minutes. One delivery, parallel prep, max prep across lines independent of quantity plus travel. Use [centres](01-DATASET-ANALYSIS.md) for E. Apply ETA before limiting results. Restaurant ETA minimum matching dish ETA. Rank eligible first by dish rating desc, restaurant rating desc, ETA asc, price asc, restaurant ID then dish ID ASCII asc. Group by best row. Test zero distance, boundary and mixed prep.

## Checkout error and cursor details

Empty preview returns 409 EMPTY_CART. Checkout changes and supersession return 409 CART_CHANGED, while current policy violations retain their typed response. Unknown, foreign or mismatched-channel/credential confirmations return 404 CONFIRMATION_INVALID. Expired confirmations return 409 CONFIRMATION_EXPIRED and consumed confirmations return 409 CONFIRMATION_USED. Registered placement without a first recorded stage returns 409 APPROVAL_REQUIRED. Duplicate, out-of-order and unnecessary approval stages return 409 APPROVAL_STAGE_INVALID. High-value placement awaiting the extra stage or second host assertion returns 409 HIGH_VALUE_CONFIRMATION_REQUIRED. Cancellation after the preparation cutoff returns 409 TOO_LATE and commits elapsed lifecycle events.

Order history cursors are opaque, canonical base64url JSON pairs of the complete UTC placement timestamp (including database microseconds) and order UUID. Apply descending timestamp and UUID keyset ordering within the authenticated owner's rows. Reject malformed encodings, timestamps, UUIDs and limit values. The timestamp precision prevents loss of records placed within the same millisecond.
