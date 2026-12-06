# Folio gallery toolbar, shared cards, project identity, primitives and motion

**Status:** Slices 1–3 are merged and CI-verified in PRs #242, #244 and #247. Slice 4 is closed with an evidence-backed decision in PR #248 to retain native controls in the audited React islands. Slice 5 is implemented and merged in PR #249 with all exact-head automated gates passing. Slice 6 cross-surface verification and owner visual/device/keyboard/screen-reader acceptance remain open.
**Requested:** 2026-12-04
**Workstream:** Cross-phase refinement of the existing Gallery Phase 3 and Projects Phase 5 surfaces. This is not a new master redesign phase.
**Baseline:** main at `249280c9de4748271d4506c2e8e96c0e6b223c3f` (PR #247 merged Slice 3; baseline at start of the Slice 4 decision).
**Design authority:** The three owner-supplied screenshots in the 2026-12-04 conversation (curated gallery reference, current Folio project detail, current Folio gallery with issue callouts), plus the existing Folio Studio system in DESIGN.md.
**Related authority:** AGENTS.md, PRODUCT.md, DESIGN.md, docs/superpowers/specs/2026-11-24-folio-full-visual-overhaul-design.md, docs/superpowers/plans/2026-11-24-folio-full-visual-overhaul.md, docs/superpowers/plans/2026-12-03-folio-gallery-toolbar-sidebar-control-refresh.md, docs/superpowers/plans/2026-12-03-folio-gallery-controls-and-project-picker-redesign.md, and docs/superpowers/acceptance/2026-11-25-folio-phase-5-manual-acceptance.md.

## 1. Outcome

Create one consistent, polished control and image-card system across Folio's Library gallery and Projects workspace. Make the gallery's primary controls scan as one deliberate horizontal rail, unify project and library image cards, and give project identity a clearer visual hierarchy without using project colors as text decoration.

The reference contributes a compact pill language, a one-line horizontal browsing/control rail, circular selected-density indicators inside one capsule, image-first cards, and compact overlay actions. It is not a request to copy the reference website's marketing layout, navigation, color palette, sale artwork, or promotional copy.

The result must remain Folio: crisp neutral surfaces, graphite dark mode, restrained indigo actions, system typography, and the existing Nunjucks/HTMX application with small React islands.

### Relationship to already-merged work

PR #229 already delivered the category rail, the single masonry presentation and density control; PR #232 delivered the shared anchored project picker behavior. Do not recreate those features or change their server/query semantics. This new brief changes the requested presentation: unlike the earlier toolbar plan's narrow-width allowance for a second action row, the complete category/density/sort/Filters rail must remain one line. The previous icon-only circular search submit is also superseded by the requested labeled Search pill. Preserve the working keyboard, touch, focus, picker and density contracts while changing those visuals.

## 2. Source-backed current-state audit

The findings below are based on the supplied screenshots and the current main source, not assumptions about a future implementation.

| Surface | Current source / screenshot evidence | Required direction |
|---|---|---|
| Gallery toolbar | Gallery categories live in a horizontal rail, but sort, density and filter controls are split across multiple containers and responsive rules can wrap them into separate rows. The supplied screenshot shows the category rail and the other controls occupying different lines. | Compose categories, density, sort and Filters into one horizontal toolbar line at all supported widths. Let only the category portion scroll horizontally when space is tight; do not wrap controls onto another line. |
| Density capsule | DensityControl already owns Roomy, Balanced and Compact, but the CSS contains several competing width/min-width/radius declarations. Older rules use a wide pill-like button width while later rules try to restore circles. | Establish one authoritative capsule rule with three true 1:1 circular controls. Do not rely on late CSS overrides to repair earlier oval geometry. |
| Sort control | Markup renders a separate icon/label followed by a native select. Its spacing and shape differ from the Filters trigger. | Integrate icon, short label and selected value in a single pill-shaped control with predictable alignment. Preserve the native select and its current values/request behavior unless the Base UI pilot proves an accessible replacement is materially better. |
| Active filters | Active filter links use a separate chip style with smaller, rounded-rectangle corners. | Use the same pill family as category and filter controls, including clear remove affordance, text wrapping/truncation and keyboard focus. |
| Search submit | SearchSubmit is an icon-only arrow button, and final CSS forces a 36px circular button. The owner specifically requests a labeled search action. | Render Search with its icon and label inside a pill. Keep it as the existing form submit, preserve the shortcut and form semantics, and retain a 44px coarse-pointer target. |
| Project image cards | Projects use different .project-image-card / .project-suggestion-card markup and CSS, forced 4:3 crop, filename/category footer and file-type overlay. | Reuse the shared gallery image-card presentation and category/overlay language while keeping collection-specific Remove and suggestion-specific Add actions separate. |
| Gallery image cards | views/gallery_items.html already uses a semantic image tile, intrinsic image dimensions, category pill, separate inspect link, and independent Add/Open-original actions. | Treat this as the baseline shared card contract. Reuse a template partial/macro and style layer instead of designing a second card system. |
| Sidebar active project | The active background is applied to .sidebar-project-link, while pin and More options are sibling controls inside the row. The screenshot shows the highlight ending before those controls. | Apply the active row surface to the whole .sidebar-project-row, spanning the project link, pin and options controls. |
| Sidebar project color | /project-colors.css currently colors the sidebar project link text and project title text using the user-selected project color. | Remove project-color text styling from sidebar project labels. Keep sidebar text neutral and legible in both themes. |
| Project detail identity | The active page title is only a green-tinted project name followed by small state badges and a More-options control. | Create a deliberate project identity lockup with neutral title typography, clear metadata/state hierarchy, and a restrained project-color marker that is not the title text itself. |
| Primitives | ui/components.json exists and the UI has small custom Button/Input wrappers, but package.json has no Radix, Base UI, React Aria or other headless primitive dependency. Three React islands are mounted from ui/src/main.tsx; most of the application remains Nunjucks/HTMX/native HTML. | Evaluate and adopt a small set of headless primitives where they eliminate bespoke focus, keyboard, dismissal and positioning code. Do not convert the app wholesale to React or replace native controls without evidence. |
| Motion | DESIGN.md defines fast/standard/emphasized timing tokens, and some controls already have CSS motion. There is no Motion or Animate UI dependency in package.json. | Define a surface-specific motion language and use CSS/native transitions first. Add a motion dependency only for interactions that genuinely need sequencing, layout continuity or coordinated enter/exit. |

### Existing behavior to preserve

- The gallery remains one natural-proportion masonry presentation; density remains Roomy, Balanced and Compact.
- Keep the existing local-storage key local-design-library-density, the internal comfortable value for Balanced, and early first-paint density bootstrap for both gallery and project grids.
- Preserve category links, category scrolling, search query, keyboard shortcut, sort values, filter state serialization, active filter semantics, Reset/Apply and clean browser URLs.
- Do not alter filter parameter names, normalization, validation, AND/OR semantics, color matching, query predicates, or filter carry-over between in-page navigation.
- Preserve first-visible-image eager/high-priority loading, offscreen lazy loading, intrinsic dimensions, thumbnail routes, inspector navigation and original-file read-only behavior.
- Project CRUD, pin, archive/restore, color presets/custom color, membership, suggestions, empty/hidden-library states, drag-from-anywhere reorder, keyboard reorder, server persistence, CSRF and focus restoration remain intact.
- Keep the 86px fine-pointer and 92px coarse-pointer collapsed sidebar geometry, its established icon rail and row sizing, and the mobile drawer behavior.
- Keep all generated CSS/JS output generated by the existing build/sync workflow; never edit static/ui or static/js artifacts by hand.
- Do not copy the reference site's brand, orange promotions, price/sale graphics, PRO badge or marketing layout.

## 3. Target design contract

### 3.1 One-line gallery rail

The desktop and mobile gallery toolbar becomes one logical row:

1. Category browsing rail.
2. Three-option density capsule.
3. Sort pill.
4. Filters pill.

Requirements:
- One flex row with no vertical wrapping. The category rail is the flexible/scrolling region; the right-side controls remain grouped, sized to their content and visible.
- Category chips keep their existing names, active semantics, overflow fades, directional arrows, and horizontal swipe/trackpad behavior.
- At narrower viewports, categories scroll horizontally inside their own viewport. Do not allow the page body to become horizontally scrollable. Right-side controls use compact labels and bounded widths while remaining operable. If the combined control rail still exceeds the available width at the narrowest supported viewport, allow the rail itself to scroll horizontally as one continuous line; do not wrap density, Sort or Filters to a second row or hide them behind a non-scrollable clipping edge.
- Density, sort and Filters do not move to a second toolbar row. This is an explicit visual acceptance criterion, not an optional desktop-only preference.
- The toolbar remains visually calm: neutral surfaces, fine outlines, consistent heights, compact spacing and restrained ink/accent states.
- Edge fades and arrows must not obscure category text or steal horizontal touch scrolling. Keyboard access to all category and toolbar actions remains obvious.

### 3.2 Density capsule — three true circles inside one pill

- One capsule owns the outline, surface and horizontal padding.
- Inside are exactly three equal-size circular icon targets, each with width equal to height at rest. No ellipse, pill-shaped individual segment or CSS min-width inherited from old rules.
- The selected circle uses the established Folio ink/surface contrast; inactive circles use a quiet neutral surface/transparent state. Use a subtle circular hover/focus treatment.
- Preserve Roomy, Balanced and Compact meanings. Keep accurate accessible names, pressed state and tooltip/title. Screen-reader labels must remain available even when the visible control is icon-led.
- Keep the current density icons or refine them only if their meaning becomes clearer. The visual size of each circle must not be distorted to squeeze the capsule.
- Fine-pointer visual targets can remain compact, but coarse-pointer hit areas are at least 44×44 CSS px. The capsule expands vertically as required while each button remains square.
- Consolidate the duplicate/contradictory .gallery-density and .density-button declarations into one scoped source of truth. Remove obsolete 70px min-width/oval rules instead of layering another corrective override at the end of app.css.
- No layout animation of image columns. Density changes update the gallery presentation promptly and preserve the saved value.

### 3.3 Sort and Filters pills

**Sort**
- Use one pill surface with the sort glyph first, a concise Sort label, and the current selected option readable as the value.
- Keep the native select and existing options (Name A–Z, Name Z–A, Recently changed, Largest files) unless a primitive pilot demonstrates a clear improvement while retaining native form submission and keyboard semantics.
- Align glyph, label, select text and chevron on one baseline. The pill must have a real 44px touch target on coarse pointers.
- Avoid a separate floating icon or label that visually detaches from the control.

**Filters**
- Use the same neutral pill family as category chips and Sort. Retain the tune/sliders icon, Filters label, active count and chevron.
- Hover/open states are neutral and intentional. Do not add a saturated border, shadow-heavy treatment, marketing badge or new filter state.
- Keep the current disclosure/panel, validation, Apply/Reset, mobile close/backdrop, and focus restoration semantics unless the primitive pilot explicitly replaces the component and all behavior tests pass.

### 3.4 Active filter chips

- Each active search/category/advanced filter token uses the same fully rounded pill radius as category chips and Filters.
- Preserve the token's label, value, optional color swatches and remove icon. Keep long values bounded with readable truncation or wrapping, never overflow the toolbar/page.
- Removing one chip changes only that filter group and retains unrelated search/category/sort/other filter state.
- Clear all remains a separate, clearly labeled action and preserves its existing URL and query semantics.
- In light/dark themes, text, swatch outlines, remove icon and keyboard focus remain distinguishable.

### 3.5 Search submit pill

- Change the visible submit control from icon-only circle to a compact pill containing the arrow/search icon plus the word Search.
- Keep the search field as one continuous rounded search surface; place the button as its trailing action with a clear but quiet separation from the text input.
- Preserve q, category, sort, advanced-filter hidden inputs, Enter submission, keyboard shortcut, debounce, HTMX targeting and focus treatment.
- The label must not be clipped at narrow widths. Use a compact but legible layout and ensure a minimum 44px coarse-pointer target.
- Do not introduce a second Search control or duplicate the browser's search event semantics.

### 3.6 Shared image-card system across the website

**Canonical source:** the gallery card contract in views/gallery_items.html / .image-tile.

Create one shared server-rendered card presentation (Nunjucks include/macro or a small component partial) with explicitly supplied action slots rather than one card per feature.

Shared presentation:
- Consistent outer surface, frame, border, radius, category pill, image behavior, overlay-action geometry, hover/focus behavior, and theme tokens.
- Preserve intrinsic source dimensions where available; do not force a uniform 4:3 crop onto project references. Use contain/cover only when the content and existing gallery contract justify it.
- Preserve first-visible eager/high-priority loading and below-fold lazy loading. Reserve image space using the stored width/height to prevent layout shift.
- One bottom-left category pill. Filenames and file-type metadata remain available in alt/accessibility text and the inspector, not as a second visible footer label unless an explicit surface need is demonstrated.
- Separate inspect anchor and each action control. Never nest interactive elements. Clicking a card image opens the inspector; Add/Remove and Open original remain independent actions.
- Keep the action area at the card's top-right, with round light/neutral buttons and visible keyboard focus. Coarse-pointer devices retain at least 44×44 CSS px targets; actions are never hover-only.

Context-specific actions:
- Main Gallery: Add to project and Open original.
- Project Collection: Remove from this project, while preserving drag-from-anywhere reorder, keyboard reorder and insertion indicators.
- From your library suggestions: Add to project (and hide this action for archived projects as currently required).

Inventory every repeated image-card renderer across the application, not just the two screenshot routes. Apply the shared presentation to all surfaces that serve the same browse/reference-card role; keep semantically different surfaces such as the full-screen inspector preview out of this shared card abstraction.

The shared component must not absorb server membership logic, reorder logic or route decisions. The template caller supplies the correct action/context. Preserve each current HTMX URL, form method, CSRF field, active image/project ID and focus-return behavior.

### 3.7 Sidebar project row and color

**Full-width active row**
- Move the active surface/background to the row container so it spans the project link, pin form and More options control.
- Keep the child link and action controls transparent on the active row; preserve their focus ring, hover feedback, accessible names and action hit areas.
- The highlight must be continuous across the complete row width with one radius; no uncovered strip before the pin or options controls.
- Hovering or focusing a non-active row must retain the existing quiet sidebar-hover surface across the whole row.
- Preserve 86px/92px collapsed navigation layouts and the mobile drawer.

**Remove color from sidebar labels**
- Project names and folder icons in the sidebar use neutral semantic foreground tokens, not the project's user-selected color.
- Change the generated /project-colors.css rules so project color no longer targets .sidebar-project-link. Keep the per-project identity available through a separate visual marker where appropriate; do not change color storage or project editor behavior.

### 3.8 Project identity and title lockup

Reinvent how the current project is presented, not the underlying project name or data model.

- Build a project identity lockup rather than a lone colored text label: neutral title typography, a small project-color marker/accent surface, and a deliberate hierarchy for optional description and secondary state.
- Put the More options control and Pinned/Archived states in a stable action/state area that does not compete with the project name.
- Use the selected color as a small marker (for example a vertical accent bar, compact swatch or bounded identity detail) derived from /project-colors.css, not as the title text color, full header background or a broad decorative wash.
- Keep the title readable in both themes and at long-name/mobile widths. The project color must remain distinguishable without carrying meaning alone.
- Counts remain accurate and semantically named. Do not change project names, project color values, project ordering or the membership model.
- Keep this lockup a reusable project-header pattern if it can also improve project rows/inspector context without duplicating markup.

## 4. Primitives and AI-development decision

### 4.1 Why primitives are useful

A headless primitive provides a small, well-defined interaction contract for one UI pattern: focus management, keyboard navigation, ARIA semantics, dismissal, positioning, collision handling and controlled/uncontrolled state. This is valuable for AI-assisted work because the agent has a documented API, consistent component composition and explicit states to follow rather than inventing a new bespoke menu or popover implementation each time. It improves predictability and code review; it does not make generated code automatically correct or remove the need for browser tests.

Radix documents WAI-ARIA semantics, keyboard navigation and focus management as built-in behavior. Base UI describes itself as unstyled, accessible, composable and compatible with React and Vite:
- https://www.radix-ui.com/primitives
- https://base-ui.com/react/overview/about

shadcn's MCP/registry workflow makes this more AI-discoverable: registries can describe component use/dependencies, and an MCP-compatible client can inspect a registry through components.json configuration:
- https://ui.shadcn.com/docs/registry/mcp
- https://ui.shadcn.com/docs/components-json

### 4.2 Why Folio does not currently use them

Source audit:
- Root package.json contains React, React DOM, class-variance-authority, clsx and tailwind-merge, but no Radix, Base UI, React Aria or Motion packages.
- ui/components.json configures the shadcn CLI alias/style/Tailwind setup; it does not itself install a primitive library. shadcn documents components.json as optional configuration for using its CLI.
- The three React islands are CategoryFilter, DensityControl and SearchSubmit. Their Button/Input wrappers are custom wrappers over native HTML elements.
- Most surfaces are rendered by Nunjucks and enhanced with HTMX and native browser elements, not a React component tree.

This is a deliberate architectural boundary, not proof that primitives are unnecessary. Native HTML already supplies robust semantics for simple buttons, links, inputs, selects and form submission. The largest opportunity is the complex interactive pieces that otherwise require custom behavior and repeated focus/dismissal logic.

### 4.3 Recommended direction: progressive Base UI / shadcn adoption

**Recommendation:** evaluate Base UI as the default candidate for new React primitives, using shadcn's component source approach. Do not install both Radix and Base UI. Do not migrate the whole application.

shadcn announced Base UI as its default for new projects in July 2026 while continuing to support Radix and explicitly advising existing working Radix projects that migration is not required. Folio currently has neither library installed, so Base UI is the logical first candidate, subject to a small compatibility/build/bundle pilot.

Pilot candidates, ranked by interaction value:
1. Project More options and nested action menu — use a primitive menu if the current native/details menu needs custom keyboard, submenu or dismissal logic.
2. Anchored Filters panel — evaluate Popover/Popover-like primitive for trigger anchoring, collision handling, Escape, outside click and focus semantics; retain native details if it already satisfies them more simply.
3. Density selector — evaluate ToggleGroup only if it preserves the existing saved state, pressed semantics, square icon targets and current keyboard behavior.
4. Tooltip — adopt only if shared tooltips are needed across the same React island; do not convert every title attribute.
5. Dialog/drawer — do not replace the existing native modal/dialog or mobile sidebar drawer without proven benefit and a complete focus/restoration test.

Integration rules:
- Keep Nunjucks/HTMX as the server-rendered application architecture. React islands own only the primitives that actually need React.
- Use a consistent wrapper and variant layer under ui/src/components/ui; prefer copied/shadcn-owned component source rather than a new app-wide runtime abstraction.
- Keep shared styling in static/css/app.css / the UI CSS tokens, with one component API per interaction pattern.
- Add only the dependencies actually used. Pin versions in the root package/lockfile and verify React 19, Tailwind 4, Vite and current Playwright/Chromium compatibility.
- Before using the shadcn CLI, reconcile components.json with the actual TypeScript/TSX source: its current tsx flag is false while the React island files use TSX. Confirm aliases and explicitly select the Base UI base rather than relying on an ambient default. Do not regenerate unrelated tokens or overwrite existing Folio styling.
- Use the official shadcn CLI/MCP registry workflow as a component discovery/installation aid when available. The current repository components.json does not currently declare registries or an MCP endpoint; do not imply that it already does. Configure a registry or MCP endpoint only when an actual component registry is selected and reviewed.
- For each adopted primitive, document the chosen base library, source component, props/slots, states, keyboard contract, dismissal behavior and owner of focus restoration.
- Keep native HTML for simple controls. Never add a primitive just to wrap a single button or select that already works.
- Adopt incrementally: one component family, its callers and tests per slice. Do not run a blanket “install all” or “migrate all” codemod.
- If the pilot does not reduce custom code or improve keyboard/focus/positioning behavior enough to justify bundle and maintenance cost, keep the native implementation and record that result.

## 5. Motion thesis and animation update

**Surface mode:** Operate. This is a repeatedly used reference-management tool; precision, quick feedback and predictable interaction matter more than expressive choreography.

**Focal moment:** None. The gallery content is the visual focus; the toolbar and sidebar must not compete with the image wall.

**Continuity:** Maintain spatial and state continuity when category/filter selection changes, when the filter panel opens, when membership changes, when a project becomes active, and when project actions are opened or dismissed.

**Feedback:** Selected density, active category, applied filter removal, search submission, sort selection, pin toggling, Add/Remove membership, More options and popover/dialog open/close receive restrained acknowledgment.

**Budget:** no page-load entrance sequences, parallax, ambient motion, mass card stagger, animated masonry/column resizing or full-row bouncing. Avoid animating width/height/top/left/margins for toolbar layout. Motion must never delay form submission, filtering, selection or pin/membership updates.

### 5.1 Motion map

| Component / event | Proposed motion | Constraint |
|---|---|---|
| Category selection | Short background/color state transition; optionally a small active-indicator glide if it helps scan location | Selection updates immediately; don't shift the category rail or scroll position unexpectedly. |
| Density selected circle | Subtle selected-state fill/border transition; use a shared indicator only if it remains perfectly circular | No oval stretch, scale distortion or delayed grid resize. |
| Sort pill | Press feedback and quiet focus/selected state | Native select keyboard behavior and form submission remain unchanged unless a primitive pilot passes parity. |
| Filters trigger/panel | Trigger press plus anchored panel fade/short scale from its real trigger origin | Escape/outside close and focus return remain immediate; no delayed interaction. |
| Active filter chip | Press state and brief fade/removal of only the dismissed chip | Do not animate all chips or change unrelated filter groups. |
| Search pill | Brief press feedback on submit; no looping effects | Search request starts on the submit frame. |
| Image cards | Restrained image-only hover zoom on fine pointer, if screenshots show it improves inspect affordance | No full-card lift or layout shift; hover never required on touch. |
| Add/Remove membership | Press feedback plus short state crossfade/confirmation for the one affected card | HTMX request starts immediately; prevent duplicate submissions and preserve focus. |
| Sidebar active row | Short background/color transition across the full row | No row movement, width animation or action-control flicker. |
| Pin action | Small confirmation/state feedback consistent with existing pin affordance | Respect reduced motion; no celebratory overshoot. |
| Project identity marker | State/color transition only when the project changes or project color is edited | No animation on initial page load. |
| Menus, popovers and dialogs | Role-appropriate enter/exit, anchored to the trigger or centered for modal dialogs | Prefer Base UI's primitive behavior when adopted; don't double-animate native CSS and JS transitions. |

### 5.2 Implementation approach

- Begin with CSS transitions for color, border, background, opacity and subtle transform states that are simple and declarative.
- Use the chosen Base UI primitive's own state/positioning lifecycle for popovers, menus and dialogs where it is adopted.
- Evaluate Motion / Animate UI only for a component that genuinely needs coordinated enter/exit, layout continuity, interruption or sequenced state changes. Do not add a runtime dependency just to animate a pill hover or a button press.
- If Motion/Animate UI is adopted, use a small isolated React component or island and shared motion tokens; do not move server-rendered gallery/project lists into React.
- Reduced motion: remove or neutralize nonessential movement and scale, while retaining immediate color/opacity/state feedback. Never hide primary text until animation hydration.
- Keyboard-triggered interactions animate like pointer-triggered interactions. Focus rings appear immediately and are not clipped by animation containers.
- Gate hand-written hover effects to fine-pointer hover-capable devices. Keep all actions visible/operable on touch.
- Exits are shorter than entrances. Transitions are interruptible; repeated activation must not restart or queue stale animations.
- Avoid broad transition: all declarations and layout-property animation. Measure the actual browser result and bundle cost before adopting new packages.

## 6. Ordered implementation slices

Deliver as coherent PRs, based on the latest main, with source before generated assets and focused tests first. The slices are cross-phase refinements linked to Gallery Phase 3 and Projects Phase 5, not new top-level master phases.

### Slice 0 — Baseline and design contract

- Re-read DESIGN.md, PRODUCT.md, the master spec, current gallery/project plans and the Impeccable surfaces.
- Capture the current gallery and project page at 100% browser zoom and record actual CSS viewport, browser, theme and density. Do not infer CSS viewport from the screenshots' full browser chrome.
- Capture 1440×900, 1280×800, 768×1024, 390×844, 844×390 and 320×568; light/dark themes; empty/active filters; all three densities; active/inactive sidebar projects; long category/project names.
- Record computed sizes and radii for category chips, density buttons, Sort, Filters, search submit and active filter tokens. Record current toolbar row count and body overflow.
- Inventory every image-card renderer across Gallery, Project Collection, suggestions and any other surface. Identify shared markup opportunities and required action slots.
- Baseline JS/CSS payloads and the current primitives/motion dependencies. Do not install dependencies in this slice.

**Exit:** a reproducible screenshot/viewport baseline and verified component inventory.

### Slice 1 — Single-row toolbar and control geometry

**Status: MERGED — VERIFIED in [PR #242](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/242) as squash commit `9522bd0e6997f12a823a461c884c026d654749cf` from exact head `e0264f9750fc0a3ef3ca2cd7d3799d7919d22b12`.** Application CI [#47264271633](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47264271633), MariaDB/Chromium plus Docker Compose [#47264271610](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47264271610), and full-history secret scan [#47264271617](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47264271617) passed on that exact head. Generated frontend assets were synchronized in [run #47263147660](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47263147660) and committed as `a25d59d`. Human visual/device/keyboard/screen-reader acceptance remains separate and Not run.

- Restructure the gallery toolbar so categories, density capsule, Sort and Filters share one visual line at all target widths.
- Consolidate the CSS declarations for toolbar controls instead of appending more overrides.
- Make density buttons square/circular inside one pill capsule, with one selected circle and unchanged local-storage behavior.
- Convert Sort into one pill with aligned icon, label and value while retaining the current select and request.
- Convert active filter tokens to full pill radius without changing their link/parameter behavior.
- Convert Search submit to a visible labeled Search pill and preserve q/shortcut/HTMX context.
- Keep mobile category rail horizontally scrollable and all remaining controls visible/reachable without horizontal page overflow.

**Tests:** DOM order/semantics, toolbar single-row geometry at all viewport profiles, computed aspect ratios and border radii, search form hidden state and submit context, density local-storage reload and keyboard navigation, filter chip remove semantics.

### Slice 2 — Shared image-card contract across Gallery and Projects

**Status: MERGED — VERIFIED in [PR #244](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/244) as squash commit `5c56af4b449ade68cc712a372dccb3e900206b1c` from exact head `24ad0ffb4530c4248203670ac03a1e31375b8eec`.** The shared Nunjucks image-card macro is in use across Gallery, Project Collection and suggestions; do not duplicate or reopen this work.

- Make the existing gallery card structure the source of truth for card geometry, frame, category label, image metadata/accessibility and overlay action placement.
- Extract a shared Nunjucks include/macro with explicit action/content slots where appropriate; do not force feature-specific server logic into the shared presentation.
- Reuse it for Project Collection and From your library suggestions.
- Keep project Remove and Add as independent buttons/forms, and preserve the reorder interaction on collection cards.
- Align image aspect ratio, category badge, action size/position, corner radius, border, focus and hover behavior across surfaces.
- Keep original files read-only, preserve thumbnail loading priority, reserve intrinsic dimensions and maintain inspector navigation.

**Tests:** template contract for all surfaces, unique action/form IDs, no nested interactive elements, gallery inspect/Add/Open original independence, project inspect/Remove/reorder, suggestion inspect/Add; browser screenshot comparison in both themes.

### Slice 3 — Sidebar full-row state and project identity

**Status: MERGED — VERIFIED in [PR #247](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/247) as squash commit `249280c9de4748271d4506c2e8e96c0e6b223c3f` from exact head `58c8fdf73c593c0e5e1835399ce24c46c0532ef2`.** Exact-head CI, MariaDB/Chromium, Docker and secret-scan checks passed. Automated coverage checks row geometry, marker colors in both themes, long-name wrapping, mobile drawer and collapsed rail. Human visual, touch and screen-reader acceptance remains Not run.

- Move active/hover background to the entire .sidebar-project-row so link, pin and More options controls share one continuous row surface.
- Make child links/actions transparent while the row is active; keep focus ring and pin/menu hit targets.
- Remove project-color foreground rules from sidebar text/icon labels in /project-colors.css.
- Introduce a project detail identity lockup with neutral title, small project-color marker, clear optional description/state and stable actions.
- Keep project color dynamic through the existing generated stylesheet; use a marker, not colored title text or a broad wash.
- Preserve project name data, color presets/custom color, IDs, routes, pins, archive state and collapsed/mobile sidebar behavior.

**Tests:** generated CSS rule tests, active row full-width bounding box and background coverage including action controls, project color marker computed style in both themes, long-title wrapping, collapsed rail 86/92px geometry.

### Slice 4 — Primitives foundation and targeted adoption

**Status: CLOSED — evidence-backed decision to keep native controls in the audited surfaces; no primitive library added.**

**Architecture decision (2026-12-04):** We evaluated Base UI `@base-ui/react` v1.9.0 against the existing `DensityControl` React island. Base UI's [ToggleGroup](https://base-ui.com/react/components/toggle-group) supports single selection with `multiple={false}`, but its `value`/`defaultValue` API is `string[]`; adopting it would still require mapping the application's scalar `GalleryDensity` value, preserving `local-design-library-density`, and synchronizing first-paint root/grid state. The current control already uses native buttons, accessible names, `aria-pressed`, a labelled `role="toolbar"`, and `focusgroup="toolbar wrap"` with an Arrow/Home/End fallback when native support is absent. A Chromium runtime regression now verifies ArrowRight and the fallback Home/End path without changing selection. Base UI would replace only this small focus handler while adding a package and wrapper boundary; no measured behavior gain or justified bundle trade-off has been demonstrated for this three-button control. Keep the native implementation.

The project actions menu remains a server-rendered Nunjucks/HTMX surface with CSRF-protected forms, server-owned routes, nested popovers and existing focus restoration; it is not an eligible React-island pilot. The filter form also remains server-owned. No package or lockfile change was made, and no `components.json` file is needed.

Reference review: [Base UI v1.9.0 release notes](https://base-ui.com/react/overview/releases); [Toggle Group API](https://base-ui.com/react/components/toggle-group); [focusgroup browser availability](https://web-platform-dx.github.io/web-features-explorer/features/focusgroup/).

**Revisit rule:** reconsider a primitive when a concrete React interaction is complex enough that the primitive removes meaningful custom interaction code or measurably improves behavior. Before adopting it, record the package/version, measure production JS/CSS delta, and verify keyboard, disabled, focus, dismissal, SSR/initial render and state parity. Do not replace server-owned Nunjucks/HTMX flows.

**Exit:** evidence-backed decision to keep native UI for the currently audited surfaces. No third-party dependency or generated bundle change.
### Slice 5 — Motion layer

**Implemented — MERGED — VERIFIED:** [PR #249](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/249) squash-merged as `6cee2a3b34746ec353ea017e2a3511a17f867ade` from exact head `43e31112273c3b2383a3c8c1e4360eab8684bb66`.

- Project identity markers transition only `background-color` and `border-color` using the shared 120ms fast token and standard easing.
- Reduced motion sets the marker transition duration to exactly `0ms`; the render-blocking project-colors stylesheet remains in place so initial saved colors do not animate on first paint.
- No transform, size, row, toolbar, grid/masonry or card-layout animation is introduced. No JavaScript motion dependency or generated asset change was needed.
- The evaluated interaction is a simple paint-only state change, so no complex coordinated transition justified adding Motion or Animate UI. Reconsider a library only when a concrete sequence/layout transition has a measured benefit and an acceptable bundle/lifecycle cost.
- Application CI [#47335387591](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47335387591), MariaDB/Chromium and Docker Compose [#47335387675](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47335387675), and full-history secret scan [#47335387677](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47335387677) all passed on the exact PR head.

**Automated coverage:** unit CSS assertions restrict the transition to paint-only properties; Chromium verifies normal 120ms computed values, no initial animation, exact zero duration/no active transition under reduced motion, and restoration when the preference returns to no-preference.

### Slice 6 — Cross-surface verification and owner acceptance

- Exact-head automated gates passed for the completed implementation slices, including the full MariaDB/Chromium runtime, Docker Compose deployment smoke and full-history secret scan on PR #249.
- **Automated image-card visual evidence — MERGED — VERIFIED:** [PR #251](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/251) captures Gallery, Project Collection and Suggestions in both light and dark themes (six PNGs, 1440×900 CSS px) during the disposable MariaDB/Chromium runtime. [Run #47342400081](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47342400081) uploaded artifact `folio-cross-surface-visual-evidence` (ID `15845846223`, expires 2026-12-11). All four exact-head repository gates passed. Review these captures as a comparison aid; they do not close manual visual, physical touch, keyboard/focus or screen-reader acceptance.
- Review the shared gallery/project/suggestion image-card surfaces, toolbar, project identity, picker and notifications across light/dark themes and desktop/tablet/mobile. Record screenshot and viewport evidence rather than treating browser assertions as visual acceptance.
- Verify toolbar one-line behavior on all target viewport profiles; all controls must remain reachable, category rail can scroll, and the document must not gain horizontal overflow.
- Verify Density circles have square bounding boxes and do not render as ovals at any breakpoint or pointer mode.
- Verify project active-row background covers link, pin and menu controls; sidebar text remains neutral; project marker reflects the selected project color and does not animate on first paint.
- Complete the owner-operated Phase 5 manual acceptance run sheet for keyboard/focus, physical touch, reduced-motion/zoom and screen reader. Keep results Not run until the owner actually performs and records the check.
- Synchronize DESIGN.md and the relevant Impeccable surface/template indexes with the shipped toolbar/card/project-identity patterns and motion tokens. Update PRODUCT.md only if product behavior or capability descriptions change.
- Do not mark the overarching Phase 5 gate complete or start Phase 6 until the full existing acceptance table passes.

## 7. Acceptance criteria

### Gallery controls
- Categories, density, Sort and Filters share one horizontal line at all supported viewports. Narrow screens scroll the category rail rather than wrap the toolbar.
- Three density controls are visually circular, square in geometry, centered within one capsule, and preserve Roomy/Balanced/Compact behavior and preference storage.
- Sort has aligned icon, label and selected value in a pill; Filters has a matching pill treatment.
- Active filter chips use pill radius; removing one preserves unrelated state.
- Search submit shows the word Search and its icon in a pill; enter key, shortcut and HTMX context remain correct.
- No horizontal page overflow, clipped controls, inaccessible focus or broken theme state.

### Image cards
- Gallery, Project Collection and suggestions share the same card frame/category label/action geometry.
- Context-specific Add/Remove/Open-original/Inspect behavior stays independent and correct.
- Intrinsic dimensions, eager/lazy loading, masonry sizing, inspector navigation, source read-only and project reorder remain intact.
- No nested links/buttons or click-through bugs.

### Project identity/sidebar
- Active row surface extends behind the project name, pin and options; no gap or truncated highlight remains.
- Sidebar name/icon colors are neutral in light/dark mode, independent of project color.
- Active project page has a deliberate project-color marker and renovated title lockup without changing stored project names or data.
- Long names, pinned/archived states, mobile and collapsed sidebar remain understandable and operable.

### Primitives and motion
- One documented primitive family is adopted only where it solves a real interaction need; no dual library or blanket migration.
- AI-assisted editing has a documented component API and predictable state/keyboard/focus contract.
- Animations are purposeful, reduced-motion safe, interruptible and do not delay state changes.
- No initial content hidden, full-page choreography, mass card stagger, parallax, animated masonry resize or hover-only touch behavior.
- Bundle/performance cost is measured and accepted before merge.

### Delivery
- Required checks pass on the exact latest PR head.
- Generated assets are current.
- Human visual, physical touch, keyboard, reduced-motion, zoom and screen-reader results are accurately recorded in the existing Phase 5 run sheet; CI is not used as a substitute.

## 8. Risks and rollback

- **Toolbar crowding:** the one-line requirement may be tight at 320px. Mitigate with a horizontally scrolling category region and compact right-side pills; do not compress touch targets or move controls to another row.
- **CSS cascade conflict:** multiple legacy rules can reintroduce oval density buttons or wrapping. Consolidate the touched selectors, add computed-geometry assertions and remove stale definitions.
- **Shared card over-generalization:** gallery/project contexts differ in action semantics. Keep presentation shared and pass action slots/context from callers; do not centralize route/business logic.
- **HTMX/React ownership duplication:** primitive components must not own server-side query or project membership state. Keep server route and HTMX response authoritative.
- **Project color drift:** dynamic stylesheet rules may continue coloring labels unexpectedly. Test generated output and ensure the marker is the only new color application.
- **Motion regressions:** movement can compete with drag, layout or focus. Animate only state feedback; keep structural changes stable; verify reduced motion and keyboard behavior.
- **Rollback:** each slice is independently revertible. No data migration, image rewrite, database schema change or original-file mutation is expected.

## 9. Autonomous execution rules

- Start from the latest main and this plan. Reconcile existing PRs/branches/checks before each slice; do not duplicate PR #229/#232 completed work.
- Keep PRs draft until exact-head CI/runtime/security checks pass and review conditions are clear. Use direct squash merge with the verified expected head SHA only when the live ruleset allows it.
- Implement source/tests first; never hand-edit generated static/js or static/ui.
- Preserve the existing Nunjucks/HTMX application boundary. The primitives pilot is scoped to actual React islands/components and must not become a frontend rewrite.
- Do not ask the owner to repeat the requirements in this plan. Stop only for a genuinely new product decision, security/data-loss risk, missing permission or GitHub protection blocker.
- Passing CI does not constitute human visual, physical touch or screen-reader acceptance.
- Update docs/DEVELOPMENT-CHECKPOINT.md after each coherent verified slice and update the master roadmap status as the implementation progresses.
