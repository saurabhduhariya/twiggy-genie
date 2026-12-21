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
