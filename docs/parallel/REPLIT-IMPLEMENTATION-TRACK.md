# Phase 05A · independent UI sprint

Start only on feature/genie-frontend at verified F. Follow the [handoff](FRONTEND-HANDOFF-CONTRACT.md), [ownership exceptions](FILE-OWNERSHIP-MATRIX.md) and [screen requirements](../09-FRONTEND-DESIGN.md). W/ means apps/web/src/. Each R task owns its matching tests/browser specs. Build portable React, Vite and Tailwind using existing pins. Run in development with no API keys, DB, Auth project, MCP server or LLM. Do not build a substitute backend.

## Typed mock strategy

Use a single injected port with scripted request/response playback. MSW and a second API server add unnecessary routing here. F supplies the strict port, basic player, reference scripts and smoke spec. R3 extends playback controls only under W/dev, R6 adds browser edge cases. Import fixture scripts from the test-only export. Additional scripts in W/dev or tests/browser must parse with the same schema. Tests compare the next expected operation and input to the actual gesture, then return its prewritten result or frames. Fail unexpected input visibly. Script timing, pause, disconnect and error injection belong only in tests/dev. Never implement pricing, authentication, LLM interpretation, confirmation transitions or timed order progression in the player.

Use pnpm dev:web:mock for an explicitly labeled dev entry. Gate dynamic mock imports with import.meta.env.DEV and an explicit development mode. Real production entry always selects real transport or displays configuration failure. No selection by URL, storage, network error or missing keys. Assert production module graph omits fixture and player paths. Only public Supabase URL and publishable key are browser configuration. [Vite exposes client-prefixed variables](https://vite.dev/guide/env-and-mode). Never put private secrets there. Playwright tests use a fixed clock and matching [browser binaries](https://playwright.dev/docs/browsers). No production test switches.

## Scenario catalogue for F

Use fixed valid UUIDs, UTC instants relative to a frozen clock, and real catalogue fields. Distinct scripts begin at explicit snapshots, never depend on test order. Use W Bengaluru address in R001 scenarios. Keep IDs and input expectations constant per replay, with per-run requestId correlation. Parse each positive object and validate full sequences in test code. Deliberately broken samples are negative tests only.

ID | Script and expected facts
---|---
M01 | Anonymous, invalid login, signup verification pending, authenticated with profile 404, create address, save profile v0 → v1, reload and logout into second empty account
M02 | Bengaluru veg, peanut excluded, ₹500. R001 D0001 Mysore Masala Dosa ₹343, spice 4, no listed allergens. Recommendation via done without mutation. Separate empty result and one clarify question
M03 | Peanut conflict using R001 D0010 Lemon Rice (Regular), ₹228 with peanut, in an otherwise eligible empty cart, no cart change. Separate budget failure D0001 ×2 at ₹500 leaves original one line unchanged
M04 | Cart v0 empty → v1 D0001 ×1 34300 → v2 D0005 Idli Sambar ×1 28600 via swap → v3 empty via remove. Funded quantity edit script v1 ×1 → v2 ×2 68600. Every nonempty edit returns a fresh preview
M05 | Normal v1 preview with five-minute expiry, server receipt only after first. Placed line 34300, empty cart v2. Separate decline, elapsed expiry, or concurrent update to v2 invalidates first prompt
M06 | ₹3000 cap, D0001 ×6 total 205800 v1. First approval produces extra prompt on identical preview, distinct ref and next conversation version. No order yet. Second explicit gesture yields one receipt and empty v2. Include double-click and stale stage cases
M07 | Matched tool events, text deltas, provider error, failed tool, EOF before started and after acceptance, owner-only restoration. No invented completion
M08 | Snapshot plus prerecorded status seq 1…5 PLACED through DELIVERED. Drop after 2, resume after 2, duplicate and gap cases. Separate PLACED → ACCEPTED → CANCELLED via cancel prompt and independent TOO_LATE case
M09 | Grant list, obviously synthetic one-time secret then metadata only, revocation and sign-out. Never copy real bearer into artifacts

Schema tests inspect canonical dish facts, integer line sums, cap, fixed ETA from address, versions, prompt refs, required stage order, event sequence and matching tool pairs. This is test validation only. The mock accepts no arbitrary credentials for storage. Use inert test inputs.

## Three-day work packages

### Day 1 · 5–7 focused hours

**R1 · visual foundation.** Own W/app, W/components, W/styles, W/navigation and shell tests. Consume session plus M01/M02. Implement original kitchen notebook identity, semantic color/type/spacing tokens, nav, shell, drawer, dialog, fields, notices, buttons, badges and focus management. Desktop transcript/cart split, small-screen cart bar and drawer. Test at 360 and 1280 px, keyboard-only navigation, zoom, reduced motion and long labels. Deliver reusable shell and landmark tests. Pass when primary navigation is operable without a pointer and no content overflows.

**R2 · authentication and profile.** Own W/auth and W/profile. Consume session, credentials, Address and Profile from M01. Build signup, pending verification, login, reset, sign-out, required address with city/coordinates, optional location consent, four diets, seven allergens, nullable rupee budget and edit conflict handling. Test invalid input, busy controls, 404 setup, stale save, failed verification, logout and second account. Deliver complete screens and tests. Pass when protected views stay inaccessible before authentication and no prior account data survives logout.

### Day 2 · 6–9 focused hours

**R3 · chat.** Own W/chat, W/dev and transcript tests. Consume TurnInput, Frame, Conversation and M02/M03/M07. Implement composer, one active submission, ordered stream reducer, tool summaries, recommendation cards, one clarification, errors and restored transcript. Render plain text only. Test repeated submit, empty matches, interrupted stream, invalid payload and version conflicts. Deliver chat and replay tests. Pass when cards and traces derive exclusively from received data and pending or unknown actions stay disabled.

**R4 · cart and checkout.** Own W/cart and W/review. Consume Cart, Preview, Prompt, Action, Order and M03–M06. Implement set, remove, swap by offered ID or text, disclose dietary/allergen facts, amount, cap, ETA and address. Send typed actions through turns. Handle explicit decline/edit, stale and expired review. Present a separate second approval repeating amount. Test double-click, back navigation, page refresh, later version, exact threshold and failed callbacks. Deliver cart, accessible review and approval specs. Pass when no render effect submits, old prompts cannot be reused and success requires returned order.

### Day 3 · 5–8 focused hours

**R5 · management.** Own W/orders and W/settings. Consume history, Order, StatusEvent, cancel actions and grants, M08/M09. Build history, details, tracking in chat, reconnect and terminal receipt, named cancellation review, MCP endpoint, grant creation, once-visible copy and revoke. Test duplicate/gap replay, late cancellation, disconnected status, no grant after logout. Deliver management screens and specs. Pass when terminal views stop subscriptions and cancellation never looks successful before confirmation.

**R6 · verification and transfer.** Own tests/browser, web component fixes and apps/web/HANDOFF.md. Reuse M01–M09. Exercise mobile and desktop, keyboard focus return, accessibility labels and live regions, contrast, long names, empty/error states, malformed data, repeated submissions, disconnects, stale/expired approvals, two-stage flow and account isolation. Include test-only transport failures with no fallback. Record commands, screenshots with inert data, known failures, continuation steps and last tested SHA outside its own commit. Deliver portable branch and evidence. Pass [G-UI](INTEGRATION-AND-MERGE-PLAN.md) only with all required tests executed.

Commit small owned checkpoints when authorized. Save a verified local continuation copy before expiry per merge plan even if R6 is incomplete. If time is short, defer extra animations, theme variants, voice, memory and marketplace features. Do not replace failed tests with visual claims.

## Phase 05B

A designated frontend maintainer finishes the real port after [integration prerequisites](INTEGRATION-AND-MERGE-PLAN.md). Keep components unchanged where possible. Real backend verification remains mandatory even with complete 05A coverage.
