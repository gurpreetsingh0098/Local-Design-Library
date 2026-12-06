# Folio full visual overhaul

**Status:** Approved — Approach B / Folio Studio, approved 2026-11-24; Phases 1 and 2 merged; Phase 3 in progress
**Baseline:** main at d125469b24b267d70e2a0333ef3f14a838ddd803 (2026-11-24)
**Product:** Local Design Library
**Visual brand:** Folio

## Intent

Replace the current shadcn/ui New York neutral presentation with a distinct, cohesive Folio visual system. This is a genuine visual overhaul across the application shell, gallery, filters, image inspector, projects, settings, dialogs, and notifications—not a token-only recolour.

The overhaul must make the product feel like a polished professional creative workspace: fast, image-led, calm under heavy use, and precise enough for a designer to trust as a daily tool. It must improve information hierarchy and reduce visual friction without turning the application into a marketing site or a decorative dashboard.

The user selected Approach B. That approves a new visual direction, not a rewrite of the product architecture or permission to remove working capabilities. Existing product behavior, data contracts, routes, and workflows remain the default contract.

## Design thesis

**Folio should feel like a well-designed reference studio: a quiet, tactile workspace with a confident visual identity, where images carry the personality and controls behave like precision instruments.**

The new system combines a warm mineral canvas, a deep ink navigation surface, and a focused cobalt action colour. Typography creates hierarchy; generous image presentation creates atmosphere; compact, consistent controls keep the interface efficient. Decorative chrome must never compete with the reference images.

This direction is intentionally distinct from the current all-white/zinc shadcn look. It is not a return to the earlier plum/lilac editorial direction.

## Product frame and user story

The primary user is one person working with a large, read-only local image library. The central loop is:

1. Open the library and immediately understand where they are.
2. Search or navigate to a category.
3. Scan a responsive masonry wall and narrow it with filters.
4. Open a reference, inspect it at a useful size, and move to adjacent results without losing gallery position.
5. Add useful references to a project or moodboard.
6. Return to browsing without losing context.
7. Manage library folders and server settings when needed.

The best moment is the transition from discovery to inspection and collection: opening an image should feel immediate and immersive, its information should be easy to parse, and adding it to a project should be obvious without obscuring the image.

## Scope

### In scope

- A new light and dark visual system: colour, surfaces, type scale, spacing, radii, borders, shadows, focus, status, and motion tokens.
- Reworked shell and navigation presentation while retaining the Folio brand and required sidebar behavior.
- A more deliberate global search and utility bar.
- Gallery and category hierarchy, masonry presentation, filter controls, active-filter chips, sort, and density controls.
- A redesigned image inspector with a stronger preview stage and a clearer information/action hierarchy.
- Project workspace and moodboard presentation, including project colours and reorder affordances.
- Settings, notification history, toasts, scan progress, dialogs, popovers, and empty/error/loading states.
- Responsive behavior for desktop, tablet, and mobile.
- Accessibility, interaction polish, and performance work that supports the visual overhaul.
- Synchronized product and design documentation after the approved design is implemented.

### Not in scope

- Renaming Local Design Library or removing the Folio brand.
- Removing search, filters, sorting, density, grayscale preview, themes, categories, projects, inspector capabilities, folder management, authentication, notifications, or server controls.
- Changing the meaning or persistence of filters, density, grayscale, theme, or project membership.
- Rewriting the app as a client-side SPA, replacing HTMX, replacing Nunjucks, or moving server behavior into React.
- Changing the MariaDB data model or image-indexing semantics merely to support styling.
- Modifying, moving, renaming, or deleting original image files.
- Rebuilding the optional Windows Folio Manager interface as part of the web redesign.
- Adding a heavyweight UI framework, animation framework, icon package, remote font dependency, or external image service.
- Hand-editing generated browser or UI bundles.

## Non-negotiable product and architecture contracts

Preserve the following unless a later, explicit user request changes them:

- Node.js 24.15+ with native TypeScript execution, Express, Nunjucks, HTMX, and MariaDB/MySQL remain the web-app architecture.
- The existing React/shadcn-style UI islands remain small and scoped to their current responsibilities. Do not expand them into a replacement application shell without a separate architecture decision.
- Existing routes, template data contracts, HTMX swap behavior, history restoration, and server-side filtering remain intact.
- Original image folders are read-only. Generated thumbnails remain cached separately.
- The Folio brand stays at the top of the sidebar. Expanded desktop shows the theme-aware full wordmark; collapsed desktop shows the compact symbol in that same brand row; mobile always shows the full wordmark and labels.
- The desktop sidebar keeps a fixed, left-aligned icon rail. Collapsing hides labels and secondary copy but does not move, center, resize, or change icon insets.
- Category, project, and archived navigation rows remain 40px high. The Projects heading retains its 28px footprint in both desktop sidebar states.
- Desktop sidebar navigation and main content continue to scroll independently. The brand row, sidebar footer, and top bar remain fixed in their respective columns.
- Keep the global search, theme control, grayscale preview, and notification history available in the application shell.
- Keep the inspector date derived from indexed filesystem modification time and formatted in the user's local timezone.
- Keep all authored styles in CSS. Do not add HTML style attributes, React style props, element.style writes, or style.setProperty calls.
- Use the shared notification system for activity, status, toast, and progress messages. Form validation stays next to the field; blocking confirmations use the shared dialog.
- Respect the focused TypeScript project boundaries and keep generated output in sync through the existing build workflows.
- Do not add Rust, Cargo, or a Python runtime fallback. Folio Manager remains a separate Windows utility.

## Visual direction: Folio Studio

### Overall character

The visual language should feel crafted rather than fashionable: precise, warm, and contemporary. Use contrast and proportion to create identity, not gradients, decorative cards, or excessive rounding.

The library should feel like a physical working surface: a warm canvas for the image wall, a dark ink navigation column that anchors the workspace, and a controlled blue accent that consistently identifies actions and selected states. In dark mode, preserve the same hierarchy with deep graphite surfaces and a softened blue accent.

Avoid:
- Generic SaaS dashboard composition.
- A marketing hero or oversized welcome panel above the gallery.
- Glassmorphism, neon glows, large decorative gradients, or gratuitous blur.
- Large bordered cards around every section.
- Randomly coloured controls or arbitrary category colours.
- Overly rounded pill controls for everything.
- Motion that delays access to content or makes the interface feel theatrical.
- External font or icon requests on the critical path.

### Colour system

Use semantic tokens; components must not hard-code unrelated colour values. The values below are the proposed starting palette and must be contrast-checked during implementation.

| Token | Light theme | Dark theme | Purpose |
|---|---|---|---|
| Canvas | #F4F3EF | #11161E | Main application work surface |
| Surface | #FFFEFC | #191F29 | Menus, panels, dialogs, controls |
| Surface raised | #FFFFFF | #202836 | Elevated panels and focused surfaces |
| Sidebar | #171E2A | #0C1119 | Persistent navigation surface |
| Ink | #1D2430 | #F2F4F7 | Primary text |
| Ink soft | #384352 | #D8DEE7 | Secondary content |
| Muted | #69717D | #A8B2C0 | Metadata and helper text |
| Line | #E2E0DA | #303948 | Quiet separators and outlines |
| Line strong | #CAC7BE | #465163 | Input and stronger boundaries |
| Accent | #315BD6 | #93AAFF | Primary action, focus, selected state |
| Accent strong | #2549B7 | #B4C5FF | Hover/active accent |
| Accent wash | #E8EDFF | #202B46 | Selected surfaces and filter chips |
| Accent ink | #FFFFFF | #101827 | Text/icons on accent controls |
| Sidebar ink | #F4F6FA | #F4F6FA | Primary sidebar copy |
| Sidebar muted | #A8B2C0 | #929EAF | Sidebar secondary copy |
| Success | #16804A | #55C58A | Completed/success states |
| Warning | #A96812 | #E5B15D | Caution states |
| Danger | #C43D45 | #F07980 | Destructive/error states |
| Focus | #315BD6 | #93AAFF | Visible keyboard focus |
| Overlay | rgba(12, 17, 25, 0.62) | rgba(0, 0, 0, 0.72) | Blocking overlay |

Requirements:

- Validate text, controls, focus indicators, selected states, and non-text boundaries against WCAG 2.2 AA contrast expectations.
- Keep status colours semantic and consistent. Do not use green or red as general decoration.
- User-chosen project colours remain user-controlled. Generate them through the existing project-colors stylesheet; do not replace them with the new accent.
- Gallery images must retain their own colours. Grayscale preview remains independent of theme.
- Define all semantic tokens for both themes and ensure dialogs, popovers, image stage, tooltips, disabled states, and focus rings are themed.

### Typography

- Keep a system-first stack; do not add a remote font dependency. A locally bundled font may be considered only after checking licensing, payload, fallback behavior, and measurable benefit.
- Use clear contrast between page titles, section labels, controls, image filenames, and metadata. The hierarchy should be visible without using many different font families.
- Body copy stays comfortable and compact. The base body target is 14px with approximately 1.5 line height; helper copy and metadata must remain legible and generally not fall below 12px.
- Give page titles more presence than the current restrained zinc headings, but keep them subordinate to the imagery. Page titles should normally sit in the 24–30px range on desktop and scale down cleanly on mobile.
- Use medium/semibold weights and limited tracking adjustments. Avoid ultra-light text for functional labels and avoid all-caps for long labels.
- Use tabular numerals for counts, file sizes, image dimensions, progress, and zoom percentages where useful.

### Shape, spacing, and elevation

- Use a deliberate radius scale rather than one radius for all controls: compact controls approximately 7–9px, panels 12–14px, and large preview/dialog containers 14–18px where appropriate.
- Keep buttons and inputs compact and aligned. Primary/secondary action hierarchy must be obvious through contrast, not size inflation.
- Use spacing to group related controls and separate unrelated tasks. Avoid enclosing every group in a card.
- Prefer subtle surface changes and single-pixel boundaries over layered box shadows. Reserve shadows for floating menus, dialogs, and overlays.
- Use a consistent spacing scale based on 4px increments, but do not create empty space that pushes the gallery below the first viewport.
- Keep the masonry image wall visually dominant.

### Iconography

- Keep icons locally served; do not add a remote icon dependency.
- Inventory every used Material Symbol before deciding whether to subset the current 4MB font, replace selected glyph usage with local SVGs, or retain the existing font. The implementation choice must be based on actual icon coverage and build constraints, not preference alone.
- Keep a consistent optical size and weight. Avoid mixing filled and outlined styles arbitrarily.
- Icon-only buttons require accessible names and a tooltip where their purpose is not immediately clear.
- Decorative icons must be hidden from assistive technology. State changes must be expressed in text or accessible labels as well as colour.

## Information architecture and screen behavior

### Application shell and navigation

- Keep the Folio brand row at the top of the sidebar with the required expanded, collapsed, and mobile behavior.
- Give the sidebar a deep ink identity distinct from the main canvas. Use clear hierarchy between Projects, Browse by category, library status, and Settings. Maintain the required fixed icon rail and row dimensions.
- Use active-state contrast and a restrained marker or inset treatment; do not rely on colour alone.
- Keep secondary project actions discoverable by hover/focus on desktop and visible/reachable on touch devices. Do not hide essential actions behind hover-only behavior.
- Keep the global search prominent in the sticky top bar. It should read as the main way to find content without overpowering the page. Preserve the slash/Ctrl+K shortcut, clear action, form submission behavior, and keyboard focus handling.
- Keep the menu toggle, grayscale preview, one-icon theme control, and notification bell in their existing functional roles.
- Use one visual grammar for the top bar and page toolbar without making them look like repeated boxed toolbars.
- No separate marketing-style dashboard or welcome screen is introduced.

### Library and category gallery

- Keep the heading, image count, toolbar, active chips, and gallery in a clear top-to-bottom hierarchy.
- The heading should identify the current collection/category and show the count without competing with the first row of images.
- The gallery toolbar should expose one clear Filters entry point, sorting, and Roomy/Balanced/Compact density. Group related actions and use consistent control heights and icon alignment.
- Present active filters as compact removable chips below the toolbar, with one Clear all action. Distinguish active filters from neutral page labels.
- The Filters panel should feel like one purposeful workspace, not an accumulation of unrelated popovers. On desktop use a stable, viewport-aware panel with clear filter-group headings, dividers, and a persistent Apply/Reset footer. On mobile use a full-height sheet/drawer with an obvious close affordance and reachable Apply action.
- Keep More filters collapsed on initial load, including when advanced filters are active; open automatically only when validation errors need attention.
- Keep existing filter semantics exactly:
  - Values within a filter group combine with OR unless the colour group explicitly uses All.
  - Separate groups combine with AND.
  - Applying any quick or advanced panel preserves every other active group.
  - Changing one group replaces only that group's selection.
  - Carry the applied selection through in-page category navigation, search, sorting, pagination, and inspector previous/next.
  - Never place filter settings in the URL or save them in browser storage. A full reload clears them.
  - Colour matching keeps up to five custom HEX colours, Any/All matching, and the existing OKLab tolerance behavior.
- Keep the current filter categories and validation rules. Visual grouping can improve, but do not drop a filter option or silently change the meaning of a control.
- Use one circular swatch language across project-editor colours and Gallery colour filters: keep each user's hue visible, and show selection directly on the circle with an outer accent ring and a high-contrast check badge. Keep project choices as single-select native radios; keep Gallery colours as up-to-five `aria-pressed` toggle buttons. Remove the duplicate selected-colour swatch strip from Filters and retain a count-only summary; activating a selected swatch deselects it in place.
- Keep Roomy, Balanced, and Compact density choices and their existing browser persistence. Apply the saved density before first paint to both library and project galleries.
- Retain the masonry layout. Tune column count, image gaps, card treatment, captions, and responsive breakpoints only after reviewing real library images at all supported densities.
- Image cards should prioritize the image. Keep useful captions and category context compact; do not permanently overlay text on image areas where it reduces legibility. Avoid heavy card borders and strong shadows.
- Preserve the first visible image's loading priority and lazy-load offscreen images. Reserve known image dimensions to avoid layout shift.
- Preserve the grayscale preview toggle and the temporary G-key preview behavior.

### Image inspector

- Make the inspector feel like a dedicated viewing stage rather than a generic form dialog.
- Use a dark, low-distraction preview stage with enough contrast to inspect light and dark source images. Keep the right-side information/action rail visually separated but compact on desktop.
- Keep the main preview as large as the viewport allows. The image, not the chrome, is the main event.
- Organize the header around close, filename/category context, and previous/next navigation. Keep controls easy to locate without placing unnecessary chrome over the image.
- Group zoom in/out, Fit, and zoom percentage into one compact toolbar; the zoom percentage remains visible, Fit remains discoverable by tooltip, and the image centre stays unobstructed.
- Organize file information into readable metadata rows: file type, resolution, size, filesystem modification date, source folder, and relative path.
- Make Add to project the clear primary collection action. Keep project search/Create behavior available and ensure the picker can extend beyond the inspector boundary as currently required.
- Preserve previous/next navigation, open-original, zoom, Fit, scroll-to-zoom, panning while zoomed, keyboard navigation, project add/create, error feedback, gallery scroll restoration, and history behavior.
- Keep the inspector page/overlay responsive: wide desktop split layout, a tablet layout that gives the preview priority, and a narrow stacked/full-screen mobile treatment with reachable controls.
- Do not change the indexed modification-date source or timezone formatting.

### Projects and moodboards

- Make projects feel like intentional collections rather than generic folders. Their chosen project colours should be used as identity markers, not large coloured surfaces.
- Project headings should have a strong title, optional description, image count, pin/archive status, and a clearly located More options action.
- Keep project options and colour selection anchored to their trigger and viewport-aware. Maintain the existing accessible button/popover behavior; do not claim ARIA menu semantics unless their keyboard contract is implemented.
- Project image cards should use the same visual language and density controls as the library while supporting a clearly visible drag insertion target.
- Keep drag-from-anywhere behavior and the single nearest left/right insertion indicator. Do not add a drag handle or move-up/down buttons.
- Keep category-based suggestions and make Add actions easy to identify. Successful membership changes update the membership icon/accessible label; errors remain visible through the established notification/form pattern.
- Preserve create, edit, rename, description, custom hue-wheel colour, pin, archive, restore, and remove behavior. Removing a project or project image affects project links only.
- In the project editor, preset, None and Custom choices use circular samples with the shared ring/check selection cue and readable labels. Keep the native radio group, actual swatch hue, custom colour input and submitted values unchanged.

### Settings

- Keep Settings a focused utility area with Libraries and Server sections and a clear selected-section state.
- Present folder/source management as a readable list of compact rows with the path and visibility/status clearly distinguishable from actions.
- Keep add/browse, manual path entry, edit, hide/show, and remove actions. Make destructive actions clear and confirm through the shared dialog.
- Present server mode and port with concise explanatory copy. Show restart only where the launcher enables the existing local restart flow; hosted deployments continue to use hosting controls.
- Maintain keyboard, focus, error, success, and narrow-screen behavior. Do not invent settings that are not currently supported.

### Notifications, dialogs, and transient states

- Treat notifications as one system across scan progress, scan results, folder changes, project actions, and server restart.
- The notification history should be easy to find and scan. Toasts remain below the header, visually distinct from page content, and do not cover critical controls.
- Keep running work visible with a spinner and elapsed time. Visible-folder scans retain the current behavior: indeterminate progress while discovering, then measured processed/total progress for the current folder. Update one notification entry through completion or failure.
- Keep warning/error/success states consistent with the semantic colour tokens and accessible text.
- Keep form errors next to the relevant field. Use the shared dialog for blocking confirmations. Do not add a second notification banner or toast implementation.
- Define deliberate loading, empty, no-results, disabled, offline/unavailable, warning, and recovery states for each main surface. Do not leave a blank panel when a request fails.

## Responsive behavior

- Desktop is a high-efficiency workspace with persistent navigation, a wide image wall, and a split inspector.
- Tablet should reduce chrome and keep gallery content useful. Sidebar collapse remains predictable and must not move the fixed icon rail.
- Mobile should prioritize images and touch access: the drawer shows the full Folio brand and labels, filter controls become a full-height sheet, and the inspector becomes a full-screen viewing surface. Keep actions reachable without relying on hover.
- Use a deliberate breakpoint system based on content needs rather than many one-off media queries.
- Ensure no horizontal overflow in the gallery, filter sheet, inspector, project options, settings, or notification history.
- Keep touch targets at least 44px where practical, even when the visible icon or button is visually compact.
- Check portrait and landscape mobile layouts, browser zoom, long filenames, long folder paths, large counts, and projects with many images.

## Motion and interaction

- **Native radio selection:** use one CSS-only motion grammar across native radio groups. Standard options reveal a dedicated selected accent-wash layer from 70% to full over about 300ms and pop a centered dot in with a restrained ~220ms spring-like scale/opacity cue. Project-colour options preserve their actual hue and reveal a separate outer selection halo. Enabled options use Folio's 0.97/120ms press response without hover scale. Server-rendered/HTMX initial selections appear at rest; pointer and arrow-key changes animate the same way. Reduced motion removes scale/overshoot while retaining a short opacity cue. Keep native form semantics and checked state authoritative.
- **Image-ready reveal:** gallery thumbnails may use a restrained Blur Fade after successful image decode and near-viewport eligibility: opacity 0→1, approximately 4px blur→0, and approximately 6px vertical offset→0 over about 320ms. Keep any row-wise stagger short and capped; reveal each stable image identity once and never replay existing cards after ordinary gallery state changes. Preserve visible no-JavaScript/observer-failure fallback, first-image priority, lazy loading, reserved dimensions, and masonry stability. Do not apply this effect to controls or the full-resolution inspector image.
- **Layered elevation:** use named, shared, theme-aware elevation roles. Where elevation is needed, compose a subtle contact shadow with a softer ambient shadow; keep resting gallery cards and ordinary controls flat/quiet. Use restrained raised-card, floating-surface, and dialog levels. Dark mode relies primarily on tonal surface contrast and subtle borders, not heavy shadows or coloured glows.
- **Reduced motion:** remove Blur Fade blur, spatial offset, and stagger; show decoded images immediately or use a brief opacity cue. No content may depend on animation to become visible.
- Motion should communicate cause and effect, never decorate. Use short transitions, generally 140–220ms for hover/pressed/selection and up to 240ms for larger panel/inspector transitions.
- Use opacity and transform sparingly and prefer compositor-friendly properties. Avoid animating layout dimensions or large image surfaces unnecessarily.
- Keep hover, focus-visible, pressed, selected, disabled, loading, and validation states consistent.
- Respect prefers-reduced-motion throughout CSS and JavaScript-driven interactions. No interaction may depend on motion to communicate completion.

## Accessibility

- Meet WCAG 2.2 AA contrast targets for text, controls, focus, and selected states.
- Keep semantic headings and landmarks; keep real buttons for actions and links for navigation.
- All icon-only controls require accessible names. Use aria-pressed for toggles and appropriate labels for changing inspector/project actions.
- Maintain keyboard reachability for sidebar, search, filters, sorting, gallery cards, inspector navigation, project actions, settings, dialogs, popovers, and notification history.
- Keep focus visible and restore focus sensibly after dialogs/sheets/inspector close.
- Trap focus only inside truly modal interactions and return it to the invoking control.
- Announce scan progress and dynamic result counts without flooding live regions.
- Respect reduced motion and high browser zoom. Do not rely on colour or hover alone to convey state.
- Colour swatches communicate selection with shape-independent cues (outer ring plus check badge), keep keyboard focus visually distinct, and retain at least 44px coarse-pointer hit targets in both the project editor and Gallery Filters.

## Performance principles and budgets

No valid Lighthouse or Core Web Vitals baseline has been captured for this redesign yet. Treat all performance statements as hypotheses until measured on a reproducible local library and representative hosted environment.

- Establish a baseline before changing global assets or interaction architecture. Capture the initial request waterfall, JS/CSS/font payloads, initial render, gallery image loading, inspector open/next, filter application, and relevant server/DB timings.
- Use Web Vitals as goals where measurement is available: LCP at or below 2.5s, INP at or below 200ms, and CLS at or below 0.1. These are targets, not claims about current performance.
- Do not add runtime dependencies without a measured reason. Do not ship remote font, image, or icon requests.
- Keep Nunjucks/HTMX rendering and existing client boundaries. Prefer progressive enhancement and route-appropriate loading over a larger client runtime.
- Inventory and optimize the 4MB Material Symbols font based on actual glyph usage. Do not replace it with a remote icon service.
- Review the 345KB uncompressed React UI bundle and site-wide mounting behavior. Preserve the required React islands unless an isolated comparison proves a smaller and maintainable alternative; do not remove React solely because of its raw uncompressed size.
- Review the approximately 84KB client application coordinator for feature boundaries and unnecessary startup work. Defer or split code only when it measurably improves the critical path and preserves lifecycle/history/HTMX behavior.
- Review the approximately 123KB main stylesheet for cascade duplication and obsolete overrides. Consolidate by surface and token after the new design is established; avoid a high-risk one-shot rewrite.
- Investigate repeated inspector page-data queries and thumbnail source lookups. Optimize only after confirming behavior and query plans, and preserve path/symlink/root security checks.
- Do not introduce offset/keyset pagination changes, new DB indexes, caching layers, or broad route refactors without query evidence.
- Preserve high-priority loading for the first visible image, lazy loading below the fold, reserved image dimensions, immutable thumbnail caching, and bounded scan/analysis workers.
- Measure changes against the same machine/browser, dataset, viewport, and theme. A visual improvement is not accepted if it makes the first meaningful view or common interactions materially slower without a clear user-approved tradeoff.

## Acceptance criteria

The design specification is considered implemented only when all of the following are true:

1. The app has a coherent Folio Studio identity across light and dark themes, not just recoloured buttons.
2. The sidebar, search/header, library/category gallery, filter sheet, inspector, projects, settings, notifications, and dialogs share one intentional visual language.
3. The masonry gallery remains the visual focus and performs correctly in all three density modes.
4. All filter semantics and the no-URL/no-storage filter requirement remain unchanged.
5. Inspector navigation, zoom, Fit, panning, project picker, file metadata, history, and gallery scroll restoration remain intact.
6. Project CRUD, colour, membership, suggestions, reorder, pin/archive/restore/remove remain intact.
7. Folder management, local/hosted server behavior, notifications, and scan progress remain intact.
8. Desktop, tablet, mobile, light mode, dark mode, keyboard use, touch use, reduced motion, and high zoom are reviewed.
9. No original image file is modified, moved, renamed, or deleted.
10. No new unnecessary runtime dependency or external critical-path asset is introduced.
11. Type checks, full project checks, runtime smoke tests, and focused regression tests pass. Generated assets are produced by the repository build workflow.
12. Before/after performance observations are recorded using the same test conditions. No invented audit scores or unmeasured claims are published.

## Documentation updates after approval

When implementation begins, keep these resources aligned:

- PRODUCT.md — only if user-visible product behavior or capability descriptions change.
- DESIGN.md — replace the current New York neutral design contract with the approved Folio Studio system.
- .impeccable/surfaces/views-index-html.md — update the direction contract and screen-level requirements.
- .impeccable/surfaces/templates-index-html.md — keep the legacy compatibility copy synchronized.
- README.md — update only if actual user-facing operation/setup behavior changes.
- AGENTS.md — update only if durable project-wide implementation rules change; do not weaken the existing safety and architecture constraints.

## Decision record

Approach B is the selected direction: a full visual overhaul. The chosen design concept is **Folio Studio** — warm mineral canvas, deep ink navigation, cobalt action colour, strong but restrained typography, and an immersive image inspector. The app's identity and behavior remain Folio; the architecture is preserved. This document remains proposed until the user reviews and approves the concrete specification.
