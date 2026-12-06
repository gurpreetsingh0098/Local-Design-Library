> **Status: Superseded on 2026-11-24.** This document records the earlier decision to place the Folio logo in the global header. That decision was reversed. The current approved sidebar-brand and collapsed-dimension contract is in [the correction specification](../specs/2026-11-24-sidebar-brand-and-collapse-metrics-correction.md) and [its implementation plan](2026-11-24-sidebar-brand-and-collapse-metrics-correction.md). Keep this file only as a historical decision record; do not use it as current implementation guidance.

# Sidebar brand/header and fixed icon rail implementation plan

## Task 1 — Lock the desired structure in tests
- Assert the sidebar no longer contains the brand row/wordmark.
- Assert the Folio brand lives in the top bar after the menu toggle and before global search.
- Assert collapsed desktop rules keep the same left row padding and use left alignment for category, project, archived, heading, and Settings icons.
- Assert no collapsed-state shell inset changes the icon x-coordinate and no mobile rule applies desktop collapse behavior.
- Run the focused CI test to observe the expected failures before production edits.

## Task 2 — Move Folio branding into the header
- Move the existing light/dark SVG wordmarks and compact symbol link from `.sidebar` into `.topbar`.
- Keep the existing brand URL and accessible name.
- Add responsive header sizing: full wordmark at wider widths, compact mark where the header is constrained.
- Remove sidebar-only brand styles and preserve the existing header controls.

## Task 3 — Stabilize collapsed navigation alignment
- Remove collapse-specific centering and zero-padding rules.
- Remove extra `.app-shell` inline padding in collapsed mode.
- Keep the existing desktop width transition and saved preference.
- Hide only label/copy/count/search fields and secondary project actions; preserve the expanded-state icon slot, row inset, and icon size.
- Keep the desktop media-query scope and mobile drawer unchanged.

## Task 4 — Update design documentation and verify
- Update `DESIGN.md`, the index surface brief, and product behavior notes to state the header brand placement and fixed icon rail.
- Run focused sidebar tests and full `npm run check`.
- Review CI-generated asset changes and Windows runtime checks.
- Inspect the final patch for unintended route, accessibility, or mobile changes.
