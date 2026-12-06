# Folio gallery toolbar and sidebar-control refresh

**Status:** MERGED — VERIFIED in PR #229 as `0a58fe5`; its latest implementation head `7712da1` passed the four required automated gates. Human visual acceptance remains open.

**Requested:** 2026-12-03

**Scope:** Gallery toolbar and desktop/mobile sidebar control placement
**Design authority:** The existing Folio Studio system in `DESIGN.md`. The user-supplied website-gallery screenshot is a reference for control shapes and hierarchy, not a replacement brand.

## Goal

Give the gallery one coherent language for category pills, sort/density controls, Filters and icon-only actions. Move the **desktop collapse/expand control** into the sidebar's brand row. Keep the mobile menu trigger in the top bar so the off-canvas sidebar can still be opened when hidden.

This is a cross-phase refinement to the already-implemented shell and gallery. It is not a new Folio master redesign phase.

## Source audit

| Area | What exists today | What the refresh should do |
|---|---|---|
| Category rail | `gallery-category-chip` already uses neutral pills and a dark selected state | Keep the pattern; standardize dimensions, spacing and states |
| Filters | `gallery-filter-trigger` is already a pill with tune icon, label, active count and chevron; the desktop panel and mobile sheet already exist | Refine its balance and selected/open states; preserve the existing panel and behavior |
| Gallery presentation | One responsive masonry wall with natural image proportions | Keep masonry as the only image presentation; remove the separate Grid mode and its saved preference |
| Density | React `DensityControl` offers Roomy, Balanced and Compact, but its labels are visually hidden at narrow widths | Keep all three labels visible at every viewport; density becomes the only gallery layout choice |
| Image-card actions | Add to project and Open original are already circular; 36px desktop and 44px coarse-pointer sizing | Treat them as the existing circular-control reference and align their state tokens with the other icon-only actions |
| Top-bar controls | Shared `icon-button`; top-bar actions are 44px circular controls | Keep the shared 44px circular treatment and place desktop collapse in the sidebar brand row |
| Sidebar collapse | Desktop collapse is now in the sidebar brand row; the top bar has a separate mobile menu trigger | Retain the shared delegated handler and resolve the visible trigger at the active breakpoint |

Several toolbar selectors are declared more than once in `static/css/app.css`, including late overrides. Consolidate only the touched selector rules into one clear source of truth; do not perform an unrelated stylesheet rewrite.

## Visual and interaction direction

### Pills and circular controls

- Use existing Folio semantic tokens. Light mode stays neutral-first; dark mode uses the existing graphite surfaces. The active state uses the existing ink/surface contrast; cobalt remains for focus and primary actions rather than decoration.
- Make categories, sorting, density and Filters feel like one family of compact pills/segments. Preserve horizontal category scrolling and avoid forcing every chip into the available width.
- Use circular treatment only for appropriate icon-only controls. Keep text actions as pills or standard action buttons. A circular icon control needs a centered icon, visible focus ring, and coherent hover, pressed, selected and disabled states.
- Keep the existing image-card quick actions circular and available on touch. Do not introduce hover-only actions on coarse-pointer devices.
- Do not copy the reference site's logo, marketing copy, orange offer, promotional badge or `PRO` badge.

### Gallery toolbar

Retain the existing order and meanings: categories, sort, density and Filters.

- Sorting remains the current native select and retains its options and HTMX request.
- Roomy/Balanced/Compact remains the three-option density control and keeps `local-design-library-density`; its text labels remain visible on mobile as well as desktop.
- Masonry remains the only image presentation. Remove the separate Grid toggle, `local-design-library-gallery-layout` preference, and its first-paint bootstrap.
- Filters remains one disclosure trigger with its icon, label, active count and open-state chevron. The count must remain legible at narrow widths.
- Refine spacing and grouping, not behavior. Do not add a second toolbar, extra panels or duplicate state.

### Filter behavior — explicitly unchanged

Preserve every group and submitted value; Reset clearing filter groups while retaining search, category and sort; Apply submitting the complete current selection; active chips and one Clear all action; in-view context across category/search/sort/pagination/inspector navigation; no filter persistence in local storage or URLs; desktop anchored panel; mobile full-height sheet/backdrop; validation-error opening; keyboard operation and focus restoration.

No new filter group, storage key, URL parameter, query semantic or filter controller is part of this plan.

### Implemented control dimensions

- Category chips, sorting and density controls use 36px desktop heights.
- The Filters disclosure trigger deliberately remains 40px on desktop to retain its existing comfortable target; coarse-pointer controls expand to at least 44px.
- Top-bar icon-only controls use a 44px circular treatment.
- The desktop collapsed rail remains 86px for fine pointers. Coarse-pointer desktop uses a measured 92px rail so the 44px collapse control fits beside the 38px compact Folio mark without overlap.
- Density is the only gallery layout choice. Filter query/state behavior is unchanged.


## Follow-up: category rail and single-density layout (2026-12-03)

The owner clarified that Roomy, Balanced and Compact should replace the separate Masonry/Grid buttons, not sit beside them. The gallery now presents one responsive masonry wall with natural image proportions; the three labeled density choices are its only layout controls. The old gallery-layout storage key and bootstrap controller have been removed from the source, and the generated JavaScript cleanup workflow now removes stale files from the checkout before extracting the freshly built output.

Category chips render their actual category labels as visible text, including the all-references chip (which retains its visibility icon). The horizontal category rail measures overflow, fades the relevant edge, and exposes left/right scroll buttons on hover or keyboard focus. Touch users can swipe the rail; the arrow targets expand to 44px on coarse pointers. The controller reconnects after HTMX swaps and history restoration and disconnects observers before the old rail is replaced.

Filters retains its existing behavior and 40px target, while its neutral canvas background and border match the density control. Roomy/Balanced/Compact labels remain visible on narrow screens; below 420px the Filters action moves to its own row to prevent toolbar overflow.

Regression tests were committed first and produced the expected red failures on the old markup and styles. The implementation, updated product/design guidance and generated-asset synchronization fix are now on this PR branch. All four exact-head gates passed on `95ebab3`: application CI, MariaDB/Chromium + Docker Compose runtime and full-history secret scan. The owner still needs to review the live Docker-hosted app for visual quality, physical touch handling and screen-reader behavior.

## Sidebar collapse-control placement

### Desktop

- Put the desktop collapse/expand control inside `.sidebar .brand-row`, beside the Folio wordmark.
- Keep it visible in both states with the correct icon, accessible name, title and `aria-expanded`.
- Remove the desktop collapse control from the leading position in the top bar; global search becomes the top bar's first control.
- Keep the 70px desktop brand/top-bar alignment, full wordmark when expanded and compact Folio symbol when collapsed.
- Preserve an 86px collapsed track for fine pointers and use the measured 92px track for coarse-pointer desktop so the 44px collapse target fits. Keep the fixed left-aligned icon rail, 40px category/project/archived rows and 28px Projects heading.
- Browser geometry checks confirm the 86px fine-pointer and 92px coarse-pointer layouts, with the compact mark and collapse target wholly inside the sidebar. Do not squeeze the wordmark, obscure the compact symbol, shrink coarse-pointer targets or shift the navigation icon rail.

### Mobile

- Retain a top-bar menu trigger; it is needed to open the drawer while the sidebar is off-canvas.
- Keep the existing close control inside the drawer, full wordmark and labels.
- Preserve the backdrop, Escape behavior, background-scroll lock, main-workspace inertness and focus return to the top-bar menu trigger.
- Desktop collapsed-state styling must not leak into the mobile drawer.

### Controller implications

`client/app.ts` exposes an `activeSidebarToggle()` helper that resolves `.sidebar-collapse-toggle` on desktop and `.sidebar-mobile-toggle` on mobile. The existing delegated `data-sidebar-toggle` handler remains shared. Keep it safe across HTMX swaps, retain the `local-design-library-sidebar` preference and keep root `data-sidebar-collapsed` as the single desktop CSS source of truth.

## Responsive and accessibility requirements

Verify wide desktop, laptop, tablet, small-tablet, mobile portrait and narrow mobile; both themes; expanded/collapsed desktop sidebar; closed/open mobile drawer; hover and coarse-pointer operation; keyboard order and activation; accessible names; `aria-pressed` and `aria-expanded`; focus visibility; and absence of horizontal page overflow or clipped popovers.

Coarse-pointer/touch targets remain at least 44px. Desktop controls may look smaller where appropriate, but must remain practical to operate. Do not communicate selection through color alone. Respect reduced motion.

## Implementation sequence

1. Re-read `DESIGN.md`, `PRODUCT.md`, `AGENTS.md`, both Impeccable view briefs and the current gallery/sidebar tests.
2. Normalize scoped pill, segmented and circular icon-control styling using the existing semantic tokens. Consolidate duplicate CSS rules only for the touched controls.
3. Refine category, sort, density and Filters presentation; keep one natural-proportion masonry wall and remove the obsolete layout preference module.
4. Move the desktop toggle into the sidebar brand row; retain a mobile top-bar menu trigger; update controller state, labels, ARIA attributes and focus behavior.
5. Synchronize `PRODUCT.md`, `DESIGN.md`, `README.md`, `AGENTS.md`, `.impeccable/surfaces/views-index-html.md` and `.impeccable/surfaces/templates-index-html.md` with the shipped behavior.
6. Add focused tests for desktop-toggle placement and mobile-menu behavior. Extend the existing MariaDB/Chromium checks for toolbar states, both themes and responsive layouts. Keep exact filter query key/value assertions, density persistence, visible density labels and category-rail overflow behavior.
7. Run `npm run check`, frontend generated-asset synchronization when source/build inputs change, then the four required exact-head PR gates: application CI, MariaDB runtime, Docker Compose smoke and full-history secret scan.
8. Perform human screenshot review in the Docker-hosted app across desktop/tablet/mobile, both themes, navigation states, hover/touch and keyboard focus. CI is not a substitute for this acceptance.

## Implementation record

- The desktop collapse control is rendered beside the Folio mark in the sidebar brand row. The top-bar menu remains dedicated to opening the mobile drawer; its close, backdrop, Escape, inertness, scroll lock and focus-return behavior remain.
- Gallery pill/segment styling and top-bar circular controls are implemented in `static/css/app.css`; the active toggle selection is centralized in `client/app.ts`.
- `static/js/app.js` was regenerated by the repository workflow. Build-and-sync run [47105569461](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47105569461) completed successfully and committed the generated bundle.
- The source-and-assets content head `3a9d85fd1a1746f66b2c76de4e330ec915b5178b` passed application CI [47105154454](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47105154454), MariaDB/Chromium and Docker Compose [47105154455](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47105154455), and full-history secret scan [47105154445](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47105154445). The later bot-generated asset head `9dda765c76b26df80703fea3462aa866865b8875` was followed by owner-authored head `66de633facfbeda2df703be8c6d2380f4c4da9a2`, which passed all four required gates: [application CI 47106851050](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47106851050), [MariaDB/Chromium and Docker Compose 47106851057](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47106851057), and [full-history secret scan 47106851053](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47106851053). The checkpoint/plan reconciliation creates a newer owner-authored head, whose checks must run again.
- Human screenshot review in the owner's Docker-hosted app, physical touch-device review and screen-reader acceptance remain **Not run**. Automated CI is not visual acceptance.

## Acceptance criteria

- Category, sort, density and Filters form one coherent Folio control system in both themes.
- Icon-only controls use a consistent circular treatment where appropriate; card actions preserve their current functions and touch behavior.
- Masonry remains the single image presentation; Roomy/Balanced/Compact provide the only saved gallery layout choice.
- Filters looks coherent with the toolbar while every current filter group, Reset/Apply action, active chip and keyboard/mobile behavior remains unchanged.
- Desktop collapse/expand is inside the sidebar brand row; the top-bar menu remains available on mobile.
- Mobile drawer focus, scroll-lock, inertness, Escape and backdrop behavior remain correct.
- Fine-pointer and coarse-pointer collapsed widths are 86px and 92px respectively; fixed icon alignment, 40px navigation rows and the 28px Projects heading remain intact.
- No unrelated product behavior, routes, database/schema, original image folders or deployment settings change.
- All exact-head checks pass and human visual acceptance evidence is recorded separately.

## Non-goals

No new filters, filter persistence, URL parameters, categories, image-card actions, alternate image-layout modes, additional density modes, inspector behavior, project-management features, visual brand, external assets, promotional badges or public-deployment changes. The source implementation and generated bundle are recorded here. Manual visual acceptance remains a separate owner/local-environment gate.


## Owner clarification and superseding follow-up (2026-12-03)

The visible middle density label is **Balanced**, matching the existing `DensityControl` label; the saved value remains `comfortable`. The owner clarified that the density control should reuse the former Masonry/Grid control's compact outlined capsule and circular icon-button treatment while retaining Roomy/Balanced/Compact density behavior. The categories must stay on one horizontal row at every viewport; Filters must share the inactive category chip's soft neutral fill. The next work is specified in [Gallery controls and card project-picker redesign](2026-12-03-folio-gallery-controls-and-project-picker-redesign.md).

PR #230 is superseded and must not be merged: its partial search/card-label refinement did not satisfy the owner's rendered visual expectations, and the card Add action still used the image-inspector click-through flow. The new plan is the execution source of truth for this follow-up.
