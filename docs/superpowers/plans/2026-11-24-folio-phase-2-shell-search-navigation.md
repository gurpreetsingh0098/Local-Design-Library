# Folio Phase 2 — Shell, search, and navigation implementation plan

> **For agentic workers:** Use the existing Superpowers TDD and verification workflow. This phase was implemented on its own topic branch and merged independently after Phase 1.

**Goal:** Finish the Folio Studio application shell and responsive navigation without changing gallery, filter, project, inspector, or server behavior.

**Architecture:** Preserve the existing Nunjucks/HTMX shell and browser controller. Keep the desktop sidebar geometry in its current CSS contract; make the mobile drawer an explicit state that controls inertness, focus return, scroll locking, and its adjacent backdrop. Keep global search and its HTMX form unchanged while grouping the existing utility actions visually and semantically.

**Tech Stack:** TypeScript browser controller, Nunjucks, CSS, Node.js test runner, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-24-folio-full-visual-overhaul-design.md`

## Global Constraints

- Preserve Node.js 24.15+, Express, Nunjucks, HTMX, MariaDB, route and template data contracts.
- Keep all authored interface styling in CSS; do not add style attributes, React style props, `element.style`, or `style.setProperty()`.
- Keep desktop collapsed sidebar width 86px, navigation rows 40px, Projects heading 28px, and the fixed left-aligned icon rail.
- Mobile always shows the full wordmark, labels, and controls; do not reuse the desktop collapsed mode.
- Keep the original image folders read-only and do not change filter URL/storage behavior.
- Never hand-edit generated `static/js/` or `static/ui/` assets.

## Review Focus

- Viewport crossing while the drawer is open: it must close, release inertness, and leave the saved desktop-collapse setting untouched.
- Repeated HTMX history restoration: shell control listeners must not accumulate or toggle twice.
- Long category/project names and large counts: labels must truncate without shifting the fixed icon rail or causing horizontal overflow.
- Keyboard shortcut composition/repeat/Alt events: none may steal focus or interrupt editable controls.
- Native dialog/popover open while the drawer is open: Escape must still close the top-most native interaction first.

## Files

- Modify `views/index.html`: sidebar relationship, labelled utility group, adjacent inert backdrop.
- Modify `client/app.ts`: drawer state, focus return, inert/background lock, Escape, and guarded search shortcuts.
- Modify `static/css/app.css`: shell rhythm, utility cluster, mobile drawer visibility/scroll lock, touch-size states.
- Modify `tests/sidebar-navigation.test.ts`: shell and keyboard regression checks.
- Update `PRODUCT.md`, `DESIGN.md`, `AGENTS.md`, `README.md`, both Impeccable surface briefs, and the phase/spec plans.

## Implementation record

- [x] Add first-paint-independent tests for drawer relationships, topbar utility grouping, keyboard safety, and desktop geometry.
- [x] Confirm RED against the original Phase 2 base commit.
- [x] Implement the Nunjucks shell and mobile drawer state.
- [x] Implement the Folio utility group and responsive CSS refinements.
- [x] Run the full `npm run check` and review generated asset synchronization.
- [x] Run GitHub Runtime smoke tests (MariaDB/indexing/SQLite and Windows launcher/Explorer passed).
- [x] Review the final source/generated diff.
- [x] Open a separate PR to `main` (#94); merged into `main` on 2026-11-24.

## Exit criteria

The drawer is operable by mouse, touch, and keyboard with a visible focus path and no interaction with the obscured workspace. Search, theme, grayscale and notification controls retain their existing behavior. Desktop sidebar geometry and independent scrolling are unchanged. CI and runtime smoke tests pass; manual browser review is recorded separately because CI cannot establish visual quality.
