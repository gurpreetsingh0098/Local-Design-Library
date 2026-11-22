---
name: Local Design Library
description: A focused local image workspace using shadcn/ui's neutral visual language.
colors:
  canvas: "#ffffff"
  surface: "#ffffff"
  surface-raised: "#ffffff"
  sidebar: "#fafafa"
  ink: "#09090b"
  ink-soft: "#27272a"
  muted: "#71717a"
  line: "#e4e4e7"
  line-strong: "#d4d4d8"
  accent: "#18181b"
  accent-ink: "#fafafa"
  accent-wash: "#f4f4f5"
  accent-strong: "#27272a"
  sidebar-ink: "#18181b"
  sidebar-muted: "#71717a"
  success: "#15803d"
  warning: "#dc2626"
  focus: "#52525b"
  overlay: "rgb(0 0 0 / 56%)"
  preview: "#f4f4f5"
  dark-canvas: "#09090b"
  dark-surface-raised: "#18181b"
  dark-ink: "#fafafa"
  dark-muted: "#a1a1aa"
  dark-line: "#27272a"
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
  control: "6px"
  surface: "12px"
  dialog: "12px"
spacing:
  compact: "8px"
  base: "16px"
  generous: "24px"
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
    rounded: "8px"
    height: "44px"
    padding: "0 8px 0 14px"
  category-navigation:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.ink-soft}"
    rounded: "{rounded.control}"
    height: "41px"
  filter-chip:
    backgroundColor: "{colors.accent-wash}"
    textColor: "{colors.ink-soft}"
    rounded: "6px"
    height: "28px"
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

**Current design direction: shadcn/ui New York neutral.** This is the current baseline, following the user's later choice of default shadcn styling. Use white and zinc surfaces in light mode, near-black zinc surfaces in dark mode, system sans-serif typography, restrained radii, clear borders, and familiar button, input, badge, card, and dialog patterns. Do not restore the earlier plum/lilac editorial direction.

The product is **Local Design Library** and its visual brand is **Folio**. Use the supplied SVG wordmarks and symbol without a background. Switch to the dark wordmark in dark mode; use the symbol for the favicon and collapsed sidebar. Locally hosted Google Material Symbols are the icon set. Avoid missing icon fonts and external icon dependencies.

The app keeps its Node.js, Express, Nunjucks, HTMX, and MariaDB behavior. Its local React controls use the small existing shadcn-style Button and Input components, built through Vite and Tailwind. The image folders are read-only references.

## Colors and typography

Use the semantic CSS variables defined in the application stylesheets. Light mode uses white surfaces and zinc text; dark mode uses zinc 950/900 surfaces and zinc 50/200 text. Primary controls invert between themes. Destructive actions use red. Keep a clear keyboard focus outline.

Use the system UI sans-serif stack throughout. Body copy is 14px with a 1.55 line height. Small labels and metadata use 12px or larger. Headings use semibold weights and restrained negative tracking; do not reintroduce editorial serif typography.

## Layout and navigation

- The collapsible sidebar groups the category filter with category navigation and has separate Favorites, Projects, and Smart Collections entries. Favorites is a direct one-click shortlist, separate from manually curated Projects. Saved Smart Collections link to live rule-based views and include a create action. Projects and Browse by category use matching rectangular bordered sections in expanded and collapsed states. Keep icons visible when the sidebar is minimized. The library status and Settings entry share the lower sidebar area.
- The sticky top bar contains global search, the one-icon light/dark pill, and the notification bell. Toast cards appear at the upper right below the bar; the bell opens notification history.
- Use a consistent centered, adaptive page width across library, category, project, and settings views. Let the content fill the available width on smaller screens.
- Library and category headings place the image count at the right. The gallery toolbar below the heading holds library sorting and the saved density control. Keep the default gallery masonry layout comfortable and image-focused.
- Project detail headings place More options beside the project title. The project toolbar below the heading contains the shared density control; do not put density back in the image-section heading. Keep its image count right-aligned.
- Settings is a dedicated two-column section with Libraries and Server navigation at left and the selected settings controls at right. Switching sections updates the right column without a full page reload. Folder lists use compact rows; adding a folder opens a centered dialog with Browse and manual path entry.

## Key surfaces

### Image comparison dialog

Provide a focused comparison dialog for two to four selected images. Use matching, contain-fitted preview frames with each image's dimensions, format, size, and review metadata directly below. Keep each original-file action separate from the generated preview. On narrower screens, present the comparison cards as a horizontally scrollable, snap-aligned row rather than squeezing the images into unreadable columns. Closing the dialog returns to the same gallery selection and scroll position.



### Sidebar and category navigation

Use consistent font sizes, row heights, and icon sizes. Keep the category search directly above the categories list. Show project names with their chosen colors in the sidebar. The project list can be collapsed independently, and its add button opens the shared project form. In the expanded sidebar, reveal Projects header controls on hover or focus and keep them visible on touch devices. Project rows highlight across their full width; reveal pin and More options on hover or focus, with touch controls visible without hover. Keep project actions hidden in the collapsed desktop sidebar.

### Gallery and category views

The gallery defaults to a responsive masonry wall with concise image captions and category markers. Sort controls appear at the left of the gallery toolbar and density controls at the right. Active filters are removable chips. Gallery cards show review ratings, colour labels, and tag chips; selection controls enable batch metadata actions for the loaded gallery images. Keep selection controls reachable on touch screens and visibly focusable by keyboard. Category pages use the same page width, heading/count alignment, and density controls.

### Favorites

Show Favorites as a direct sidebar destination. Put a heart action on each gallery card and in the inspector, with a distinct active state and an accessible pressed label. Favorites is a catalog flag, not a project; removing a favorite updates the Favorites view and the inspector's previous/next links without closing the viewer.

### Projects

Show all projects in the sidebar instead of a separate projects index page. Use a compact project heading with its color-coded title, optional description, pinned/archive state, and More options beside the title. The shared options popover opens below its trigger and flips only to avoid viewport overflow. The Change color submenu stays tethered to its row, opens beside the parent options panel, and flips or drops below when space requires. Use the existing button-group semantics; do not claim ARIA menu behavior without implementing its keyboard contract. Use the same circular hue-wheel swatch for Custom in Edit Details and the Change color submenu; keep the native color input accessible beneath the wheel. A successful Edit Details save refreshes the project title and sidebar colors immediately.

Project images use the same saved Roomy, Balanced, and Compact density choices. Users can drag from anywhere on a card; show only one nearest, equidistant left/right insertion target. Do not add a drag handle or move-up/move-down buttons. Suggestions use existing project categories and provide a clear Add action. Removing a project or project image affects project links only.

### Smart Collections

Use a saved-rules editor for Smart Collections, separate from manually curated Projects. Keep rules explicit and combine them with AND logic. Rules include tags, minimum star rating, colour labels, and a Favorites-only condition in addition to indexed file metadata. Show a concise rule summary above the matching image gallery, an Edit rules action, and a confirmation-protected Delete action. The view must update from indexed metadata and must not copy or modify original files. Preserve collection context when opening an image so previous/next navigation stays within the current Smart Collection.

### Image review metadata

Use a compact review row beneath each gallery caption for the 0–5 star rating, colour-label dot, and up to three tag chips. Show a separate heart toggle for Favorites; the review bulk toolbar can also set or clear favorite status. The selected image set exposes one shared bulk toolbar with rating, colour label, tag text, and add/remove action. Keep tag text editable as plain text and display validation or save errors in the toolbar. In the inspector, edit one image at a time: set or clear its rating, choose its colour label, add tags, and remove individual tags. Save each change through the shared metadata endpoint and update the matching gallery card immediately. Metadata belongs to the catalog, never the original files.

### Image inspector

The inspector is a centered dialog with a preview and a file-information rail on wide screens, stacked on narrow screens. It shows category, filename, type, size, source folder, and relative path, plus single-image review controls for rating, colour label, and tags. Zoom controls include zoom in/out and Fit; dragging pans only while zoomed. Keep open-original and add/create-project actions available. Opening and closing the inspector must preserve gallery scroll position.

### Settings

Use a dedicated page with a left section column and right content column. Libraries includes add/browse, edit, hide/show, and remove controls. Server shows mode and port and offers a local restart only when `Start.bat` enables it; hosted restarts belong to the host panel. Use the shared custom confirmation dialog for destructive or disruptive actions.

### Notifications

Use one notification system for scan progress, scan results, folder changes, project actions, server restart, and other user-facing status messages. Separate toast cards appear below the header with a countdown bar; successful toasts expire after about 5.5 seconds, warnings and errors after about 9 seconds. Expired cards stay in history until dismissed or cleared. Running processes remain visible with a spinner and elapsed time. Distinct events may stack; repeated updates for one process reuse its notification entry. Do not show a second notification block inside page content. Keep form-submission errors beside the affected form and blocking confirmations in a dialog.

## Components and icon rules

- Use the existing shadcn-style button variants: default, destructive, outline, secondary, ghost, and link. Standard controls are around 36px tall; icon-only controls need accessible names and tooltips where appropriate.
- Inputs use shared border, placeholder, disabled, and focus styles. The global search is 44px tall.
- Badges and filter chips stay concise and use the neutral accent-wash surface.
- Gallery and project cards keep the image as the focus; captions remain compact and readable.
- Use locally hosted Material Symbols for navigation, status, actions, projects, categories, and file types. Use CSS gradients for the multicolor custom project hue wheel. Mark decorative icons as hidden from assistive technology.

## Motion and accessibility

Preserve visible focus, accessible names for icon-only controls, keyboard access, responsive layouts, theme persistence, source-folder operations, notification history, and inspector scroll restoration. Keep the current restrained card lift, image zoom, and inspector transition. Respect reduced-motion preferences. Use real buttons for actions and links for navigation. Give menus a stable anchor and viewport-aware flip behavior.

## Windows tray companion

Folio Manager is an optional Windows-only companion for the temporary local-hosted installation. It is a small, self-contained system-tray executable, not a second website interface.

- Show the Folio symbol as the notification-area icon and use a native Windows context menu on right-click.
- Keep the menu compact and action-oriented: Open Folio, Start, Stop, Restart, Update from GitHub, View logs, Change project folder, startup preferences, and Exit.
- Show a concise status in the menu and tray tooltip: starting/working, running, stopped, external/unmanaged, or status unavailable. Disable actions that cannot safely run in the current state.
- Confirm disruptive Stop, Update, and Exit actions. Use tray notifications for completion and errors; write diagnostics to the manager log.
- The GitHub update flow must explain when it refuses to proceed because the checkout is not clean or is not on `main`. Never silently discard local changes.
- The desktop companion uses native Windows menu styling. Do not add its styles to the web app CSS or change the shadcn/ui web visual system for it.

## Implementation rules

- Keep all authored interface styling in CSS files. Do not add HTML `style` attributes, React `style` props, or JavaScript writes through `element.style` or `style.setProperty()`. Express UI state with classes or data attributes and style it in CSS.
- Send every notification, status toast, and activity message through the shared notification system. If an event does not fit its current types or behavior, extend that system first instead of adding a second toast or banner pattern.
- Keep form validation adjacent to the relevant field when it needs correction there; use the shared notification system for activity/status feedback and the shared dialog for blocking confirmation.
- Preserve the existing Node.js routes, template variables, and HTMX contracts unless a requested feature requires a change.
- Update `PRODUCT.md`, this file, `AGENTS.md`, the linked design briefs, and the README when product behavior, shared interface rules, or setup steps change.