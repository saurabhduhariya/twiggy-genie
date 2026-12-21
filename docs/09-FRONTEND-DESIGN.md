# Web experience

Original visual language of a shared kitchen notebook. Warm ivory surface, ink typography, deep teal actions, saffron attention markers with text. Semantic HTML, visible focus, keyboard navigation, sufficient contrast, reduced motion and localized INR. No imitation brand assets.

Route | Interaction and recovery
---|---
/signup and /login | labeled email/password, verification pending, retry/reset, generic auth errors, sign out clears account caches
/setup and /profile | require registered delivery label, city, coordinates (optional consented browser location with manual fallback), four diet options, allergen checkboxes, optional budget. Show current restrictions before explicit save. Warn about invalidated previews
/chat | desktop transcript and sticky cart, mobile single column with accessible cart drawer and total bar. Composer anchored below latest message. First-use examples, one active turn, cancel waiting without promising rollback
/chat review | inline server summary, merchant, lines × quantity, diet and allergen disclosures, amount against cap, simulated ETA, address, expiry. Separate Yes and Edit/Decline. High-value second view repeats amount and distinct approval. Disable stale or pending actions
/orders and /orders/:id | empty history link to chat, newest first, item snapshots, live accessible timeline, reconnect badge, eligible cancel and separate review, terminal receipt
/settings/mcp | copy endpoint and once-visible grant, expiry and revoke list, warn that holder can act, link Inspector instructions. Never persist token in browser storage

Show short ranked cards with merchant, dish variant, price, prep/ETA, declared allergens and dietary badges. Only eligible actionable cards. Announce one concise progress line per actual tool with name, safe summary, duration and outcome. Expand for public IDs and validation codes. No hidden reasoning. Use aria-live polite for complete clauses and status changes. Keep focus in confirmation dialog and restore on close. Render as text.

Pending edits show busy indicators until confirmed by server. No optimistic order success. Changed cart disables preview. Budget failures show remaining allowance and reduce/remove controls. Missing address links setup, unavailable result offers explicit alternatives, provider failure retains draft and latest committed cart. Disconnected state disables approval until refreshed. On success replace controls with order reference and tracking. Browser tests at 360 and 1280 px including keyboard-only, long dish names, repeated submits and lost stream.
