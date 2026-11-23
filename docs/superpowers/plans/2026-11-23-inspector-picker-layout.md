# Inspector Picker and Layout Fix Implementation Plan

> **For agentic workers:** Follow this plan task-by-task. Steps use checkbox syntax for tracking.

**Goal:** Correct the inspector's desktop sizing, picker placement, and project-color consistency without changing existing workflows.

**Architecture:** Keep the native popover and CSS anchor positioning. Generate picker colors through the existing same-origin `/project-colors.css` endpoint so they comply with CSP. Use a bounded flex/grid layout for desktop and leave mobile in its existing stacked flow.

**Tech Stack:** Node.js 24, Express, Nunjucks, CSS, Node's built-in test runner.

**Spec:** `docs/superpowers/specs/2026-11-23-inspector-picker-layout-design.md`

## Global Constraints

- Preserve the existing app stack and add no dependencies.
- Respect `style-src 'self'`; do not add inline style attributes or JavaScript style writes.
- Preserve mobile stacking, project membership actions, search, create-project, Escape dismissal, zoom, and image navigation.

## Review Focus

- Project color `none` remains neutral; only validated six-digit hex colors generate CSS.
- Invalid project IDs and malformed colors cannot enter generated CSS selectors/declarations.
- Picker remains anchored and viewport-aware when the Add button is near a dialog edge.
- Long project lists scroll inside the picker while search and Create remain visible.
- Mobile layout does not inherit the desktop fixed-height/flex treatment.

---

### Task 1: Lock project-color stylesheet behavior

**Files:**
- Modify: `projects.js`
- Modify: `server.js`
- Modify: `views/inspector-project-picker-results.html`
- Test: `tests/inspector-project-picker.test.js`

- [x] **Step 1: Add regression tests** for valid color rules, invalid IDs/colors, picker data attributes, and layout declarations.
- [x] **Step 2: Run CI** and confirm the missing color-rule helper causes the new tests to fail.
- [ ] **Step 3: Add `projectColorStylesheetRules(rows)`** in `projects.js`; generate sidebar/title/picker-name text rules and picker-dot background rules only for positive safe IDs and valid six-digit hex colors.
- [ ] **Step 4: Use the helper in `GET /project-colors.css`** and export it for the test seam.
- [ ] **Step 5: Replace inline picker color styles** with `data-project-id` attributes on the dot and name.
- [ ] **Step 6: Run the targeted tests** and verify they pass.

### Task 2: Correct inspector layout and picker placement

**Files:**
- Modify: `static/css/app.css`
- Test: `tests/inspector-project-picker.test.js`

- [ ] **Step 1: Make the desktop dialog a bounded flex column** and let the panel/content/grid row consume the available height.
- [ ] **Step 2: Set the preview shell to fill the content row** and keep the details rail independently scrollable.
- [ ] **Step 3: Restore the mobile dialog to auto height and the existing stacked layout.**
- [ ] **Step 4: Anchor the picker above-left of Add**, with block/inline flip fallbacks and a most-height placement preference.
- [ ] **Step 5: Keep picker results as the scrollable region** while search and Create remain fixed.
- [ ] **Step 6: Run the targeted tests** and the full repository check/build command.

### Task 3: Document and review

**Files:**
- Modify: `PRODUCT.md`
- Modify: `DESIGN.md`
- Modify: `.impeccable/surfaces/views-index-html.md`

- [ ] **Step 1: Document the corrected picker, color, and responsive layout behavior.**
- [ ] **Step 2: Review the full diff** for CSP compliance, scope creep, mobile regressions, and preserved workflows.
- [ ] **Step 3: Report CI results and explicitly note that browser visual verification is outstanding if no browser session is available.**
