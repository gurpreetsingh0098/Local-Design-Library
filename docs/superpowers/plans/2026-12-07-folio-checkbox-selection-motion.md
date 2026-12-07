# Folio native checkbox-selection motion

**Acceptance policy:** AI-led review and exact-head automated regression checks are the delivery gates. Human visual approval, physical touch-device review and live screen-reader sessions are optional and non-blocking; never claim they ran when they did not.

**Status:** MERGED — VERIFIED in [PR #328](https://github.com/gurpreetsing0098/Local-Design-Library/pull/328), squash commit `721b5bb810f18f1237dad4a0284baecd30f46c88`, exact tested head `f620070b5f2347b58f887c47557a44ceb69b610a`
**Approved:** 2026-12-07
**Workstream:** Cross-phase refinement to Folio's shared native-control language; scheduled within master redesign Phase 6 under the automated acceptance policy.
**Reference:** [Animate UI Base UI Checkbox](https://animate-ui.com/docs/primitives/base-ui/checkbox)
**Design authority:** DESIGN.md, the Folio component-system contract, and the component inventory.

This supporting plan is not a new numbered master phase. It adapts Animate UI's checkbox fill and drawn-indicator feedback to Folio's native HTML, Nunjucks and HTMX architecture. It does not authorize implementation before the existing Phase 5 automated baseline is complete and the automated prerequisites are ready.

## 1. Goal

Give Folio's checkboxes one crisp, consistent state-change response: the checked surface fills into place and the tick draws in, while the checkbox remains immediately usable and its native value changes without waiting for animation.

The effect should make a selection obvious without making a frequently used filter feel theatrical or slow. It should be consistent across all current checkbox groups and reusable by future native checkbox controls, without introducing a second checkbox state owner or a new component runtime.

## 2. Source audit and reference behavior

**Audited source:** verified main at `c019ea23a9b9f436fcb8fe237ad0d8bd1fdd8635`; merged result verified at `721b5bb810f18f1237dad4a0284baecd30f46c88` (2026-12-07).

The source audit found three logical native checkbox groups, all in views/gallery.html:

- **File type:** the native name is **file_type**.
- **Specific format:** the native name is **format**.
- **Source folders:** the native name is **source_id**.

Each option is a native checkbox input inside an associated label using the gallery-filter-check class. The row already has a quiet selected surface (border, accent wash and text colour over 140ms), while the 16px checkbox itself relies on the browser's accent-color. The label row is 40px on desktop and at least 44px for coarse pointers. The gallery filter groups and their fieldset/legend/form values are server-rendered and participate in the existing HTMX Apply/Reset flow.

There is no shared React Checkbox component, no checkbox-specific client controller, and no production animation runtime in package.json. The component contract explicitly keeps Checkbox and Radio native and preserves their form semantics.

The Animate UI reference supplies the intended visual vocabulary:

- Its default **draw** indicator animates the check path and opacity into place; the optional **pop** alternative springs the mark in.
- A separate fill layer expands from roughly 70% to full size while fading in. The checkbox root itself does not scale on press or hover.
- Unchecking reverses the indicator/fill; a second toggle retargets an in-flight transition instead of queuing a stale one.
- Initially checked server-rendered controls appear settled. Pointer and Space-key activation use the same state animation.
- Indeterminate state uses a distinct indicator; reduced motion removes scale and stroke travel while preserving clear state feedback.

Animate UI implements this with Base UI and Motion. Folio should borrow the interaction design, not the React primitive or runtime.

## 3. Motion thesis and approved design

**Focal moment:** the small, local transition from unchecked to checked—the accent fill and tick draw together as one confirmation.

**Continuity:** checked and unchecked states reverse from their current visual progress when a user toggles repeatedly. The label row, surrounding options and filter panel never move.

**Feedback:** the native checkbox state changes immediately. A fill reveal and drawn tick confirm it; the existing row-level selected surface remains the quiet secondary cue.

**Budget:** this control is used repeatedly while refining filters. Keep the entrance within the 150–250ms Operate range and make exit quicker. Do not copy Animate UI's 200ms entrance delay: it adds latency to consecutive filter choices without improving state clarity.

| Part | Target behavior | Folio adaptation |
|---|---|---|
| Checkbox fill | A separate accent layer grows from about 70% to full size and fades in | Use the existing accent/accent-ink tokens; target about 180–220ms. Keep the border geometry stable and do not resize the input |
| Tick indicator | A simple checkmark draws into place with opacity | Animate only the small SVG path's stroke progress and opacity, about 180–220ms, with no 200ms delay. Keep its position fixed |
| Uncheck | The tick erases and fill recedes | Reverse from the current transition state and exit faster, about 120–150ms |
| Selection row | Existing border, accent-wash and text response | Retain the current 140ms row transition; do not add a second row animation |
| Press / hover | No checkbox-root scaling or hover bounce | The state fill/tick is the feedback. Keep the current restrained row hover and no transform |
| State authority | Checked state changes at the interaction frame | The native input remains the only state source; never delay checking, FormData or filtering |
| Initial state | Server-rendered or HTMX-inserted checked values appear at rest | No entrance animation on first paint, filter-panel open or fragment insertion |
| Interruption | Rapid rechecking/unchecking reverses in place | Prefer CSS transitions that retarget from the current computed state; do not queue animations |
| Indeterminate | A dash is shown instead of a tick | Style the native indeterminate state distinctly if used later; do not add parent/child selection logic in this work |
| Reduced motion | State remains obvious without moving artwork | Remove fill scale and stroke travel; keep a brief opacity/colour cue. The native checked state changes immediately |

Use a compact 16px control with a subtly rounded square (approximately 4px radius), preserving the current row geometry. Keep the accent fill and mark contrast clear in both themes. The selected checkbox's border, fill and tick must remain distinguishable without relying on the surrounding row wash alone.

The current gallery-filter-check row treatment remains in place. The checkbox animation is local to the control; it must not scale the whole label, move adjacent text, change option spacing or shift the filter panel.

## 4. Native semantics and architecture boundaries

- Keep input[type=checkbox], checked, name, value, disabled, form association, fieldset/legend and associated labels as the only behavior and state authority.
- Keep the native input visible, focusable and present in the accessibility tree. Do not replace it with a hidden input, a visual-only button, role=checkbox, custom keyboard handling or a parallel state store.
- The checkmark may be a small inline SVG used only as decoration; mark it aria-hidden and keep it out of the accessibility name. Keep the visible label and any source count readable.
- Prefer a reusable CSS class for the native checkbox and its decorative indicator, applied within the existing gallery-filter-check row. Do not create a React Checkbox wrapper, a generic field framework or a Nunjucks macro solely for these three groups.
- Use CSS pseudo-elements/transitions and the SVG stroke. Use the Web Animations API only if Chromium evidence proves CSS cannot reliably retarget rapid changes.
- Keep styling in CSS. Do not use inline styles, React style props, element.style or style.setProperty().
- Do not add @animate-ui/react, motion, Base UI, Radix, React Aria, an AnimateUIProvider, or any other animation dependency. Do not use a global checkAnimation="pop" provider that could also change checkmarks in menus, selects or comboboxes.
- Preserve all three existing filter names and values, Any/All colour behavior, group OR/AND rules, complete filter state, Reset/Apply semantics, CSRF/form submission, HTMX behavior and active-filter chips. Checkbox selection is not a new persistence layer.

## 5. Accessibility, responsive and theme requirements

- Pointer click, label click and Space activation must all use the same visual response. Preserve native tab order and browser checkbox behavior.
- Keep the focus-visible outline independent of the animated fill and tick. Never clip it with the checkbox's visual wrapper or animated layer.
- Preserve the full row as the hit target: 40px minimum on fine-pointer desktop and at least 44px on coarse pointers. Do not shrink the touch target to the 16px visual square.
- Use Folio semantic tokens for border, fill, mark, row surface and focus. Validate non-text boundary contrast and checkmark contrast in light and dark themes.
- Disabled controls stay disabled, do not react to hover/press, and do not play a selection animation.
- If a future native group uses indeterminate state, show a clear dash that is not mistaken for a checked tick. This plan does not add a new select-all or parent/child group.
- Under prefers-reduced-motion: reduce, remove scale and stroke progression but retain a short opacity/colour cue so a change is still perceivable.

## 6. Delivery sequence

1. **Entry gate:** implement when this slice reaches its approved priority and its focused automated tests are defined; no human sign-off is required. This refinement belongs to Phase 6 and remains subject to automated acceptance.
2. **Baseline:** capture the current unchecked/checked rows in File type, Specific format and Source folders, in both themes and desktop/mobile layouts. Record first paint, HTMX fragment insertion, focus, disabled and reduced-motion states before changing markup.
3. **Native markup:** add one small decorative fill/indicator structure around the existing native input in the three Gallery groups. Keep each visible label, source count, input ID/name/value/checked/disabled state and fieldset/legend association intact.
4. **CSS motion:** add the shared checkbox visual contract using Folio tokens. Animate the fill and check path only; preserve the current row highlight, native focus outline, 40px desktop row and 44px coarse-pointer row.
5. **Regression coverage:** extend tests/gallery-filter-controls.test.ts for the source markup and CSS contract, then tests/runtime-smoke.test.ts for real Chromium interactions. Cover pointer/label/Space changes, rapid toggles, initial server-rendered state, HTMX insertion, indeterminate/disabled styling, reduced motion, themes, target size, and filter Apply/Reset/FormData preservation.
6. **Verification:** run the focused tests, full application CI and MariaDB/Chromium + Docker Compose runtime checks. Compare the generated browser assets only if the implementation touches generated frontend source/build inputs (this CSS/Nunjucks-only plan does not require a generated JS controller).
7. **Human acceptance:** inspect desktop/tablet/mobile, light/dark, keyboard focus, 200%/400% zoom and reduced motion; test a physical touch device and screen reader separately from automated browser coverage.

## 7. Acceptance criteria

- File type, Specific format and Source folders use one recognizable checkbox language and the same fill/tick timing.
- The native checked value updates immediately for pointer, label and Space activation; FormData, Reset, Apply, HTMX and current filter results remain unchanged.
- The accent fill grows and the tick draws without a long delay, root scaling, hover bounce, label movement or layout shift.
- Rapid toggles reverse from the current visual state with no stale queued animation.
- Server-rendered checked values and HTMX-inserted checked values appear at rest; only subsequent user changes animate.
- Focus, disabled, indeterminate, light/dark, high-zoom and 44px coarse-pointer behavior remain correct.
- Reduced motion removes scale and stroke travel while preserving a clear checked/unchecked difference.
- No checkbox runtime or package is added; the native form/accessibility contract remains authoritative.
- Source, tests and rendered behavior agree before the roadmap marks implementation as complete. Human visual, physical-touch and live screen-reader observations are not automatically verified and are optional, non-blocking.

## 8. Not in scope

- Replacing native checkboxes with Animate UI/Base UI or converting Gallery Filters to React.
- Adding Motion, a global animation provider, a checkbox state store or a generic Field/Checkbox component layer.
- Changing filter query semantics, group matching, submitted names/values, persistence, Reset/Apply or URL behavior.
- Animating radio groups, toggles, segmented controls, swatches or unrelated buttons; radio selection motion has its own plan.
- Adding select-all, parent/child group logic or new indeterminate behavior.
- Starting this slice before its defined automated prerequisites are ready.

## 8. Completion record

PR #328 passed the exact-head application suite, MariaDB/Chromium runtime (1 test, 0 failures), Docker Compose deployment smoke test, full-history secret scan, backup/restore recovery proof and advisory TypeScript lint. Native checked/indeterminate state remains authoritative; no JavaScript or animation runtime was added.
