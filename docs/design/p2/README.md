# P2 feedback verification

27 December 2026 · Local changes on `8884f42550a2b4eb54e91421dad721f17dfb35f7` · [Design specification](../TWIGGY_UI_UX_AUDIT.md#8-motion-and-feedback) · [Interaction contract](../../parallel/FRONTEND-HANDOFF-CONTRACT.md#p2-motion-and-feedback)

## Shared foundation

[Foundation job 160978969664](https://github.com/saurabhduhariya/twiggy-genie/actions/runs/52062635554/job/160978969664) failed three width assertions on Orders and Genie. Database and Compose succeeded. With DejaVu Sans, the development scenario selector's longest option set the minimum width of its flex group. The table records measured document widths in CSS pixels.

|Viewport and text size|P1|After containing the selector|
|---|---:|---:|
|320 px at 100%|344|320|
|640 px at 200%|665|640|

The selector and its flex parent now shrink within the toolbar. The [reflow regression](../../../tests/browser/r6-quality.spec.ts) adds a wide option independently of installed fonts. Original width limits, production routes and workflow settings are unchanged. Local runs passed with the default font and with a temporary Fontconfig override selecting DejaVu Sans. Hosted verification still requires the changed revision.

## Motion and state checks

The [motion tests](../../../tests/browser/motion.spec.ts) check rendered controls, event timing and computed styles. The images below show settled states of the production bundle. Authentication and provider responses are fixtures. The token field is masked.

|Interaction|Verified behavior|
|---|---|
|Waiting and menu|Virtual time distinguishes 249 ms from 250 ms. Two neutral rows appear while Stop waiting remains enabled. Recommendations become available together with a 120 ms fade.|
|Cart|A pending Add leaves the cart unchanged until the returned snapshot. The changed line receives 160 ms of emphasis. A confirmed edit crossfades amounts for 100 ms. A [budget refusal](budget-360.jpg) keeps ₹343 and the previous quantity, with an inline reason and recovery step.|
|Review and placement|A valid review enters over 160 ms. Both pending approvals keep ₹2,058 visible. The [receipt](receipt-360.jpg) appears after confirmation with one checkmark and a 140 ms fade.|
|Tracking and copy|The [order and grant tests](../../../tests/browser/orders-mcp.spec.ts) check 160 ms emphasis after sequence recovery, stable button dimensions, a visible [copy checkmark](copied-360.jpg), its automatic reset and manual fallback on failure.|
|Reduced motion|The browser suite checks spinner and skeleton utilities, overlays, feedback, menu, checkout, scrolling and landing controls. Confirmation remains enabled when valid.|

## Accessibility and limits

Axe-core 4.14.0 ran the WCAG 2.0, 2.1 and 2.2 A/AA checks across 134 states at 360, 390, 768, 1280 and 1440 CSS pixels. All fit the viewport. There were zero automatic violations. Contrast checks were incomplete on 34 scans and visible-label comparisons on 14 scans. These need human review. No screen-reader, physical-device, Firefox, WebKit or live-provider acceptance is claimed.
