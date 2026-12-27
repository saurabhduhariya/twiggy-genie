# P3 editorial photography

27 December 2026 · [Design audit, item I](../TWIGGY_UI_UX_AUDIT.md#brand-and-voice) · [Browser contract](../../parallel/FRONTEND-HANDOFF-CONTRACT.md#p3-editorial-photography) · [Verification record](../../PROGRESS.md#p2-branch-correction-and-p3-editorial-photography--2026-12-27)

## Placement and image rights

Home keeps the existing dosa and roll photography. Genie keeps the [desktop](../proposed/welcome-1440.png) and [mobile](../proposed/welcome-390.png) welcome placements. The new editorial pair shows rice, curry and herbs. The wide shot keeps the bowls in view on narrow screens. The portrait keeps the plate visible beside the desktop composer. Both use the same descriptive alt text and an “Illustrative photo” caption. No menu item or restaurant is associated with either meal.

Both new photos were listed under the free [Unsplash License](https://unsplash.com/license) on 27 December 2026. The license allows downloading, cropping, distributing and using the photos in the application. No purchase, subscription or browser request to Unsplash is required. The project supplies the original home assets. The new rolls file is a resized copy of the existing photo and inherits its provenance.

|Local WebP in `apps/web/public/landing`|Source|Size|Bytes|
|---|---|---:|---:|
|genie-portrait.webp|[Lola Azizada](https://unsplash.com/photos/a-bowl-of-curry-rice-and-pita-bread-LxkWpGMEwlM)|736 × 800|156,798|
|genie-wide.webp|[Chetanya Sharma](https://unsplash.com/photos/three-bowls-of-indian-food-with-rice-and-spices-aq8v45EwCa0)|832 × 320|67,706|
|kathi-rolls-small.webp|[Project original](../../../apps/web/public/landing/kathi-rolls.webp)|640 × 427|53,310|

The welcome files use centered WebP crops at quality 67. The smaller home image uses a 640 px resize at quality 76 with metadata stripped.

## Transfer review

|Cold visit|Previous photo bytes|P3 photo bytes|
|---|---:|---:|
|Home at 390 px, including the second photo|239,924|155,958|
|Home at 1440 px, including the second photo|379,226|379,226|
|Genie welcome at 390 px|102,648|67,706|
|Genie welcome at 1440 px|241,950|156,798|

These figures count encoded images only. The welcome now has its own photo, so moving from a cached home page to an empty Genie session can cost one additional download. Preloading stays exclusive to the home hero. The hero switches at 700 px, rolls at 640 px and the welcome at 64 rem. No application route requests third-party photography.

## Rendered results

|Production bundle|Mobile|Desktop|
|---|---|---|
|Home, full page after both images decoded|[390 px](home-390.jpg)|[1440 px](home-1440.jpg)|
|Genie, arrival before the first turn|[390 px](genie-390.jpg)|[1440 px](genie-1440.jpg)|

[Home with both files blocked at 360 px](home-fallback-360.jpg) shows the inline illustration. The browser suite holds image responses, measures the reserved frames, aborts the requests and verifies unchanged dimensions on both home and Genie. A separate production test counts requests during fixed-width visits before screenshot tools can resize the viewport. Each home visit loaded exactly one matching hero and one rolls image after scrolling. Resizing a live page across a breakpoint can fetch the other crop.

The header previously extended to 743 px at 640 px with 200% text. A container query now uses the available space relative to the font size, and the page fits at 640 px. Additional Chromium checks covered 320 px reflow, 844 × 390 landscape with dark OS preference, forced colors and reduced motion. The default caption uses white text over at least 70% dark green behind the lettering. Even over white, the calculated contrast is about 6.8 to 1.

## Accessibility and limits

|Viewport|axe-core 4.14.0 scans|Automatic violations|
|---|---:|---:|
|360 × 800|36|0|
|390 × 844|23|0|
|768 × 1024|23|0|
|1280 × 800|35|0|
|1440 × 900|22|0|

The 139 scans include five home image-failure states. No sampled document exceeded the viewport width. The scanner returned incomplete contrast checks in 46 states and accessible-name comparisons in 14. These still require manual review. Chromium emulation does not establish real mobile keyboard, Firefox, WebKit, VoiceOver or NVDA behavior.
