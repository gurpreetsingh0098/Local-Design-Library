# Folio circular colour-swatch and inline selection system

**Acceptance policy:** AI-led review and exact-head automated regression checks are the delivery gates. Human visual approval, physical touch-device review and live screen-reader sessions are optional and non-blocking; never claim they ran when they did not.

**Status:** MERGED — VERIFIED in [PR #325](https://github.com/gurpreetsing0098/Local-Design-Library/pull/325) as squash commit `c019ea23a9b9f436fcb8fe237ad0d8bd1fdd8635`
**Approved for planning:** 2026-12-07
**Workstream:** Cross-phase visual refinement across Gallery filters (master redesign Phase 3) and the project editor (Phase 5).
**Scheduling:** This is the first Phase 6 visual slice by product priority. Start it with focused automated regression coverage; no human acceptance prerequisite applies.
**Master plan:** [Folio full visual overhaul](2026-11-24-folio-full-visual-overhaul.md)
**Related motion contract:** [Consistent native radio-selection motion](2026-12-07-folio-radio-selection-motion.md)

This is a supporting plan, not a new numbered master phase. Phase 5's existing automated baseline remains in force; implement this as the first Phase 6 UI slice with focused tests and exact-head automated checks.

## Goal

Give the project editor and Gallery colour filters one recognisably Folio circular swatch language. Make every selected colour obvious in the place where it is chosen, without duplicating selected colours in a separate strip.

The visual language is shared; the interaction models are not. Project colour remains one native radio selection. Gallery colour remains a multi-select set of up to five toggle buttons.

## Source audit

The current source has two visibly different treatments:

- **Project editor:** `views/index.html` renders `.project-color-option` choices as native radios with circular `.project-color-swatch` fills, named labels, a patterned None option and a custom hue wheel. The visible preset disk is approximately 25px. Selection is represented by a focus-coloured outline/halo.
- **Gallery Filters:** `views/gallery.html` renders `.gallery-color-swatch` as a 40px rounded-square button containing a 26px square fill. The panel separately renders a “Selected colours” strip using 30×24px rectangular swatches and remove buttons.
- **State ownership:** `client/gallery-controls.ts` already owns the multi-select interaction, hidden `name="color"` values, the five-colour cap, `aria-pressed`, count, custom swatch persistence and Any/All filter controls. It currently rebuilds the separate selected-colour strip whenever selection changes.

The refactor should remove the visual duplication, not replace the existing form model or combine radio and multi-select behavior.

## Approved design direction

### 1. One circular swatch visual language

Use a shared CSS visual contract across both surfaces rather than introducing a new React component or runtime:

- Every actual colour sample is a true circle, including preset colours, user-saved colours, None, Custom and the Gallery custom-colour preview. Remove square and rounded-square colour fills.
- Use a roughly 28–30px visible colour disk inside a consistent 40px desktop interaction area; provide at least 44×44px for coarse-pointer interaction. Keep the visible sample optically centred.
- Preserve the actual sampled hue. Do not fill the entire option with Folio cobalt, place an opaque centre dot over the colour, or tint the saved colour to communicate selection.
- Keep unselected circles quiet with a fine theme-aware neutral edge. Hover may clarify the edge, but must not scale the swatch or suggest selection.
- Use Folio's existing semantic accent/selection tokens. Do not introduce a new palette or use project colours as the selection accent.

### 2. Selected state is visible on the swatch itself

Every selected swatch uses two complementary, non-colour-only cues:

1. A clear outer accent ring with a narrow neutral surface gap around the circular sample.
2. A small, high-contrast check badge attached to the upper-right edge of the sample. Keep it compact so most of the user-chosen hue remains visible.

Use the same geometry and visual weight in the project editor and Gallery Filters. The badge must remain legible in both themes and over very light, very dark, and saturated colours. Selected text labels in the project editor may gain a modest contrast/weight increase, but must not become a coloured pill or a large accent surface.

Keep keyboard focus separate from selection: `:focus-visible` gets its own immediate, high-contrast outer focus indicator and must remain obvious when the option is already selected. Do not make the selected ring double as the only focus signal.

The selection indication is static on initial render and changes immediately with the underlying native state. Use only a short, restrained opacity/ring feedback when state changes; any motion must align with the related native-radio motion plan and reduced-motion rules.

### 3. Project editor — single-choice radio

- Keep the existing native `input[type="radio"]`, shared `name="color"`, values, checked state, `fieldset`, `legend`, and associated labels as the sole state authority.
- Keep the readable colour names beneath the circles; they help distinguish the preset choice and remain part of the accessible name.
- Keep None as a circular, visibly patterned no-colour sample. Its selected check badge must still be clear.
- Keep Custom as a circular hue wheel. Preserve the separate native `input[type="color"]`, its accessible name, click/keyboard behavior, `custom_color` value and existing form submission/validation. The selection badge and radio halo must not intercept the actual colour input.
- Preserve create and edit behavior, server validation, restoration of the previously saved choice and immediate project-marker refresh after a successful save.

### 4. Gallery Filters — multi-select buttons

- Keep the palette and custom-swatch choices as native buttons with `aria-pressed`; do not convert this multi-select into radios, checkboxes or a custom grid/roving-tabindex widget.
- Make every palette and user-saved swatch a circular sample inside the same interaction geometry as the project editor. Apply the outer ring and check badge directly to each selected button.
- Remove the separate rectangular “Selected colours” swatch strip and its per-selected-colour remove buttons. A selected colour is removed by activating that same swatch again; its pressed state, ring and check badge all clear together.
- Replace the strip's redundant visual role with a compact count-only status, such as `2 of 5 selected`. Keep the five-colour limit visible and preserve the existing status message when the limit is reached. Do not render a second list or row of selected colour chips.
- Preserve the hidden `name="color"` inputs as the submitted value source, including initial values from the server and dynamic updates. Keep Any/All matching, OKLab tolerance, Reset/Apply, active-filter chips outside the panel, HTMX swaps, and the rule that filters are not persisted across a full page reload.
- Keep removal of a user-saved item from “Your swatches” as a separate management action. It removes the saved palette entry, not merely its current filter selection, and must not be confused with the selected check badge.
- Keep the custom HEX/native-colour editor and add-swatch flow intact. Make its preview a circular sample consistent with the palette.

## Architecture and implementation boundaries

- Keep the current Nunjucks/HTMX templates and `client/gallery-controls.ts` controller. Use the existing markup/state architecture and CSS; no new React island or shared UI runtime is needed.
- A shared visual utility/class contract is appropriate; a new generic colour-picker component abstraction is not required.
- The Gallery controller remains authoritative for the selected colour set. Remove only the duplicate selected-list DOM rendering and event path; keep hidden form values, count updates, `aria-pressed`, status announcements, custom palette persistence and HTMX re-initialization.
- Do not create a second state source in CSS, markup or a React island. The selected ring/check must reflect the native checked or `aria-pressed` state.
- Keep all authored styling in CSS. Do not use inline styles, React `style` props, `element.style` or `style.setProperty()`.
- Use existing theme-aware surface, border, accent and focus tokens. Do not add dependencies, remote icons or a new colour palette.

## Accessibility, responsive and theme requirements

- Project options retain native radio arrow-key navigation, Space activation, label activation and form submission.
- Gallery swatch buttons remain independently keyboard-operable with native Enter/Space activation and expose selection through `aria-pressed`. Do not add arrow-key handling or roving focus to the existing toggle-button group.
- Keep focus-visible separate from selected state and visible in light/dark themes, at 200% zoom and when the page's grayscale preview is enabled.
- The ring plus check badge means selected state is not conveyed by hue alone. Check badge contrast and focus-indicator contrast against the actual circle/background combinations; meet WCAG 2.2 AA control/focus requirements.
- Keep targets at least 44×44px on coarse pointers without changing the surrounding filter-sheet/dialog geometry.
- Disabled options remain visibly disabled, are not hover-highlighted and do not respond to press motion.
- Respect `prefers-reduced-motion`: remove scale/overshoot and retain only immediate or brief opacity/border feedback. No selected state may depend on animation to become visible.
- Ensure selected states are correct on initial server render and after HTMX fragment swaps; do not flash all filter swatches as unselected while the controller hydrates.

## Delivery sequence

1. **Entry gate:** confirm that relevant automated regression tests are in place and green before beginning this implementation. This refinement does not advance or replace that gate.
2. **Baseline:** capture the project editor and Gallery Colour filter section in light/dark themes and desktop/mobile widths, including selected, unselected, None, Custom, maximum-selection and disabled/focus states.
3. **Shared geometry:** implement the circular swatch disk, interaction target, selected ring/check badge and independent focus indicator using existing Folio tokens and CSS ownership.
4. **Project editor:** apply the shared visual contract to preset, None and Custom radio options while preserving native form/validation behavior.
5. **Gallery Filters:** apply the same visual contract to palette and custom swatches; remove the separate selected-colour strip and redundant remove path; retain a count-only selected summary and same-swatch deselection.
6. **Regression coverage:** add/update focused template/controller and Chromium tests for visual state, form serialization, single vs multi-select semantics, initial state, rapid toggles, HTMX swaps, maximum selection, custom palette persistence, keyboard/focus, theme and reduced motion.
7. **Acceptance:** review desktop/tablet/mobile, both themes, grayscale, high zoom, keyboard and physical touch; record screen-reader review separately from CI. Confirm swatches remain circular and selection remains obvious without the separate strip.

## Acceptance criteria

- Project editor and Gallery Filters use the same true circular colour-swatch language and consistent sample/hit-area geometry.
- Selected swatches are immediately recognisable from the outer ring and high-contrast check badge, without obscuring the chosen hue.
- Project colour remains a single native radio choice with names, None, Custom and unchanged create/edit persistence.
- Gallery colour remains a multi-select set of up to five native toggle buttons with working `aria-pressed`, same-swatch deselection and count-only feedback.
- No separate selected-colour swatch strip or duplicate row of selected chips remains inside the Filters panel.
- Hidden submitted values, Any/All matching, tolerance, Reset/Apply, HTMX behavior, custom-swatch persistence and active-filter chips remain unchanged.
- Selection and focus are visually distinct, accessible without colour alone, and correct in both themes, grayscale and high zoom.
- Coarse-pointer controls remain at least 44×44px and reduced motion removes spatial/overshoot effects.
- No new runtime dependency, inline styling, route change or product-state duplication is introduced.
- Automated and manual acceptance are reported separately. Implemented and merged. Exact tested PR head `83fa70add4e24ec3c15a28acd9400f2c34dd87c4` passed application, MariaDB/Chromium, Docker Compose, full-history scan, backup/restore and advisory lint; generated assets were synchronized successfully.

## Not in scope

- Changing project colour values, saved project-marker styling, sidebar identity markers or the inspector project picker.
- Changing Gallery colour matching, OKLab math, Any/All meaning, the five-colour limit, HEX validation or custom-swatch storage.
- Reworking the filter panel layout, project editor dialog structure, colour palette contents or project form routes.
- Replacing native controls, creating a new React colour-picker primitive, or adding Animate UI/Base UI/Motion/other runtime dependencies.
- Beginning Phase 6 before Phase 5 automated acceptance is complete.
