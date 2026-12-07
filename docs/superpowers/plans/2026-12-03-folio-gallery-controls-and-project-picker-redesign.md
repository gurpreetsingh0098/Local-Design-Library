# Folio gallery controls and card project-picker redesign

**Status:** MERGED — VERIFIED in PR #232 as squash commit `f5d342774fc4a51e5859d3f65bba4975d8335a12`. The exact PR head `c57c2e7eddf88e983a0d0f83fc52543f4b3c6791` passed application CI #47194452591, MariaDB/Chromium + Docker Compose runtime #47194452933, and full-history secret scan #47194452641. Generated assets are current. Owner screenshot/touch/keyboard/screen-reader acceptance remains Not run.
**Requested:** 2026-12-03
**Scope:** Cross-phase refinement of the existing Folio shell, gallery toolbar, image cards and inspector project membership controls. This is not a new master redesign phase.
**Design authority:** The three owner-supplied screenshots in this task: the current gallery, the current image inspector, and the Osenary/Grid inspiration reference. Preserve the established Folio Studio identity; borrow the reference's control geometry, neutral fills, hierarchy and interaction patterns rather than its brand or promotional content.

## 1. Why this work is reopened

The owner supplied two screenshots of the currently running local Folio UI and a third reference screenshot. The local gallery still shows category options wrapping across multiple rows, the wrong density-control treatment, and Filters without the reference's filled neutral pill. The inspector screenshot also shows the project-membership Add control and its picker using borders that are too dark.

The current GitHub state was reconciled before writing this plan:

- PR #229 is merged into `main` as `0a58fe5`. It provides the single masonry presentation and the first toolbar/category-rail pass, but the owner's screenshots show that the resulting local visual experience does not meet the intended control design.
- PR #230 is **closed unmerged as superseded by this plan**. Its automated checks passing did not mean the owner had accepted the rendered interface. Do not reuse its partial search/card-label changes as the completed design. Its branch may be consulted for isolated code, but every reused change must be revalidated against this plan.
- A source audit found the direct cause of the card Add bug: `client/app.ts` handles `[data-gallery-add-to-project]` by clicking the card's `.image-link`, then waiting for the inspector swap before opening the inspector picker. This deliberately opens the image viewer first, which is the opposite of the requested interaction.
- The source audit also found that the old `gallery-layout-control` was the desired segmented visual pattern, while `DensityControl` already owns the three saved density values. The required design is to reuse the former's appearance for the latter's behavior, not restore a Masonry/Grid preference.

The existing screenshots are the baseline to compare against. Do not claim visual completion from the source tree or CI alone.

## 2. Product invariants and decisions already resolved

Do not ask the owner to repeat these decisions during implementation.

1. Folio has **one responsive masonry presentation** with natural image proportions. Do not add a grid mode or a separate layout preference.
2. The three saved density values remain `roomy`, `comfortable`, and `compact`, using the existing `local-design-library-density` key and the existing first-paint application behavior. The visible and accessible middle label is **Balanced**, matching the existing `DensityControl` label. Preserve the internal stored value `comfortable`; do not rename or migrate the preference.
3. The density control takes the **visual construction** of the former Masonry/Grid capsule: one outlined pill-shaped group containing three compact circular icon buttons; the selected icon sits on a dark Folio-ink circle with a light icon. The buttons represent Roomy, Balanced and Compact, not masonry/grid modes. The visual control is icon-led; each button retains an accurate accessible name and a short tooltip with its density name.
4. Categories occupy exactly one horizontal row at every viewport. They never wrap into a second line. Overflow is handled inside the rail with horizontal scrolling, edge fades and directional arrows, not by increasing the toolbar's height.
5. Filters uses the same soft neutral filled pill language as inactive category chips. Preserve the existing filter panel and all filter/query semantics.
6. Clicking a card's Add-to-project action opens only the project picker, anchored to that exact Add button. It must not open the image inspector, navigate to the image URL, or trigger the image link's HTMX request. Clicking the image itself continues to open the inspector; Open original remains a separate action.
7. The inspector's Add button and the gallery card's Add button use the same project-membership picker component and server membership behavior. Do not create a second membership model or duplicate add/remove routes.
8. Keep Folio's current neutral/indigo/mineral/graphite palette. Do not copy Osenary's logo, orange promotion, sale artwork, pricing copy or PRO badge.

## 3. Visual specification

### 3.1 Toolbar hierarchy

Keep the existing page title and image count. Below them, arrange:

- A full-width, single-row category rail.
- A compact actions row containing Sort, the three-option density capsule, and Filters. Keep the existing semantic order and state; at narrow widths, actions may wrap to a deliberate second row, but the category rail itself must stay one row.

The global search in the top bar remains a full rounded pill with the compact circular trailing action from the reference direction. Preserve its existing query, shortcut and HTMX behavior. Icon-only controls throughout this surface use a round hit-area and a round, neutral hover surface; do not use rectangular hover corners or lift the controls.

### 3.2 Category rail

- Use a flex row with `flex-wrap: nowrap`; each chip has `flex: 0 0 auto` and `white-space: nowrap`. The scroll viewport owns horizontal overflow and must not increase page width.
- Inactive chips use the same subtle, theme-aware neutral fill as Filters. Use existing semantic surface/ink/line tokens or a narrowly scoped neutral control token; do not hard-code the screenshot's pixel colour.
- The active chip uses a strong Folio-ink fill with surface text. Maintain visible category names; do not replace them with generic labels.
- Fade the left/right rail edges only when more content exists in that direction. Reveal circular left/right arrows on hover and keyboard focus; arrows scroll the rail by a measured, useful increment. Keep native horizontal swipe/trackpad scrolling.
- Below the desktop breakpoint, retain the same one-line geometry and allow the rail to occupy the full available width. Do not apply `flex-wrap: wrap` at 900px, 760px, 520px, 420px or 380px. The arrows and fades must not cover chip labels or prevent touch scrolling.
- Provide a keyboard path (Tab to the arrow buttons, left/right movement where already supported, Home/End where appropriate), clear focus rings, accessible arrow names and disabled states at the ends.

### 3.3 Sort, density and Filters

- Sort retains its existing native select, options, value and request semantics; style it as a quiet neutral pill compatible with the reference.
- Replace the visible Roomy/Balanced/Compact text-heavy group with an **icon-led three-segment capsule** using the previous `.gallery-layout-control` shape language and the existing density state. Keep labels in `aria-label`, title/tooltip and screen-reader text. The middle label is Balanced.
- Reuse the density SVG/icon language already in `ui/src/components/density-control.tsx` where possible. Verify the icons communicate progressively larger, medium and denser arrangements at a glance. Do not invent a fourth option or change preference storage/default.
- The capsule has one subtle outer border and neutral surface. Buttons are circular within it; selected is dark ink/light glyph, inactive is transparent or subtle neutral, and hover is a circular neutral fill. Preserve pressed/selected/disabled/focus states. Do not animate the gallery's column width through a slow resize; any layout adjustment should feel immediate and stable.
- Filters is a soft gray/neutral filled pill with the sliders/tune icon, the word Filters, the current count when non-zero, and its chevron. Its fill must visually match the inactive category-chip family. Keep it 40px high on fine-pointer desktop and at least 44px on coarse-pointer/touch. Open/hover states remain neutral, not a dark outline or saturated accent. Do not add a PRO badge.
- Keep the existing filter disclosure, desktop anchored panel, mobile sheet, validation behavior, Reset and Apply semantics, applied-filter chips, keyboard focus restoration and current filter context unchanged.

### 3.4 Image cards and card labels

- Keep the image-first card hierarchy and the single masonry wall.
- Show one category pill at the bottom-left of the image preview. Do not display the filename or file-type badge/caption below or over the image as a second label. Keep the filename in `alt` text and in the image link's accessible name; include the category in that accessible name too.
- Keep Add to project and Open original as distinct round icon-only actions at the top-right. They use a circular light/neutral surface, subtle border/shadow, visible focus, and a neutral circular hover surface. On coarse-pointer devices they remain visible and have at least 44px targets.
- Clicking the card image opens the inspector. Clicking Add opens the project picker only. Clicking Open original opens the existing read-only media route in a new tab. No event may fall through to the image link.

### 3.5 Global search and icon-only controls

- The top-bar search field is a long, fully rounded neutral pill. The submit action is a compact dark circular arrow button centered vertically inside the pill.
- Preserve the 44px field height, 520px desktop maximum, query value, category/filter context, keyboard shortcuts, focus behavior and HTMX request.
- All icon-only controls in the affected toolbar/card area use a circular hover background with no cornered rectangle and no translateY lift. Selected, pressed and focus states remain distinguishable in both themes.

## 4. Card and inspector project picker: shared behavior

### 4.1 Card trigger behavior

A card Add click must:

1. Prevent default and stop propagation before the card link can receive the event.
2. Keep the current gallery URL, scroll position, active category, search, sort and filters unchanged.
3. Open the shared project picker anchored to the clicked card Add button.
4. Load that image's project choices on demand (first open, or when switching to a different image). Do not preload a project list for every gallery card and do not create a popover DOM subtree with duplicated project data per image.
5. Move focus into the picker search field; expose its expanded/controls relationship on the trigger.
6. Leave the image inspector closed. There must be no navigation or HTMX request to the image-inspector URL.

The card image link remains untouched and independently opens the inspector.

### 4.2 Shared picker architecture

- Reuse the current project-choice query, `inspectorProjectPickerMarkup`/results template and existing POST membership routes in `src/projects/projects.ts`. Refactor naming/markup to a generic shared project picker if needed; do not maintain separate card and inspector membership implementations.
- Use one shared top-layer popover instance for the currently active Add trigger, reusable from both the gallery and inspector. Keep the current image ID and current invoker on that picker root.
- Fetch the picker content lazily for the selected image via a small HTMX/fetch route that returns the picker fragment without rendering the inspector. The exact route name can follow the existing route conventions, but it must validate the image exists/is visible and return the CSRF token plus active, non-archived project choices and `already_added` state.
- Anchor the popover to the actual clicked button. Prefer the native Popover API invoker relationship: call `showPopover({ source: trigger })`; this associates the popover with the source for focus order and an implicit anchor reference. Use CSS anchor positioning (`position-area` plus viewport fallback rules) when supported by the target browser, and verify placement in the repository's Chromium runtime. If the supported browser matrix includes a browser without the required anchor-positioning properties, provide a bounded fallback that keeps the popover attached to the trigger; do not allow it to fall back to a viewport-centred popover. MDN documents that the source invoker creates an implicit anchor reference, so a single shared popover can be attached to whichever Add button opened it without unique inline anchor names ([Popover API positioning](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using), [showPopover source option](https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/showPopover)). Use the browser top layer so the picker is not clipped by the card's `overflow: hidden` or the inspector pane.
- Use the existing supported-browser baseline and test the exact Chromium version in GitHub runtime. Keep an explicit fallback only if the supported browser matrix requires it; do not introduce inline styles, `style` props, `element.style` or `style.setProperty()` (repository rule).
- The same picker can be opened by the inspector Add button while the inspector is already visible. Its invoker/anchor changes to that button; the membership result logic remains identical.
- The inspector is a native modal dialog. A popover elsewhere in the document is inert while that modal is open even if the popover itself is in the top layer. Keep one picker instance, but temporarily reparent it into the active inspector dialog before opening from the inspector Add button; restore it to its original page-level location when closed or when the gallery Add button invokes it. Do not create a second picker or relax the modal boundary.

### 4.3 Picker content and states

Retain the existing search field and active project rows with color swatch, project name and Add/Remove action. Preserve Create project, no projects, no search results, already-added, loading, success and error states. Keep saved project colours sourced through `/project-colors.css`; do not add inline colour styles.

- Add action posts to the existing membership route with the project-picker context.
- Remove action posts to the existing remove route with the same context.
- On success, update the shared picker results in place, refresh the sidebar, and refresh the active project view when the current route requires it. Do not close the picker or open the inspector as a side effect.
- Preserve the correct image ID when requests are in flight. If the user opens the picker for another card before a response returns, discard stale content/actions from the older image.
- Create project must reuse the existing shared project form/dialog and preserve its current image-add semantics. When the form closes, restore focus to the active card Add trigger and refresh the picker for that same image.
- Outside click and Escape close the picker; focus returns to the invoker. Opening a picker on another card closes/reanchors the existing shared picker. Do not leave more than one project picker open.

### 4.4 Correct the current card click-through bug

Remove the current `pendingGalleryProjectPickerImageId` flow that calls `.image-link.click()` and waits for the inspector HTMX swap. Replace it with direct picker loading/opening anchored to the card Add button. Do not dispatch a synthetic image-link click as a shortcut. The shared root must be reparented into the active native inspector dialog when invoked there because content outside a modal dialog is inert; restore its page-level home for gallery use and after close. Refactor `updateInspectorProjectMembership` so it updates the closest/shared picker context rather than assuming the only root is inside the inspector. Retain the existing server-side authorization, CSRF validation, membership idempotency and OOB sidebar/active-project updates.

## 5. Inspector project-picker border audit

Do **not** change the global `--line-strong` design token. It is used by many unrelated controls. In the current token system:
- Light: `--line: #E6E6E9`; `--line-strong: #92949C`.
- Dark: `--line: #1B1C1D`; `--line-strong: #414348`.

The inspector Add/picker family has multiple declarations that reintroduce the stronger border:
- `.inspector-project-picker-toggle:hover` and `[aria-expanded="true"]` at the base picker rules use `--line-strong`.
- `.inspector-project-picker` has a `--line-strong` border in its base rule.
- `.inspector-project-picker-search` has a `--line-strong` border.
- `.inspector-project-picker[popover]` repeats the stronger border in its top-layer/anchor-positioning rule.
- `.inspector-details .inspector-project-picker-toggle` overrides the Add button back to `--line-strong` inside the viewer.

Replace those picker-family borders with the softer `--line` token in both themes. Keep `--focus` for the keyboard focus ring. Keep the active/open state visible through neutral surface fill or a restrained focus/accent state without reverting to the heavy strong border. Keep unrelated `--line-strong` uses (for example separators, unrelated dialogs and other controls) unchanged unless a separate measured defect is found. Consolidate the duplicate picker declarations rather than appending another late override.

## 6. Motion thesis and state transitions

**Focal moment:** none. This is an operational gallery; motion exists only to acknowledge controls, preserve spatial context and reveal overflow/pickers.

**Continuity:** keep the page, scroll position, active filters and selected density stable while users browse; keep a project picker visually connected to its current Add button when it opens or reanchors.

**Feedback:** selected density, pressed/expanded Filters, category overflow arrows, icon hover, picker open/close, and successful membership changes must each have an immediate understandable state change.

**Budget:** no animation library, no staggered gallery-card entrance, no parallax, no hover lift, no blur-heavy panels, and no animated masonry reflow. Keep routine feedback short and paint-efficient.

| Interaction | Intended motion | Timing | Reduced-motion alternative |
|---|---|---:|---|
| Density selection | Neutral/ink selected surface and glyph change; gallery density updates without a slow width animation | 120–150ms | Immediate layout update; retain selected colour feedback |
| Category arrows | Fade in/out when overflow exists in the corresponding direction | 120–150ms | Immediate visibility |
| Category rail arrow scroll | Smooth, bounded horizontal scroll by a useful increment | 180–240ms | Instant scroll; touch/trackpad native scrolling remains |
| Category/Filters hover | Soft neutral fill and color transition; no movement or lift | 120–150ms | Immediate fill/color state |
| Filters panel/sheet | Short opacity + small 4px spatial reveal; backdrop opacity only | 150–200ms enter; 100–140ms exit | Remove spatial movement; retain visible open/closed state |
| Card project picker | Short opacity + 4px reveal below/near the invoking button; no scale bounce; reposition instantly when the invoker changes | 140–180ms enter; 100–130ms exit | Remove spatial movement; keep instant open/close and visible focus |
| Picker loading/result | In-place compact loading/disabled state, then success/error message and updated membership icon/text | 100–150ms feedback | Keep the status message and enabled/disabled state; no movement |
| Icon-only hover/press | Circular neutral background; brief pressed color or opacity response | 100–150ms | Immediate surface and pressed-state feedback |

All interactive states require default, hover (fine pointer), focus-visible, active/pressed, disabled, loading and error/success coverage as relevant. Keep focus rings immediate and visible. Do not use animation to hide content or delay access to a control.

## 7. Responsive and accessibility requirements

- Verify 1440×900, 1280×800, 900px, 768×1024, 700×900, 390×844, 844×390 and 320×568. Reuse the existing Chromium responsive harness.
- The category row remains one line and horizontally scrollable at all widths; there is no document-level horizontal overflow.
- Sort/density/Filters may wrap to a deliberate second toolbar row at narrow widths without squeezing the category rail or clipping popovers.
- On touch, show card actions without hover and use at least 44×44px action targets. Density, Filters and category arrow targets meet the same coarse-pointer requirement.
- Use native buttons/links, meaningful accessible names, `aria-expanded`, `aria-controls`, `aria-haspopup` where appropriate, and correct selected/pressed state. The density icon buttons expose Roomy, Balanced and Compact even though the visual control is icon-led.
- Keyboard: Tab reaches each control, arrow/home/end behavior is coherent for the segmented density control and category arrows, Enter/Space activate controls, Escape closes picker/panel, outside click light-dismisses the picker, and focus returns to the exact invoker.
- Project picker search and rows are announced coherently. Do not use listbox semantics unless the actual keyboard/selection contract is implemented; a searchable group of action buttons can use a labelled non-modal dialog/popover pattern.
- Check light and dark theme. Borders, neutral fills, focus rings, text and selected states must use semantic tokens.
- Respect `prefers-reduced-motion` without disabling state feedback.
- Preserve browser zoom and 200%/400% text scaling; do not clip the picker on viewport edges.

## 8. Implementation sequence for the autonomous run

1. **Reconcile and baseline:** read this plan, current `AGENTS.md`, `PRODUCT.md`, `DESIGN.md`, roadmap, checkpoint and PR #230 history. Start from the latest `main`, not the superseded PR #230 branch. Capture the existing rendered baseline when browser access is available. Audit the complete CSS cascade for toolbar/picker selectors before editing; consolidate touched selectors instead of stacking tail overrides.
2. **Product/design contract:** update `PRODUCT.md`, `DESIGN.md`, both Impeccable surface briefs, and this plan's status as the implementation progresses. Keep the visible and accessible label Balanced while preserving the stored `comfortable` value.
3. **Toolbar and category rail:** implement the one-row neutral category rail, edge fades/arrows, icon-led three-option density capsule and matching Filters pill. Preserve sort/filter requests, first-paint density and existing saved state.
4. **Card picker:** implement one shared, lazy-loaded, top-layer picker anchored to the invoking card Add button. Reuse server-side project-choice and membership behavior. Remove the image-link click-through flow. Retain independent image-inspector and original-file actions.
5. **Inspector border correction:** change all picker-family border declarations identified above to `--line`; keep the global strong token and unrelated controls unchanged. Ensure card and inspector picker variants share the same treatment.
6. **Regression coverage:** add source/unit and Chromium assertions for layout, events, anchor geometry, accessibility, membership, server context, and theme tokens before considering the slice complete.
7. **Generated assets and verification:** run the repository's React/client build and allow the generated asset-sync workflow to commit outputs. Run application CI, MariaDB/Chromium runtime, Docker Compose deployment smoke and full-history secret scan on the exact latest PR head. Inspect failed logs and fix root causes.
8. **Rendered acceptance:** compare real Docker-hosted screenshots against the two current-UI screenshots and the inspiration reference at desktop/tablet/mobile and both themes. The owner must confirm the visual result; also complete keyboard, touch and screen-reader acceptance. Do not mark human review passed from automation.

## 9. Regression and acceptance tests

The implementation is not accepted until these are demonstrated:

- Density renders as exactly three circular icon segments in one capsule. Roomy, Balanced and Compact update the existing density value and persistence; no Masonry/Grid switch or old layout storage key is reintroduced.
- Category chips remain one row at every responsive width. More categories cause inner horizontal scrolling, edge fades and arrows, never additional rows or page overflow.
- Inactive category chips and Filters have matching computed neutral background treatment in light and dark themes. Filters retains count, chevron, open state and full existing filter behavior.
- Global search remains a full pill with its circular submit action and retains keyboard/query/filter behavior.
- Card previews show one bottom-left category pill, no visible filename/file-type caption, and preserve accessible filename/category naming.
- Clicking a card Add button opens the picker anchored to that button; the inspector remains closed, the URL does not change, and no image-inspector HTMX request is issued. Clicking the image still opens the inspector.
- Clicking Add on a second card reanchors/reuses one picker and only shows that card's project membership.
- Picker search, no-results, add, remove, create-project, success, error, Escape, outside click, focus restoration and stale-response protection work.
- Inspector Add uses the same picker content and membership logic; it remains anchored to the inspector Add button.
- Computed picker shell, picker search, and Add-trigger borders resolve to `--line` in both themes. Focus still uses `--focus`. No unrelated `--line-strong` component changes are introduced.
- Picker stays in the viewport, escapes card overflow and works at 320×568 as well as desktop.
- Coarse-pointer controls are reachable and at least 44px; card Add is not hover-only.
- Reduced-motion mode removes spatial transitions/smooth scrolling but keeps state feedback and focus behavior.
- All four exact-head GitHub gates pass and generated assets match their sources. Human screenshot/device/screen-reader acceptance is separately recorded.

## 10. Explicit non-goals

Do not add a second gallery layout mode, new density value, filter group, persistence key, browser URL filter state, project membership endpoint, marketing treatment, extra animation dependency, page-load choreography, per-card eager project list, or unrelated CSS/token rewrite. Do not alter original image files or their read-only routes.

## Delivery and acceptance record

The implementation in this plan was delivered and merged through PR #232. The previous PR #230 remains closed unmerged and must not be reused. The automated application, MariaDB/Chromium, Docker Compose and full-history secret-scan gates passed on the exact PR head. Human screenshot comparison in the local Docker-hosted app, physical touch-device review and keyboard/screen-reader acceptance remain owner-only and Not run; do not infer those outcomes from CI.

## Follow-up regression: card hover continuity while the shared picker is open (2026-12-08)

**Root cause:** The shared Add-to-project picker is a document-level manual popover so it can escape card overflow and move inside the native inspector dialog when invoked there. Gallery quick actions and the card's raised/image-zoom hover treatment were tied only to pointer hover or focus within the card. Moving the pointer and focus into the top-layer picker therefore removed the card's hover presentation while its picker stayed open.

**Correction:** Mirror the active picker invoker on its originating `.image-tile` with a dedicated `is-project-picker-open` state. Use that state only to retain the existing hover visuals and quick-action visibility. Clear the previous card when the shared picker reanchors, clear the active card on close/Escape/outside dismissal, and keep the native hover/focus/touch behavior unchanged. The shared picker remains a single instance; membership, routing, anchoring, modal reparenting and persistence semantics are unchanged.

**Automated acceptance:** MariaDB/Chromium opens the gallery picker, moves the pointer over the top-layer picker, and verifies the originating card's actions remain visible/clickable, the card remains raised and its thumbnail retains hover zoom. Existing membership add/remove, create-project, inspector-picker, touch and focus assertions remain in the same runtime flow.
