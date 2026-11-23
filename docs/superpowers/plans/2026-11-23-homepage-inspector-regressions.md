# Homepage and Inspector Regression Fixes Implementation Plan

> **For agentic workers:** Follow this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Correct the advanced-filter initial state, closed inspector visibility, project-picker direction, and redundant membership success messages.

**Architecture:** Keep the existing Nunjucks templates, CSS anchor positioning, native dialog/popover, and project membership response flow. Change only the incorrect state/placement declarations and suppress success text at the picker response seam.

**Tech Stack:** Node.js 24, Express, Nunjucks, HTMX, CSS, Node's built-in test runner.

**Spec:** `docs/superpowers/specs/2026-11-23-homepage-inspector-regressions-design.md`

## Global Constraints

- Preserve filter query state and validation feedback.
- Preserve existing project membership actions, project sidebar refresh, keyboard behavior, mobile layout, and CSP rules.
- Add no dependencies or JavaScript-based geometry calculations.

## Review Focus

- Active advanced filters remain selected and counted while More filters is collapsed.
- Validation errors still expose the advanced filter panel.
- A closed native dialog remains absent at desktop widths where the dialog uses flex.
- Picker remains attached below Add and escapes the inspector's clipping boundary.
- Add/remove response updates the icon and accessible label without success messages; failures remain visible.

---

### Task 1: Lock the initial-state regressions

**Files:**
- Create: `tests/homepage-inspector-regressions.test.js`
- Modify: `tests/inspector-project-picker.test.js`

- [x] Add tests proving advanced filters do not force the disclosure open, while validation errors may.
- [x] Add tests proving flex display is scoped to the open inspector dialog.
- [x] Add tests proving the picker is anchored below Add and only flips horizontally.
- [x] Add tests proving picker success responses render no status copy while error messages remain available.
- [x] Run CI on the test-only change and confirm all four regression assertions fail against current source.

### Task 2: Apply the minimal fixes

**Files:**
- Modify: `views/gallery.html`
- Modify: `static/css/app.css`
- Modify: `projects.js`
- Modify: `views/inspector-project-picker-results.html`

- [x] Open More filters only when validation errors exist.
- [x] Scope desktop flex display to `.inspector-dialog[open]`.
- [x] Place the project picker below Add, retaining top-layer behavior and horizontal viewport fallback.
- [x] Suppress success messages for picker add/remove while retaining error feedback.
- [x] Run the full `npm run check` workflow; regression tests and UI build pass.

### Task 3: Document, verify and review

**Files:**
- Modify: `PRODUCT.md`
- Modify: `DESIGN.md`
- Modify: `.impeccable/surfaces/views-index-html.md`

- [x] Document the default-collapsed filter disclosure and the picker direction/feedback behavior.
- [x] Review the diff against this spec and project constraints.
- [x] Run `npm run check` and report browser verification separately; browser visual testing remains outstanding.
