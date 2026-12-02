# Product

<!-- impeccable:product-schema 1 -->

## Platform

Local-first web application with a Docker Compose deployment for Windows and Linux, plus an optional shared-hosting deployment. The server is authored in TypeScript and runs directly on Node.js 24.15+ using native type stripping, with Express, Nunjucks, HTMX, and MariaDB/MySQL. The React/shadcn-style component layer is authored in TypeScript and built with Vite and Tailwind CSS. An optional native Win32 C++ Windows tray companion manages the local app during the temporary PC-hosted phase.

## Users

The primary user is one person using a Windows PC to browse and organize design references stored in local image folders. Hosted use is supported when the owner provides a private server-side image root and database.

## Product purpose

Local Design Library helps its owner find, inspect, and collect useful design image references. The main workflow is to search or browse, inspect an image without losing gallery position, and add useful references to a project.

## Brand and positioning

The product is **Local Design Library**. **Folio** is the visual brand used by its logo and mark. The library reads configured image folders in place; it does not manage or alter original files. `D:\D Drive` is the default local source, not a required path for other installations or hosted deployments.

## Core capabilities

### Browse the library

- Show images in a responsive masonry gallery, with global search, category filters, structured filters for orientation, aspect ratio, dimensions, file type, format, file size, modified date, source folder, and palette-based colour matching. Colour filters accept up to five custom HEX colours, Any/All matching, and a similarity tolerance. Keep active-filter controls and sorting by name, modification time, or file size.
- Present orientation, colour, file type/format, dimensions, file size/date, and source-folder groups in one Filters panel with a persistent footer. Reset clears filter groups but retains the active search, category, and sort; Apply submits the complete filter selection.
- Combine values within a filter group using OR unless an explicit All mode is selected for colours; in All mode, every requested colour must be represented in the image palette. Combine separate filter groups using AND. Applying any quick or More filters panel preserves all other active groups; changing a group replaces only that group's selection. Keep applied filters in the current gallery view and carry them through in-page category navigation, search, sorting, pagination, and inspector previous/next navigation. Never save filter settings in browser storage or expose them in the address bar; a full page reload starts with filters cleared. Colour similarity uses Euclidean OKLab distance scaled by 100; increasing the tolerance admits more neighbouring shades.
- Search categories from the sidebar filter above the category list. Project navigation remains a separate, collapsible sidebar section.
- Offer Roomy, Balanced, and Compact gallery density controls. Save the choice in this browser, read it before the first layout is painted, and use it consistently in both the library and project galleries.
- Keep the Folio brand at the top of the sidebar, above navigation. Align its brand row with the top bar (70px desktop, 64px mobile) and constrain the full wordmark to 54px / 48px so it sits within that header height. Show the theme-aware wordmark when expanded and the compact symbol when the desktop sidebar is collapsed. The sidebar follows the active theme: mineral with dark text in light appearance, graphite with light text in dark appearance. Keep a fixed, left-aligned desktop icon rail: labels and secondary copy hide when collapsed, but navigation icons retain their position, size, and row inset. Collapsed category, project, and archived controls share a 40px square footprint with 10px rounded corners and the same icon inset; hide the archived chevron in this state. Keep navigation rows at 40px and the Projects heading at 28px in both expanded and collapsed states. The scrollbar stays 3px wide at rest and expands to 6px with a visible thumb on hover or keyboard focus. The mobile drawer always shows the full wordmark, labels, and controls. When open, it makes the workspace inert; Escape and the backdrop close it and restore focus to its trigger. The menu button exposes the controlled sidebar and expanded state to assistive technology. Keep the search, grayscale, theme, and notification controls in one labelled utility group. Header icon controls use one 44px square shape with 10px corners, and global search is capped at 520px on desktop. `/`, `Ctrl+K`, and `Cmd+K` focus global search only when the event is not repeated, composing, modified with Alt, or aimed at an editable control. Let the sidebar navigation and main image/content area scroll independently on desktop. Support light and dark themes with a single-icon toggle.
- Keep the More filters disclosure collapsed by default, including when filters are active; open it automatically only when validation errors need attention.
- Show useful recovery states for empty libraries, hidden folders, scanning, and unreadable folders or images.
- Offer a page-wide grayscale preview toggle, with its selected state remembered in this browser, plus a temporary quick preview while the user holds G. Keep grayscale independent of the light/dark theme.

### Inspect an image

- Open image details in an inspector while preserving the gallery's scroll position and navigation history.
- Show a large preview, file type, resolution, size, filesystem modification date, source and relative folder paths, and a compact zoom toolbar with zoom in/out and Fit. On desktop, keep the inspector header fixed, the preview viewport stationary, and the file-information rail independently scrollable; preserve the stacked mobile layout and panning while zoomed. Use the Left and Right arrow keys to move to the previous or next image when those results are available. Keep the dialog, metadata rail, category badge, project actions, preview stage, and floating viewing controls in the selected light or dark theme. Use a quiet mineral preview stage in light appearance and a graphite stage in dark appearance.
- Let the user open the original file in a new tab. The original is still served from its source folder and remains unchanged.
- Add the image to an existing project or create a project and add it in the same workflow.

- If a thumbnail fails after the inspector opens, show an inline unavailable message while keeping file information and the original-file action available; disable zoom for that preview.

### Collect images in projects

- Create projects and edit their names, descriptions, and colors. Projects can be pinned, archived, restored, or removed through the custom confirmation dialog.
- Add images from the inspector, project suggestions, and the project action flows. The inspector's project picker uses the same saved project colors as the sidebar and keeps its search and Create action visible while project results scroll. Successful add/remove actions are reflected by the membership icon and accessible action label; inline messages are reserved for errors. Suggestions use image categories already present in the project.
- Reorder images in a project by dragging a card; the drop indicator marks one left-or-right insertion point. Removing a project or an image removes project links only and never changes source files.
- Give empty project collections actionable recovery: active projects link to the library, archived projects explain that they must be restored before adding images, and hidden-library states link directly to Settings.
- Show project names and their selected colors in the sidebar and project heading. Offer no color, preset swatches, and a custom hue-wheel swatch. A successful color save from Edit Details updates both locations immediately.
- Keep the project collection count and density control in the project header area. The collection remains manually ordered, so it does not expose the library's file-sorting selector.
- Provide project creation from the sidebar and from the image inspector. Show each project in the sidebar with its pin state, icon, and More options actions. When the project editor opens from an action popover, closing it returns focus to the outer visible invoker. Sidebar pin, color, archive, restore, and remove actions return keyboard focus to their refreshed control or the nearest remaining project row; an empty list falls back to Create project.

### Settings and notifications

- Provide a dedicated Settings section with Libraries and Server options in a side navigation column and their controls in the content column. On narrow screens, use a compact two-destination switcher and keep folder/server actions comfortably reachable on touch devices.
- Let the owner browse for a folder on Windows or enter a path, edit folder paths, hide or show folders, and remove folder entries. Unavailable folders explain that their path can be corrected and saved in place. Add-folder and Save-path validation errors stay beside the affected field and preserve the submitted path; successful changes remain in the shared notification history. Folder changes update the index but never modify folder contents.
- Show server mode and port. Local restart is available when launched through `Start.bat`; hosted apps are restarted through their hosting control panel.
- Route status messages, toasts, and activity updates through the shared header notification system. Separate toast cards appear below the header, show age and a countdown, and remain in notification history after the toast expires. Running work stays visible with a spinner and elapsed time. Visible-folder scans show an indeterminate progress bar during discovery, then a measured processed/total bar for the current folder. Scan progress updates into its completion or warning result. On touch surfaces, notification dismiss and Clear all actions use 44px hit areas. When Clear all is activated from the keyboard, move focus to the empty-history message rather than leaving it on the disabled button.

## Operating modes and data

- Docker Compose runs the Node.js application and MariaDB in separate containers. It publishes the app on host loopback by default, mounts configured image roots read-only, and stores the catalog and thumbnail cache in persistent named volumes. The database is not published to the host.
- On Windows, `Start.bat` prepares the UI, starts MariaDB when needed, launches the Node.js app, and opens it on loopback. The app also exposes a supervised restart under Settings when started this way.
- For Hostinger shared hosting, use Node.js and MariaDB with a private server-side image root. The host's scheduled Node.js job runs `scripts/index-batch.ts` in bounded batches because shared hosting does not keep a long-running index worker alive.
- The MariaDB catalog stores image paths and metadata. SQLite support is limited to the one-way legacy catalog importer, which does not modify the SQLite source.
- Thumbnails are cached under the private app data directory. Hosted source files and app data must remain outside public web folders.

### Local Windows tray companion

- Offer an optional native Folio Manager executable for Windows that runs in the notification area and can start, stop, restart, open, update, view logs, and back up the local app.
- Support two selectable runtime modes: the existing Windows Start.bat launcher and Docker Compose. In Docker mode, report the app container health, start/restart or stop only the app service, retrieve app/database logs, and run the existing maintenance-profile database backup.
- Docker-mode stop, restart, backup, and exit must preserve the MariaDB service and both named volumes. Never issue docker compose down -v from the tray manager.
- The GitHub update action pulls origin/main only from a clean local main checkout. Windows mode uses the existing npm validation; Docker mode rebuilds the app image and waits for the app health check. If validation or startup fails, restore the previous commit and runtime.
- The tray manager is temporary local-operation tooling. It does not replace the Node.js server, alter the image library, or change the planned shared-hosting deployment.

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