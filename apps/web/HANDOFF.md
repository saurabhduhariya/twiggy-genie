# Twiggy Genie · Frontend Handoff (Phase 05A)

- Branch: `feature/genie-frontend`
- Foundation SHA (`F`): `a3295f060f97fc2f1c71d856f27ffce4edc3ca95`
- Shared contracts tree hash: `b8754f1a49500c788b09af13dab29243d4538d0b` (revision 1)

## R0 · Environment & Foundation Verification

- Outcome: Conditional R0 GO (approved by owner).
- Runtime: Portable Node.js v24.24.0 + pnpm 12.30.1 (bootstrapped outside workspace per README).
- Frozen install: `pnpm install --frozen-lockfile` passed without lockfile changes.
- Browser note: Plain `pnpm test:web:mock` fails on Replit NixOS because Playwright's bundled `chrome-headless-shell` cannot load `libglib-2.0.so.0`. Using Replit's preinstalled `/repl/tools/bin/chromium` via a temporary untracked Playwright config executes all browser specs cleanly without modifying tracked files.

## R1 · Visual Foundation and Application Shell

- Implemented "shared kitchen notebook" design tokens (`apps/web/src/styles/tokens.css`, `apps/web/src/style.css`): warm ivory canvas (`#faf7ee`), parchment/white surfaces, deep slate-teal ink (`#152f2b`), deep teal primary actions (`#075b4e`), saffron accents (`#b34809`), semantic status colors, Georgia/system-ui typography, tabular numerals, focus rings, and `prefers-reduced-motion` support.
- Added original SVG brand mark, wordmark, and favicon (`apps/web/public/favicon.svg`, `apps/web/index.html`, `apps/web/src/components/BrandWordmark.tsx`, `apps/web/src/components/Icons.tsx`).
- Implemented reusable accessible UI primitives (`apps/web/src/components/`): `Button`, `IconButton`, `Input`, `Textarea`, `Card`, `SectionHeading`, `Divider`, `Badge`, `Alert`, `Skeleton`, `LoadingState`, `EmptyState`, `ErrorState`, `Dialog`, and `Drawer` (with focus trapping, Escape dismissal, and focus restoration).
- Implemented responsive `AppShell` (`apps/web/src/app/AppShell.tsx`) and route definitions (`apps/web/src/navigation/routes.ts`): semantic landmarks, skip link, desktop split transcript + sticky cart panel (`lg:`), mobile/tablet navigation drawer and sticky bottom cart bar + drawer, and clearly labeled unavailable future routes (`Orders`, `Profile`, `MCP Access`).
- Preserved `TwiggyTransport` + `createPlayback(scenarios.M02)` recommendation demo in `apps/web/src/dev/Demo.tsx` and fail-closed production entry (zero dev/fixture imports) in `apps/web/src/main.tsx`.
- Adapted `tests/browser/foundation.spec.ts` button locator to `{ name: "Suggest a vegetarian dish" }` while preserving all original assertions, and added `tests/browser/shell.spec.ts` and `apps/web/src/components/primitives.test.tsx`.
- Visually verified at 360×800, 768×1024, 1280×800, and 1440×900 with zero browser console errors.

## R2 · Authentication, Onboarding and Profile

- Implemented session boundary and strict account isolation (`apps/web/src/auth/SessionContext.tsx`, `apps/web/src/auth/errors.ts`): wraps `TwiggyTransport` (`session`, `onSession`, `signIn`, `signUp`, `signOut`, `requestReset`, `profile`, `saveProfile`, `addresses`, `addAddress`, `replaceAddress`, `archiveAddress`, `cart`), tracks monotonic `sessionGeneration`, aborts in-flight requests via `AbortController`, ignores late responses from superseded accounts, and clears profile, addresses, cart, and preview-invalidation counters on every logout or account transition.
- Implemented protected route resolution (`apps/web/src/navigation/router.ts`, `apps/web/src/navigation/routes.ts`, `apps/web/src/app/GenieApp.tsx`): blocks protected views (`/chat`, `/profile`, `/orders`, `/settings/mcp`) while session/profile are loading, redirects anonymous users to `/login`, locks `verificationPending` users on `/verify`, enforces `/setup` on `PROFILE_REQUIRED` or missing `addressId`, and fails closed on non-`PROFILE_REQUIRED` profile errors with explicit retry/sign-out controls.
- Implemented accessible auth screens (`apps/web/src/auth/`): `AuthLayout`, `LoginScreen`, `SignupScreen`, `VerificationPendingScreen`, and `PasswordResetScreen` (with generic confirmation copy and explicit fail-closed recovery notice requiring a verified provider recovery session).
- Implemented onboarding and profile/address management (`apps/web/src/profile/`): `validation.ts` (derived strictly from `@twiggy/contracts` schemas), `AddressForm.tsx` (6 supported cities from `City.options`, consent-based browser geolocation with manual fallback and coordinate bounds validation), `PreferencesForm.tsx` (4 diets, 7 allergens, nullable vs `₹0` INR budget, pre-save review summary), `SetupScreen.tsx` (2-step address-then-profile v0 creation), and `ProfileScreen.tsx` (versioned profile edits, stale `VERSION_CONFLICT` draft-preserving recovery, reload, address list/add/edit/archive with active-address archive protection).
- Added validated development-only R2 scenarios (`apps/web/src/dev/r2Scenarios.ts`, `apps/web/src/dev/Demo.tsx`) preserving the default R1 `M02` smoke view at `/` while exposing `m01`, `profile-edit`, `stale-conflict`, `reset`, and `isolation` via `?devScenario=` or the dev selector. Production `apps/web/src/main.tsx` remains fail-closed with zero dev/fixture imports.
- Added unit tests (`apps/web/src/auth/auth.test.tsx`, `apps/web/src/profile/profile.test.tsx`) and interactive Playwright tests (`tests/browser/auth-profile.spec.ts`); verified `pnpm lint`, `pnpm typecheck`, `pnpm test` (51/51), `pnpm test:contracts` (29/29), `pnpm build`, and all 16 Playwright browser tests via `/repl/tools/bin/chromium`, plus visual screenshot checks across desktop and mobile viewports.

## R2.1 · Session Isolation Correction

- **Discovered issues**:
  1. `signIn` and `signUp` advanced `generationRef` and applied their returned `Session` after awaiting the transport without checking whether a newer auth operation or authoritative `onSession` transition had superseded them.
  2. `internalAuthOpRef` indiscriminately suppressed all `onSession` events while `signIn`/`signUp`/`signOut` were pending (reproduced by `tests/browser/session-isolation.spec.ts` Test 1 failing against `a3b3f9d` because an authoritative Account B `onSession` transition during `signIn(A)` was dropped).
  3. Account-scoped async methods (`saveProfile`, `addAddress`, `replaceAddress`, `archiveAddress`, `loadAddresses`, `loadCart`) returned stale account results (or resolved silently) when superseded instead of rejecting with `{ kind: "aborted" }`.
  4. `<SetupScreen />` and `<ProtectedWorkspace />` were not keyed by `sessionGeneration`, allowing account-scoped local UI drafts to survive direct account transitions; late responses after unmount were not guarded by a disposal flag.
- **Correction**:
  - Extracted a pure session lifecycle controller (`apps/web/src/auth/sessionStore.ts`) wired into `SessionProvider` via `useSyncExternalStore`, using monotonic `authOpSeq` + `sessionGeneration` guards, separate auth/account `AbortController` sets, a `disposed` unmount flag, non-discarding deduplicated `onSession` handling, and `{ kind: "aborted" }` rejection on every superseded or disposed async call.
  - Keyed `<SetupScreen />` and `<ProtectedWorkspace />` by `sessionGeneration` in `apps/web/src/app/GenieApp.tsx` and ignored `isAbortedError(err)` across all auth and profile screen callers.
- **Regression evidence**:
  - Added 7 deterministic deferred-promise Vitest tests (`apps/web/src/auth/session-isolation.test.ts`) using an `AbortSignal`-ignoring transport and 5 interactive Playwright browser tests (`tests/browser/session-isolation.spec.ts`, dev-only `apps/web/src/dev/raceHarness.ts`).
  - Verified `pnpm lint` (62 files, 0 warnings), `pnpm typecheck`, `pnpm test` (58/58: 51 baseline + 7 new), `pnpm test:contracts` (29/29), `pnpm build`, `git diff --check`, and 21/21 Playwright browser tests (16 baseline + 5 new) via `/repl/tools/bin/chromium`.

## R3 · Genie Chat and Streaming Experience

- **Session preflight fixes**:
  - Guarded `requestReset` in `apps/web/src/auth/sessionStore.ts` with `authOpSeq` so superseded password-reset requests reject with `{ kind: "aborted" }`.
  - Made `SessionController.start()` safe after `dispose()` for React StrictMode double-effect mounts while keeping `generation` and `authOpSeq` monotonic.
  - Added version-monotonic `applyCartSnapshot(snapshot, expectedGeneration)` and exposed `transport` + `createId` on `SessionContextValue` so chat stays strictly inside the existing session boundary.
- **Stream reducer, controller & recovery** (`apps/web/src/chat/streamReducer.ts`, `apps/web/src/chat/chatController.ts`):
  - Validates all 10 frozen `Frame` variants (`started`, `tool_started`, `tool_finished`, `delta`, `cart`, `preview`, `question`, `order`, `error`, `done`) via `Frame.safeParse`.
  - Enforces `started` first (`seq === 1`, matching `requestId`/`conversationId`), contiguous `seq`, `turnId` correlation, exact-duplicate ignoring, conflicting-duplicate rejection, `tool_started`/`tool_finished` matching, ordered delta concatenation, and terminal prompt consistency.
  - Handles interrupted streams (EOF before/after `started`, malformed frames, sequence gaps, `TURN_ALREADY_ACCEPTED`, `TURN_BUSY`, `VERSION_CONFLICT`, `Stop waiting`) strictly through documented read reconciliation (`lookupTurn` with bounded transient `NOT_FOUND` polling + `conversation` with bounded pending polling + `cart` on conflict codes) — never automatically replaying `POST /chat/turns`.
  - Enforces one active turn per conversation, preserves drafts on recoverable pre-stream failures, binds `replyTo` when a server prompt is active, invalidates pending prompts on same-account profile/address changes, and ignores all late frames/reads after disposal even when `AbortSignal` is ignored.
- **Kitchen Notebook chat UI & routing** (`apps/web/src/chat/ChatWorkspace.tsx`, `RecommendationCard.tsx`, `ToolTraceList.tsx`, `apps/web/src/navigation/router.ts`, `apps/web/src/app/GenieApp.tsx`):
  - Implemented `/chat` and `/chat/:conversationId` (UUID-validated) restoration without duplicating turns or replaying messages.
  - Added first-use empty state with clickable example prompts using the real submission path, compact expandable tool traces, INR-formatted read-only recommendation cards (clearly noting cart selection arrives in R4), clarification callouts, polite `aria-live` status announcements, smart scroll preservation, and plain-text rendering (zero `dangerouslySetInnerHTML`).
  - Polished 360px mobile header layout in `AppShell.tsx` and subtitle word-wrapping in `ChatWorkspace.tsx` after visual screenshot inspection.
- **Dev-only scenario instructions** (`pnpm dev:web:mock`, excluded from production bundle):
  - `/?devScenario=r3-m02` — M02 vegetarian recommendation (`Suggest a vegetarian dish`)
  - `/?devScenario=r3-m02-empty` — M02 empty results (`Dinner under ₹50`)
  - `/?devScenario=r3-m02-clarify` — M02 clarification + follow-up (`Something nice` → `Mild South Indian`)
  - `/?devScenario=r3-m03-allergen` — M03 allergen conflict + cart reconciliation (`Add Lemon Rice (Regular)`)
  - `/?devScenario=r3-m03-budget` — M03 budget conflict + cart reconciliation (`Add two Mysore Masala Dosas`)
  - `/?devScenario=r3-m07-provider` — M07 provider unavailable (`Show dinner`)
  - `/?devScenario=r3-m07-lost` — M07 lost `started` frame → `lookupTurn` → `conversation` (`Show dinner`)
  - `/?devScenario=r3-m07-partial` — M07 partial stream after `started` → `conversation` (`Show dinner`)
  - `/chat/00000000-0000-4000-8000-000000000005?devScenario=r3-restore` — existing `/chat/:conversationId` restoration
  - Toggle `Slow stream (350ms)` in the dev bar to observe live streaming and tool-call progress.
- **Verification**:
  - `pnpm install --frozen-lockfile`, `pnpm lint` (70 files, 0 warnings), `pnpm typecheck`, `pnpm test` (69/69: 58 prior + 2 preflight + 9 new R3), `pnpm test:contracts` (29/29), `pnpm build` (production bundle clean), `git diff --check`, and 27/27 Playwright browser tests (21 prior + 6 new R3) via `/repl/tools/bin/chromium`.

## R4 · Cart and Checkout

- **Section 2 checkout-safety preflight corrections** (`apps/web/src/chat/streamReducer.ts`, `apps/web/src/chat/chatController.ts`, `apps/web/src/dev/r3Scenarios.ts`, `apps/web/src/chat/preflight.test.ts`):
  - Bound incoming `started.payload.version` to the submitted conversation version (`expectedVersion ?? 0`) and enforced exact finalized-turn progression (`done.payload.version === startedVersion + 1`), rejecting unfinished tools at `done`, failed turns marked `done`, and `error.requestId` mismatches.
  - Fixed lost-before-`started` recovery on existing conversations: always calls `lookupTurn(requestId)` first and verifies `conv.turns` contains the submitted `requestId`, keeping `status: "unknown"` if unverified instead of treating a stale conversation snapshot as completion.
  - Treated ambiguous transport failures (`offline`, `interrupted`, `invalid_response`, `unknown`, retryable API failures) as uncertain outcomes reconciled via read paths without ever automatically replaying `POST /chat/turns`.
  - Added a synchronous `inFlight` single-flight guard held across stream finalization and post-conflict `cart()` reconciliation for both text and typed action submissions.
  - Ensured intermediate `preview` frames, historical `promptSnapshot` entries, and invalidated previews can never enable checkout approval; tracked a monotonic `invalidationEpoch` so late stream completions cannot resurrect a preview invalidated mid-stream by profile, address, cart, or session changes.
  - Corrected misleading mock clarification wording in `apps/web/src/dev/r3Scenarios.ts` (`"Mild South Indian"` → `"South Indian"`, matching `dosa.spiceLevel === 4`).
- **Cart experience** (`apps/web/src/cart/CartPanel.tsx`, `apps/web/src/cart/formatters.ts`, `apps/web/src/chat/RecommendationCard.tsx`, `apps/web/src/app/GenieApp.tsx`):
  - Lifted single-flight `ChatController` into `ProtectedWorkspace` (keyed by `sessionGeneration`) so chat transcript, desktop sticky cart panel, and mobile cart drawer share one authoritative state and lock.
  - Implemented server-authoritative cart panel with item quantities/prices, cart version badge, INR totals, budget cap & remaining/over-budget readout, dietary/allergen summary, violations banner, and typed actions (`select`, `setQuantity`, `remove`, `swap`, `review`) with zero optimistic mutations.
- **Checkout review & two-stage high-value confirmation** (`apps/web/src/checkout/CheckoutReviewCard.tsx`, `apps/web/src/checkout/OrderConfirmedCard.tsx`, `apps/web/src/chat/ChatWorkspace.tsx`):
  - Renders `CheckoutReviewCard` exclusively from authoritative current `chat.prompt` (`FirstPrompt` in `Review` or `ExtraPrompt` in `Extra`) with restaurant, items, exact INR total, delivery address/ETA, dietary/allergen/budget summary, live expiry status, and explicit Approve / Decline / Edit cart controls.
  - Enforces exact ₹2,000 threshold (`200000` paise → `requiresExtra: false`, single-stage approval) and above-₹2,000 two-stage confirmation (`requiresExtra: true`: Stage 1 opens Stage 2 without showing placement success; Stage 2 verifies distinct `ref` and identical `preview`, repeats exact payable amount, and requires a separate user gesture).
  - Never exposes `confirmationId` as a user-submitted parameter; renders `OrderConfirmedCard` only after receiving an authoritative `order` frame in `Tracking` state.
  - Handles expired previews, stale cart versions, and profile/address invalidation by disabling approval and offering `Request fresh review`.
- **Dev-only R4 scenarios** (`apps/web/src/dev/r4Scenarios.ts`, `apps/web/src/dev/Demo.tsx`, excluded from production bundle, all validated with `validateScript(script, now)`):
  - `r4-cart-select`, `r4-m03-budget`, `r4-m04-swap-remove`, `r4-m04-quantity`, `r4-m05-checkout`, `r4-m05-decline`, `r4-m05-expired`, `r4-m05-stale`, `r4-m06-high-value`, `r4-exact-2000`, `r4-checkout-interrupted`, `r4-profile-invalidation`.
- **Verification**:
  - `pnpm install --frozen-lockfile`, `pnpm lint` (78 files, 0 warnings), `pnpm typecheck`, `pnpm test` (82/82: 69 prior + 6 preflight + 7 R4 checkout), `pnpm test:contracts` (29/29), `pnpm build` (production bundle clean), `git diff --check`, and 32/32 Playwright browser tests (27 prior + 5 R4) via `/repl/tools/bin/chromium`. Visually verified at 1280×800 and 360×800 with zero browser console errors.

## R5 · Order Management, Live Tracking, Cancellation, MCP Access

- **Recovery-safety preflight** (`apps/web/src/chat/chatController.ts`, `streamReducer.ts`, `preflight.test.ts`):
  - Reconciles uncertain cart/order mutations from authoritative conversation, cart, order, and history reads without replaying submissions.
  - Verifies restored conversation identity plus the original request/turn before resolving uncertain sends; restored or invalidated prompts cannot restore checkout approval.
  - Rejects mismatched order frames, mismatched cancellation targets, stale cancellation confirmation, and a second cancellation request while a different cancellation review remains active.
  - Preserves single-flight submission and invalidates checkout previews when an external cart snapshot arrives during a stream.
- **Order history and details** (`apps/web/src/orders/`, `navigation/`, `GenieApp.tsx`):
  - Added protected `/orders` and UUID-validated `/orders/:orderId` routes using only `orders()` and `order()` transport operations.
  - Displays newest-first order history with cursor pagination and ID deduplication, authoritative restaurant/item/quantity/price/total/address/status/time/ETA details, loading/empty/error/retry states, and return navigation.
  - Added order tracking navigation from order confirmation. Obsolete page responses and tracker state are discarded on navigation, session-generation changes, logout, and account disposal.
- **Live tracking** (`apps/web/src/orders/orderTracker.ts`, `OrderTrackingTimeline.tsx`):
  - Shares one per-order tracker registry between chat and detail views; validates frozen `StatusEvent` values and exact status transitions, deduplicates repeated events, and reconciles malformed events, conflicting duplicates, gaps, and invalid transitions from authoritative order snapshots.
  - Resumes `events(orderId, afterSeq)` at the latest accepted sequence, refreshes the order after interrupted streams, retries with bounded 1–30 second exponential backoff, and polls authoritative snapshots every five seconds after reconnect attempts are exhausted.
  - Shows connected/reconnecting/disconnected states, renders all six server statuses, and stops streams/timers on terminal status or when the final subscriber leaves.
- **Cancellation** (`apps/web/src/checkout/CancelReviewCard.tsx`, `OrderDetailScreen.tsx`):
  - Uses typed `requestCancel`, `confirmCancel`, and `decline` actions. An order detail page can request cancellation without an existing conversation.
  - Displays an order-specific review and requires a separate confirmation gesture bound to the current cancellation prompt, conversation version, and order ID.
  - Offers cancellation only for `PLACED` or `ACCEPTED` status; prevents a prompt for one order from exposing cancellation controls on another order.
  - Refreshes authoritative order state after `TOO_LATE` and other rejected outcomes, shows success only for an authoritative `CANCELLED` order, and never restores cart contents.
- **MCP access** (`apps/web/src/mcp/McpSettingsScreen.tsx`):
  - Replaced the placeholder with documented `/mcp` endpoint and connection instructions, grant metadata/expiry, explicit issuance, one-time token display/copy/dismissal, and confirmed revocation.
  - Keeps raw tokens in component-local state only; never stores them, uses them for browser authentication, calls MCP from the browser, or retries ambiguous issuance. Unmount/session-generation guards discard late results and clear displayed tokens.
- **M08/M09 scenarios and regressions** (`apps/web/src/dev/r5Scenarios.ts`, `r5Scenarios.test.ts`, `orders/orderTracker.test.ts`, `tests/browser/orders-mcp.spec.ts`):
  - Added validated `r5-orders`, `r5-gap-recovery`, `r5-cancel`, `r5-cancel-decline`, `r5-cancel-other-order`, `r5-too-late`, `r5-mcp`, and `r5-mcp-expired-error` scenarios for history/pagination, stream recovery, cancellation, grant lifecycle/expiry/failure, and late-grant-after-logout.
  - Regression coverage includes terminal cleanup, exact/conflicting duplicate handling, sequence recovery, polling, invalid transitions, stale/mismatched order snapshots, no-conversation cancellation, stale/duplicate cancellation gestures, and interrupted checkout/cart reconciliation.
  - Production `apps/web/src/main.tsx` remains fail-closed and does not import development scenarios or fixtures.
- **Visual and accessibility verification**:
  - Checked representative history, order-detail/tracking, and MCP screens at 360×800 and 1280×800. No horizontal overflow or browser console errors appeared. Playwright also exercised keyboard-operable copy/revoke controls, cancellation confirmation, status live regions, and logout token isolation.
- **Verification**:
  - `pnpm install --frozen-lockfile` passed without lockfile changes; `pnpm lint`, `pnpm typecheck`, `pnpm test` (99/99), `pnpm test:contracts` (29/29), `pnpm build`, and `git diff --check` passed.
  - The complete Playwright suite passed (40/40). Replit's preinstalled `/repl/tools/bin/chromium` was used through a temporary, untracked Playwright config because the bundled browser is incompatible with this NixOS environment; no project config or dependency was changed.
- **R5 gate and remaining scope**:
  - R5 frontend gate: **GO**, pending owner review. Frozen contracts revision 1 tree hash remains `b8754f1a49500c788b09af13dab29243d4538d0b`; only frontend-owned files changed.
  - Real backend/MCP behavior and integrated Phase 05 are not certified by fixture-based tests; Phase 05B/integration remains separate. No R6 work was started.
