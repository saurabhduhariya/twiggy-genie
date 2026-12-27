# Browser handoff v1

This is the freeze specification. At F, Codex must export executable Zod 4 schemas and inferred types from @twiggy/contracts with dedicated browser, port and test-only fixtures exports. Once frozen, both adapters import them. Reconcile any discrepancy with the canonical documents before changing wire behavior. The [HTTP register](../04-COMMERCE-API.md) owns REST fields and validators. This addendum settles browser projections, action variants, events and recovery left open by [Genie](../07-AGENT-DESIGN.md). It grants no new commerce authority.

## Transport port

One injected TwiggyTransport interface with two adapters. Use the same script player in development and browser tests. Use real Supabase Auth and relative /api fetch in integration. No runtime switching by query string or failed request. Every method takes an optional final AbortSignal. Single results are Promises. Streams are AsyncIterable of parsed objects. Failed HTTP calls reject with ApiError. Distinguish local transport failures {kind:"offline" or "aborted" or "invalid_response" or "interrupted"} from backend errors. Keep tokens inside the real adapter except the one-time external grant result.

|Port members|Input and result|Source|
|---|---|---|
|session(), signIn(credentials), signUp(credentials), signOut(), requestReset(email), updatePassword(password)|credentials {email,password} strings, session/signIn/signUp → Session, others → void. Session = {state:"anonymous"} or {state:"verificationPending",email} or {state:"authenticated",email}. No passwords retained. Normalize SDK errors to {kind:"auth",code:"invalid" or "unverified" or "rate_limited" or "unavailable",message:string}|Supabase JS email/password and recovery. Subscribe via onSession(listener) → unsubscribe function|
|profile(), saveProfile(Profile), addresses(), addAddress(input,key), replaceAddress(id,inputWithVersion), archiveAddress(id,version)|GET/PUT /profile → Profile. GET /addresses → {addresses:Address[]}, POST and PUT → Address, DELETE → void. Use HTTP register input shapes. POST key is UUID header|Setup on profile 404, address before profile with version 0. Existing edit sends returned version. Refetch after conflict|
|search(Filter), menu(restaurantId,Filter), cart(), resetCart(expectedVersion)|GET /restaurants → Search, GET /restaurants/:id/menu → Menu, GET /cart and POST /cart/reset → Cart|Explicit reviewed reset in the cart or Profile. Invalidate pending UI on any profile, active address or cart change|
|turn(TurnInput), conversation(id), lookupTurn(requestId)|POST /chat/turns → stream of Frame. GET /chat/:conversationId → Conversation. GET /chat/requests/:requestId → {conversationId,turnId} for recovery|Owner only, no-store. Lookup is a narrow read of the existing receipt when first started was lost. No new authority or table|
|orders({limit?,cursor?}), order(id), events(id,afterSeq)|GET /orders → {orders:Order[],nextCursor:string or null}, GET /orders/:id → Order, GET /orders/:id/events → stream of StatusEvent|Keyset and order SSE below|
|grants(), issueGrant(), revokeGrant(id)|GET /tokens → {tokens:Grant[]}, POST /tokens {} → Grant plus token:string once, DELETE /tokens/:id → void. Grant = {id,expiresAt}|External MCP bearer, never reused as browser session|

Browser uses registered W only. Configure [Supabase session persistence](https://supabase.com/docs/reference/javascript/auth-api) explicitly off, in-memory refresh, re-login when lost. Authorization Bearer on each protected fetch, no query credentials. Clear all account state, grant display, listeners and pending requests on sign-out/account change. Ignore late responses from earlier session generation. Never log secrets or retain them in URL, storage, transcript or traces. Auth recovery requires a verified provider session. No client calls /api/eval/token, /mcp, raw order placement, direct confirmation, direct cancellation or cart item mutations. UI commands go through Genie. Direct W REST endpoints remain available to their authorized callers under their own channel.

## Shape conventions and REST clarifications

The optional voice controls use the [voice transcription endpoint](../04-COMMERCE-API.md#voice-transcription) with the same verified browser bearer and account cancellation signal as chat. The action row keeps the microphone before New chat and Send, below the text on compact screens. Explain the transcription provider before use. Show permission, recording and transcription status and a separate Cancel voice control below the row. Stopping a recording adds the transcript to the editable composer. The user sends it through the normal chat form and uses the existing checkout controls for any approval. Cancel, conversation navigation, and account changes discard pending recordings or transcripts. Read aloud uses available local browser voices and offers a stop control.

All object shapes below are exact. Braces list required keys unless suffixed ?. Alternatives are disjoint unions, arrays ordered, null explicit. IDs are UUID strings except original Rnnn and Dnnnn dish/restaurant keys. Versions and quantities are safe integers. Versions start at zero, seq at one. Times ISO UTC strings. Use case-sensitive camelCase. [Profile and catalogue](../04-COMMERCE-API.md) define Diet, Allergen, Address, Restaurant, Dish, Cart, Preview, Order and Filter. Address.id, version and simulated are output fields. Restaurant and delivery on Order are Restaurant and Address snapshots. Code is a nonempty upper snake case string. ApiError = {error:{code:Code,message:string,retryable:boolean,requestId:UUID}}. HTTP status and Retry-After are transport metadata. Render unknown codes generically, never authorize by message. Reject unexpected structure.

Money in pricePaise, unitPaise, linePaise, budgetPaise and totalPaise is integer paise, never floating arithmetic. Profile.budget and input maxTotal/minPrice/maxPrice remain rupee numbers with ≤2 decimals. Cart.limits uses the same Limits units as input. Cart.budgetPaise is the effective cap or null. No UI price submission. Preview = {cart:Cart,address:Address,confirmationId:UUID,expiresAt:Time,requiresExtra:boolean}. Treat confirmationId as sensitive. Render exact merchant via cart.restaurantId and known Restaurant lookup, lines, delivery, budget, amount, ETA, expiry and stage. If essential fields are unavailable, suppress assent and refresh. The browser never sends confirmationId in a chat action.

The cart shows the effective cap and explains any saved order budget in `Cart.limits.maxTotal`. A profile change refreshes the cart and preserves its saved order limit. Clear cart is available in the desktop panel and mobile drawer when the cart has items or saved limits. Confirming the reset clears both through the version-bound endpoint. Profile preferences still apply. The Profile reset uses the same endpoint. Refresh cart reads the current server cart without a turn or mutation.

Use the authoritative `cart` frame to populate the cart during discovery. Display quantities and totals once a cart snapshot is available. Restoring recommendations also reads the cart when the browser lacks the matching snapshot. Users can add dishes from the same restaurant in successive turns. Show dishes from a different restaurant as separate-order options, and enable selection only with the matching cart version and restaurant. Genie verifies the restaurant again when it receives the action.

Setup and Profile use the existing `label` field for delivery address text. New locations come from browser geolocation or an explicitly confirmed map pin. Edits can reuse saved coordinates for the same city. The map loads tiles for the current view from OpenStreetMap with attribution. Using the current location or confirming a pin sends the selected coordinates rounded to five decimal places to Photon for one nearby address suggestion. The user can edit the suggestion or enter the address manually if the lookup fails. Address text and authentication stay out of tile and lookup requests. The address API receives the original browser reading or the confirmed pin. City validation and ETA calculation continue through the existing server paths. [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/) · [Photon reverse lookup](https://github.com/komoot/photon/blob/master/docs/api-v1.md#reverse)

## Turn input and idempotency

POST application/json, Accept text/event-stream. TurnInput = {requestId:UUID,text:string,conversationId?:UUID,expectedVersion?:Version,replyTo?:UUID,action?:Action}. Every new user gesture creates one requestId. First text turn omits conversationId, expectedVersion and replyTo. A new order-detail cancellation request may start with requestCancel. Other actions require existing conversation. Subsequent turns require conversationId and expectedVersion from the last done or authoritative GET. Text-only messages are trimmed 1–2000 characters. Typed action requires text exactly empty. No extra keys. Only one turn in flight per conversation.

New chat sits immediately to the left of Send message. It clears the local conversation and draft, focuses the composer and opens `/chat` in the current session. The existing cart remains available. The server creates the new conversation on the first message. Browser Back can return to the earlier conversation. An in-flight or unresolved turn blocks New chat until it can be reconciled.

Action kind | Exact remaining fields | Binding
---|---|---
select | dishId:DishId, quantity:1…50, cartVersion:Version | replyTo current recommendation, only offered eligible ID
setQuantity | dishId:DishId, quantity:1…50, cartVersion:Version | existing line
remove | dishId:DishId, cartVersion:Version | existing line
swap | fromDishId:DishId, toDishId:DishId, cartVersion:Version | replyTo current recommendation offering replacement, subject to full revalidation
review | cartVersion:Version | request a fresh preview of nonempty cart, never approve
decline | none | replyTo current prompt, invalidate checkout or dismiss cancellation
first | none | replyTo current first approval
extra | none | replyTo current extra approval
requestCancel | orderId:UUID | request separate cancellation question
confirmCancel | none | replyTo current cancel prompt, order derived server-side

Each Action includes exactly {kind:literal} plus the fields shown. For text or action while any prompt is pending, supply its replyTo, including edits or changes of topic. Otherwise omit replyTo. A plain text yes can advance only the exact displayed approval stage under the [security protocol](../06-SECURITY-AND-THREAT-MODEL.md). Never parse consent in React. New topic or edit invalidates prior approval. For free-text swaps use the normal turn path. Server verifies ownership, version, prompt type, expiry, candidate membership and current cart on every action. Approval references are opaque single-stage server UUIDs distinct from confirmation IDs and turn IDs. No durable approval authority in UI state.

Cart quantity buttons submit `setQuantity` through the same turn protocol. Show progress, quantity updates, rejections and uncertain-outcome recovery beside the cart controls. Omit these typed actions from the displayed conversation, including after a restore. A successful button edit ends in Editing with no prompt. A new review gesture opens checkout. Quantity requests entered as text follow the regular chat flow.

Deduplicate by actor and requestId before checking changing state. Same request with changed body → 409 KEY_REUSED. Identical duplicate returns 409 TURN_ALREADY_ACCEPTED with original requestId for lookup, never replays a mutation. Concurrent different turn → 409 TURN_BUSY. Lookup polls on transient 404 if first receipt may be committing, then shows unresolved state. No automatic resend after timeout. Persist receipt with conversation and turn together. For supported direct REST writes use Idempotency-Key UUID per gesture under HTTP rules. Controller creates distinct stable per-operation UUID keys for MCP mutations supporting them. A requestId never authorizes another action.

## Exact stream and restore schemas

Status = PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY, DELIVERED or CANCELLED. StatusEvent = {seq:positive integer,status:Status,occurredAt:Time}. Chat State = Ready, Clarify, Browse, Editing, Review, Extra, Placing, Tracking or CancelReview. Candidate = {restaurant:Restaurant,dish:Dish}, matching IDs, eligible true. Trace tool is one of the twelve [registered names](../05-MCP-CONTRACT.md). All strings shown as text, never raw HTML.

Prompt is a discriminated union. Each variant includes {kind,ref:UUID}. Additional keys are required as below.

- recommend → {candidates:Candidate[],cartVersion:Version}, one or more candidates
- clarify → {text:string}, exactly one question
- first or extra → {preview:Preview,restaurant:Restaurant}, same cart merchant, extra requires requiresExtra true
- cancel → {text:string,orderId:UUID}

Each [SSE event](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events) has event name equal to type and a UTF-8 data JSON object Frame = {type,turnId:UUID,seq:positive integer,payload}. seq contiguous per turn. No reliance on TCP chunk boundaries. event data types below are the complete payloads. Comments are heartbeats only.

type | payload | Consumer rule
---|---|---
started | {conversationId:UUID,requestId:UUID,version:Version} | version before execution, capture identifiers and disable old actions
tool_started | {callId:UUID,tool:Tool} | actual invocation only
tool_finished | {callId:UUID,tool:Tool,elapsedMs:nonnegative integer,ok:boolean,code:Code or null,summary:string} | match earlier call, null code iff success. Public summary only
delta | {text:string} | validated visible clause, concatenate in order
cart | {cart:Cart} | replace snapshot only if current or newer
preview | {prompt:FirstPrompt or ExtraPrompt} | render full review, extra uses distinct reference
question | {prompt:ClarifyPrompt or CancelPrompt} | render exactly one question
order | {order:Order} | committed server result or verified tracking read
error | {error:{code:Code,message:string,retryable:boolean,requestId:UUID}} | same ApiError, invalidate uncertain controls
done | {conversationId:UUID,version:Version,state:State,outcome:"done" or "failed" or "unknown",prompt:Prompt or null} | final authoritative state, recommendation cards arrive here

One started, zero or more intermediate frames, one done on a complete stream. Advance conversation version once per finalized turn including failed or unknown. A presented preview/question must equal the done prompt for a successful turn. Review/Extra/Clarify/CancelReview require first/extra/clarify/cancel respectively. Browse permits recommend or null. Other stable states have null prompt. Placing is transient only. On error end without actionable prompt, move to Editing, Tracking or Ready as appropriate. Arm actions only after successful done and matching snapshots. HTTP errors before streaming use JSON ApiError. EOF without done, malformed payload or seq gap freezes actions and triggers read reconciliation. Ignore exact duplicate frames, reject conflicting duplicates.

GET Conversation = {conversationId:UUID,version:Version,state:State,prompt:Prompt or null,turns:TurnView[]}. TurnView = {turnId:UUID,requestId:UUID,text:string,action:Action or null,status:"pending" or "done" or "failed" or "unknown",assistantText:string,traces:ToolFinishedPayload[],error:ApiError or null,orderId:UUID or null}. Return chronological sanitized history, no historical approval refs or raw confirmations. Only current valid prompt can be actionable. Pending state has null prompt. Persist validated recommendation candidates and summarized results in existing JSON columns. On invalidation, clear prompt and advance version atomically when reconciling stale state. Reconcile cart and orders separately via GET. Recovery route /chat/:conversationId in the SPA may preserve the non-secret conversation UUID across login, never bearer or approval refs. Server verifies owner again.

## Sequence fixtures

S = started, D = delta, C = cart, P = preview, Q = question, O = order, E = error, Z = done. T(name) expands to matched tool_started and tool_finished. Examples allow additional real reads and clauses within controller bounds.

Case | Required sequence or recovery
---|---
Recommendation | S → T(view_cart) → T(search_restaurants) → C → D → Z(Browse,recommend). Empty search yields D, C and Z(Browse,null)
Ordering selected dish | S → T(view_cart) → T(add_to_cart) → C → T(preview_order) → P(first) → Z(Review,first)
Ambiguity | S → Q(clarify) → Z(Clarify,clarify). No mutation
Normal approval | New first action → S → T(place_order) → O → T(view_cart) → C(empty) → Z(Tracking,null)
High value | First action → S → P(extra with new ref, same preview) → Z(Extra,extra). Only subsequent extra action runs placement sequence
Tool rejection | S → T(add_to_cart failed) → E(ALLERGEN_CONFLICT) → Z(failed). No optimistic cart
Stale preview | HTTP 409 CART_CHANGED before stream or S → E(CART_CHANGED) → Z(failed), then GET cart and require fresh review. Same for CONFIRMATION_EXPIRED
Provider failure | S → E(PROVIDER_UNAVAILABLE) → Z(failed) if no validated fallback available
Disconnected | S → partial frames → EOF. Stop effects, GET conversation, cart and history, poll pending with bounded backoff. Use lookup if S lost. Unknown requires reconciliation before resuming
Existing conversation | GET snapshot and cart, render completed text/traces once, restore only current unexpired valid prompt. Never synthesize frames or resend yes
Cancellation | S → Q(cancel) → Z(CancelReview,cancel), then confirmCancel → S → T(cancel_order) → O → Z(Tracking,null). TOO_LATE refreshes order

Order streams use authenticated fetch GET /api/orders/:id/events, event status, id decimal seq and data StatusEvent only. Use Last-Event-ID after last accepted seq, deduplicate, refetch on gaps, reconnect per [lifecycle](../08-ORDER-LIFECYCLE.md). Allow cancel only PLACED/ACCEPTED subject to server cutoff. Both terminal states close subscriptions. No automatic replay of chat POST.

## P0 interaction guarantees

- Preserve the light paper surfaces in chat, profile and cart. Use the same semantic action and feedback colors on paper and white. The desktop cart describes the delivery location to assistive technology. The mobile navigation drawer shows it. Keep the header compact.
- A new screen starts at the top. Browser Back restores the previous scroll offset. Receiving the first conversation ID stays in the current workspace. A session change clears the previous account’s active resource path before another conversation or order can mount.
- Bring the latest reply into view unless the reader has moved up during streaming. A saved cart without a conversation offers **Continue in Genie**. It focuses the composer without submitting anything. **Review order** closes the mobile drawer only for the newly requested, current review. Focus the heading after drawer cleanup. Never focus or activate assent on the user’s behalf. Leave a rejected request visible in the drawer.
- **Use this address** reviews a saved destination together with the current preferences draft. Only **Save address and preferences** submits the combined profile with its version. Use the returned profile for the active destination and refresh cart state after invalidation. A conflicting version requires an explicit decision between the draft and the latest saved settings. Confirm archive for secondary addresses. Preserve typed delivery text during lookup and offer an explicit replacement if it was present before the request.
- Keep the issued grant in component memory. Mask by default and expose Copy before Dismiss. On clipboard refusal, reveal and select the value for manual copy. Suppress stale clipboard feedback. Dismissal removes the display without revocation. Expiry, successful revocation of the displayed grant, supersession, route departure and session change clear the old display. No automatic retry of issuance. Hide the fixed mobile cart while the token is displayed.

## P1 Open Menu interactions

- Setup saves the address before showing dietary preferences. Editing the saved address reuses its ID and version. The preferences draft stays mounted until an explicit profile save. Authenticated screens keep a single Sign out action. Compact navigation places it in the drawer.
- Read the cart when the signed-in workspace becomes ready. Keep the header cart available on every destination. Only Genie with a nonempty cart and no active checkout shows a persistent cart rail or compact summary. Explicit Refresh compares server snapshots without attributing the change to a particular assistant. A saved cart alone cannot authorize a turn, approval or checkout.
- Production examples populate an editable draft. Show the saved city only when resolved. Group consecutive candidates by merchant without sorting, merging variants or replacing IDs. Start with three, then reveal more in order. Identify repeated names and separate restaurant and dish ratings. Offer quantity 1–6 for Add. Retain the typed quantity path and the server limit. Multi-line swaps require an explicit source line in the cart. A version change disarms stale choices.
- Keep only the current validated review interactive. Both stages show the actual merchant, item and unit amounts, restrictions, destination, simulated ETA, cap, expiry and total. The server flag determines the second stage. Focus its heading and require a new gesture. Edit cart and Decline each submit decline once. Only after success, open the editor or focus the composer respectively. Preserve read-only reconciliation after uncertain placement.
- Count ordered units by summing quantities. Use separate cancellation and delivery receipts. Show the original estimate as historical information and keep the server sequence under tracking details.
- Explain grant powers before issuance. Separate the credential and endpoint controls. Confirm before replacing a displayed token with another grant. Dismissing the token leaves access active. After uncertain issuance, require a fresh grant list before another deliberate creation.

## P2 motion and feedback

- Pending text and disabled states apply immediately. A newer server cart snapshot drives quantity, amounts and the changed line. Tint a new or swapped line for 160 ms. Crossfade confirmed quantity amounts over 100 ms. Preserve the confirmed values on refusal and show the reason and next step by the affected line.
- Append validated text without a typing timer. Keep completed tool checks available during the next check. On a slow text turn, reserve two neutral rows after 250 ms or retain the previous menu as read-only during refresh. Reveal current recommendations together over 120 ms. Stop waiting still enters reconciliation.
- Reveal a current review over 160 ms with at most 4 px of travel. Keep the reviewed amount visible while the approval is pending. A verified order can show a single confirmation mark and a 140 ms receipt transition. Only the current authoritative tracking milestone receives 160 ms of emphasis.
- A fulfilled clipboard write changes the button label for two seconds without resizing it. Failure keeps manual copy guidance available. Expiry, dismissal and session changes still supersede late clipboard results. Only transient copy success clears on a timer.
- Fade inline feedback over 100 ms. Reduced motion removes fades, travel, spinning, pulses and transitions. No animation or timer controls input, focus, consent, issuance or replay.

## P3 editorial photography

- Limit food photography to the public home and Genie's initial welcome with a confirmed empty cart. Never derive a photo from a dish, merchant, preference, diet or location. No editorial downloads during cart restoration, checkout, profile or MCP settings.
- Use local responsive WebP files under `apps/web/public/landing`. On the home route, match the eager hero to the server's existing responsive preload. Load the remaining placements lazily. Keep source credits and size comparisons in the [P3 evidence](../design/p3/README.md).
- Reserve each frame before image decode. Give each photo a visible “Illustrative photo” caption and descriptive alternative text. On failure replace the photo and caption with a labeled inline illustration in the same frame. Leave controls and keyboard focus in place.

## Public landing page

- Keep the primary link to `/chat`, the assistant setup links to `/settings/mcp`, and sign-in at `/login`. Explain simulated orders and delivery before the walkthrough. The public example must work without authentication.
- The example chat links to `#how-it-works`. Use the same published dish, restaurant and price in the illustrated example and its receipt. The example uses D0001 at R001 in Bengaluru. Keep the editorial photo independent of these values.
- The three step buttons and the receipt action change only the local example. Announce changes and keep keyboard focus on the control used. Starting again returns to the dish. Never send a chat turn, request a grant, create or mutate a cart, or imply approval through this preview.
- Keep the hero title larger than the catalogue figures. The public page uses browser-selected image decoding with the same preload and lazy-loading rules as P3. The welcome image remains asynchronous. [Landing regressions](../../tests/browser/landing.spec.ts) · [Desktop](../design/landing/home-1280.jpg) · [Mobile](../design/landing/home-390.jpg)
