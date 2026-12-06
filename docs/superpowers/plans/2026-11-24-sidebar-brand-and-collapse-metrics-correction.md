# Sidebar brand placement and collapse metrics implementation plan

## 1. Lock the corrected contract in tests
- Move the brand-location contract back to the sidebar.
- Assert the top bar contains no Folio brand.
- Assert collapsed category/project/archived rows use `--sidebar-row-size` (40px), not a separate 44px value.
- Assert `.sidebar-projects-heading` has a minimum height of `--sidebar-action-size` (28px).
- Run CI to confirm the tests fail against the merged implementation.

## 2. Restore the original sidebar brand row
- Restore `.brand-row` and `.brand` markup above `.sidebar-nav`.
- Remove `.topbar-brand` from the header.
- Restore original expanded wordmark sizing and theme-aware light/dark assets.
- Restore the compact symbol for the collapsed desktop sidebar.
- Remove header-specific responsive logo styles and the extra mobile search sizing rule that was only needed when the logo occupied the top bar.

## 3. Preserve the collapsed navigation metrics
- Change the collapsed navigation row minimum size to `var(--sidebar-row-size)` (40px) for category, project, and archived rows.
- Give the Projects heading a persistent `var(--sidebar-action-size)` (28px) minimum height so hiding its text/controls does not shrink the section header.
- Preserve the current fixed left icon lane, row padding, 86px sidebar width, desktop-only collapse behavior, and mobile full-label drawer.

## 4. Synchronize documentation and verify
- Update `AGENTS.md`, `PRODUCT.md`, `DESIGN.md`, `README.md`, and the Impeccable index surface brief.
- Run focused and full CI, inspect generated asset sync, and run Windows/MariaDB runtime checks.
- Review the final diff for unintended changes to routes, search, sidebar state persistence, and mobile behavior.
- Leave the PR as a draft until the user confirms visual behavior in the browser.
