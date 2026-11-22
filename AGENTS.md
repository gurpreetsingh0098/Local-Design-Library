# Project instructions

Read `PRODUCT.md` and `DESIGN.md` before changing product behavior or the interface. Read `README.md` for local setup and deployment. Keep `PRODUCT.md`, `DESIGN.md`, `README.md`, `.impeccable/surfaces/views-index-html.md`, and its legacy compatibility copy in sync with user-facing product and interface changes. Keep README setup and deployment details current when those steps change.

## Keep

- Keep review metadata editable from both the single-image inspector and the gallery bulk toolbar. Route both through the same validated, CSRF-protected catalog update path, update matching gallery cards, and refresh Smart Collection results when review changes affect their rules.
- Original image folders are read-only. Never move, rename, delete, or write to original images. Smart Collections store filter definitions only; ratings, colour labels, tags, and Favorites state are stored in the catalog and must not be written into source files.
- Keep authored UI styling in CSS. Do not use HTML `style` attributes, React `style` props, `element.style`, or `style.setProperty()`.
- Send activity, status, toast, and notification messages through the shared notification system. Extend it when a new notification type is needed. Keep form-submission errors beside their form and blocking confirmations in the shared dialog.
- Preserve current routes, template data contracts, and HTMX behavior unless the requested feature requires a change.
- Node.js is the Local Design Library web-app runtime. The optional Windows tray companion under `tools/FolioManager/` is a separate .NET 10 WinForms utility; it does not host or replace the website. Do not add Rust, Cargo, or a Python fallback.
- Treat files under `static/ui/` as generated Vite output; update `ui/src/` and run `npm run build:ui` when React UI source changes.
- Keep `.agents/`, `.codex/`, and shared `.impeccable/` project resources versioned. Keep browser profiles, local-only configuration, credentials, databases, image-library content, and generated build directories out of Git. Never hand-edit generated files under `static/ui/`.
- Keep `.agents/`, `.codex/`, and shared `.impeccable/` project resources versioned. Do not commit machine-local configuration, browser profiles, credentials, or local application data.

## GitHub workflow

- Treat `main` as the stable branch. Implement features, fixes, and refactors on separate topic branches and submit pull requests to `main`.
- Pull requests targeting `main` run the `CI` workflow, which installs the locked dependencies with `npm ci` and runs `npm run check`.
- Changes to `ui/src/`, `ui/vite.config.mjs`, `package.json`, or `package-lock.json` trigger the `Sync generated UI` workflow. It runs `npm run build:ui` and commits changed output under `static/ui/` to the same branch.
- Review the generated UI synchronization commit as part of the pull request. A successful build is not a browser or behavior test.
- After merging, synchronize the local checkout with GitHub Desktop before starting the next task.

## Windows tray companion

- `tools/FolioManager/` is a Windows-only .NET 10 WinForms system-tray controller for the existing local Node.js application. Do not port website behavior into the desktop utility.
- The tray manager controls the local checkout through `Start.bat`. Its private loopback control endpoints must remain disabled in production and must require the generated per-installation token; never expose that token in the repository, logs, or browser UI.
- The tray manager's GitHub update action is limited to a clean local `main` checkout of this repository. It must use the user's existing Git credential manager, refuse local changes/divergent commits, use fast-forward-only updates, check the app build, and roll back to the previous commit if the update cannot be validated.
- The tray manager build is produced by `.github/workflows/folio-manager-build.yml`; it must remain self-contained for Windows x64 and must not require the .NET runtime to be installed on the user's PC.
- Keep the tray-manager install, startup, update, and recovery instructions current in `README.md`.

## Verification

- The project has no dedicated `test` script or automated browser suite. `npm run check` runs JavaScript syntax checks and builds the UI; it is not a behavior test suite.
- After a behavior change, run the relevant existing check and inspect the affected flow in the app when browser access is available. For UI changes, include the relevant screen size, theme, keyboard, and recovery state in the review.
- Add a focused regression test when the project has suitable test infrastructure for the behavior being changed. Report exactly which checks ran; do not claim unperformed browser or test verification.
- Update `PRODUCT.md`, `DESIGN.md`, and this file in the same change when the product, interface, or project workflow rules change.
