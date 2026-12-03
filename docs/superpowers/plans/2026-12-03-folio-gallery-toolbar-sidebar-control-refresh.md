# Folio gallery toolbar and sidebar-control refresh

**Status:** IMPLEMENTED — source and generated frontend assets committed; all four automated gates passed on owner-authored head `66de633`; human visual acceptance open

**Requested:** 2026-12-03

**Scope:** Gallery toolbar and desktop/mobile sidebar control placement
**Design authority:** The existing Folio Studio system in `DESIGN.md`. The user-supplied website-gallery screenshot is a reference for control shapes and hierarchy, not a replacement brand.

## Goal

Give the gallery one coherent language for category pills, sort/density/layout controls, Filters and icon-only actions. Move the **desktop collapse/expand control** into the sidebar's brand row. Keep the mobile menu trigger in the top bar so the off-canvas sidebar can still be opened when hidden.

This is a cross-phase refinement to the already-implemented shell and gallery. It is not a new Folio master redesign phase.

## Source audit

| Area | What exists today | What the refresh should do |
|---|---|---|
| Category rail | `gallery-category-chip` already uses neutral pills and a dark selected state | Keep the pattern; standardize dimensions, spacing and states |
| Filters | `gallery-filter-trigger` is already a pill with tune icon, label, active count and chevron; the desktop panel and mobile sheet already exist | Refine its balance and selected/open states; preserve the existing panel and behavior |
| Masonry/Grid | A rounded segmented control with two icon buttons and independent persisted state | Keep the capsule and make the selected/unselected icon states feel consistent with the rest of the toolbar |
| Density | React `DensityControl` offers Roomy, Balanced and Compact, but its inner buttons still read as a separate rectangular group | Retain three choices and refine their visual grouping without combining them with layout mode |
| Image-card actions | Add to project and Open original are already circular; 36px desktop and 44px coarse-pointer sizing | Treat them as the existing circular-control reference and align their state tokens with the other icon-only actions |
| Top-bar controls | Shared `icon-button`; top-bar actions are 44px circular controls | Keep the shared 44px circular treatment and place desktop collapse in the sidebar brand row |
| Sidebar collapse | Desktop collapse is now in the sidebar brand row; the top bar has a separate mobile menu trigger | Retain the shared delegated handler and resolve the visible trigger at the active breakpoint |

Several toolbar selectors are declared more than once in `static/css/app.css`, including late overrides. Consolidate only the touched selector rules into one clear source of truth; do not perform an unrelated stylesheet rewrite.

## Visual and interaction direction

### Pills and circular controls

- Use existing Folio semantic tokens. Light mode stays neutral-first; dark mode uses the existing graphite surfaces. The active state uses the existing ink/surface contrast; cobalt remains for focus and primary actions rather than decoration.
- Make categories, sorting, density, layout and Filters feel like one family of compact pills/segments. Preserve horizontal category scrolling and avoid forcing every chip into the available width.
- Use circular treatment only for appropriate icon-only controls. Keep text actions as pills or standard action buttons. A circular icon control needs a centered icon, visible focus ring, and coherent hover, pressed, selected and disabled states.
- Keep the existing image-card quick actions circular and available on touch. Do not introduce hover-only actions on coarse-pointer devices.
- Do not copy the reference site's logo, marketing copy, orange offer, promotional badge or `PRO` badge.

### Gallery toolbar

Retain the existing order and meanings: categories, sort, density, Masonry/Grid and Filters.

- Sorting remains the current native select and retains its options and HTMX request.
- Roomy/Balanced/Compact remains a separate three-option density control and keeps `local-design-library-density`.
- Masonry/Grid remains a separate two-option control and keeps `local-design-library-gallery-layout`.
- Filters remains one disclosure trigger with its icon, label, active count and open-state chevron. The count must remain legible at narrow widths.
- Refine spacing and grouping, not behavior. Do not add a second toolbar, extra panels or duplicate state.

### Filter behavior — explicitly unchanged

Preserve every group and submitted value; Reset clearing filter groups while retaining search, category and sort; Apply submitting the complete current selection; active chips and one Clear all action; in-view context across category/search/sort/pagination/inspector navigation; no filter persistence in local storage or URLs; desktop anchored panel; mobile full-height sheet/backdrop; validation-error opening; keyboard operation and focus restoration.

No new filter group, storage key, URL parameter, query semantic or filter controller is part of this plan.

### Implemented control dimensions

- Category chips, sorting, density and Masonry/Grid segments use 36px desktop heights.
- The Filters disclosure trigger deliberately remains 40px on desktop to retain its existing comfortable target; coarse-pointer controls expand to at least 44px.
- Top-bar icon-only controls use a 44px circular treatment.
- The desktop collapsed rail remains 86px for fine pointers. Coarse-pointer desktop uses a measured 92px rail so the 44px collapse control fits beside the 38px compact Folio mark without overlap.
- Density and Masonry/Grid remain independent. Filter query/state behavior is unchanged.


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
3. Refine category, sort, density, layout and Filters presentation without changing server-rendered contracts or state modules.
4. Move the desktop toggle into the sidebar brand row; retain a mobile top-bar menu trigger; update controller state, labels, ARIA attributes and focus behavior.
5. Synchronize `PRODUCT.md`, `DESIGN.md`, `README.md`, `AGENTS.md`, `.impeccable/surfaces/views-index-html.md` and `.impeccable/surfaces/templates-index-html.md` with the shipped behavior.
6. Add focused tests for desktop-toggle placement and mobile-menu behavior. Extend the existing MariaDB/Chromium checks for toolbar states, both themes and responsive layouts. Keep exact filter query key/value assertions and separate density/layout persistence.
7. Run `npm run check`, frontend generated-asset synchronization when source/build inputs change, then the four required exact-head PR gates: application CI, MariaDB runtime, Docker Compose smoke and full-history secret scan.
8. Perform human screenshot review in the Docker-hosted app across desktop/tablet/mobile, both themes, navigation states, hover/touch and keyboard focus. CI is not a substitute for this acceptance.

## Implementation record

- The desktop collapse control is rendered beside the Folio mark in the sidebar brand row. The top-bar menu remains dedicated to opening the mobile drawer; its close, backdrop, Escape, inertness, scroll lock and focus-return behavior remain.
- Gallery pill/segment styling and top-bar circular controls are implemented in `static/css/app.css`; the active toggle selection is centralized in `client/app.ts`.
- `static/js/app.js` was regenerated by the repository workflow. Build-and-sync run [47105569461](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47105569461) completed successfully and committed the generated bundle.
- The source-and-assets content head `3a9d85fd1a1746f66b2c76de4e330ec915b5178b` passed application CI [47105154454](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47105154454), MariaDB/Chromium and Docker Compose [47105154455](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47105154455), and full-history secret scan [47105154445](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47105154445). The later bot-generated asset head `9dda765c76b26df80703fea3462aa866865b8875` was followed by owner-authored head `66de633facfbeda2df703be8c6d2380f4c4da9a2`, which passed all four required gates: [application CI 47106851050](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47106851050), [MariaDB/Chromium and Docker Compose 47106851057](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47106851057), and [full-history secret scan 47106851053](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47106851053). The checkpoint/plan reconciliation creates a newer owner-authored head, whose checks must run again.
- Human screenshot review in the owner's Docker-hosted app, physical touch-device review and screen-reader acceptance remain **Not run**. Automated CI is not visual acceptance.

## Acceptance criteria

- Category, sort, density, layout and Filters form one coherent Folio control system in both themes.
- Icon-only controls use a consistent circular treatment where appropriate; card actions preserve their current functions and touch behavior.
- Masonry/Grid and Roomy/Balanced/Compact remain independent and both saved preferences continue to work.
- Filters looks coherent with the toolbar while every current filter group, Reset/Apply action, active chip and keyboard/mobile behavior remains unchanged.
- Desktop collapse/expand is inside the sidebar brand row; the top-bar menu remains available on mobile.
- Mobile drawer focus, scroll-lock, inertness, Escape and backdrop behavior remain correct.
- Fine-pointer and coarse-pointer collapsed widths are 86px and 92px respectively; fixed icon alignment, 40px navigation rows and the 28px Projects heading remain intact.
- No unrelated product behavior, routes, database/schema, original image folders or deployment settings change.
- All exact-head checks pass and human visual acceptance evidence is recorded separately.

## Non-goals

No new filters, filter persistence, URL parameters, categories, image-card actions, layout modes, density modes, inspector behavior, project-management features, visual brand, external assets, promotional badges or public-deployment changes. The source implementation and generated bundle are recorded here. Manual visual acceptance remains a separate owner/local-environment gate.
