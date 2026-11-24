> **Status: Superseded on 2026-11-24.** This document records the earlier decision to place the Folio logo in the global header. That decision was reversed. The current approved sidebar-brand and collapsed-dimension contract is in [the correction specification](2026-11-24-sidebar-brand-and-collapse-metrics-correction.md) and [its implementation plan](../plans/2026-11-24-sidebar-brand-and-collapse-metrics-correction.md). Keep this file only as a historical decision record; do not use it as current implementation guidance.

> **Status: Superseded on 2026-11-24.** This document records the earlier decision to place the Folio logo in the global header. That decision was reversed. The current approved sidebar-brand and collapsed-dimension contract is in [the correction specification](../specs/2026-11-24-sidebar-brand-and-collapse-metrics-correction.md) and [its implementation plan](2026-11-24-sidebar-brand-and-collapse-metrics-correction.md). Keep this file only as a historical decision record; do not use it as current implementation guidance.

# Sidebar brand and fixed icon rail

## Goal

Move the Folio logo area out of the sidebar and into the global header. Make the desktop collapsed sidebar a narrower version of the expanded sidebar, not a different alignment mode: navigation icons remain at the same left coordinate and retain the same size while labels are hidden.

## Audit findings

- `views/index.html` places `.brand-row` and the light/dark wordmarks inside `.sidebar`, consuming vertical space in the navigation column.
- The top bar currently starts with the menu toggle and then search. It has a natural slot for the Folio brand directly after the toggle.
- The saved collapsed state is applied synchronously before stylesheets through `sidebar-state.js`; keep that first-paint behavior and the existing localStorage key.
- Desktop collapsed CSS currently adds `padding-inline: 8px` to `.app-shell`, centers the brand/category/project/archived/settings icons, and removes horizontal padding from rows. These are the rules that cause the visible icon movement.
- The mobile drawer is controlled by `data-sidebar-open` and uses full labels; it must not inherit the desktop collapsed styling.
- Existing labels are mostly hidden in the collapsed mode while the remaining links retain accessible names/titles. Preserve those accessibility contracts.

## Chosen design

- The sidebar contains only navigation and status: Projects, Browse by category, source status, and Settings.
- The top bar order is menu toggle, Folio brand, global search, then existing utility actions.
- At wider desktop widths, show the theme-appropriate full horizontal wordmark. At narrower layouts, show the compact Folio symbol to protect search and utility-control space.
- Keep the current desktop collapsed width (86px) unless implementation review shows it cannot contain the fixed icon lane. Do not add shell padding when collapsed.
- Establish one stable left icon position inherited from expanded layout. Keep row padding, icon size, and alignment unchanged. Hide labels, counts, category search, and secondary project controls without centering or resizing the remaining icons.
- Preserve the status indicator and Settings action in the sidebar footer; Settings keeps its normal left inset.
- Preserve independent sidebar/project-list collapse, active states, tooltips/accessible names, light/dark wordmarks, keyboard focus, reduced-motion behavior, and the mobile full-width drawer.

## Out of scope

- No navigation destination, route, project action, category behavior, search behavior, persistence key, or mobile drawer interaction changes.
- No redesign of the main content header actions or sidebar colors/typography.
- No changes to the separately collapsible Projects list.

## Verification

- Regression tests cover brand placement, desktop fixed icon alignment, unchanged icon sizing, and desktop-only collapse rules.
- Run the focused sidebar tests and full `npm run check` through CI.
- Run Windows runtime smoke tests because the app is also used on Windows.
- Live visual inspection at wide desktop, collapsed desktop, tablet, mobile drawer, light theme, and dark theme remains required; automated source tests cannot prove rendered pixel alignment.
