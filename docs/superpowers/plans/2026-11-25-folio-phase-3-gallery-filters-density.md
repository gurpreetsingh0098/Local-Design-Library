# Folio Phase 3 — Gallery, filters, sorting, and density

> **For agentic workers:** Use the Superpowers TDD and verification workflow. Deliver this phase on its own topic branch and open a review PR; do not merge without explicit user approval.

**Goal:** Make the library image wall easier to scan and make filtering feel like one coherent, predictable workspace.

**Architecture:** Preserve the existing Nunjucks/HTMX gallery route and complete in-page filter-state form. Consolidate the four filter disclosures into one grouped desktop panel and full-height mobile sheet; keep filter serialization, server predicates, clean browser URLs, category/search carry-over, density first-paint initialization, and masonry sizing unchanged.

**Tech Stack:** Node.js 24.15+, TypeScript browser controller, Express, Nunjucks, HTMX, CSS, React density control, Node.js test runner, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-24-folio-full-visual-overhaul-design.md`

## Global Constraints

- Preserve Node.js 24.15+, Express, Nunjucks, HTMX, MariaDB/MySQL, routes, and template data contracts.
- Keep authored styling in CSS only; do not use style attributes, React style props, `element.style`, or `style.setProperty()`.
- Preserve filter names, normalization, validation, OR/AND semantics, OKLab tolerance, and server-side predicates.
- Keep filter state out of browser storage and browser URLs; a full reload clears filter groups.
- Preserve in-page carry-over for category navigation, search, sort, pagination, and inspector previous/next.
- Preserve density storage and the early `gallery-density-state.js` bootstrap for library and project grids.
- Preserve first-visible-image eager/high-priority loading, below-fold lazy loading, reserved image dimensions, and the masonry row-span calculation.
- Original image folders remain read-only. Do not add dependencies or external assets. Never hand-edit generated `static/js/` or `static/ui/` output.

## Review Focus

- Reset clears filter groups while preserving active search, category, and sort.
- Active-filter chips and Clear all retain their existing behavior and clean-link semantics.
- Colour picker controls continue to work after HTMX swaps; custom swatch storage remains separate from transient filter state.
- Validation errors open the panel; an error-free initial view leaves it closed.
- The mobile backdrop and close action dismiss the sheet and return focus to the Filters trigger without submitting.
- All three density choices remain independent of theme and continue to affect library and project grids on first paint.

## Task 1 — One coherent Filters panel

**Files:** `views/gallery.html`, `server.ts`, `client/app.ts`, `static/css/app.css`, `tests/gallery-filter-controls.test.ts`.

- One `details[data-auto-dismiss]` owns the filter panel.
- Groups: Shape and dimensions; Colour; File type and format; File size and modified date; Source folders.
- One submit action applies the complete current form. Open automatically only if `page.filter_errors` is non-empty.
- Reset uses clean full/partial URLs that remove filter-group parameters while preserving `q`, `category`, and `sort`.
- The mobile sheet includes a real backdrop button and a close button; both close the disclosure and restore focus to the summary.
- Do not add a second form, filter store, local-storage key, URL state, custom modal manager, or client-side filtering engine.

## Task 2 — Gallery hierarchy and image framing

**Files:** `static/css/app.css`; keep `views/gallery_items.html` loading, dimensions, file-type and caption contracts unchanged.

- Tighten heading/count and toolbar alignment across widths.
- Keep the masonry wall image-first: a quiet file-type overlay, deliberate frame edge, readable filename and restrained category marker.
- Preserve the existing masonry row-span and density-specific breakpoints. Do not trade away image area for decorative card chrome.
- Avoid layout-changing motion; image hover is subtle and disabled under reduced motion.

## Task 3 — Documentation, verification, and review

**Files:** `DESIGN.md`, `PRODUCT.md`, `README.md`, both `.impeccable/surfaces/` briefs, the overall and Phase 2 plan records, this plan.

- Run `npm run check` (strict type checks, regression tests, browser-controller build, React/Vite build and generated outputs).
- Review sync-generated assets and `git diff --check`.
- Open a PR and confirm both `CI` and `Runtime smoke tests` pass.
- Manual browser QA remains required at 1440, 1024, 768 and 390px in light/dark themes with a populated library. GitHub access alone cannot launch the user's local app; report this gap rather than claiming visual verification.

## Implementation record

- [x] Inspect current gallery, filter state, density, masonry and route contracts.
- [x] Add test-first acceptance coverage for unified grouping, reset URL contract and mobile sheet.
- [x] Observe intended RED on the original filter markup; correct test syntax before implementation.
- [x] Consolidate groups into one panel and add close/reset behavior.
- [x] Refine toolbar, active chips, image framing and captions without changing image loading.
- [x] Synchronize product, design, README and surface briefs; update earlier plan records.
- [x] Run the full check and inspect generated synchronization; CI and generated-assets verification passed.
- [x] Open and merge PR #95 against `main` on 2026-11-24.

> **Reconciled status (2026-12-02):** This phase's implementation and exit criteria were delivered in PR #95. Later gallery refinements and browser regression coverage are tracked in the master roadmap; the remaining manual Phase 5 acceptance gate is not a reason to leave this implementation plan's merge tasks unchecked.

## Exit Criteria

One Filters entry point; one persistent Reset/Apply footer; anchored desktop panel and full-height mobile sheet; all filter and density invariants preserved; image-loading contracts intact; automated checks passing; manual visual QA explicitly recorded.
