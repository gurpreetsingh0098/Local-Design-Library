# Project instructions

For every prompt concerning this repository, first follow `.agents/skills/preferred-development-router/SKILL.md` and consult `.development/skills/registry.json`. This applies to new requests and follow-ups. Select only relevant preferred skills; do not load all ten indiscriminately. For ChatGPT Web, use `.development/chatgpt/PROJECT-INSTRUCTIONS.md` in the relevant ChatGPT Project. This is not a global ChatGPT prompt interceptor.

Read `PRODUCT.md` and `DESIGN.md` before changing product behavior or the interface. Read `README.md` for local setup and deployment. Keep `PRODUCT.md`, `DESIGN.md`, `README.md`, `.impeccable/surfaces/views-index-html.md`, and its legacy compatibility copy in sync with user-facing product and interface changes. Keep README setup and deployment details current when those steps change.

## Keep

- Original image folders are read-only. Never move, rename, delete, or write to original images.
- Keep authored UI styling in CSS. Do not use HTML `style` attributes, React `style` props, `element.style`, or `style.setProperty()`.
- Generate saved project colors for the sidebar, project headings, and inspector picker through `/project-colors.css`; do not add inline project-color styles.
- Send activity, status, toast, and notification messages through the shared notification system. Extend it when a new notification type is needed. Keep form-submission errors beside their form and blocking confirmations in the shared dialog.
- Preserve current routes, template data contracts, and HTMX behavior unless the requested feature requires a change.
- Keep the Folio brand at the top of the sidebar, above navigation. Show the theme-aware full wordmark when expanded and the compact symbol when the desktop sidebar is collapsed. Keep a fixed left-aligned icon rail: collapsed labels may disappear, but navigation icon positions, icon sizes, and row insets must remain unchanged. Category/project/archived navigation rows stay 40px high and the Projects heading keeps a 28px footprint in both desktop states; the mobile drawer always shows the full wordmark and labels. The mobile menu button must control `#library-sidebar` and expose `aria-expanded`; while the drawer is open, set the main workspace inert and lock background scrolling. Backdrop and Escape close the drawer and return focus to the menu trigger. Releasing the mobile breakpoint clears drawer-open state without changing the saved desktop-collapse preference.
- The image inspector's date is derived from the indexed filesystem modification timestamp (`modified_ns`); keep it formatted in the viewer's local timezone and preserve all existing zoom, Fit, pan, navigation, and project actions when refining its UI.
- Node.js is the Local Design Library web-app runtime. The optional Windows tray companion under `tools/FolioManager/` is a separate .NET 10 WinForms utility; it does not host or replace the website. Do not add Rust, Cargo, or a Python fallback.
- Treat application source as TypeScript: root `*.ts` files and `scripts/**/*.ts` contain server/runtime code; `client/**/*.ts` contains browser controllers; `ui/src/**/*.ts(x)` contains the React UI; `tests/**/*.test.ts` contains first-party Node tests.
- Node.js 24.15+ executes server `.ts` files using native type stripping. Use erasable TypeScript syntax only (no enums, parameter properties, namespaces or decorators), and include explicit `.ts` extensions in relative ESM imports.
- Keep `tsconfig.domain.json`, `tsconfig.projects.json`, `tsconfig.server-app.json`, `tsconfig.maintenance.json`, `tsconfig.client-strict.json`, and `ui/tsconfig.json` strict with `noImplicitAny`, `strictNullChecks`, `noUnusedLocals`, and `noUnusedParameters` enabled. The domain project covers the pure search/filter/colour/BMP modules plus database, scanner, image-format and visual-analysis contracts; the project-route project covers `projects.ts`, its Express dependency contract, DTOs and template contexts; the server-app project strictly checks `server.ts` and its imported runtime contracts; the maintenance project covers the Windows Explorer adapter plus the index and SQLite-import entrypoints; the client project strictly checks every `client/**/*.ts` browser controller, including HTMX and DOM event contracts; and the UI project strictly checks every `ui/src/**/*.ts(x)` React module, component prop, event callback and forwarded input ref. Preserve MySQL `BIGINT`/`DECIMAL` values as exact strings when `supportBigNumbers` and `bigNumberStrings` are enabled; use mysql2 `RowDataPacket` and `ResultSetHeader` contracts at query sites rather than an `any` pool shim. Broader compatibility configurations remain in the aggregate check alongside these focused strict projects.
- `Start.bat` must reject Node versions below 24.15 before attempting to run server TypeScript. Keep the `package.json` engine, README, and launcher guard aligned.
- Treat `static/js/*.js` (except vendored `htmx.min.js`) and `static/ui/` as generated frontend assets. Update `client/` and run `npm run build:client` for browser scripts; update `ui/src/` and run `npm run build:ui` for React UI. Never hand-edit generated outputs.
- Keep `.agents/`, `.codex/`, and shared `.impeccable/` project resources versioned. Keep browser profiles, local-only configuration, credentials, databases, image-library content, and generated build directories out of Git. Never hand-edit generated files under `static/ui/`.
- Keep `.agents/`, `.codex/`, and shared `.impeccable/` project resources versioned. Do not commit machine-local configuration, browser profiles, credentials, or local application data.

## GitHub workflow

- Treat `main` as the stable branch. Implement features, fixes, and refactors on separate topic branches and submit pull requests to `main`.
- Pull requests targeting `main` run `CI` (`npm run check`) and `Runtime smoke tests` (ephemeral MariaDB integration plus Windows launcher/Explorer checks). Keep the live folder-picker UI as a manual Windows smoke test; the CI runner is not an interactive desktop.
- Changes to browser controllers, React UI sources, their build configuration, shared frontend types, or package manifests trigger `Build and sync generated frontend assets`. This workflow runs `npm ci`, builds `static/js/` and `static/ui/`, checks the generated diff, and commits only those generated outputs when they change. It does not run the full regression suite; the pull-request CI workflow remains the authoritative full verification gate.
- The generated-assets workflow deliberately excludes server-only TypeScript, tests, documentation, and workflow-file changes because they do not produce browser assets. It cancels superseded runs on the same branch so stale builds do not race to push generated output.
- For ChatGPT Web-assisted repository work, use GitHub branches, pull requests, and Actions as the execution and verification boundary. Do not assume access to the user's local checkout, terminal, Git configuration, or local Git hooks.
- Batch related file edits into a coherent change and avoid creating commits solely to make progress visible. Build generated frontend assets once per logical source change; let the asset-sync workflow commit generated outputs. Open or update one PR for the phase, then inspect the actual CI and runtime-smoke results before declaring it verified. If a check fails, read its job log, fix the root cause, and wait for the rerun rather than retrying blindly.
- Do not report local tests as run unless they were actually executed in an available environment. When ChatGPT Web cannot execute repository commands, state that GitHub Actions provides the verification and distinguish completed checks from pending or failed checks.
- Review the generated UI synchronization commit as part of the pull request. A successful build is not a browser or behavior test.
- Treat runtime smoke databases and generated image folders as disposable test data; never point the smoke test at a user's library or production database.
- After merging, synchronize the local checkout with GitHub Desktop before starting the next task.

## Windows tray companion

- `tools/FolioManager/` is a Windows-only .NET 10 WinForms system-tray controller for the existing local Node.js application. Do not port website behavior into the desktop utility.
- The tray manager controls the local checkout through `Start.bat`. Its private loopback control endpoints must remain disabled in production and must require the generated per-installation token; never expose that token in the repository, logs, or browser UI.
- The tray manager's GitHub update action is limited to a clean local `main` checkout of this repository. It must use the user's existing Git credential manager, refuse local changes/divergent commits, use fast-forward-only updates, check the app build, and roll back to the previous commit if the update cannot be validated.
- The tray manager build is produced by `.github/workflows/folio-manager-build.yml`; it must remain self-contained for Windows x64 and must not require the .NET runtime to be installed on the user's PC.
- Keep the tray-manager install, startup, update, and recovery instructions current in `README.md`.

## Verification

- `npm run typecheck` checks server modules and Node tests, browser controllers, and React components. `npm run check` runs type checking, compiles browser assets, executes the TypeScript regression suite, and builds the React/Vite UI. It does not replace live browser interaction or visual review.
- After a behavior change, run the relevant existing check and inspect the affected flow in the app when browser access is available. For UI changes, include the relevant screen size, theme, keyboard, and recovery state in the review.
- Add a focused regression test when the project has suitable test infrastructure for the behavior being changed. Report exactly which checks ran; do not claim unperformed browser or test verification.
- Update `PRODUCT.md`, `DESIGN.md`, and this file in the same change when the product, interface, or project workflow rules change.
