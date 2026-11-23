# Sidebar Simplification Implementation Plan

> **For agentic workers:** Follow this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Simplify Folio's sidebar presentation while preserving all existing navigation and project interactions.

**Architecture:** Keep the current Nunjucks sidebar and its HTMX/JavaScript contracts. Make the visual changes in the existing stylesheet, update its cache key, add focused Node regression tests, and synchronize the design documentation.

**Tech Stack:** Node.js 24, Nunjucks, CSS, Node's built-in test runner, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-23-sidebar-simplification-design.md`

## Global Constraints

- Preserve current routes, template data, HTMX contracts, and project/category behavior.
- Keep the existing category-based All images destination; do not add a duplicate link.
- Add no dependencies, JavaScript behavior, or inline styles.
- Preserve collapsed desktop icons and mobile drawer behavior.

## Review Focus

- The category filter remains directly above the category links.
- Project pin, More options, create, collapse, and archived controls remain reachable.
- Collapsed mode keeps category/project icons and usable targets.
- Touch devices do not depend on hover to reveal project controls.
- Dark mode and keyboard focus remain legible after removing section backgrounds.

---

### Task 1: Lock the new sidebar contract

**Files:**
- Create: `tests/sidebar-simplification.test.js`
- Read: `views/index.html`
- Read: `views/project-sidebar-list.html`

- [x] Add tests for unboxed navigation sections and a stacked footer.
- [x] Add a structure assertion for Projects, category search, archived projects, pin controls, and Settings.
- [x] Run the test suite on the test-only PR and confirm the two new presentation assertions fail against the current CSS while the navigation-contract assertion passes.

### Task 2: Simplify the existing sidebar styles

**Files:**
- Modify: `static/css/app.css`
- Modify: `views/index.html`

- [ ] Remove the Projects/category panel borders, backgrounds, and rounded containers.
- [ ] Use section spacing and one divider between Projects and Browse by category.
- [ ] Stack source status and Settings in the footer, with a single top divider.
- [ ] Preserve collapsed desktop alignment and mobile drawer behavior.
- [ ] Bump the stylesheet cache key.

### Task 3: Document and verify

**Files:**
- Modify: `DESIGN.md`
- Modify: `.impeccable/surfaces/views-index-html.md`
- Create: this specification and plan.

- [ ] Replace the old bordered-panel design direction with the simplified section hierarchy.
- [ ] Run the focused test and full `npm run check` through GitHub Actions.
- [ ] Review the PR diff for scope, responsive rules, and preserved interactions.
- [ ] Report browser-level visual checks separately if no browser session is available.
