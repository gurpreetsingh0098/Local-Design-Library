# Folio image reveal and layered elevation refinement

**Acceptance policy:** AI-led review and exact-head automated regression checks are the delivery gates. Human visual approval, physical touch-device review and live screen-reader sessions are optional and non-blocking; never claim they ran when they did not.

**Status:** IMPLEMENTED — VERIFICATION BLOCKED — PR #331
**Approved:** 2026-12-07
**Workstream:** Cross-phase visual refinement to the Gallery (master redesign Phase 3), Projects (Phase 5), and Phase 6 responsive/accessibility/performance hardening.
**Master plan:** [Folio full visual overhaul](2026-11-24-folio-full-visual-overhaul.md)
**Design contract:** [Folio Studio full visual overhaul specification](../specs/2026-11-24-folio-full-visual-overhaul-design.md)

This is a supporting plan, not a new numbered master phase. Phase 5 automated acceptance is complete; Phase 6 Slice 4 is now implemented on a dedicated branch and awaits exact-head verification.

## Current implementation progress

**Branch:** `feat/phase-6-thumbnail-reveal-elevation-20261207` (stacked on the ready PR #330 documentation checkpoint).
**State:** IMPLEMENTED — VERIFICATION IN PROGRESS. The previous whitespace-only blocker was corrected. On PR head `8e7e86ee8b7fec6a400bc047405d2935269611f5`, application CI [#47869847126](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47869847126) failed because `tests/master-roadmap.test.ts` over-escaped literal parentheses and expected the obsolete `IMPLEMENTED — UNVERIFIED` plan status. MariaDB/Chromium [#47869846687](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47869846687) failed because `tests/runtime-smoke.test.ts` compared computed opacity to exact zero (`4.44199e-8` was returned); its preceding wait already treats values up to `0.01` as hidden. The Docker Compose job within that runtime run passed. Full-history secret scan [#47869847002](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47869847002), migration recovery [#47869847137](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47869847137) and Biome [#47869846658](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47869846658) passed. The assertion repairs and documentation reconciliation are now included in this PR update; all required gates must pass again on the new exact head.

- Shared `views/macros/image-card.html` adds a stable `data-image-reveal-id`; Gallery keeps its existing eager first image, Project Collection prioritizes only its first image, and suggestions prioritize a first image only when the collection is empty.
- `client/image-reveal.ts` provides one shared `IntersectionObserver` with a 180px root margin, decode-before-reveal, stable-ID one-time tracking, one bounded rAF geometry batch, 24ms row stagger capped at 120ms, load/error/decode timeouts, and a visible fallback. It reconnects after HTMX swaps and history restoration through the existing client entry point.
- Reveal styles animate opacity, 4px blur and 6px vertical offset over 320ms only for near-viewport decoded images. Pending off-screen images do not receive blur work. Without JavaScript or IntersectionObserver, thumbnails retain their visible default presentation; reduced motion bypasses the hidden/reveal state.
- Named neutral two-layer `card-raised`, `floating-surface` and `dialog` tokens are recorded in `DESIGN.md` and CSS; dark mode uses low-opacity tonal shadows. Resting cards remain flat.
- Focused tests cover visual row order, capped stagger, shared macro identity and progressive enhancement. Chromium coverage exercises the reveal keyframe, HTMX one-time identity, reduced motion, missing IntersectionObserver, decode rejection, and JavaScript-disabled visibility. The visual evidence captures wait for reveal completion.
- Generated `static/js/app.js` and `static/js/image-reveal.js` are included, and the new client module is added to performance-asset measurement.

**Latest exact-head evidence:** PR head `a8ad5ed02f0e1fcf272f5985fa971055eb57e128`. Biome [#47874126779](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47874126779), full-history secret scan [#47874127045](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47874127045) and migration recovery [#47874126761](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47874126761) passed; Docker Compose in Runtime [#47874126984](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47874126984) passed. Application CI [#47874126782](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47874126782) failed because its assertion expected `VERIFICATION IN PROGRESS` while the plan correctly recorded `VERIFICATION BLOCKED`. MariaDB/Chromium [#47874126984](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47874126984) showed that the selected image loaded completely (32×24), was within the viewport, and reached `shown` with opacity 1, no blur and reduced motion false. The 320ms CSS reveal completed before the test observed it; the test's pause stylesheet was appended directly to `<html>` and was not reliably applied. The fix replaces that test-only stylesheet with an adopted stylesheet installed by `addInitScript`, then waits for both the `revealing` state and a computed paused animation before inspecting keyframes.

**Verification still pending:** rerun exact-head application CI, MariaDB/Chromium + Docker runtime, full-history secret scan, migration recovery and Biome; inspect the reveal timeout diagnostic and visual evidence before claiming acceptance. Generated frontend asset synchronization last passed on implementation source commit `f11363efaa19f5ca43229e6006f673930a3b5d06` in [#47864845693](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47864845693); client source has not changed since that generated build. Local manual/device checks were not run and remain optional.

---

## Goal

Give Folio's image-first gallery a restrained, intentional image-ready reveal and establish a consistent elevation language. The image remains the focal point; surfaces and motion explain loading, interaction, and hierarchy rather than adding decoration.

## Approved direction

### 1. Thumbnail Blur Fade

Use the visual behaviour of [Magic UI Blur Fade](https://magicui.design/docs/components/blur-fade) as a reference, adapted to Folio's existing CSS, Nunjucks/HTMX, and React-island architecture. Reproduce the effect with the platform and existing component lifecycle; do not add Motion or another animation dependency solely for this effect.

**Scope**
- Apply to image thumbnails in the main library/gallery, category results, project collections, project suggestions, and shared image-card surfaces such as search results where the same thumbnail component is used.
- Do not apply the gallery reveal to controls, text, icons, or the full-resolution inspector image. The inspector retains its distinct viewing transition.

**Reveal**
- Reveal only after the thumbnail has loaded and decoded, and as it approaches the viewport.
- Transition from opacity 0 to 1, blur of approximately 4px to 0, and a vertical offset of approximately 6px to 0.
- Target a duration around 320ms with a restrained ease-out curve. Treat these as starting values to validate on the actual gallery, not immutable component defaults.
- Stagger siblings in visual row order, left-to-right. Keep the delay short (approximately 24–30ms between adjacent thumbnails) and cap the total stagger for a row/batch at roughly 120–140ms. Do not calculate an unbounded delay from the gallery's global image index. Determine row grouping only when it can be done in a bounded batch without repeated layout reads; preserve a stable order if the renderer cannot provide reliable visual-row membership.
- Reveal each stable image identity once. Existing images must not replay after filtering, sorting, density changes, resizing, inspector close, or unrelated HTMX updates. Newly inserted pagination/HTMX results may reveal as a new batch.

**Loading and fallback**
- Keep intrinsic dimensions/aspect ratio reserved to prevent layout shift.
- Preserve native lazy loading, first-visible-image loading priority, thumbnail caching, and the masonry layout.
- Use one shared IntersectionObserver with a modest positive root margin for near-viewport preparation. Avoid per-image observers and repeated DOM scans.
- Keep images visible by default when JavaScript is unavailable or the observer cannot be created. Only opt an individual thumbnail into the hidden/reveal state after enhancement has initialized successfully.
- Decode before revealing. If decoding rejects, the image errors, or the observer API is unavailable, show the loaded image or existing accessible fallback immediately; never leave a thumbnail hidden or blurred indefinitely.
- Do not apply blanket `will-change`, animate layout dimensions, or spend blur work on a large offscreen image set.

### 2. Shared layered elevation

Use a semantic, theme-aware elevation system rather than a single strong shadow or unrelated per-component values.

- The model has two subtle neutral layers: a tight contact shadow to anchor the edge and a broader, softer ambient shadow to suggest lift.
- Resting gallery cards remain quiet: use the existing surface/border treatment without a prominent shadow.
- Use paired low-opacity shadows where actual elevation is needed, especially hover/raised image cards and floating popovers, menus, and pickers. Dialogs may use a stronger, broader level appropriate to their position in the overlay hierarchy.
- Keep ordinary buttons and flat content surfaces mostly shadow-free. Do not blindly replace every existing shadow; some components should have no shadow.
- Define named shared elevation roles/tokens in the existing Folio CSS token system (for example, raised card, floating surface, and dialog) and consume them consistently. Reconcile names and values with existing tokens before adding new ones.
- Keep the layers neutral and low-opacity with one consistent light direction. Do not use indigo/violet glow or coloured ambient shadows as decoration.
- In dark mode, prioritize tonal surface separation and subtle borders; use shadows minimally because large black shadows have little useful contrast against graphite surfaces.
- Avoid unnecessary continuous shadow animation. Any hover elevation transition must be brief, subtle, and measured on the target gallery.

An illustrative starting point for a light-theme hovered card is:

```css
box-shadow:
  0 1px 2px rgb(24 32 48 / 5%),
  0 6px 16px rgb(24 32 48 / 4%);
```

This is an example only, not a global final value or a mandate to add shadow to every card.

## Boundaries and preserved behaviour

- Preserve the one responsive masonry gallery, natural image proportions, left-to-right reading order, all three density modes, numbered pagination, search/filter/sort context, project membership actions, drag/reorder behaviour, and inspector navigation/scroll restoration.
- Keep Nunjucks/HTMX as the main page model and React islands where they already exist. Do not introduce a new gallery runtime or animation framework.
- Keep all authored styling in CSS and express reveal state through classes/data attributes, not inline styles or `element.style`.
- Respect light/dark themes, keyboard/focus states, touch layouts, high zoom, and `prefers-reduced-motion`.
- Under reduced motion, remove blur, spatial offset, and stagger; reveal decoded images immediately or use only a short opacity cue. Content remains visible without relying on animation.
- Never modify, move, rename, or write to original image files.

## Delivery sequence

1. **Entry gate:** begin in the approved UI priority sequence after dependencies are ready and focused tests are planned. This refinement is then scheduled as part of Phase 6; it does not advance or replace any master phase.
2. **Baseline and inventory:** identify the shared thumbnail renderer/lifecycle, all gallery surfaces, existing lazy-loading/decoding priorities, observer infrastructure, CSS elevation declarations, themes, and existing visual regression coverage. Capture representative before screenshots and scroll/performance measures.
3. **Thumbnail reveal implementation:** add the progressively enhanced shared reveal lifecycle; handle initial page render, HTMX insertion, pagination, image error/decode failure, and one-time identity tracking.
4. **Elevation tokens and application:** define theme-aware named elevation roles and apply them only to the components in the approved hierarchy. Keep flat surfaces flat.
5. **Verification:** run focused tests and the required repository CI/runtime gates; inspect desktop/tablet/mobile, both themes, keyboard/focus, touch, high zoom, reduced motion, rapid scrolling, and large representative galleries.
6. **Acceptance and documentation:** compare against the same baseline, confirm no meaningful LCP/INP/CLS or scrolling regression, update the design contract with measured final values, and record manual checks separately from automated results.

## Acceptance criteria

- Thumbnails remain visible with JavaScript disabled or when enhancement APIs fail.
- A thumbnail reveals only after successful image load/decode and near-viewport eligibility; errors and decode failures resolve to the existing accessible fallback or a visible image.
- Reveal happens once per stable image identity. Existing cards do not reanimate after filter/sort/density changes, HTMX refreshes, inspector close, or resize.
- Newly inserted results reveal in bounded batches, in row-wise left-to-right order where reliable; no batch accumulates a large index-based delay.
- The first visible image remains prioritized, below-fold images remain lazy, dimensions remain reserved, and masonry geometry does not shift.
- The blur/offset/stagger are removed under `prefers-reduced-motion`; keyboard, touch, and assistive-technology access is unaffected.
- Resting gallery cards remain visually quiet. Hover/raised cards, popovers, pickers, and dialogs use consistent, named, two-layer elevation roles in light mode.
- Dark mode relies primarily on tonal surfaces and subtle borders, without heavy black shadows or coloured glow.
- No unnecessary runtime dependency, remote asset, inline style, or modification to original image files is introduced.
- Same-condition before/after checks show no material regression in first meaningful gallery render, scroll smoothness, layout stability, or Core Web Vitals measures available to the project.
- Automated results are authoritative. Physical touch, live screen-reader and owner visual observations are not claimed by CI and are optional, non-blocking.

## Not in scope

- Rebuilding the gallery or image-card architecture.
- Applying Blur Fade to the inspector's full-resolution image or to non-image UI.
- Adding Motion, Framer Motion, or an Animate UI runtime dependency solely for Blur Fade.
- Giving every card, button, sidebar, or content surface a shadow.
- Changing existing routes, filtering semantics, pagination, storage, image processing, or source-folder behaviour.
- Starting Phase 6 before Phase 5 acceptance is complete.
