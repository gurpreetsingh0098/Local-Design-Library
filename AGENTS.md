# Project instructions

Read `PRODUCT.md` and `DESIGN.md` before changing product behavior or the interface. Read `README.md` for local setup and deployment. Keep `PRODUCT.md`, `DESIGN.md`, `README.md`, `.impeccable/surfaces/views-index-html.md`, and its legacy compatibility copy in sync with user-facing product and interface changes. Keep README setup and deployment details current when those steps change.

## Keep

- Original image folders are read-only. Never move, rename, delete, or write to original images.
- Keep authored UI styling in CSS. Do not use HTML `style` attributes, React `style` props, `element.style`, or `style.setProperty()`.
- Send activity, status, toast, and notification messages through the shared notification system. Extend it when a new notification type is needed. Keep form-submission errors beside their form and blocking confirmations in the shared dialog.
- Preserve current routes, template data contracts, and HTMX behavior unless the requested feature requires a change.
- Node.js is the app runtime. Do not add Rust, Cargo, or a Python fallback.
- Treat files under `static/ui/` as generated Vite output; update `ui/src/` and run `npm run build:ui` when React UI source changes.

## Verification

- The project has no dedicated `test` script or automated browser suite. `npm run check` runs JavaScript syntax checks and builds the UI; it is not a behavior test suite.
- After a behavior change, run the relevant existing check and inspect the affected flow in the app when browser access is available. For UI changes, include the relevant screen size, theme, keyboard, and recovery state in the review.
- Add a focused regression test when the project has suitable test infrastructure for the behavior being changed. Report exactly which checks ran; do not claim unperformed browser or test verification.
- Update `PRODUCT.md`, `DESIGN.md`, and this file in the same change when the product, interface, or project workflow rules change.