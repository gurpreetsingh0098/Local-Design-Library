---
name: Local Design Library
description: A focused creative reference workspace with crisp neutral surfaces, graphite dark mode, and restrained indigo-violet actions.
colors:
  canvas: "#F8F8F8"
  surface: "#FFFFFF"
  surface-raised: "#FFFFFF"
  sidebar: "#F4F4F4"
  ink: "#282A30"
  ink-soft: "#3C4149"
  muted: "#6F6E77"
  line: "#E6E6E9"
  line-strong: "#92949C"
  accent: "#5E6AD2"
  accent-ink: "#FFFFFF"
  accent-wash: "#F1F1FF"
  accent-strong: "#4B56C3"
  sidebar-ink: "#282A30"
  sidebar-muted: "#6F6E77"
  sidebar-hover: "#EAEAF0"
  sidebar-active: "#EDEEFF"
  sidebar-active-ink: "#3B428F"
  sidebar-line: "#E6E6E9"
  sidebar-field: "#FFFFFF"
  sidebar-field-border: "#E3E4E8"
  sidebar-scroll-thumb: "#B7BAC3"
  success: "#16804A"
  warning: "#8B5715"
  danger: "#C43D45"
  danger-ink: "#FFFFFF"
  focus: "#5E6AD2"
  overlay: "rgb(8 9 10 / 62%)"
  preview: "#F0F1F3"
  dark-canvas: "#08090A"
  dark-surface: "#0F1011"
  dark-surface-raised: "#18191A"
  dark-sidebar: "#08090A"
  dark-sidebar-hover: "#18191A"
  dark-sidebar-active: "#18182F"
  dark-sidebar-active-ink: "#F1F1FF"
  dark-sidebar-line: "#1B1C1D"
  dark-sidebar-field: "#0F1011"
  dark-sidebar-field-border: "#34353A"
  dark-sidebar-scroll-thumb: "#5F626B"
  dark-ink: "#F7F8F8"
  dark-ink-soft: "#D0D6E0"
  dark-muted: "#8A8F98"
  dark-line: "#1B1C1D"
  dark-line-strong: "#414348"
  dark-accent: "#7170FF"
  dark-accent-ink: "#08090A"
  dark-accent-wash: "#18182F"
  dark-accent-strong: "#8584FF"
  dark-sidebar-ink: "#F7F8F8"
  dark-sidebar-muted: "#8A8F98"
  dark-success: "#55C58A"
  dark-warning: "#E5B15D"
  dark-danger: "#F07980"
  dark-danger-ink: "#08090A"
  dark-focus: "#8584FF"
  dark-overlay: "rgb(0 0 0 / 76%)"
  dark-preview: "#08090A"
typography:
  body:
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", ui-sans-serif, system-ui, sans-serif'
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
  heading:
    fontFamily: "var(--font-ui)"
    fontWeight: 600
    letterSpacing: "-0.025em"
rounded:
  control: "8px"
  surface: "13px"
  dialog: "16px"
spacing:
  fine: "4px"
  compact: "8px"
  control: "12px"
  base: "16px"
  generous: "24px"
  section: "32px"
  spacious: "40px"
motion:
  fast: "120ms"
  standard: "180ms"
  emphasized: "240ms"
  dropdown: "440ms"
  dropdown-easing: "cubic-bezier(.2, 1.25, .35, 1)"
  image-reveal: "320ms"
  easing: "cubic-bezier(0.2, 0.8, 0.2, 1)"
elevation:
  card-raised: "0 1px 2px rgb(24 32 48 / 5%), 0 6px 16px rgb(24 32 48 / 4%)"
  floating-surface: "0 1px 2px rgb(24 32 48 / 7%), 0 12px 32px rgb(24 32 48 / 10%)"
  dialog: "0 2px 8px rgb(24 32 48 / 10%), 0 24px 64px rgb(24 32 48 / 16%)"
  drawer: "10px 0 24px rgb(24 32 48 / 10%), 28px 0 48px rgb(24 32 48 / 6%)"
  preview-image: "0 1px 3px rgb(24 32 48 / 12%), 0 10px 26px rgb(24 32 48 / 10%)"
components:
  button:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.control}"
    height: "36px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "36px"
    padding: "0 12px"
  search-field:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "999px"
    height: "44px"
    padding: "0 8px 0 14px"
  category-navigation:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.control}"
    height: "40px"
  filter-chip:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink-soft}"
    rounded: "999px"
    height: "36px"
  source-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.line}"
    rounded: "{rounded.surface}"
    padding: "10px 12px"
  gallery-item:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    borderColor: "{colors.line}"
    rounded: "{rounded.surface}"
  inspector-dialog:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.dialog}"
    padding: "8px"
---

# Design System: Local Design Library

## Overview

**Current design direction: Folio Studio.** Use a crisp neutral-first palette with a near-white canvas (#F8F8F8), soft neutral sidebar (#F4F4F4), and a restrained Linear-inspired indigo accent (#5E6AD2). Keep surfaces quiet and low-contrast so the masonry image wall—not dashboard chrome—provides the visual personality. Dark mode uses near-black graphite surfaces and a brighter violet-indigo accent (#7170FF). Use accent colour sparingly for selected states, focus, links, and primary actions; never use it as a decorative wash across large areas. Status colours remain semantic and independent of the accent. This is an original Folio application of the visual direction, not a copy of Linear's interface.

The product is **Local Design Library** and its visual brand is **Folio**. Use the supplied SVG wordmarks and symbol without a background. Keep the theme-aware full Folio wordmark in the sidebar brand row above navigation; when the desktop sidebar is collapsed, show the compact Folio symbol in that same brand row. Use the symbol for the favicon. Locally hosted Google Material Symbols are the icon set. Avoid missing icon fonts and external icon dependencies.

The app keeps its Node.js, Express, Nunjucks, HTMX, and MariaDB behavior. React islands use small Button and Input wrappers; their variants and sizes are expressed as semantic classes, while `static/css/app.css` owns their visual treatment through the same Folio tokens used by Nunjucks and HTMX controls. Tailwind and Vite remain part of the build pipeline, not a second source of component styling. The image folders are read-only references.

## Colors and typography

Use the semantic CSS variables defined in the application stylesheets as the single source of truth. Light mode uses crisp near-white and soft neutral surfaces, dark ink text, subtle cool-gray borders, and indigo actions. Dark mode uses near-black and charcoal surfaces, high-contrast neutral text, hairline borders, and a brighter violet-indigo accent. Reserve accent colour for interaction and selection; keep status semantics distinct: green for success, amber for warning, and red for destructive/error states. Validate body text at 4.5:1, large text and non-text control boundaries at 3:1, and keep a clear theme-aware keyboard focus outline.

Use the approved system-first UI sans-serif stack throughout; do not add a remote font dependency. Body copy is 14px with a 1.55 line height. Small labels and metadata use 12px or larger. Headings use semibold weights and restrained negative tracking. Use tabular numerals for counts, dimensions, file sizes, progress, and zoom where useful.

## Interaction feedback

Button press feedback uses a 0.97 scale over the 120ms fast-motion token. Enabled native buttons and shared React Button controls respond on activation without changing layout or action timing. Keep hover and focus feedback independent, exclude non-interactive backdrops, and remove the scale under `prefers-reduced-motion: reduce`.

Successful action confirmation is separate from press feedback. On eligible, persistent state-changing buttons only, show one restrained success-coloured ring after the server confirms the state change and the updated control is rendered. The ring expands briefly outside the button without changing layout, target size, focus, accessible name or action timing; use the theme-aware semantic `--success` token. Restart rather than stack repeated confirmation pulses. Do not pulse navigation, disclosure, selected-state or pending controls, and do not pulse failed or stale actions. Keep existing notifications as the sole live announcement. Under `prefers-reduced-motion: reduce`, remove expansion/scale and retain only a short fixed-size opacity cue. Native radio selection uses a 300ms 70%-to-full surface reveal, a short spring-like dot pop, and the same 0.97 press response. More specifically, standard options reveal a dedicated accent-wash layer from 70% to full over about 300ms and pop a centered dot in with a restrained ~220ms spring-like scale/opacity cue; project-colour options preserve their chosen hue and reveal a separate outer selection halo plus the shared high-contrast check badge. Enabled radio options use the same 0.97 press feedback over the 120ms fast-motion token; hover does not scale. Initial server-rendered and HTMX-rendered checked states appear at rest; subsequent pointer and native arrow-key changes animate identically, and rapid reselection retargets in-flight motion. Under reduced motion, remove scale/overshoot and retain a short opacity cue. Keep all radios native and their checked form state authoritative. Native checkboxes use a restrained 70%-to-full accent fill reveal and a drawn tick over about 180–220ms, with a quicker 120–150ms reverse; omit the 200ms delay so repeated filter choices feel immediate. Keep the native checked state authoritative, never scale the checkbox root or row, and render initially checked server/HTMX states at rest. Under reduced motion, remove fill scale and stroke travel while retaining a short opacity/colour cue. Native dropdown popovers use the shared `--motion-dropdown-duration: 440ms` and `--ease-dropdown` tokens for one scale-and-fade reveal from 0.8 to full size with a restrained spring-like settle; closing reverses from the current state. The transform origin is measured from the invoking control's centre to the nearest point on the popover's final, untransformed border box after native anchor positioning, so it follows the actual contact point even when the browser flips the panel. Chromium and Firefox use exact pixel coordinates through typed CSS `attr()`; other browsers use the nearest of nine edge/centre origins. This applies to project action/color menus, gallery sorting, the shared project picker and notifications. The toast stack, dialogs and image inspector remain separate motion roles; the native Filters disclosure keeps its existing form semantics while sharing the measured-trigger scale/fade reveal. Opening an inspector from a gallery card pairs the source thumbnail and inspector preview in one 480ms native shared-element View Transition with normal snapshot blending and a balanced ease-in-out curve; the image is the only spatial morph and the dialog retains its final geometry. On close, keep the outgoing full-resolution inspector snapshot above the lower-resolution gallery thumbnail until the reverse morph completes. Keep a persistent shared-entry marker for the full open lifetime so completion cleanup cannot reactivate the normal dialog entrance. Fade the backdrop once (140ms), then reveal header, viewing controls and details rail as one opacity-only group (160ms with a 60ms lead-in); reverse the chrome fade and image morph on close and browser Back. Suppress card-lift and thumbnail-hover transforms during the shared transition so they cannot compete with the image. Do not replay thumbnail Blur Fade or add a second dialog entrance. Fall back to the current dialog reveal when the pair is unavailable, and skip spatial movement under reduced motion. Measure each rendered panel's anchor origin once. For native disclosure reopens, prime the shared entry frame in the summary click-capture phase before the browser's default action; the later asynchronous toggle event must not restart an entrance transition that may already be in flight. The helper does not remeasure the anchor. While the capture-phase priming marker is present, the Filters panel is excluded from the native `@starting-style` rule so the manual entry frame is the single source of its reopen transition. Do not add a Filters-specific animation rule or repeat the hidden origin-measurement cycle. On mobile, measure the trigger against the full-height sheet. Reduced motion keeps the short opacity fade and removes scale.

## Layout and navigation

### Account controls

The sticky top bar ends with a 44px circular Account control, visually separated from the labelled Grayscale / Appearance / Notifications utility group. Its compact, theme-aware native popover opens from the measured trigger contact point and uses the shared 440ms dropdown motion, viewport-aware anchor fallbacks, outside-click dismissal, Escape and focus return. Keep the primary Settings shortcut and the existing authenticated Sign out form together in this surface; the sidebar is dedicated to the Folio brand and navigation. Keep source-folder connection and visibility totals in Settings only; per-folder availability and Hide/Show controls remain beside each folder. Show the workspace identity as “Local workspace” because the current shared-password session has no individual profile or display name. Keep Sign out conditional on authentication, retain its CSRF-protected POST route, and preserve 44px action rows on touch surfaces. Under reduced motion, retain only the short opacity cue.

The sidebar starts with the Folio brand row aligned to the top bar's 70px desktop height (64px on mobile). Keep the full wordmark within 54px desktop / 48px mobile, vertically centered in the shared header row. Then group Projects above Browse by category on one continuous navigation surface. The sidebar surface, text, row hover/selection states, and scrollbar follow the active light/dark theme; the light sidebar is a soft neutral and the dark sidebar is near-black graphite. Use clear section labels and restrained spacing, with a subtle divider after Projects instead of bordered cards. Keep a fixed, left-aligned icon rail: collapsing hides labels and secondary copy but never centers, resizes, or horizontally repositions navigation icons. Collapsed category, project, and archived navigation controls use the same 40px square footprint, 10px rounded corners, and icon inset. Keep the archived chevron hidden in collapsed mode and all three icon types aligned to the same left rail. Keep the sidebar scrollbar 3px wide while idle, expand it to 6px on hover/focus, and reveal the thumb only while the sidebar is active. Category, project, and archived navigation rows remain 40px high in both expanded and collapsed desktop states. The Projects heading retains a 28px footprint when its text and controls are hidden. Preserve the same row padding in both states. Apply the saved desktop collapsed state before loading the interface stylesheets, and scope compact alignment rules to desktop only so the mobile drawer always uses the full wordmark, labels, and controls. Keep the sidebar focused on navigation after the brand row. Source-folder availability, visibility and Hide/Show controls live in Settings; do not repeat aggregate connection or visibility totals in the sidebar. On desktop, the sidebar navigation and main content area have independent vertical scroll containers; the brand row and top bar remain fixed in their respective columns.
- The expanded sidebar brand row holds the desktop collapse/expand control beside the Folio wordmark; the fine-pointer collapsed rail is 86px and the coarse-pointer rail is 92px so its 44px circular control fits beside the compact symbol without changing the 40px navigation icon rail. The desktop top bar begins with global search and a visually separated, labelled utility group. The search form ends with a pill-shaped submit action that shows both its arrow icon and the word Search. On mobile, the top bar retains a separate circular menu trigger to open the drawer. Keep the Folio wordmark out of the top bar; it remains in the sidebar brand row. Keep the grayscale toggle, one-icon light/dark control, and notification bell in the utility group. All top-bar icon actions share a consistent 44px circular shape and hit area, accessible names, and stateful pressed labels; the theme toggle also exposes its dark/light state with `aria-pressed`. Toast cards appear at the upper right below the bar; the bell opens notification history. The grayscale toggle's pressed state indicates the persistent browser preference, while holding G temporarily previews grayscale without changing that preference. On mobile, the menu button controls the full-label navigation drawer. While it is open, the main workspace is inert and background scrolling is locked; Escape or the backdrop closes the drawer and returns focus to the menu button. The drawer is distinct from the desktop collapsed sidebar, and desktop navigation/content retain independent scrolling.
- Use a consistent centered, adaptive page width across library, category, project, and settings views. Let the content fill the available width on smaller screens.
- Library and category headings place the image count at the right. The gallery toolbar below the heading is one horizontal rail containing the category rail, a Roomy/Balanced/Compact capsule with three true circular icon targets, a Sort By pill showing its selected value, and a neutral filled Filters pill. Sort By opens a compact theme-aware listbox with a clear selected check, staggered option entry, and keyboard navigation; the visible choice remains backed by the existing hidden form value and GET/HTMX route. The entire rail scrolls horizontally when the available width is constrained; none of its controls wrap to another row. Category and Filters inactive fills share the same soft theme-aware neutral surface; the selected category and selected density segment use the dark ink/surface contrast. When categories overflow, align both arrow-button centres to the visible chip-row centreline within 1 CSS pixel and explicitly centre each 20px icon box around its 18px Material Symbols glyph. Use symmetric 3px vertical padding in the viewport. Show translucent, theme-aware 64px edge veils—wider than the 44px coarse-pointer arrow targets—with a 5px backdrop blur. On the trailing/right edge, transparency decreases from left to right toward the outer edge; mirror that direction on the leading/left edge. Apply the same direction to the masks so the tint and blur fade smoothly toward the chip row, with a gradient-only fallback. Reveal each veil only where more content exists, keep it pointer-transparent, and never obscure a focused chip. Keep each enabled arrow visible whenever its direction can scroll and hide disabled directions. Render arrows above the veils, preserve touch swipe and 44px coarse-pointer targets, and respect reduced motion. The category rail never wraps into a second line. Keep one responsive masonry presentation with natural image proportions and left-to-right reading order; density is the only gallery layout choice. Gallery cards reveal circular Add to project and Open original actions on hover/focus and on touch. Add to project opens one shared project-membership picker anchored to the clicked card button, without opening the image inspector; clicking the image remains the independent inspector action. Keep the originating card's complete hover treatment—including its raised surface, thumbnail zoom and quick actions—active while that picker is open, even though the shared top-layer picker is outside the card's DOM subtree; clear the state when the picker closes or moves to another card.
- Project detail headings place More options beside the project title. The project toolbar below the heading contains the shared density control; do not put density back in the image-section heading. Keep its image count right-aligned.
- Settings remains a focused single-column page. Keep Libraries and Backup & Restore as separate, clearly headed settings surfaces; do not add Server controls or host process controls. Folder lists use compact rows; unavailable rows explain how to reconnect by correcting the path below and saving it. Adding a folder uses the existing centered dialog and manual path entry. Add-folder and Save-path validation errors appear beside the affected input, mark the field invalid, preserve the submitted path, and reopen/focus the Add folder dialog when needed. Successful changes and indexing activity remain in the shared notification system.

## Key surfaces

### Sidebar and category navigation

Use consistent font sizes, row heights, and icon sizes. Keep the Folio brand row above navigation. Keep Projects and Browse by category as unboxed sections on the shared sidebar surface, separated by one subtle divider. Keep every sidebar navigation icon anchored to the same left inset in expanded and collapsed desktop states; labels disappear without changing icon alignment or scale. Category, project, and archived navigation rows stay 40px tall in both states, and the Projects heading keeps its 28px height when minimized. Keep the category search directly above the categories list. Show project names in neutral text with a small circular marker carrying their chosen color in the sidebar and project heading. Keep active projects in one continuous, unlabelled list, with pinned projects first and unpinned projects next; the pin icon communicates pinned state. Keep Archived separate. Pinning appends a project to the end of the pinned items. Pin and unpin changes animate the affected row and displaced rows to their new positions with a 420ms FLIP transition after server confirmation; do not optimistically reorder before the server confirms, add section labels, or add a Projects-header filter. The project list can be collapsed independently, and its add button opens the shared project form. In the expanded sidebar, reveal Projects header controls on hover or focus and keep them visible on touch devices. Project rows highlight across their full width; reveal pin and More options on hover or focus, with touch controls visible without hover. Keep project actions hidden in the collapsed desktop sidebar.

### Gallery and category views

The gallery defaults to a responsive masonry wall. Gallery, Project Collection and From your library suggestions share one image-first card frame with natural image proportions, one bottom-left category pill and consistent overlay-action geometry; do not show filename or file-type captions as secondary labels. Action slots remain context-specific, and Project Collection retains drag-from-anywhere and keyboard reorder. Preserve the filename in image alt text and include filename plus category in the image link's accessible name. Keep one Filters disclosure, a Sort By pill that displays its selected value, and a Roomy/Balanced/Compact capsule with three true circular icon targets. Sort By opens a viewport-aware listbox with keyboard selection, a marked selected value, and short staggered motion; the selected value is also maintained in the existing form field for HTMX sorting. Reuse the old layout-control geometry, not its Masonry/Grid state. Category/sort/density controls are compact desktop pills/segments; Filters remains 40px and shares the category rail's soft neutral fill and subtle border; coarse-pointer targets are at least 44px. Category options always remain in one line and scroll horizontally when overflowing, with conditional edge fades and arrows. Use restrained neutral surfaces, aligned 16px icons, circular icon-only controls and matching hover, selected, focus, touch and reduced-motion states. The grouped Filters panel contains Shape and dimensions, Colour, File type and format, File size and modified date, and Source folders, separated with restrained dividers and visibly selected native controls. File type, format, source-folder and orientation choice rows use the same borderless, 7px-rounded neutral and accent-wash hover/selected treatment as Sort By menu options; native input state remains authoritative. Keep it closed by default and open it automatically only to expose validation errors. Anchor it below the trigger on desktop and present it as a full-height mobile sheet with a backdrop and close action. Opening keeps focus on the invoking summary; never move focus to the Colour HEX field, which can summon the mobile keyboard and reflow the sheet. Field labels and helper text are at least 12px, baseline form controls are 40px, and touch controls are at least 44px. Its persistent footer has Reset, which clears filter groups while retaining search, category, and sort, and one Apply filters action. Keep removable active-filter pill chips below the toolbar with one Clear all action. Read saved density before the first gallery layout is painted so the library and project galleries do not flash through Balanced first.

Show active filters as removable chips immediately below the toolbar, with one Clear all action. Keep applied filters in the current gallery view and carry them through in-page category navigation, search, sorting, pagination, and inspector previous/next requests. Do not store filter settings in browser storage or put them in browser URLs; a full page reload starts with filters cleared. Applying any filter panel submits the complete current filter selection; changing one group replaces only that group's values and preserves every other group. Multiple values inside one group use OR; separate groups combine with AND. Keep the panel usable by keyboard and on narrow screens. Gallery colour-filter swatches use the same circular visual language as project-editor swatches: a true circular colour sample inside a consistent target, with an outer accent ring and a small high-contrast check badge when selected. Keep the user's hue visible. The Filters panel shows the selected state on each swatch itself; do not duplicate selected colours in a separate swatch strip. Retain a count-only summary, same-swatch deselection, `aria-pressed`, hidden submitted values, the five-colour cap, Any/All matching and tolerance behavior.

Category pages use the same page width, heading/count alignment, filter controls, and density controls. The library gallery uses numbered, bookmarkable pagination with a visible `?page=` query parameter; keep the 80-image page size, previous/next navigation, current-page semantics, and applied filters across HTMX requests. Group the pagination controls in a quiet, bordered pill capsule with circular page-number targets and circular icon-only Previous/Next controls; keep the directional labels available to assistive technology. The active-page indicator glides beneath the selected circle with a restrained spring-like motion; it is static on first paint and switches to non-spatial feedback under reduced motion. Keep page links semantic and keyboard-operable, and return focus to the gallery after a page change.

### Projects

Show all projects in the sidebar instead of a separate projects index page. Keep active rows in one continuous, unlabelled list, ordered pinned first with unpinned rows immediately after them; the pin icon already communicates pinned state. Keep archived rows under the existing Archived disclosure. Pinning appends a project to the end of the pinned items; pin and unpin transitions animate the affected row and displaced rows after the server confirms the change. Do not add Pinned/Unpinned section labels or a Projects-header filter dropdown. The shared Add-to-project picker uses the same pinned-first ordering without section labels, with a separate pin control that lets users pin/unpin without performing membership add/remove. Both lists animate the affected row and the rows displaced by it only after successful server updates, and preserve the focused pin control. Use a compact project heading with a neutral title and a separate saved-color marker, optional description, pinned/archive state, and More options beside the title. The shared options popover opens below its trigger and flips only to avoid viewport overflow. The Change color submenu stays tethered to its row, opens beside the parent options panel, and flips or drops below when space requires. Use the existing button-group semantics; do not claim ARIA menu behavior without implementing its keyboard contract. Use native auto popover invokers for Escape/light-dismiss behavior, and return focus to the outer visible invoker when opening the project editor from nested popovers. Sidebar actions that replace the project list return focus to the updated project control; archiving or removing a row moves focus to the nearest visible survivor, then Create project if the list is empty. Use the same circular hue-wheel swatch for Custom in Edit Details and the Change color submenu; keep the native color input accessible beneath the wheel. A successful Edit Details save refreshes the project title and sidebar colors immediately. The project editor's preset, None and Custom choices use circular swatches with the same outer-ring/check selection cue as Gallery Filters, while keeping the project colour radio group single-select and preserving the accessible custom hue-wheel input. Saved project-color markers transition only their background and border over `--motion-fast` with `--ease-standard` after a color change; never animate marker size or layout. Keep the project-color stylesheet blocking on first paint so stored colors appear immediately, and set the marker transition duration to `0ms` under `prefers-reduced-motion`.

Project images use the same saved Roomy, Balanced, and Compact density choices. Users can drag from anywhere on a card; show only one nearest, equidistant left/right insertion target. Do not add a drag handle or move-up/move-down buttons. Suggestions use existing project categories and provide a clear Add action. Removing a project or project image affects project links only. Empty active collections link back to the library; archived empty collections explain the restore requirement; hidden-library empty states and populated-collection notes link directly to Settings. Keep project image removal and suggestion actions at least 44px on touch surfaces.

### Image inspector

The inspector is a viewport-bounded viewing surface with a theme-aware preview stage (cool neutral in light appearance and near-black graphite in dark appearance), a theme-aware fixed compact header and information/action rail, and an independently scrollable file-information rail on wide screens. When opened from a gallery card, wait for the preview image to decode and morph that same thumbnail into the inspector preview with one 360ms native shared-element View Transition. Exclude the document-wide root cross-fade so only the named image and viewer chrome animate. Keep the dialog at its final geometry; dim and blur the gallery beneath it with the same 2px backdrop treatment as the Create Project dialog, fading that backdrop in once over 140ms. Reveal the header, details rail, zoom and navigation controls together with a 160ms opacity-only reveal after a 60ms lead-in. On close and browser Back, fade the chrome out over 100ms, reverse the image to the same card, and fade the native backdrop out once while the dialog completes its top-layer exit. On browsers without discrete overlay-transition support, keep the native immediate-dismiss fallback rather than introducing a JavaScript close delay. Keep the image stage, floating navigation/zoom controls, dialog chrome, metadata, category badge, and project actions in the selected theme using semantic surface, text, border, and accent tokens. The image preview receives the available height and remains visually dominant; metadata and project actions stay grouped in the rail. On narrow screens, use a full-height stacked layout with reachable preview controls and an independently scrollable details area. Keep file type, resolution, size, and modification date in a two-column facts grid; let source-folder and relative-path rows span the full width. Use 12px metadata labels and 13px values. On coarse-pointer devices, the close, navigation, Add, and open-original controls provide 44px minimum hit areas. It shows category, filename, type, resolution, size, filesystem modification date, source folder, and relative path. Keep one shared project picker in the browser top layer, anchored to the active Add button in either a gallery card or the inspector; it must extend beyond card/inspector overflow and flip to remain in the viewport. A gallery-card Add click must not open the inspector. When the inspector's native modal dialog is open, place the same shared popover inside that dialog subtree so the browser does not make it inert; restore it to its shared page-level home when closed or when invoked from a gallery card. Use the shared picker border token rather than the strong divider token. Successful membership changes are reflected by the action icon and accessible label, while errors remain visible. Use the same saved project color for its dot and name as in the sidebar; generate those colors through the shared project-colors stylesheet rather than inline styles. Keep a compact horizontal zoom toolbar anchored to the lower-right corner of the preview, away from the image center: zoom in/out form one group, a divider separates Fit and the zoom percentage. Use restrained 32px desktop controls with consistent 16px icons and comfortable 44px touch targets. Navigation arrows are compact circular controls; the close control aligns with the same icon scale. Hover, pressed, disabled, and focus states use the shared neutral tokens and short transitions, with reduced motion respected. Preserve zoom, Fit, scroll-to-zoom, panning while zoomed, previous/next navigation by pointer and Left/Right arrow keys, open-original, add/create-project actions, and gallery scroll restoration.


If a thumbnail request fails after the inspector is shown, replace only the preview image with the existing accessible Preview unavailable state. Keep file information and the open-original action available, and leave zoom controls disabled.

### Settings

Use one focused Settings content column with separate Libraries and Backup & Restore sections. Keep the folder manager as the Libraries surface and explain that paths must resolve inside the mounted `/library` directory. Provide manual path entry, edit, hide/show and remove controls; there is no host folder picker or server restart control. Retain the read-only reassurance, recovery guidance for unavailable mounts, validation beside the affected field, and the shared confirmation dialog for destructive actions. Keep folder controls at least 44px high on touch surfaces.

#### Backup & Restore

Keep this as one focused, single-column operational surface—not a dashboard grid of equal cards or decorative metrics. Separate Automatic backups, Recent recovery points, Upload and Restore guidance with clear headings and whitespace. Keep Libraries independent so a maintenance-service outage cannot block folder settings. The schedule is explicitly opt-in; keep interval, timezone, scope, last successful run and next due visible together. Retention is a separate advanced disclosure with a read-only impact preview and a clear explanation of protected recovery points. Render recovery points as compact rows with scope, local creation time, size and three independent text-led states: Integrity, Source provenance and Restore test. Use **Database only** and **Folio recovery set**, never **Full backup**. Identify original image files as host/operator-owned and outside the Folio bundle. Use the native file picker as the primary upload affordance and allow drag-and-drop as a secondary convenience; after validation, label the package **Staged — not restored**. Use the shared confirmation dialog for destructive restore/delete actions and the shared notification centre for durable job updates. Numeric progress is allowed only with measured totals; otherwise show the current phase without a percentage. Since the app is offline while app/worker writers are stopped for replacement, explain the interruption and reload the durable final job state after restart rather than implying continuous in-browser progress. Use inline errors, visible focus, reduced-motion behavior, theme-aware semantic labels and 44px coarse-pointer targets. Never reveal host paths, credentials or encryption identities. An unsigned import must read **Source not authenticated** even if its component checksums pass. The live Restore action remains unavailable until the no-Docker-socket restore-orchestration gate is accepted and verified.

### Notifications

Use one notification system for scan progress, scan results, folder changes, project actions, and other user-facing status messages. Separate toast cards appear below the header with a countdown bar; successful toasts expire after about 5.5 seconds, warnings and errors after about 9 seconds. Expired cards stay in history until dismissed or cleared. Running processes remain visible with a spinner and elapsed time. Folder scans show an indeterminate bar while discovering files, then a measured processed/total bar for the current folder. Keep progress labels accessible, update the existing notification entry, and respect reduced-motion preferences. Distinct events may stack; repeated updates for one process reuse its notification entry. On touch surfaces, increase dismiss and Clear all controls to 44px and reserve the larger close-control column so messages remain readable. When Clear all is activated from the keyboard, move focus to the empty-history message rather than leaving it on the disabled button. Do not show a second notification block inside page content. Keep form-submission errors beside the affected form and blocking confirmations in a dialog.

## Components and icon rules

- Use the shadcn-style button variants: default, destructive, outline, secondary, ghost, and link. React Button variants and size options map to CSS classes in the shared Folio control layer; do not duplicate the visual skin with Tailwind utility classes. Standard action controls use a 36px height and 8px radius. Compact 32px/24px variants are reserved for segmented or icon controls; the global search and top-bar icon actions remain 44px, touch-specific targets remain 44px, and desktop inspector zoom controls remain compact.
- React and server-rendered inputs share the same token vocabulary for border, placeholder, disabled, and focus states. Standard text inputs are 36px tall; the global search is a deliberate 44px exception.
- Badges and filter chips stay concise and use the neutral accent-wash surface.
- On touch surfaces, shared dialog action and close controls use 44px hit areas. Project color choices stay comfortably tappable, with a larger custom hue-wheel control and no change to saved color values.
- Gallery and project cards keep the image as the focus; captions remain compact and readable.
- Use locally hosted Material Symbols for navigation, status, actions, projects, categories, and file types. Use CSS gradients for the multicolor custom project hue wheel. Mark decorative icons as hidden from assistive technology.

### Component API and runtime mapping

The visual values in this file and application CSS remain Folio's sole design-token authority. Shared component semantics, supported variants, renderer mappings and native-control exceptions are specified in the [Folio component-system contract](docs/development/component-system-contract.md). Use that contract alongside this design system when adapting shared controls; never create a second palette or move product behavior into visual components.

## Motion and accessibility

Preserve visible focus, accessible names for icon-only controls, keyboard access, responsive layouts, theme persistence, source-folder operations, notification history, and inspector scroll restoration. Keep card elevation restrained and semantic; apply the approved two-layer shadow roles only where real elevation is needed. Preserve image zoom and the inspector transition. Project pin changes use a FLIP-style layout transition after the server-confirmed swap; never change server ordering optimistically. Use native browser title hints for concise secondary descriptions; do not intercept title attributes or render a custom tooltip overlay. Accessible names remain authoritative. The Sort By listbox supports Arrow Up/Down, Home/End, Enter/Space, Escape and type-to-select, with the active choice exposed through `aria-activedescendant` and the current choice through `aria-selected`. Respect reduced-motion preferences and use direct state changes when motion is reduced. Use real buttons for actions and links for navigation. Give menus a stable anchor and viewport-aware flip behavior.

### Thumbnail reveal and elevation

Use a restrained, Magic UI Blur Fade-inspired reveal for gallery thumbnails only. The server marks each thumbnail pending and a small same-origin classic bootstrap, loaded before the gallery stylesheet, opts the page into the hidden/reveal state only when IntersectionObserver is supported and reduced motion is not requested. The image remains hidden from its first possible paint until it is decoded and approaches the viewport, then reveals once with opacity 0→1, approximately 4px blur→0, and approximately 6px vertical offset→0 over about 320ms. This reuses the existing `<img>` and `currentSrc`; `decode()` must not cause a second image request. Stagger in visual row order from left to right with a short, bounded delay; do not use an unbounded global index delay. Reveal each stable image identity once. Existing images must not replay after filter, sort, density, resize, inspector close, or unrelated HTMX updates; newly inserted gallery batches may reveal independently. No-JavaScript, reduced-motion, failed-bootstrap and unsupported-observer paths keep thumbnails visible.

Preserve no-JavaScript and observer-failure visibility, native lazy loading, priority for the first visible image, reserved image dimensions, thumbnail caching, and masonry geometry. Use one shared IntersectionObserver, decode before reveal, and resolve decode/observer failures to a visible image or the existing accessible fallback. Do not animate full-resolution inspector imagery, controls, text, or icons. Under `prefers-reduced-motion`, remove blur, movement, and stagger; show the decoded image immediately or use a brief opacity cue. Keep expensive blur work near the viewport and avoid blanket `will-change`.

Elevation is semantic and sparse. Resting gallery cards remain flat/quiet with their subtle border. For genuinely raised cards and floating surfaces, use two soft neutral layers: a tight contact shadow plus a broader ambient shadow. Shared theme-aware roles are `card-raised`, `floating-surface`, and `dialog`; use the directional `drawer` role for the mobile sidebar and `preview-image` for transparent image content. Keep ordinary buttons and flat content surfaces mostly shadow-free. Focus rings, selection halos, and drag/drop indicators are functional state cues, not elevation, and retain their dedicated treatments. Do not replace every shadow indiscriminately. In dark mode, rely primarily on tonal surface differences and subtle borders, avoiding heavy black shadows and coloured glow. Keep a consistent light direction and validate actual appearance in both themes.

## Implementation rules

- Keep all authored interface styling in CSS files. Do not add HTML `style` attributes, React `style` props, or JavaScript writes through `element.style` or `style.setProperty()`. Express UI state with classes or data attributes and style it in CSS.
- Send every notification, status toast, and activity message through the shared notification system. If an event does not fit its current types or behavior, extend that system first instead of adding a second toast or banner pattern.
- Keep form validation adjacent to the relevant field when it needs correction there; use the shared notification system for activity/status feedback and the shared dialog for blocking confirmation.
- Preserve the existing Node.js routes, template variables, and HTMX contracts unless a requested feature requires a change.
- Update `PRODUCT.md`, this file, `AGENTS.md`, the linked design briefs, and the README when product behavior, shared interface rules, or setup steps change.
