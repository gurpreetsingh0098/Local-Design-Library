# Folio image reveal and layered elevation refinement

**Acceptance policy:** AI-led review and exact-head automated regression checks are the delivery gates. Human visual approval, physical touch-device review and live screen-reader sessions are optional and non-blocking; never claim they ran when they did not.

**Status:** MERGED — VERIFIED — [PR #331](https://github.com/gurpreetsing0098/Local-Design-Library/pull/331), squash commit `601b7d53ec6e0e78bfaef19a5b73b0411489374e`
**Approved:** 2026-12-07
**Workstream:** Cross-phase visual refinement to the Gallery (master redesign Phase 3), Projects (Phase 5), and Phase 6 responsive/accessibility/performance hardening.
**Master plan:** [Folio full visual overhaul](2026-11-24-folio-full-visual-overhaul.md)
**Design contract:** [Folio Studio full visual overhaul specification](../specs/2026-11-24-folio-full-visual-overhaul-design.md)

This is a supporting plan, not a new numbered master phase. Phase 5 automated acceptance is complete. Phase 6 Slice 4 is merged and verified on `main` in PR #331 as squash commit `601b7d53ec6e0e78bfaef19a5b73b0411489374e`.

## Completed implementation and verification

**Merged PR:** [#331 — feat(ui): add thumbnail blur fade and layered elevation](https://github.com/gurpreetsing0098/Local-Design-Library/pull/331)
**Squash commit on `main`:** `601b7d53ec6e0e78bfaef19a5b73b0411489374e`
**Exact tested PR head:** `4b3542769301444eb19d7dcbf4ec6704d432aadb`

- Shared `views/macros/image-card.html` adds a stable `data-image-reveal-id`; Gallery keeps its eager first image, Project Collection prioritizes only its first image, and suggestions prioritize a first image only when the collection is empty.
- `client/image-reveal.ts` uses one shared `IntersectionObserver` with a 180px root margin, decode-before-reveal, stable-ID one-time tracking, one rAF geometry batch, visual-row/left-to-right stagger at 24ms per item capped at 120ms, and bounded load/error/decode/animation fallbacks.
- Reveal CSS animates opacity, approximately 4px blur and 6px vertical offset over 320ms for near-viewport decoded images. Without JavaScript or IntersectionObserver, thumbnails remain visible; reduced motion bypasses the hidden/reveal state.
- Neutral two-layer `card-raised`, `floating-surface` and `dialog` tokens are documented in `DESIGN.md` and CSS. Resting cards remain flat; raised cards use subtle hover/focus elevation. Dark mode uses low-opacity tonal shadows.
- Chromium coverage verifies animation start/timing/blur/stagger, stable identity through HTMX replacement, reduced motion, missing IntersectionObserver, decode rejection and JavaScript-disabled visibility. Cross-surface evidence covers Gallery, Project Collection and suggestions in both themes.
- Generated `static/js/app.js` and `static/js/image-reveal.js` are committed; the new client module is part of performance-asset measurement.

**All five required workflows passed on exact tested head `4b3542769301444eb19d7dcbf4ec6704d432aadb`:**

| Required workflow | Run | Result |
|---|---:|---|
| Application CI / Verify application | [#47881519567](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47881519567) | PASS |
| MariaDB / Chromium + Docker Compose runtime | [#47881519539](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47881519539) | PASS |
| Full-history secret scan | [#47881519619](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47881519619) | PASS |
| Migration backup/restore recovery | [#47881519767](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47881519767) | PASS |
| Advisory Biome TypeScript lint | [#47881519832](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47881519832) | PASS |

Generated frontend asset build/synchronization passed on implementation source head `f11363efaa19f5ca43229e6006f673930e0aea8db` in [run #47864845693](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47864845693). Client source did not change after that generated build; final application CI passed the asset build and shipped-payload checks.

**Visual evidence:** Runtime artifact [#16088392082](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47881519539) contains 12 PNGs plus a README: Gallery, Project Collection and project suggestions in light/dark themes, and category-rail start/middle/end in light/dark themes. It was downloaded and inspected; representative light/dark Gallery cards and category-rail states were visually reviewed. The README correctly limits the evidence to desktop CI screenshots. Physical touch-device and live screen-reader sessions were not run; both remain optional and non-blocking.

**Limitations:** No local checkout or interactive browser session was available; the user's local checkout remains untouched. No physical-device or live assistive-technology session is claimed.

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

## Follow-up regression: first-paint-safe Blur Fade (2026-12-08)

**Observed defect:** The image-card macro emitted a thumbnail with only its stable reveal ID. The browser could paint it at normal opacity before the deferred application controller ran. The controller later set `data-image-reveal-state="pending"`; the pending CSS hid that already-painted image and the Blur Fade then showed it again. This is a visual re-entry of the same `<img>`, not a required second network load; `HTMLImageElement.decode()` uses the existing image resource.

**Correction:** The shared card macro now emits `data-image-reveal-state="pending"` in the initial HTML. A tiny same-origin classic bootstrap in the document head runs before stylesheets and sets the root opt-in only when IntersectionObserver is available and reduced motion is not requested. Pending CSS is scoped to that root opt-in. The existing controller adopts those server-marked nodes and changes the page state from `pending` to `ready` once the shared observer is available. Its existing decode, single-identity, stagger and HTMX behavior remains intact. If the deferred controller does not initialize by DOMContentLoaded, the bootstrap restores pending thumbnails to the visible fallback; if observer support is absent or reduced motion is enabled, images also remain visible.

**Automated acceptance:** A real Chromium/MariaDB test holds the deferred app module while the eager thumbnail loads. Before the module is released, it checks the pre-paint root/image states, opacity zero and no animation, and counts one request for the image's `currentSrc`. Once the app module runs, the same loaded image decodes and animates without an additional request. The suite retains JavaScript-disabled, reduced-motion, observer-unavailable, decode-rejection, HTMX identity and one-time reveal coverage. The new early bootstrap is included in the generated-asset size budget.
