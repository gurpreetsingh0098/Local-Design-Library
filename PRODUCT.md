# Product

<!-- impeccable:product-schema 1 -->

## Platform

Local-first web application with an optional shared-hosting deployment. The server runs on Node.js 24.15+, Express, Nunjucks, HTMX, and MariaDB/MySQL. A small React and shadcn-style component layer is built with Vite and Tailwind CSS. An optional Windows-only .NET 10 tray companion manages the local app during the temporary PC-hosted phase.

## Users

The primary user is one person using a Windows PC to browse and organize design references stored in local image folders. Hosted use is supported when the owner provides a private server-side image root and database.

## Product purpose

Local Design Library helps its owner find, inspect, and collect useful design image references. The main workflow is to search or browse, inspect an image without losing gallery position, and add useful references to a project.

## Brand and positioning

The product is **Local Design Library**. **Folio** is the visual brand used by its logo and mark. The library reads configured image folders in place; it does not manage or alter original files. `D:\D Drive` is the default local source, not a required path for other installations or hosted deployments.

## Core capabilities

### Browse the library

- Show images in a responsive masonry gallery, with global search, category filters, category pages, active-filter controls, and sorting by name, modification time, or file size.
- Search categories from the sidebar filter above the category list. Project navigation remains a separate, collapsible sidebar section.
- Offer Roomy, Balanced, and Compact gallery density controls. Save the choice in this browser and use it in both the library and project galleries.
- Keep the sidebar collapsible, with navigation icons available when its labels are collapsed. Support light and dark themes with a single-icon pill toggle.
- Show useful recovery states for empty libraries, hidden folders, scanning, and unreadable folders or images.

### Inspect an image

- Open image details in an inspector while preserving the gallery's scroll position and navigation history.
- Show a large preview, file type and size, source and relative folder paths, zoom controls, Fit, and panning while zoomed. Edit one image's rating, colour label, and tags directly in the inspector.
- Let the user open the original file in a new tab. The original is still served from its source folder and remains unchanged.
- Add the image to an existing project or create a project and add it in the same workflow.

### Favorites

- Save or remove an image with a heart control on its gallery card or in the image inspector. Favorites are a quick personal shortlist and do not require creating or maintaining a project.
- Browse Favorites from the sidebar. Removing an image updates the Favorites view immediately; the catalog retains the flag separately from the read-only image file.
- Use the Favorites-only rule in Smart Collections to combine favorites with other search, folder, project, tag, rating, colour, and file metadata rules.

### Collect images in projects

- Create projects and edit their names, descriptions, and colors. Projects can be pinned, archived, restored, or removed through the custom confirmation dialog.
- Add images from the inspector, project suggestions, and the project action flows. Suggestions use image categories already present in the project.
- Reorder images in a project by dragging a card; the drop indicator marks one left-or-right insertion point. Removing a project or an image removes project links only and never changes source files.
- Show project names and their selected colors in the sidebar and project heading. Offer no color, preset swatches, and a custom hue-wheel swatch. A successful color save from Edit Details updates both locations immediately.
- Keep the project collection count and density control in the project header area. The collection remains manually ordered, so it does not expose the library's file-sorting selector.
- Provide project creation from the sidebar and from the image inspector. Show each project in the sidebar with its pin state, icon, and More options actions.

### Smart Collections

- Save named, automatically updating views using filename or relative-path search, category, file format, connected folder, project membership, minimum and maximum pixel dimensions, modification age, and minimum and maximum file size.
- Combine selected rules with AND logic and choose a saved result order. Matching images are evaluated from the current indexed catalog, so new scans can add or remove results without maintaining a manual image list.
- Edit or delete a saved collection without changing source images, folders, projects, or project membership.

### Image review metadata and batch actions

- Assign each image a 0–5 star rating, one of seven colour labels (including no label), a favorite state, and multiple reusable tags.
- Select one or more images in the library or a Smart Collection and apply rating, colour-label, and tag-add/tag-remove changes in one batch.
- Display ratings, colour labels, and tags on gallery cards and in the image inspector, where each image's review metadata can also be edited directly. Use tags, minimum rating, and colour label as additional Smart Collection rules.
- Store all review metadata in the MariaDB catalog, separately from indexed file metadata. Scanning and reviewing never writes to original image files.

### Compare images

- Select two to four gallery images and open a side-by-side comparison without leaving the current view.
- Fit generated previews into matching frames and compare resolution, format, file size, ratings, colour labels, Favorites state, tags, and relative folder paths.
- Open any original image separately when full-resolution inspection is needed. Comparison uses read-only previews and never changes source files.

### Settings and notifications

- Provide a dedicated Settings section with Libraries and Server options in a side navigation column and their controls in the content column.
- Let the owner browse for a folder on Windows or enter a path, edit folder paths, hide or show folders, and remove folder entries. Folder changes update the index but never modify folder contents.
- Show server mode and port. Local restart is available when launched through `Start.bat`; hosted apps are restarted through their hosting control panel.
- Route status messages, toasts, and activity updates through the shared header notification system. Separate toast cards appear below the header, show age and a countdown, and remain in notification history after the toast expires. Running work stays visible with a spinner and elapsed time. Scan progress updates into its completion or warning result.

## Operating modes and data

- On Windows, `Start.bat` prepares the UI, starts MariaDB when needed, launches the Node.js app, and opens it on loopback. The app also exposes a supervised restart under Settings when started this way.
- For Hostinger shared hosting, use Node.js and MariaDB with a private server-side image root. The host's scheduled Node.js job runs `scripts/index-batch.js` in bounded batches because shared hosting does not keep a long-running index worker alive.
- The MariaDB catalog stores image paths and metadata. SQLite support is limited to the one-way legacy catalog importer, which does not modify the SQLite source.
- Thumbnails are cached under the private app data directory. Hosted source files and app data must remain outside public web folders.

### Local Windows tray companion

- Offer an optional Folio Manager executable for Windows that runs in the notification area, starts with the signed-in user, and can start, stop, restart, open, and update the local website.
- The tray manager controls the existing Node.js app through `Start.bat`; MariaDB remains available when the website process is stopped.
- Its GitHub update action pulls `origin/main` only from a clean local `main` checkout, validates the app with the existing check/build command, and restores the previous commit if the new version cannot be validated.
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