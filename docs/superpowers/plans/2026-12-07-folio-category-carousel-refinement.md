# Folio Gallery category-chip carousel alignment and edge treatment

**Acceptance policy:** AI-led review and exact-head automated regression checks are the delivery gates. Human visual approval, physical touch-device review and live screen-reader sessions are optional and non-blocking; never claim they ran when they did not.

**Status:** MERGED — VERIFIED — [PR #329](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/329)
**Approved for planning:** 2026-12-07
**Workstream:** Non-numbered cross-phase visual refinement to the Gallery category navigation (master redesign Phase 3 surface; scheduled with Phase 6 responsive/accessibility hardening).
**Source audit:** verified `main` at `f269d4bd3b11089b5c8e80b78050125a883f8d68` (2026-12-07); PR #329 was squash-merged from exact tested head `24802c564f44df1be0d335e8218487284fb84118`.
**Design authority:** `DESIGN.md`, `.impeccable/surfaces/views-index-html.md`, the Gallery markup/styles/controller, and the existing Chromium runtime-smoke suite.

This is a supporting plan, not a new master phase. Phase 5 automated acceptance is complete, and all three approved Phase 6 visual slices are merged in PRs #325, #328 and #329. This plan records the completed third slice and its final verified implementation; automated PR gates remain the delivery authority.

## 1. Goal

Make the horizontal category-chip rail feel precisely aligned and materially layered without making it visually heavier. The arrow controls should sit on the same visual centreline as the chips and their symbols should be optically centred inside their hit targets. When the rail overflows, its leading and trailing edges should soften with a real, subtle backdrop blur rather than only fading the foreground with a gradient.

The result should remain a quiet Folio Studio navigation instrument: category labels stay readable, the active category stays obvious, and the rail never becomes a second toolbar row or a decorative effect that competes with the gallery.

## 2. Source audit and confirmed behavior

The source audit inspected:

- `views/gallery.html` — the `.gallery-category-rail` navigation, native left/right buttons, scroll viewport, chip track, and category anchors.
- `static/css/app.css` — the current rail, chip, arrow, edge-fade, touch, theme, and reduced-motion rules.
- `client/app.ts` — overflow measurement, observer lifecycle, arrow disabled states, and scroll actions.
- `tests/runtime-smoke.test.ts` — existing Chromium coverage of overflow, arrow visibility, and scrolling.
- `.github/workflows/runtime-smoke.yml` — the existing Linux MariaDB/Chromium and Docker Compose runtime gate.

### Current implementation

- The category links remain real anchors with `href`, HTMX request attributes, URL history behavior, and `aria-current="page"` for the selected category.
- The left/right controls are native buttons. The existing controller measures overflow and scroll position, writes `data-has-overflow`, `data-can-scroll-start`, and `data-can-scroll-end`, and disables the arrow that cannot move farther in that direction.
- One `ResizeObserver` observes the scroll viewport and chip track when available. The controller is reconnected after HTMX swaps and history restoration. The buttons scroll by a viewport-relative amount; CSS currently supplies smooth scrolling.
- The rail is a single, non-wrapping row. Desktop arrows appear on hover or keyboard focus; coarse-pointer layouts use 44px arrow targets and allow swipe scrolling.
- The edge pseudo-elements are currently only linear gradients whose opacity follows the overflow data attributes. **No `backdrop-filter` or `-webkit-backdrop-filter` is applied to them**, so the current treatment cannot blur chips visible beneath the edge.
- The scroll viewport currently has 1px top and 5px bottom padding. The arrows use `top: 50%` relative to the outer rail and `translateY(-50%)`; their centre is therefore tied to the rail box, not explicitly to the chip-content centreline. With the current content-driven row height, the asymmetric padding creates a 2px centreline difference before any font-glyph optical offset is considered.
- The arrow button uses grid centering, but its Material Symbols child only sets `font-size`; it has no explicit square icon box or line-height contract. The exact perceived icon offset should be confirmed with rendered geometry before finalizing the CSS correction.

These findings were measured in Chromium on the tests-first branch. The regression asserts that the button and glyph centres stay within 1 CSS pixel of the chip-row centre at desktop size and checks 44px touch targets separately.

## 3. Approved design direction

### A. One shared alignment axis

Treat the visible chip row as the alignment authority.

- Normalize the scroll viewport's block padding so its top and bottom spacing are equal, or otherwise derive the arrow position from the actual chip-content centre. Do not patch the current mismatch with unrelated per-breakpoint pixel nudges.
- Keep the left and right arrow button centres on that same axis at every supported chip height. The desktop button remains compact; the coarse-pointer target remains at least 44×44px.
- Give the Material Symbols glyph a deterministic square box and explicit line-height, with the button using one unambiguous two-axis centering rule. Preserve the icon's existing visual size and weight unless browser captures demonstrate a real optical adjustment is needed.
- Keep press feedback composable with the centering transform. Do not replace `translateY(-50%)` with a scale transform that drops the centering component.
- Use logical inline positioning where it is safe for the existing layout, without changing the product's current left-to-right scroll semantics.
- Do not change chip heights, toolbar ordering, or the outer single-row toolbar behavior to fix arrow geometry.

### B. Real, bounded edge blur

Replace the gradient-only visual assumption with a translucent, theme-aware edge veil that actually blurs the content underneath.

- Keep the veil confined to the existing narrow leading/trailing edge regions (approximately 36–40px). Use a restrained backdrop blur, starting around 4–6px, with a surface-tinted gradient that fades smoothly to transparent toward the centre of the rail.
- The gradient must remain partially transparent where blur is expected. An opaque canvas fill will hide the chips rather than let the backdrop blur soften them.
- Use `backdrop-filter` and the WebKit-prefixed equivalent where supported. Retain the current gradient-only treatment as the graceful fallback when backdrop filtering is unavailable.
- Keep the veil theme-aware through Folio's semantic surface tokens; do not hard-code light-theme white into the dark theme.
- Continue to reveal the leading and trailing veils only when the matching `data-can-scroll-start` / `data-can-scroll-end` state is true. No overflow means no edge treatment.
- Keep the blur on the pseudo-element edge veils only. Do not blur the whole rail, the chip track, text, icons, or toolbar. Do not add blanket `will-change`, a new observer, or a JavaScript animation runtime for this effect.
- Maintain the existing layer relationship: chips remain interactive, the edge veil never intercepts pointer input, and arrow controls render above the veil. Focus indicators must remain visible when a focused chip approaches an edge; reduce or temporarily clear the corresponding veil if needed rather than allowing blur or tint to obscure focus.

### C. Quiet, predictable states

- **No overflow:** hide both veils and keep both arrows disabled/unavailable.
- **At the start:** show only the trailing veil and the enabled right arrow.
- **In the middle:** show both veils and both enabled arrows.
- **At the end:** show only the leading veil and the enabled left arrow.
- **Desktop fine pointer:** retain the current hover/focus reveal behavior for enabled arrows.
- **Touch/coarse pointer:** retain swipe scrolling and reveal the enabled arrows with 44×44px hit areas when movement is available.
- **Selected category:** retain the current high-contrast active chip and `aria-current="page"`; do not add a second selected-state system.
- **Keyboard:** native anchors and buttons keep their tab order and Enter/Space behavior. Hover-only visibility must not make an arrow unreachable by keyboard.
- **Reduced motion:** keep scrolling non-smooth and remove nonessential veil/arrow opacity transitions. The static edge treatment may remain because it communicates overflow rather than motion. Do not introduce spatial movement or blur animation.
- **High zoom and narrow layouts:** preserve one row, prevent labels and focus outlines from being clipped, keep horizontal swipe usable, and avoid the edge treatment covering a focused chip.

## 4. Boundaries and preserved behavior

This is a targeted presentation repair, not a category-navigation rewrite.

Preserve:

- The Nunjucks-rendered navigation structure and server-provided category labels/URLs.
- Native anchor semantics, real destinations, `aria-current`, HTMX `hx-get`, `hx-target`, `hx-swap`, and `hx-push-url` behavior.
- Existing category selection, result counts, filters, sort, density, pagination, search, browser history, and inspector return behavior.
- The `.gallery-category-rail` / `.gallery-category-scroll` / `.gallery-category-track` structure unless a measured, minimal markup adjustment is essential for reliable geometry.
- Existing overflow state attributes, observer cleanup/reconnection, disabled-arrow logic, and scroll-step behavior unless a regression test demonstrates a defect.
- The outer `.gallery-toolbar` single-row scrolling contract and the responsive masonry layout.
- Folio's warm mineral canvas, graphite dark appearance, semantic surface tokens, restrained borders, neutral inactive chips, and high-contrast active chip.
- The 44px coarse-pointer target, native keyboard interaction, visible focus, and reduced-motion behavior.

Do not:

- Add a carousel library, React component, Web Component, Motion/Framer Motion runtime, or third-party dependency.
- Rebuild the toolbar, alter category/filter semantics, or introduce pagination/snap/auto-advance behavior.
- Apply blur to the full track or to non-edge content.
- Hide category content by default or make functionality depend on JavaScript.
- Modify original image folders or assets.

## 5. Delivery sequence

1. **Entry gate:** confirm that relevant automated regression tests are in place and green. This refinement is scheduled within Phase 6 and follows the published execution order.
2. **Capture baseline:** use the existing Docker/Chromium runtime fixture and capture the rail in light/dark appearances at representative desktop, tablet, and narrow/touch widths. Include no-overflow, start, middle, and end positions.
3. **Measure alignment:** record the bounding-box centre of each arrow button, its icon box, and the chip row. Reproduce the reported offset before changing CSS. Confirm whether the 2px asymmetric-padding difference explains the rendered displacement, and check the icon's optical alignment separately.
4. **Correct the shared geometry:** make the chip viewport and arrow controls share one centreline; give the glyph a deterministic box/line-height; keep press feedback from overriding its centering transform.
5. **Implement bounded edge veils:** add the translucent, theme-aware gradient/backdrop blur with a support fallback. Preserve existing data-attribute state and pointer layering.
6. **Extend regression coverage:** strengthen the current `tests/runtime-smoke.test.ts` category-rail test rather than creating a parallel controller or unrelated test fixture.
7. **Verify the full interaction:** run application CI, MariaDB/Chromium runtime, Docker Compose deployment smoke, and full-history secret scan on the exact PR head. Inspect generated-asset synchronization status; this change should not require generated assets unless the source/build inputs actually change.
8. **Automated visual evidence:** capture and inspect the CI screenshots from the existing runtime artifact. The workflow now supplies six category-rail states (start/middle/end × light/dark) plus six cross-surface cards; keep its README explicit about the local-only fixture. Physical touch and live assistive-technology sessions are recorded as unverified, optional observations and do not block delivery. Keyboard, high-zoom, reduced-motion, and responsive behavior are covered by automated Chromium assertions.

## 6. Regression and acceptance criteria

### Geometry and visual alignment

- At desktop and coarse-pointer sizes, the geometric centre of each arrow button is aligned to the visible chip-row centreline within 1 CSS pixel.
- The centre of each icon box aligns to the centre of its button in both axes within 1 CSS pixel; screenshot review confirms the symbol also looks optically centred.
- Alignment remains stable when the chips switch between 36px desktop and 44px coarse-pointer heights, with no breakpoint-specific unexplained drift.
- The left and right controls use matching dimensions, offsets, border, radius, and icon scale.
- Neither the arrows nor edge veils clip chips, labels, focus outlines, or the first/last reachable category.

### Edge treatment

- In Chromium, computed styles confirm the edge pseudo-elements use a non-zero backdrop blur when supported; visual captures show the underlying chip edge actually softened rather than merely darkened/faded.
- The edge veil stays approximately 36–40px wide, translucent, theme-aware, and softly fades into the rail.
- Unsupported backdrop-filter browsers still receive the gradient fallback with usable contrast.
- Veils appear only on the side(s) with remaining scroll distance and disappear when no overflow exists.
- The veil does not intercept input, reduce text legibility, or obscure a focused chip. The arrows remain above it.

### Behavior, accessibility, and responsive coverage

- No-overflow, start, middle, and end states update the correct arrow disabled states and matching edge veils.
- Scroll and ResizeObserver updates remain correct after viewport resize, dynamic chip-track size changes, HTMX content replacement, and history restoration.
- Arrows continue to scroll the same viewport-relative distance; direct touch swipe remains available.
- Desktop hover and keyboard focus reveal enabled controls. Touch targets remain at least 44×44px and are visible only where movement is possible.
- Category anchors preserve their real href, HTMX request, URL/history behavior, accessible label, and selected `aria-current`.
- Keyboard users can tab to each enabled arrow and activate it without the control being visually hidden; focus remains visible at the rail edges.
- The rail stays one line at 320px through wide desktop sizes and at 200%/400% browser zoom. The outer toolbar retains its existing horizontal-scroll behavior.
- Light and dark themes have balanced edge tint and adequate chip contrast. Forced-colors mode does not rely on blur or gradient to communicate state.
- Under `prefers-reduced-motion: reduce`, scroll is immediate and transition motion is removed without affecting native operation or edge-state clarity.
- Automated browser results and manual physical-touch/screen-reader/owner visual acceptance are reported separately.

### Performance

- Blur remains restricted to the small edge veils; no full-rail filter, per-chip blur, unbounded animation, extra observer, or new dependency is introduced.
- No measurable regression in scrolling smoothness, layout stability, or responsive resize behavior is introduced on a representative large category set.
- No layout shift or chip reflow is introduced by revealing arrows or edge veils.

## 7. Explicit non-goals

- Replacing the existing carousel/rail implementation.
- Reordering categories, changing category taxonomy, or changing selected-category behavior.
- Reworking the density, Sort By, Filters, search, pagination, or sidebar controls.
- Adding automatic carousel movement, scroll snapping, wheel hijacking, or keyboard arrow-key roving focus.
- Changing the Folio visual identity or applying decorative blur elsewhere.
- Starting this slice before its defined automated prerequisites are ready.

**Implementation status:** MERGED — VERIFIED on `main` as squash commit `f269d4bd3b11089b5c8e80b78050125a883f8d68` from exact PR head `24802c564f44df1be0d335e8218487284fb84118`. On that exact head, application CI #47852593129, MariaDB/Chromium + Docker Compose #47852593126, full-history secret scan #47852593137, migration recovery #47852593139 and advisory Biome lint #47852593114 all passed. Visual-evidence artifact #16072791826 was downloaded and inspected; its 12 PNGs and README include Gallery, Project Collection, suggestions, and category-rail start/middle/end in light and dark themes. Representative category-rail imagery was visually inspected. Chromium covers measured geometry (≤1 CSS px), overflow/focus states, 5px backdrop blur and fallback, themes/forced-colors, narrow layouts, 44px coarse-pointer targets, swipe-style scrolling and reduced motion. Physical touch and live screen-reader checks were not run; optional and non-blocking. The native category anchors, HTMX/history behavior, overflow controller, ResizeObserver lifecycle and scroll state remain authoritative.


## 7. Follow-up refinement — persistent arrows and fading edge veils (PR #357)

**Status:** MERGED — VERIFIED. PR #357 squash-merged as `292c83a14dc4ac745bff9e8df64f613e0a795d1c` from exact tested head `6d2f8f7ac3f0df8b63f8c2c084a622487dbb2705`; all five exact-head automated gates passed.

The first implementation deliberately kept fine-pointer arrows hidden until hover/focus and exposed them on coarse pointers. The follow-up keeps the same direction-aware disabled state but makes every enabled arrow continuously visible, so the available action is discoverable without hover. The unavailable direction remains visually hidden and cannot intercept pointer input.

The edge veil keeps its narrow 38px footprint and 5px backdrop blur, but its theme-aware canvas tint is reduced to a low-opacity gradient. A directional CSS mask fades both the tint and the backdrop blur from the rail edge toward the chips. The arrow button stays above this veil, while a focused chip continues to suppress the veils. The gradient remains a graceful fallback when masking or backdrop filtering is unsupported.

Verification adds real Chromium assertions for pre-hover arrow visibility/operability, hidden disabled-direction controls, directional masks, existing alignment and scroll states, coarse-pointer 44px targets, and reduced-motion behavior. No controller rewrite, new dependency, markup change or carousel library is required.


## 8. Follow-up — wider edge veils and explicit transparency direction (PR #362)

**Status: MERGED — VERIFIED.** [PR #362](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/362) squash-merged to `main` as `6d05978756ab810077aa3135ea18e328014b59f3` from exact tested head `bf113d6e2dd35e1817b3899794b69d954fb67b45`.

The shared edge veils are 64px wide and extend beyond the full 44px coarse-pointer arrow targets. The right/trailing gradient and blur mask use `to left`: the veil gains opacity from left to right and is strongest at the outer right edge. The left/leading gradient and mask use the mirrored `to right` direction. The existing 5px blur, edge-only layering, touch swipe, native category anchors, focused-chip suppression, forced-colors and reduced-motion behavior remain intact.

The test-first CSS contract verifies both gradient/mask directions and 64px geometry. Chromium verifies the veils exceed desktop and 44px touch arrows, keeps the enabled arrow operable and above the veil, preserves focus/overflow behavior, and exercises responsive swipe at 390×844. All five exact-head automated gates passed on `bf113d6e2dd35e1817b3899794b69d954fb67b45`: application CI [#48080828619](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48080828619), MariaDB/Chromium plus Docker Compose runtime [#48080828581](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48080828581), migration recovery [#48080828669](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48080828669), full-history secret scan [#48080828545](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48080828545), and advisory Biome [#48080828808](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48080828808). The 12-image Chromium evidence artifact [#16175969771](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48080828581) was inspected; its start, middle and end category-rail captures cover light and dark themes. Chromium also verified the 44px coarse-pointer targets and swipe-scroll behavior at 390×844. Physical touch-device and live screen-reader observations were not run; these remain optional and non-blocking. No carousel dependency, controller changes or markup changes were needed.
