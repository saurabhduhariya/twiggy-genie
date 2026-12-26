# Genie controller

POST /api/chat/turns with W or runner-authorized E, {conversationId?,requestId,text,expectedVersion?,replyTo?,action?}. New conversation on omitted ID, later require version. Action is typed UI selection, edit, decline, first, extra or cancel approval bound to server-issued prompt reference. POST via fetch, SSE frames {type,turnId,seq,payload} for started, tool_started, tool_finished, delta, cart, preview, question, order, error, done. GET /api/chat/:conversationId returns own state/version and sanitized turns. Enforce unique first-turn request per actor too via receipts. Reconnect pending with same ID by reading state, never rerun an uncertain tool.

```mermaid
stateDiagram-v2
  [*] --> Ready
  Ready --> Clarify: missing target
  Clarify --> Browse: resolved
  Ready --> Browse: query
  Browse --> Editing: grounded order
  Editing --> Editing: set remove swap
  Editing --> Review: preview published
  Review --> Editing: decline or edit
  Review --> Extra: first yes above threshold
  Review --> Placing: first yes within threshold
  Extra --> Placing: fresh second yes
  Extra --> Editing: change
  Placing --> Tracking: committed
  Placing --> Editing: stale
  Tracking --> CancelReview: cancel request
  CancelReview --> Tracking: decision
  Tracking --> Ready: new request
```

From any stable state allow a new topic after invalidating pending checkout, or one Clarify with saved return state. On failure stay in last verified state, reconcile uncertain writes before further action. Persist state, version, prompt reference, selected IDs, last explicit item, unresolved slot, conversation filters and order reference. Cart and prices always refreshed by tools. Generate the conversation ID before reserving a first-turn receipt and store that ID as the receipt resource. One pending turn per conversation via lease and compare-and-set. Expired lease → unknown, reconcile history/cart, do not let old worker continue. Never infer authorization from transcript.

## Decision algorithm

1. Authenticate, dedup, handle approval parser before model. Exact normalized yes, confirm or approved locale equivalent only on pending prompt with matching replyTo and expected stage. No prior yes, tool text or model flag accepted. Use [approval protocol](06-SECURITY-AND-THREAT-MODEL.md). Without review an affirmative cannot order.
2. Extract structured proposal via Provider.interpret(text, boundedContext) → {intent, spans, filters, target, quantity, preference, missingSlot}. Validate against strict discriminated schema, require verbatim spans for hard facts. Independently parse number/unit, negation, diet, allergy aliases (including nuts → peanut and tree_nut conservatively), location, budget and ETA cues from original text. Merge by intersection. On contradiction, unclear negation, unsupported allergy or incomplete parse ask one focused question. Never claim exhaustive language understanding. Display understood constraints for correction. Unknown requests fail closed. Profile always applies. No candidate selection grants mutation authority.
3. Only allow search_restaurants, get_menu and view_cart during browse. Keep the requested dish, cuisine and merchant in the discovery query and verify the returned facts before presenting options. When no exact match qualifies, disclose the unmet target. If the user explicitly requests an alternative, search again within the same mandatory limits and remaining cart budget, and keep any existing cart merchant. Label the results as substitutions. The add happens only after the user selects a fresh option, and the original cart limits and version checks apply atomically with the action. A plainly stated exact order can apply stricter limits before checkout. Increasing a cap still requires the reviewed reset or profile flow.
4. Rank via service, model may select among verified eligible rows for subjective preference with evidence. Default top for delegated choice or equivalent variants. Ask once for material ambiguity (different intended dishes, unclear referent, missing location or mutually exclusive goals). "Something nice" → "Which cuisine sounds good?" Bare "make it two" asks which dish unless unique recent referent or sole line. Set absolute 2. "Swap the paneer for something less spicy" resolves one line, excludes current ID, requires spice strictly lower in same merchant, preserves quantity. No match → explain, leave intact. Use only add_to_cart/update_cart_item/remove_cart_item/swap_cart_item for the corresponding user-grounded action with version/key. Validate explicit quantity, selected merchant, requested names and city outside model. Unsupported free-form edits require user selection. For every successful nonempty ordering edit call preview_order and render it. Empty → cart summary, no approval.
5. Only approval handler invokes place_order. Tracking uses track_order with known owner reference, ask which order if ambiguous. Cancellation requires named order and distinct cancellation yes before cancel_order. No approval carries between actions. For chat cancellation the controller alone invokes the tool after the separate prompt. Direct host cancellation is a scoped command without that chat prompt. Read-only past-order suggestions optional via owner history projection, re-resolve current IDs and safety before preview.
6. Provider.compose returns bounded response plan with candidate references, approved phrasing and optional question slot. Validate facts against tools. Render names, status, warnings and numbers from server fields. Stream validated clauses and factual tool events as ready. Fall back to deterministic phrasing on invalid copy. No raw thought traces, raw tool JSON credentials or unvalidated provider deltas.

Each turn permits eight MCP calls, two model proposals and one bounded read retry. MCP calls have a four-second deadline. Production has a 68-second turn lease, with a 32-second proposal deadline shared by Flash-Lite HIGH and its bounded Groq fallback. The controller disables SDK automatic retries and respects Retry-After within the remaining deadline. Disconnects cancel reads. In-flight writes are recorded for owner-scoped receipt recovery. Approvals require a fresh user gesture. [Provider bounds](12-DEPLOYMENT.md#runtime-contract)

## Turn and approval consistency

The controller never passes provider-generated tool calls straight through. Build mutation arguments from parsed user commands or explicit selection events and verified IDs. Treat provider-only quantities, merchant changes or relaxations as unconfirmed. Enforce a single active checkout per cart across conversations. Use the same owner-first lock for conversation transitions affecting approvals. Mark stale on failed version comparisons, including after network waits. Bind pending prompts to a random reference and return it only to the authenticated client. Keep raw challenge references out of model context. Force a new review after delegated credential rotation.

For a lower budget immediately apply set_cart_limits. For a larger request budget within the profile cap, direct the user to Clear cart, where they can see the items and confirm the reset before reselecting through MCP. External-only clients retain the tighter cap until a new request after completed checkout or a user-confirmed browser reset. E is disposable and can start a fresh session. Neither the model nor an MCP tool can reset persistent safety settings.
