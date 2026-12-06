# Sidebar brand placement and collapse metrics correction

## User decision

The Folio brand belongs in the sidebar at its original position, above Projects and Browse by category. This supersedes the header-brand decision made in the earlier sidebar PR.

## Required visual behavior

- Expanded sidebar: show the theme-aware full Folio wordmark in the original sidebar brand row.
- Collapsed desktop sidebar: show the compact Folio symbol in the same brand row.
- Top bar: menu toggle, search, and existing utility actions only; no Folio brand.
- Desktop collapsed navigation: preserve the expanded icon x-position, size, and horizontal row inset.
- Category, project, and archived navigation rows: 40px in both expanded and collapsed states, using `--sidebar-row-size`.
- Projects heading: retain a 28px footprint in both expanded and collapsed states. Use the existing `--sidebar-action-size` token so hiding its text and controls does not collapse the heading to the 18px icon height.
- Mobile drawer: retain the full wordmark, full navigation labels, and existing touch behavior.

## Out of scope

Do not change the sidebar width, icon alignment, icon size, navigation destinations, independent Projects-list collapse, saved collapse preference, theme handling, mobile drawer mechanics, category filter behavior, or page/header utilities.

## Verification

- Source-contract regression tests must prove the brand row is inside the sidebar and absent from the top bar.
- Tests must assert collapsed navigation rows use the shared 40px token and the Projects heading retains the 28px action-size footprint.
- Run the focused sidebar tests and full `npm run check`.
- Verify generated assets and Windows runtime workflows through CI.
- Live visual QA remains necessary for wide/compact desktop, light/dark themes, and the mobile drawer.
