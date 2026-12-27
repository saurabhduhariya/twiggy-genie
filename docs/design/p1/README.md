# P1 Open Menu verification

27 December 2026 · Local working tree on `6d742ba3c15eda97a9e8944af92ece2e5db13ea5` · [Audit and P1 checklist](../TWIGGY_UI_UX_AUDIT.md) · [Browser contract](../../parallel/FRONTEND-HANDOFF-CONTRACT.md#p1-open-menu-interactions)

The implementation follows the recommended [Open Menu direction](../proposed/genie-1440.png). These screenshots show the production web bundle in Chromium against the local HTTP service, with fixture authentication, scripted responses, simulated delivery and disposable PostgreSQL. The captures block external requests and mask the one-time credential. Cart, review and order values come from server responses.

## Walkthrough

|Area|What to check|
|---|---|
|Y, H, N · Entry and navigation|[Home](home-1440.jpg) · [Sign in](signin-390.jpg) · [Navigation](navigation-360.jpg). Shared local type, four signed-in destinations, one sign-out action and a header cart.|
|P · Setup and profile|[Address](setup-390.jpg) · [Preferences](preferences-360.jpg) · [Address switch](switch-360.jpg). Setup saves the address first. A destination change reviews the unsaved preferences with it.|
|G, V · Genie|[Desktop](genie-1440.jpg) · [Mobile](genie-390.jpg). Examples fill an editable draft. The composer names the transcription provider. The media test uses a simulated microphone, local playback stub and intercepted transcription response. It covers denial, unsupported recording, cancellation, a long Hindi transcript, editing, stopping playback and a thread change.|
|D · Recommendations|[First result](results-360.jpg) · [Comparison with a cart](menu-1440.jpg). Keep merchant boundaries and source order, label ratings separately, distinguish duplicate names and bind each action to the original ID and cart version.|
|C, E · Shared cart and recovery|[Mobile editor](editor-360.jpg) · [Budget refusal](budget-390.jpg) · [Waiting](waiting-360.jpg). The SDK added one dosa. The browser refreshed, continued into Genie and changed the quantity to two. A second SDK read verified the change and a stale edit failed.|
|R · Consent|[Review arrival](review-arrival-390.jpg) · [Decision](checkout-390.jpg) · [Desktop review](review-arrival-1440.jpg) · [Step one](first-360.jpg) · [Final confirmation](final-1440.jpg). The ₹2,000 fixture needs one approval. The ₹2,058 fixture repeats the details and requires a second gesture. Editing retires the prior review.|
|O · Orders|[Receipt](receipt-390.jpg) · [Cancellation](cancel-390.jpg) · [Cancelled order](cancelled-360.jpg) · [History](orders-1280.jpg). The delivery journey verifies six units, reconnects the event stream and reaches a delivery receipt. The cancellation journey checks the separate cancellation receipt.|
|M · Assistant access|[Setup](mcp-1440.jpg) · [Masked token](token-360.jpg) · [Revoke](revoke-768.jpg). Permissions precede creation. The SDK could no longer connect after revocation. The browser never called MCP.|

## U · Measurements

The first result is measured before scrolling. Review arrival and the scrolled decision are separate captures. Positions below are rounded CSS pixels from the viewport top. The 360 and 1280 px runs also cover location and profile recovery.

|Viewport|First dish|Copy token|Review arrival|Final confirmation|axe scans|
|---|---:|---:|---:|---:|---:|
|360 × 800|286|437|128|128|35|
|390 × 844|287|437|128|128|22|
|768 × 1024|289|399|128|128|22|
|1280 × 800|235|406|144|144|34|
|1440 × 900|236|500|144|144|21|

All 134 page measurements fit the viewport. Axe-core 4.14.0 reported zero automatic violations across 134 scans using WCAG 2.0, 2.1 and 2.2 A/AA tags. It returned incomplete contrast checks on 33 scans and incomplete visible-label comparisons on 14 scans. These still need human review. The desktop cart button now includes the printed amount in its accessible name.

The browser suite also checked a 320 CSS px layout, a 640 × 360 landscape viewport with 200% text, dark OS preference, forced colors and reduced motion, keyboard focus, action hit testing, long content and button colors. Reflow at a narrow viewport does not establish full browser zoom or physical keyboard behavior. Firefox, WebKit, iOS and Android devices, screen readers, live transcription and the proposed user study remain unverified. See [progress](../../PROGRESS.md#local-p1-open-menu--2026-12-27) for commands, offline results and release limits.
