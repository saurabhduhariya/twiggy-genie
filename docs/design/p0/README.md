# P0 browser verification

27 December 2026 · Local changes on `cd5e501` · [Original audit](../TWIGGY_UI_UX_AUDIT.md) · [Browser contract](../../parallel/FRONTEND-HANDOFF-CONTRACT.md)

These are captures of the changed web application in Chromium. The production bundle used fixture authentication, scripted responses, simulated deliveries and disposable PostgreSQL. External requests were intercepted. The token input has an additional solid screenshot mask. The audit’s original captures and proposed designs remain separate.

## What changed

|Area|Evidence and outcome|
|---|---|
|S · Shared controls|Primary white on #075B4E gives 8.03:1 contrast. Destructive white on #A32424 gives 7.41:1. The browser suite checks all four variants on paper and white through focus, hover, press, loading and disabled states.|
|B · Orders|[Empty history](empty-1280.jpg), [order history](orders-1440.jpg), [cancellation review](cancel-390.jpg). Shared buttons make the reversible and destructive choices distinct. Tracking step labels now use opaque 12 px type.|
|F · Navigation and chat|[First recommendations](results-360.jpg), [review after opening the mobile cart](handoff-360.jpg). Browser Back recovered a 330 px reading offset. A successful Review moved focus to the restaurant heading at all five widths. A rejected review left the drawer open and actionable. A saved cart can lead to the composer without sending a turn.|
|T · MCP access|[Token issuance](token-360.jpg), [revocation](revoke-768.jpg). On a 360 × 800 viewport Copy starts at y=332 and is fully visible. Verified masking, reveal, manual selection on clipboard denial, delayed completion after dismissal, expiry and explicit revocation. Dismissing a token cannot erase a previous clipboard copy.|
|A · Addresses|[Combined review](switch-360.jpg). Adding a destination leaves the active address unchanged. Explicitly saving the new destination together with a ₹750 draft invalidated the old review. The next review contained the new address. A failed map load blocked pin confirmation and preserved entered text.|
|Q · Regression fixes|A version refresh no longer remounts the preference fields with the server value before conflict resolution. Changing account during a stream clears the previous resource URL. The location remains available through the desktop cart description and mobile drawer. A simulated Photon 503 now has separate fallback coverage. The happy path uses an empty lookup response and retains the strict console check.|

## Measurements

Positions are CSS pixels from the viewport top, rounded to the nearest pixel. The first result was measured before any manual scrolling. Review positions reflect the cart handoff after a budget rejection. The flows at 360 and 1280 included a clarification turn.

|Viewport|Genie scroll after setup|First dish y|Copy token y|Review heading y|axe scans|
|---|---:|---:|---:|---:|---:|
|360 × 800|0|258|332|128|18|
|390 × 844|0|257|376|128|13|
|768 × 1024|0|233|550|279|13|
|1280 × 800|0|234|435|128|17|
|1440 × 900|0|233|535|154|12|

All 99 measured page states fit the viewport width. The final 73 axe-core scans reported zero automatic violations across the WCAG 2.0, 2.1 and 2.2 A/AA tags used in the audit. The scans included sign-in, setup, Genie, MCP access, issuance, revocation, recommendations, checkout, budget feedback, cart handoff, cancellation and history at each width. Selected widths also covered mobile navigation, location failure, empty history, clarification, profile and switching address.

Axe returned incomplete checks for contrast on 12 scans with overlays or maps and for visible label versus accessible name on 11 scans involving cart or map controls. These still need manual accessibility review. Chromium checks cannot establish WCAG conformance, screen reader usability, live provider behavior or device-specific clipboard and virtual keyboard behavior. No P1 design changes or release approval are implied.
