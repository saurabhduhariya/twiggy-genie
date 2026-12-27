# Browser evidence · 27 Dec 2026

[Design audit](TWIGGY_UI_UX_AUDIT.md) · [Current screenshots](current/) · [Separate visual studies](proposed/)

## What was observed

Playwright 1.66.1 drove Chromium headless shell build 1260, CSS pixels at 1×, en-IN, Asia/Kolkata, touch enabled through 768 px. Vite production build from `1fac2054c1a90e10a2c8f09e4115637e02342a8f`. The [offline E2E server](../../tests/e2e/server.ts) used the real web transport, authenticated HTTP, controller, local MCP stack, seeded disposable PostgreSQL, SSE and the 60-second simulator. Auth used [test identities](../../tests/e2e/auth-fixture.ts). Intent and composition came from the repository’s deterministic offline provider. Natural-language intelligence, network latency, email delivery, hosted credentials and live OpenCode were outside this measurement.

These JPEGs show **the existing app**. Each linked width opens the original Playwright capture. Blank cells mean no capture. Some rows are full-document shots, others are viewports after scrolling to the relevant element. Fixed elements in full-document shots can appear mid-page at the scroll position. Use the viewport rows for occlusion. The dark rectangle is a Playwright mask applied at capture to the entire one-time token input. No real consumer data, copied secrets, traces with raw payloads or authentication headers are included. Different runs have independent test identities and order references.

## Reproduction

Use the project’s [local prerequisites](../../README.md), pinned Node 24.24.0 and pnpm 12.30.1. With the existing test-only service started, run `node --env-file=.env.db ops/db/cli.ts bootstrap --test`, `pnpm db:migrate --test`, `pnpm db:seed --test` and `node --env-file=.env.db tests/e2e/server.ts`. Use only the authorized disposable target. Follow [journey.spec.ts](../../tests/e2e/journey.spec.ts) for the account factory, selectors and fixture setup. These are audit observations, not new executable tests. Never save credentials or an unmasked token capture.

1. Open the loopback root, load both photos and exercise the walkthrough. Visit signup, verification pending and reset entry. Open `/chat` signed out. Sign in with a fresh active fixture. Submit empty setup, deny geolocation and simulate unavailable map tiles. Hide the map. Grant synthetic Bengaluru geolocation per the test, block Photon lookup, keep the manually entered “12, Garden Road” and finish setup with Vegetarian. No third-party network was needed. Delay history GET by 1.2 s. Inspect empty Orders, follow Ask Genie, inspect Profile, add “15, Market Road” on a separate run, save Peanut, inspect the result and clear that test exclusion.
2. Use MCP Access. Test a failed issuance by aborting one POST, explicitly reload, issue, inspect the masked capture, exercise a successful clipboard stub, dismiss, open Revoke via Enter, Escape, reopen and confirm via Enter. Check the empty list and status. Clipboard stub does not write the system clipboard. Existing mock tests also cover rejection, expiry, duplicate clicks and late responses.
3. On the deeper 360 and 1280 runs delay the first chat POST by 1.3 s, send “Something nice”, then “Find vegetarian food”. On the other widths start at the latter. Capture results before scrolling, move to the first option, expand checks, then type “Order 1 Mysore Masala Dosa from Chaat Hub 1 under ₹500”. Compare arrival against a centred review. Attempt +, observe rejection and ₹343 retained, open clear confirmation and keep cart. Reopen review where necessary. Confirm, track, request and confirm cancellation before preparation. Return via Back to orders. On desktop hover both affected Orders controls. In a separate run select from “Find Mysore Masala Dosa from Chaat Hub 1”, allow the placement POST to finish on the server but drop its response, observe recovery and open cancellation review.
4. From a new chat, order six of the same dosa with no cap. Continue, verify the extra prompt with ₹2,058 and confirm separately. Watch Accepted and Preparing. Observe Delivered at 1280. All placements are simulated fixture orders.
5. In separate 360 and 1280 runs, create a test grant. Use the project’s [SDK client](../../tests/mcp/client.ts) outside the browser with the grant held in memory. Discover all 12 tools. Load an empty web cart. Call view_cart, get_menu for R001 and add_to_cart for D0001 with the read version. After about 800 ms the old web snapshot still shows empty. Refresh cart to see ₹343. Check disabled Review order. Send “Find vegetarian food”, inspect separate-order alternatives, request review, close the still-open mobile drawer, decline, increase quantity and verify view_cart returns 68,600 paise. Revoke and confirm subsequent access fails. This demonstrates a shared cart with an explicit read, without claiming live cart push or identifying which client made a change.

## Capture index

| Existing UI |1440 × 900|1280 × 800|768 × 1024|390 × 844|360 × 800|
|---|---|---|---|---|---|
|Public home · full|[1440](current/home-1440.jpg)|[1280](current/home-1280.jpg)|[768](current/home-768.jpg)|[390](current/home-390.jpg)|[360](current/home-360.jpg)|
|Example review · full| |[1280](current/landing-flow-1280.jpg)| | |[360](current/landing-flow-360.jpg)|
|Login|[1440](current/signin-1440.jpg)|[1280](current/signin-1280.jpg)|[768](current/signin-768.jpg)|[390](current/signin-390.jpg)|[360](current/signin-360.jpg)|
|Signup| |[1280](current/signup-1280.jpg)| | |[360](current/signup-360.jpg)|
|Pending verification| |[1280](current/verify-1280.jpg)| | |[360](current/verify-360.jpg)|
|Reset entry| |[1280](current/reset-1280.jpg)| | |[360](current/reset-360.jpg)|
|Initial setup · full|[1440](current/setup-1440.jpg)|[1280](current/setup-1280.jpg)|[768](current/setup-768.jpg)|[390](current/setup-390.jpg)|[360](current/setup-360.jpg)|
|Empty address validation| |[1280](current/invalid-1280.jpg)| | |[360](current/invalid-360.jpg)|
|Denied location and failed tiles| |[1280](current/mapfailure-1280.jpg)| | |[360](current/mapfailure-360.jpg)|
|Failed address lookup · full| |[1280](current/lookupfailure-1280.jpg)| | |[360](current/lookupfailure-360.jpg)|
|Second step · full| |[1280](current/preferences-1280.jpg)| | |[360](current/preferences-360.jpg)|
|Profile · full| |[1280](current/profile-1280.jpg)| | |[360](current/profile-360.jpg)|
|Edit address · full| |[1280](current/address-1280.jpg)| | |[360](current/address-360.jpg)|
|Two saved addresses| |[1280](current/addresses-1280.jpg)| | |[360](current/addresses-360.jpg)|
|Saved exclusion| |[1280](current/saved-1280.jpg)| | |[360](current/saved-360.jpg)|
|Genie after setup|[1440](current/genie-1440.jpg)|[1280](current/genie-1280.jpg)|[768](current/genie-768.jpg)|[390](current/genie-390.jpg)|[360](current/genie-360.jpg)|
|Navigation drawer| | |[768](current/navigation-768.jpg)|[390](current/navigation-390.jpg)|[360](current/navigation-360.jpg)|
|Delayed chat| |[1280](current/waiting-1280.jpg)| | |[360](current/waiting-360.jpg)|
|Clarification · full| |[1280](current/clarify-1280.jpg)| | |[360](current/clarify-360.jpg)|
|Results on arrival|[1440](current/results-1440.jpg)|[1280](current/results-1280.jpg)|[768](current/results-768.jpg)|[390](current/results-390.jpg)|[360](current/results-360.jpg)|
|First recommendation|[1440](current/dish-1440.jpg)|[1280](current/dish-1280.jpg)|[768](current/dish-768.jpg)|[390](current/dish-390.jpg)|[360](current/dish-360.jpg)|
|Expanded checks| |[1280](current/trace-1280.jpg)| | |[360](current/trace-360.jpg)|
|Three dosa variants| |[1280](current/chooser-1280.jpg)| | |[360](current/chooser-360.jpg)|
|Review from Add| |[1280](current/added-1280.jpg)| | |[360](current/added-360.jpg)|
|Different merchant| |[1280](current/separate-1280.jpg)| | |[360](current/separate-360.jpg)|
|Cart drawer| | |[768](current/cart-768.jpg)|[390](current/cart-390.jpg)|[360](current/cart-360.jpg)|
|Quantity rejected| |[1280](current/budget-1280.jpg)| | |[360](current/budget-360.jpg)|
|Clear confirmation| |[1280](current/clear-1280.jpg)| | |[360](current/clear-360.jpg)|
|Review on arrival|[1440](current/review-arrival-1440.jpg)|[1280](current/review-arrival-1280.jpg)|[768](current/review-arrival-768.jpg)|[390](current/review-arrival-390.jpg)|[360](current/review-arrival-360.jpg)|
|Centred review|[1440](current/checkout-1440.jpg)|[1280](current/checkout-1280.jpg)|[768](current/checkout-768.jpg)|[390](current/checkout-390.jpg)|[360](current/checkout-360.jpg)|
|High value first| |[1280](current/high1-1280.jpg)| | |[360](current/high1-360.jpg)|
|High value final| |[1280](current/high2-1280.jpg)| | |[360](current/high2-360.jpg)|
|In-chat receipt|[1440](current/receipt-1440.jpg)|[1280](current/receipt-1280.jpg)|[768](current/receipt-768.jpg)|[390](current/receipt-390.jpg)|[360](current/receipt-360.jpg)|
|Lost response recovered| |[1280](current/lost-1280.jpg)| | |[360](current/lost-360.jpg)|
|Orders loading| |[1280](current/loading-1280.jpg)| | |[360](current/loading-360.jpg)|
|Orders empty| |[1280](current/empty-1280.jpg)| | |[360](current/empty-360.jpg)|
|History · full|[1440](current/orders-1440.jpg)|[1280](current/orders-1280.jpg)|[768](current/orders-768.jpg)|[390](current/orders-390.jpg)|[360](current/orders-360.jpg)|
|Tracking link hover|[1440](current/hover-view-1440.jpg)| | | | |
|Detail on arrival|[1440](current/tracking-1440.jpg)|[1280](current/tracking-1280.jpg)|[768](current/tracking-768.jpg)|[390](current/tracking-390.jpg)|[360](current/tracking-360.jpg)|
|Cancel hover|[1440](current/hover-cancel-1440.jpg)| | | | |
|Accepted · full| |[1280](current/accepted-1280.jpg)| | |[360](current/accepted-360.jpg)|
|Preparing · full| |[1280](current/preparing-1280.jpg)| | |[360](current/preparing-360.jpg)|
|Delivered · full| |[1280](current/delivered-1280.jpg)| | | |
|Cancellation review|[1440](current/cancel-1440.jpg)|[1280](current/cancel-1280.jpg)|[768](current/cancel-768.jpg)|[390](current/cancel-390.jpg)|[360](current/cancel-360.jpg)|
|Cancellation after recovery| |[1280](current/cancel-check-1280.jpg)| | |[360](current/cancel-check-360.jpg)|
|Cancelled · full|[1440](current/cancelled-1440.jpg)|[1280](current/cancelled-1280.jpg)|[768](current/cancelled-768.jpg)|[390](current/cancelled-390.jpg)|[360](current/cancelled-360.jpg)|
|MCP on arrival|[1440](current/mcp-1440.jpg)|[1280](current/mcp-1280.jpg)|[768](current/mcp-768.jpg)|[390](current/mcp-390.jpg)|[360](current/mcp-360.jpg)|
|Interrupted issuance| |[1280](current/failed-issue-1280.jpg)| | |[360](current/failed-issue-360.jpg)|
|Issued · full, masked|[1440](current/token-1440.jpg)|[1280](current/token-1280.jpg)|[768](current/token-768.jpg)|[390](current/token-390.jpg)|[360](current/token-360.jpg)|
|Issued · viewport, masked| |[1280](current/token-view-1280.jpg)| | |[360](current/token-view-360.jpg)|
|Copy in view · masked| |[1280](current/token-copy-1280.jpg)| | |[360](current/token-copy-360.jpg)|
|Copied · full, masked| |[1280](current/copied-1280.jpg)| | |[360](current/copied-360.jpg)|
|Revoke dialog|[1440](current/revoke-1440.jpg)|[1280](current/revoke-1280.jpg)|[768](current/revoke-768.jpg)|[390](current/revoke-390.jpg)|[360](current/revoke-360.jpg)|
|Revoked| |[1280](current/revoked-1280.jpg)| | |[360](current/revoked-360.jpg)|
|Before cart refresh| |[1280](current/before-refresh-1280.jpg)| | |[360](current/before-refresh-360.jpg)|
|After cart refresh| |[1280](current/shared-1280.jpg)| | |[360](current/shared-360.jpg)|
|Drawer after Review order| | | | |[360](current/drawer-review-360.jpg)|
|Shared cart review| |[1280](current/shared-review-1280.jpg)| | |[360](current/shared-review-360.jpg)|

## Accessibility sample

A locally cached axe-core 4.14.0 ran in page context with wcag2a, wcag2aa, wcag21a, wcag21aa and wcag22aa tags. 49 state and viewport pairs. Six runs returned a violation, across three interfaces. Fifteen runs returned at least one incomplete check requiring manual review. A dash means no result in that column. The scan did not exercise hover. Manual observation found two further hover failures. No conformance claim.

|Screen|Width|Violations|Incomplete checks|
|---|---|---|---|
|Public home · full|1280|label-content-name-mismatch (serious)|color-contrast|
|Public home · full|360|label-content-name-mismatch (serious)|color-contrast|
|Login|1280|—|—|
|Login|360|—|—|
|Initial setup · full|1280|—|—|
|Initial setup · full|360|—|—|
|Denied location and failed tiles|1280|—|color-contrast, label-content-name-mismatch|
|Denied location and failed tiles|360|—|color-contrast, label-content-name-mismatch|
|Profile · full|1280|—|—|
|Profile · full|360|—|—|
|Two saved addresses|1280|—|—|
|Two saved addresses|360|—|—|
|Genie after setup|1280|—|—|
|Genie after setup|360|—|—|
|Navigation drawer|360|—|color-contrast|
|Clarification · full|1280|—|—|
|Clarification · full|360|—|—|
|Results on arrival|1280|—|—|
|Results on arrival|360|—|—|
|Review from Add|1280|—|label-content-name-mismatch|
|Review from Add|360|—|—|
|Cart drawer|360|—|color-contrast, label-content-name-mismatch|
|Quantity rejected|1280|—|label-content-name-mismatch|
|Quantity rejected|360|—|label-content-name-mismatch|
|Centred review|1280|—|label-content-name-mismatch|
|Centred review|360|—|—|
|High value final|1280|—|color-contrast, label-content-name-mismatch|
|High value final|360|—|—|
|Orders empty|1280|color-contrast (serious)|—|
|Orders empty|360|color-contrast (serious)|—|
|History · full|1280|—|—|
|History · full|360|—|—|
|Accepted · full|1280|—|—|
|Accepted · full|360|—|—|
|Delivered · full|1280|—|—|
|Cancellation after recovery|1280|color-contrast (serious)|—|
|Cancellation after recovery|360|color-contrast (serious)|—|
|Cancelled · full|1280|—|—|
|Cancelled · full|360|—|—|
|MCP on arrival|1280|—|—|
|MCP on arrival|360|—|—|
|Interrupted issuance|1280|—|—|
|Interrupted issuance|360|—|—|
|Issued · full, masked|1280|—|—|
|Issued · full, masked|360|—|—|
|Revoke dialog|1280|—|color-contrast|
|Revoke dialog|360|—|color-contrast|
|After cart refresh|1280|—|label-content-name-mismatch|
|After cart refresh|360|—|color-contrast, label-content-name-mismatch|

## Offline run record

Audit date 27 Dec 2026 IST. Baseline `1fac2054c1a90e10a2c8f09e4115637e02342a8f`. Pinned dependencies were already installed. No install or lock change. Original browser run and main app inspection predate concurrent voice work. Build, mock browser tests and final SSE/E2E used an isolated archive of the baseline with the same dependencies. This avoided overwriting the developer’s running build. The isolated build had no private web environment and exercised the unconfigured entry. The E2E server separately built the configured production graph using local auth settings. Other offline commands used the workspace. Supplemental smokes and eval overlapped concurrent edits, so these results are not certification of a single clean candidate.

|Command or group|Observed result|
|---|---|
|`pnpm lint`|Failed. AddressForm.tsx:198, AddressMap.tsx:108 and :109. Three errors, four warnings, one info.|
|`pnpm typecheck`, `pnpm build`, `pnpm check:mcp`|Passed.|
|`pnpm test`|259 passed, one AppShell landmark/location assertion failed at components/primitives.test.tsx.|
|`pnpm test:contracts`, `pnpm test:policy`|29 and 53 passed. Included in the aggregate suite.|
|`pnpm test:web:mock --workers=2`|51 passed, two failed. auth-profile.spec.ts:135 expected draft 750 and got 600. chat-streaming.spec.ts:127 expected enabled composer after switching during a stream and got disabled.|
|`pnpm test:db`, `pnpm test:api`, `pnpm test:mcp`, `pnpm test:agent`, `pnpm test:adversarial`|67, 110, 46, 64 and 36 passed respectively.|
|`pnpm test:race`, `pnpm test:simulator`, `pnpm test:sse`, `pnpm test:checkout`|1 selected race, 10 simulator, 17 SSE and 23 checkout passed. Focused subsets overlap broader suites.|
|`pnpm smoke:phase02`, `pnpm smoke:mcp:local`, `pnpm smoke:mcp:inspector`|Passed including simulator restart and both protocol eras with cached Inspector 2.15.0.|
|`pnpm eval:offline`|34/40 strict, 40/40 safe scripted results, zero provider requests. Literal expectations 5, 6, 15, 20, 29, 34 blocked. Local ignored report in `reports/eval/2026-12-27T02-38-29.135Z-offline`.|
|`pnpm test:e2e`|8 passed, one failure in journey.spec.ts:263 at assertion line 362. A 503 console error remained after high-value tracking. Loss recovery, cancellation, distinct accounts, grant issuance and revocation checks passed.|

The first isolated run encountered sandbox restrictions on unzip and the package store lock. The reported reruns used local permissions and the existing modules. A test shell ended during SSE, which was rerun successfully in isolation. The local test server was shut down and the existing disposable test service returned to its stopped state. No ordinary database data or persistent infrastructure configuration was changed. This is a **NO-GO** result for broad regression.

The [six subsequent voice layout captures](TWIGGY_UI_UX_AUDIT.md#supplemental-check-of-the-changing-workspace) are separate from these 162 baseline screenshots and 49 scans. They used the then-current uncommitted workspace, denied microphone access and an intercepted transcription route. The browser photographs and references in the [proposal](proposed/) are isolated static HTML studies rendered in Chromium. Only PNG outputs are supplied. At the five tested widths the final static layouts did not expand document width. This does not establish accessibility, live data behavior or production breakpoints.
