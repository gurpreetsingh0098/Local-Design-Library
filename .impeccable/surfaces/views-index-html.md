---
version: 1
slug: "views-index-html"
primary_target: "views/index.html"
related_targets: ["static/css/app.css","static/js/app.js","views/gallery.html","views/gallery_items.html","views/projects.html","views/project-actions-menu.html","views/source-manager.html","views/settings.html","views/inspector.html","ui/src"]
---

# Local Design Library gallery and workspace

Scope and mode: The main library, categories, project workspace, image inspector, Settings, notification system, and sign-in. Operate mode.

Audience and task: One person on a Windows PC browses read-only design images, finds useful references, inspects them without losing their place, and collects selected images into projects. Hosted Node.js use is supported with a private image root.

Content and constraints: Preserve the existing Node.js, Express, Nunjucks, HTMX, MariaDB routes and template data. Keep the image library read-only. Preserve search, category filters, sort, saved density, theme, Projects, inspector history and scroll return, Libraries, Server, authentication, notifications, and responsive layouts. Never invent collection counts or capabilities.

Chosen direction and memorable moment: Folio Studio is the approved full visual replacement: warm mineral canvas, deep ink navigation, focused cobalt actions, precise system-first typography, quiet surface layers, and an image-first masonry workspace. Keep the existing Folio SVG logo and symbol and locally hosted Material Symbols. The memorable moment is opening a reference into an immersive viewing stage, collecting it into a project, and returning to the same gallery position.

Unresolved decisions: None for the current build.

## Direction contract

THESIS: Folio should feel like a well-designed reference studio: a quiet, tactile workspace with a confident visual identity, where images carry the personality and controls behave like precision instruments.

OWN-WORLD: Apply the Folio Studio semantic colour, typography, spacing, radius, elevation, focus, and motion tokens consistently across the sidebar, search, gallery, projects, settings, inspector, and dialogs. Keep the deep ink sidebar distinct from the warm mineral work surface; use cobalt for primary actions and selected states, not decoration. Use the local Folio SVG assets and Material Symbols consistently. Keep all authored styling in CSS; all notifications go through the shared notification system.

STORY: Search or choose a category, scan the masonry wall, inspect an image and return to the same place, then collect it in a project. The desktop inspector keeps its header fixed, fills the preview to the available height, and scrolls the file-information rail independently. Its project picker opens below Add beyond the inspector border, flips horizontally only when needed, and uses the same saved project colors as the sidebar. Successful membership changes are shown by the updated icon and action label, while errors remain visible. Manage image folders and local server controls in Settings. The original image files stay untouched.

FIRST VIEWPORT: The sidebar starts with the Folio brand row above its collapsible Projects list, category search, categories, and library status/Settings area. Show the theme-aware full wordmark when expanded and the compact symbol when the desktop sidebar is collapsed. Its desktop collapsed mode keeps one fixed left-aligned icon rail: hide labels and secondary copy without centering, resizing, or moving icons. Keep category/project/archived navigation rows at 40px and the Projects heading at 28px in both desktop states. Apply the saved desktop collapsed state before interface stylesheets load; keep compact alignment rules desktop-only so the mobile drawer always shows the full wordmark, labels, and controls. The top bar starts with the menu toggle, then global search and utility actions; it does not contain the Folio logo. Align footer text to the same horizontal inset as navigation rows. Projects and Browse by category share one unboxed surface, separated by a subtle divider; the footer stacks library status above Settings behind a top divider. In expanded layouts, project header controls appear on hover or focus; touch layouts show them without hover. The sticky top bar holds global search, the appearance pill, and notification history. On desktop, the sidebar navigation and main content/gallery region scroll independently within the viewport. The mobile drawer opens from the topbar menu control, always retains the full Folio brand and labels, makes the main workspace inert and prevents background scrolling, and closes with Escape or the backdrop while returning focus to its trigger. The global search and the grayscale, theme, and notification actions form a single separated, labelled topbar utility system. The menu control reports its sidebar relationship and expanded state; search shortcuts ignore repeated/composing/Alt-modified events and editable controls. The main area places the collection title and right-aligned count above sorting and density controls, then a responsive masonry gallery.

PROJECTS: Show projects in the sidebar's unboxed Projects section, with add, collapse, pin, color, archive, edit, and remove actions. Full project rows highlight on hover/focus and reveal pin and More options controls; keep them visible on touch and hidden in the collapsed desktop sidebar. Project detail keeps More options next to its title, uses the shared density control below the heading, and presents image cards with drag-anywhere left/right reordering plus category-based suggestions. Color submenu popovers stay attached to their trigger and adapt to viewport edges. Use the same circular hue-wheel swatch for Custom in Edit Details and Change color. Successful Edit Details saves update the project title and sidebar colors immediately.

NOTIFICATIONS: Separate top-right toasts show a countdown; the header bell opens the full history. Progress stays visible with a spinner and elapsed time. Visible-folder scans show an indeterminate bar while discovering files, then a measured processed/total bar for the current folder. Update the same notification entry through completion or failure; keep progress labels accessible and respect reduced motion. Do not add a separate notification surface.

FORM: User-approved Folio Studio replacement visual world: warm mineral canvas, deep ink navigation, cobalt action colour, precise system-first typography, restrained geometry, and an image-led workspace. The former shadcn/ui New York neutral look is an anti-reference; retain existing shadcn-style primitives only as implementation components, not as the product's visual identity. Build path: code-first; saved as the project default in `.impeccable/config.json`.

LOCAL COMPANION: The temporary Windows installation may use a Folio Manager system-tray executable. It starts the existing local Node.js app through `Start.bat`, shows a right-click menu for Open, Start, Stop, Restart, Update from GitHub, logs, and startup preferences. The tray companion does not host the site or change the web UI. Updates are restricted to a clean local `main` checkout and must be validated before the site restarts.

FINISH: Keep this brief, `PRODUCT.md`, `DESIGN.md`, and `README.md` synchronized with the shipped behavior and project rules.

GALLERY FILTERS: Keep one Filters trigger, Sort by, and Roomy/Balanced/Compact controls on a consistent 36px toolbar with warm surface tokens, aligned 16px icons, cobalt selected states, and reduced-motion behavior. The grouped panel contains Shape and dimensions, Colour, File type and format, File size and modified date, and Source folders, with visible dividers and native selected controls. It stays closed by default and opens only when validation errors need attention. Anchor it below the trigger on desktop; on mobile, use a full-height sheet with a backdrop and explicit close action. Keep a persistent footer with Reset (clear filter groups while retaining search, category and sort) and Apply filters. All groups submit through the same complete in-page filter state. Applying preserves active filters from other groups; changing a group replaces only that group's selection. Show removable active chips below the toolbar and one Clear all action. Keep values in the current view through category navigation, search, sorting, pagination, and inspector previous/next. Never persist filters in browser storage or include them in browser URLs; a full reload clears them. Values use OR within groups unless colour mode is All; groups combine with AND. Read saved density before stylesheets load and apply it to library and project galleries on first layout.

## Grayscale preview

Place a compact grayscale toggle in the sticky top bar beside the light/dark appearance control. The toggle persists its on/off preference in browser storage and exposes its state with `aria-pressed`. Holding **G** temporarily enables grayscale; releasing the key restores the persistent toggle state. Ignore the shortcut while the user is typing in editable controls or using a modified/repeated key event. Keep the feature independent of the colour theme and avoid additional dependencies.


## Inspector runtime preview failure

When an inspector thumbnail fails after the dialog is rendered, replace only the image with the existing accessible Preview unavailable state. Keep file information and original-file access available; disable zoom for the unavailable preview.

## Image inspector control refinement

Use a viewport-filling image inspection surface with a dark, low-distraction preview stage and a compact, independently scrollable information/action rail. The image remains the visual priority on desktop; on narrow screens the inspector becomes a full-height stacked view with reachable preview controls and a separately scrollable detail area. Preserve the project actions, navigation, zoom, Fit, and panning behavior. Refine the zoom controls into a compact horizontal toolbar anchored at the bottom-right corner of the preview, keeping the center of the image unobstructed. Keep zoom in/out together, separate Fit and the zoom percentage with a vertical divider, use smaller balanced icons and consistent hover/pressed/focus/disabled states, and keep touch targets at least 44px. Use compact circular previous/next controls and a close button aligned to the same icon scale. Respect reduced-motion preferences. Include the indexed filesystem modification date in File information, formatted in the browser's local timezone.
