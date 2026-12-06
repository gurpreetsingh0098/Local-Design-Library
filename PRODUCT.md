## Operating modes and data

- Run Folio through Docker Compose only. The app, MariaDB, background indexing worker and maintenance tools are Linux containers; Windows users run them through Docker Desktop with Linux containers.
- Mount the source image directory into the app and worker at `/library` as read-only. Persist the MariaDB catalog and generated thumbnail/app data in Docker named volumes.
- Keep database backups, environment secrets and original source folders as separate recovery assets. The backup/restore workflow requires both writer services (`app` and `worker`) to remain stopped for the complete restore.
- Keep the Windows catalog exporter, SQLite importer and source-path remapper as temporary one-time migration utilities. They do not start or deploy the application and must remain until the real user catalog is restored, mapped under `/library`, and compared with its original state.
- WebP previews and derived palette metadata are regenerable. Original image files and the pre-migration catalog remain untouched until the user verifies the Docker catalog.

# Product

<!-- impeccable:product-schema 1 -->

## Platform

Docker Compose is the only supported application runtime and deployment path. Docker Engine on Linux and Docker Desktop with Linux containers on Windows are supported hosts; Windows is not an application runtime. The containerized server is authored in TypeScript and uses Express, Nunjucks, HTMX and MariaDB/MySQL. A dedicated Compose worker runs indexing and visual palette analysis. The React/shadcn-style interface is authored in TypeScript and built with Vite and Tailwind CSS.

## Users

The primary user is one person using Folio through Docker Desktop on Windows or Docker Engine on Linux to browse and organize design references mounted read-only into the app container.

## Product purpose

Local Design Library helps its owner find, inspect, and collect useful design image references. The main workflow is to search or browse, inspect an image without losing gallery position, and add useful references to a project.

## Brand and positioning

The product is **Local Design Library**. **Folio** is the visual brand used by its logo and mark. The library reads configured image folders in place; it does not manage or alter original files. Existing Windows paths are legacy migration inputs; runtime source paths must resolve inside the read-only `/library` mount.

## Core capabilities

### Browse the library

- Show images in a responsive masonry gallery, with global search, category filters, structured filters for orientation, aspect ratio, dimensions, file type, format, file size, modified date, source folder, and palette-based colour matching. Colour filters accept up to five custom HEX colours, Any/All matching, and a similarity tolerance. Keep active-filter controls and sorting by name, modification time, or file size. The Sort By pill displays the current value and opens a compact, keyboard-operable selection list.
- Present orientation, colour, file type/format, dimensions, file size/date, and source-folder groups in one Filters panel with a persistent footer. Keep the native disclosure and form semantics, but reveal the panel from the measured Filters-trigger contact point with the shared dropdown scale/fade; mobile keeps its full-height sheet and backdrop. Reset clears filter groups but retains the active search, category, and sort; Apply submits the complete filter selection.
- Combine values within a filter group using OR unless an explicit All mode is selected for colours; in All mode, every requested colour must be represented in the image palette. Combine separate filter groups using AND. Applying any quick or More filters panel preserves all other active groups; changing a group replaces only that group's selection. Keep applied filters in the current gallery view and carry them through in-page category navigation, search, sorting, pagination, and inspector previous/next navigation. Never save filter settings in browser storage or expose them in the address bar; a full page reload starts with filters cleared. Colour similarity uses Euclidean OKLab distance scaled by 100; increasing the tolerance admits more neighbouring shades.
- Search categories from the sidebar filter above the category list. Project navigation remains a separate, collapsible sidebar section with one continuous, unlabelled list: pinned projects first, followed by unpinned projects, with the pin icon communicating each project's state. Pinning appends the project to the end of the pinned items, and Archived stays in its separate disclosure. Do not add a Projects-header filter dropdown or Pinned/Unpinned section labels.
- Offer Roomy, Balanced, and Compact gallery density controls. Render them as a compact icon-led segmented pill using the former Masonry/Grid control's circular-button geometry; expose each density name through its accessible name and a concise native browser title hint. Move one shared selected-state bubble behind the active segment. Save the existing choice in this browser, read it before the first layout is painted, and use it consistently in both the library and project galleries.
- Keep one responsive masonry presentation for the library gallery, preserving natural image proportions and left-to-right reading order. Browse the library with numbered pagination (80 images per page); the selected page is bookmarkable in the `page` URL parameter, with Previous/Next links and a sliding active-page indicator. Preserve the selected page through refreshes and inspector navigation; changing search, category or filters starts again at page 1. Roomy, Balanced, and Compact are the only gallery layout choices: the saved density setting controls image size/columns and is applied before the first gallery paint in both the library and project galleries. Do not expose a separate Masonry/Grid switch.
- Show one bottom-left category pill on each gallery image preview; do not add filename or file-type captions as second visual labels. Keep filename/category in accessible image text. Show Add to project and Open original as separate quick actions. Add to project opens one lazy shared project picker anchored to that card's Add button without opening the image inspector; the card image itself remains the independent inspector trigger. The picker groups pinned projects before all other active projects and exposes the existing pin/unpin action without closing the picker. Membership and pinning remain separate actions and reuse their existing server routes. The picker uses the same order and saved project colors as the sidebar. The original-file action opens the existing read-only media route in a new tab. Keep actions visible on hover/focus and on touch devices.
- Keep the Folio brand at the top of the sidebar, above navigation. Align its brand row with the top bar (70px desktop, 64px mobile) and constrain the full wordmark to 54px / 48px so it sits within that header height. Show the theme-aware wordmark when expanded and the compact symbol when the desktop sidebar is collapsed. The sidebar follows the active theme: mineral with dark text in light appearance, graphite with light text in dark appearance. Keep the desktop collapse/expand control in the sidebar brand row; the top-bar menu trigger is reserved for opening the mobile drawer. Keep a fixed, left-aligned desktop icon rail: labels and secondary copy hide when collapsed, but navigation icons retain their position, size, and row inset. Collapsed category, project, and archived controls share a 40px square footprint with 10px rounded corners and the same icon inset; hide the archived chevron in this state. Keep navigation rows at 40px and the Projects heading at 28px in both expanded and collapsed states. The scrollbar stays 3px wide at rest and expands to 6px with a visible thumb on hover or keyboard focus. The mobile drawer always shows the full wordmark, labels, and controls. When open, it makes the workspace inert; Escape and the backdrop close it and restore focus to its trigger. The menu button exposes the controlled sidebar and expanded state to assistive technology. Keep the search, grayscale, theme, and notification controls in one labelled utility group. Icon-only top-bar controls use a consistent 44px circular shape. Gallery category, sort and density controls use compact desktop pills or segments; the Filters trigger is a soft neutral filled pill matching inactive category chips, 40px on fine-pointer desktop and at least 44px on coarse pointers. Coarse-pointer targets expand to at least 44px. The collapsed sidebar is 86px for fine pointers and 92px for coarse pointers so its 44px collapse control fits beside the compact Folio mark. Global search is capped at 520px on desktop. `/`, `Ctrl+K`, and `Cmd+K` focus global search only when the event is not repeated, composing, modified with Alt, or aimed at an editable control. Let the sidebar navigation and main image/content area scroll independently on desktop. Support light and dark themes with a single-icon toggle.
- Keep the More filters disclosure collapsed by default, including when filters are active; open it automatically only when validation errors need attention.
- Show useful recovery states for empty libraries, hidden folders, scanning, and unreadable folders or images.
- Offer a page-wide grayscale preview toggle, with its selected state remembered in this browser, plus a temporary quick preview while the user holds G. Keep grayscale independent of the light/dark theme.

### Inspect an image

- Open image details in an inspector while preserving the gallery's scroll position and navigation history.
- Show a large preview, file type, resolution, size, filesystem modification date, source and relative folder paths, and a compact zoom toolbar with zoom in/out and Fit. On desktop, keep the inspector header fixed, the preview viewport stationary, and the file-information rail independently scrollable; preserve the stacked mobile layout and panning while zoomed. Use the Left and Right arrow keys to move to the previous or next image when those results are available. Keep the dialog, metadata rail, category badge, project actions, preview stage, and floating viewing controls in the selected light or dark theme. Use a quiet mineral preview stage in light appearance and a graphite stage in dark appearance.
- Let the user open the original file in a new tab. The original is still served from its source folder and remains unchanged.
- Add the image to an existing project or create a project and add it in the same workflow. The gallery and inspector share one lazy project-membership picker and one add/remove behavior; while the inspector's modal dialog is open, the shared popover is placed inside that dialog so the controls remain interactive within the modal boundary.

- If a thumbnail fails after the inspector opens, show an inline unavailable message while keeping file information and the original-file action available; disable zoom for that preview.

### Collect images in projects

- Create projects and edit their names, descriptions, and colors. Projects can be pinned, archived, restored, or removed through the custom confirmation dialog.
- Add images from the inspector, project suggestions, and the project action flows. The inspector's project picker uses the same saved project colors as the sidebar and keeps its search and Create action visible while project results scroll. Successful add/remove actions are reflected by the membership icon and accessible action label; inline messages are reserved for errors. Suggestions use image categories already present in the project.
- Reorder images in a project by dragging a card; the drop indicator marks one left-or-right insertion point. Removing a project or an image removes project links only and never changes source files.
- Reuse the gallery's image-first card presentation for Project Collection and From your library suggestions, keeping natural image proportions, the category pill, and consistent overlay actions. Collection keeps its independent Remove action and drag/keyboard reorder behavior; suggestions keep their Add action and archived-project restriction.
- Give empty project collections actionable recovery: active projects link to the library, archived projects explain that they must be restored before adding images, and hidden-library states link directly to Settings.
- Show project names in neutral text in the sidebar and project heading, with a small circular marker carrying the saved project color. Offer no color, preset swatches, and a custom hue-wheel swatch. A successful color save from Edit Details updates both markers immediately. The inspector project picker continues to use the saved color for its label and swatch. Keep project-colour choices as native radio inputs; animate only the selection halo so the chosen hue remains fully visible.
- Keep the project collection count and density control in the project header area. The collection remains manually ordered, so it does not expose the library's file-sorting selector.
- Provide project creation from the sidebar and from the image inspector. Keep active projects in one continuous, unlabeled list, ordered with pinned projects first by the server; keep archived projects in their separate disclosure. Pinning or unpinning moves the affected row within that list with a short layout transition only after the server confirms the new order. The shared Add-to-project picker uses the same pinned-first order without section labels and lets the user pin/unpin projects in place. Show each project with its pin state, icon, and More options actions. The Projects More popover opens from the trigger's measured contact point and closes on a second trigger click or native light-dismiss. When the project editor opens from an action popover, closing it returns focus to the outer visible invoker. Sidebar pin, color, archive, restore, and remove actions return keyboard focus to their refreshed control or the nearest remaining project row; an empty list falls back to Create project.

### Settings and notifications

- Provide one focused Settings page containing Libraries only. Keep the image-folder manager in a single content column and preserve comfortable 44px touch targets.
- Let the owner enter a path inside the mounted `/library` directory, edit paths, hide or show folders, and remove folder entries. There is no host folder picker; the folder must be mounted into the container first. Unavailable folders explain that their path can be corrected and saved in place. Add-folder and Save-path validation errors stay beside the affected field and preserve the submitted path. Folder changes update the index but never modify folder contents.
- Do not expose host process controls or server restart actions in Settings. Docker Compose owns application lifecycle.
- Route status messages, toasts, and activity updates through the shared header notification system. Separate toast cards appear below the header, show age and a countdown, and remain in notification history after the toast expires. Running work stays visible with a spinner and elapsed time. Visible-folder scans show an indeterminate progress bar during discovery, then a measured processed/total bar for the current folder. Scan progress updates into its completion or warning result. On touch surfaces, notification dismiss and Clear all actions use 44px hit areas. When Clear all is activated from the keyboard, move focus to the empty-history message rather than leaving it on the disabled button.

## Interaction details

- Use one shared, viewport-aware tooltip for concise action descriptions. It appears on pointer hover or keyboard focus, remains reachable while the pointer moves onto it, dismisses on Escape or when the interaction ends, and falls back to the browser's native title tooltip where anchored popovers are unavailable. Avoid duplicate descriptions for icon buttons whose accessible names already say the same thing.
- Keep Sort By as a compact pill showing the selected value. Its listbox supports arrow keys, Home/End, Enter/Space, Escape and type-to-select while retaining a form value so the existing GET/HTMX sorting route and filter context continue to work. Dropdown-style popovers measure the trigger-to-panel contact point after native anchor positioning, including flipped placements, and scale from that exact origin; closing reverses the motion. Reduced motion keeps a short opacity fade and removes scale.

## Product constraints

- Treat every configured image folder as read-only. Never move, rename, delete, or write to original image files.
- Do not add Rust, Cargo, or a Python runtime fallback. The website server is Node.js.
- Keep all authored interface styling in CSS files. Do not use HTML `style` attributes, React `style` props, or JavaScript writes through `element.style` or `style.setProperty()`.
- Send new notification, alert, or toast messages through the shared notification system. If the existing system lacks a needed notification type, extend it before adding another notification surface. Keep form-submission errors beside the affected form and blocking confirmation in a dialog; use the shared notification system for activity and status feedback.
- Preserve the existing routes, template data contracts, and HTMX behavior unless a requested change needs a contract update.
- Keep this file, `DESIGN.md`, `AGENTS.md`, and the linked design briefs current when product behavior or shared interface rules change. `README.md` is the setup and deployment guide.

## Evidence and principles

The initial local source is `D:\D Drive`; other paths are user-configured and can change. Do not invent image counts, metadata, team workflows, or performance claims.

- Keep original image files in place and read-only.
- Make visual scanning the main way to find references.
- Keep search, category navigation, projects, and image details easy to reach.
- Preserve the reader's position while they inspect an image.
