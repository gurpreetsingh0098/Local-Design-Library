# Project instructions

For every prompt concerning this repository, first follow `.agents/skills/preferred-development-router/SKILL.md` and consult `.development/skills/registry.json`. This applies to new requests and follow-ups. Select only relevant preferred skills; do not load all ten indiscriminately. For ChatGPT Web, use `.development/chatgpt/PROJECT-INSTRUCTIONS.md` in the relevant ChatGPT Project. This is not a global ChatGPT prompt interceptor.

Read `PRODUCT.md` and `DESIGN.md` before changing product behavior or the interface. Read `README.md` for local setup and deployment. Keep `PRODUCT.md`, `DESIGN.md`, `README.md`, `.impeccable/surfaces/views-index-html.md`, and its legacy compatibility copy in sync with user-facing product and interface changes. Keep README setup and deployment details current when those steps change.

## Keep

- Original image folders are read-only. Never move, rename, delete, or write to original images.
- Keep authored UI styling in CSS. Do not use HTML `style` attributes, React `style` props, `element.style`, or `style.setProperty()`.
- Generate saved project colors for the sidebar, project headings, and inspector picker through `/project-colors.css`; do not add inline project-color styles.
- Send activity, status, toast, and notification messages through the shared notification system. Extend it when a new notification type is needed. Keep form-submission errors beside their form and blocking confirmations in the shared dialog.
- Preserve current routes, template data contracts, and HTMX behavior unless the requested feature requires a change.
- The image inspector's date is derived from the indexed filesystem modification timestamp (`modified_ns`); keep it formatted in the viewer's local timezone and preserve all existing zoom, Fit, pan, navigation, and project actions when refining its UI.
- Node.js is the Local Design Library web-app runtime. The optional Windows tray companion under `tools/FolioManager/` is a separate .NET 10 WinForms utility; it does not host or replace the website. Do not add Rust, Cargo, or a Python fallback.
- Run the Express server and Node worker `.ts` sources directly on Node.js 24.15+ using native type stripping. Keep package/module mode CommonJS, include explicit `.ts` extensions in local `require()` calls, and use only erasable TS syntax in Node-executed files. Type checking is performed separately by `tsc --noEmit`. Keep React UI checks strict; do not add `@ts-nocheck` to new code. The existing `static/ts/app.ts` legacy HTMX controller is the one documented type-check exception while its dynamic DOM behavior is covered by focused regression tests.
- Treat `static/ts/` as authored browser-controller TypeScript and `static/js/` as generated classic-script output (except vendored `htmx.min.js`). Update `static/ts/` and run `npm run build:browser` when browser behavior changes. Preserve exact output filenames and script ordering/attributes in Nunjucks templates, especially parser-blocking first-paint scripts.
- Treat files under `static/ui/` as generated Vite output; update `ui/src/**/*.tsx` / `*.ts` and run `npm run build:ui` when React UI source changes. Never hand-edit generated UI or browser script output.
- Keep `.agents/`, `.codex/`, and shared `.impeccable/` project resources versioned. Keep browser profiles, local-only configuration, credentials, databases, image-library content, and generated build directories out of Git. Never hand-edit generated files under `static/ui/`.
- Keep `.agents/`, `.codex/`, and shared `.impeccable/` project resources versioned. Do not commit machine-local configuration, browser profiles, credentials, or local application data.

## GitHub workflow

- Treat `main` as the stable branch. Implement features, fixes, and refactors on separate topic branches and submit pull requests to `main`.
- Pull requests targeting `main` run the `CI` workflow, which installs the locked dependencies with `npm ci` and runs `npm run check`.
- Changes to `static/ts/`, `scripts/build-browser.mjs`, `ui/src/`, the TypeScript/Vite configs, `package.json`, or `package-lock.json` trigger the `Sync generated assets` workflow. It refreshes `package-lock.json`, runs `npm run build:browser` and `npm run build:ui`, and commits changed `static/js/` and `static/ui/` output to the same branch.
- Review the generated UI synchronization commit as part of the pull request. A successful build is not a browser or behavior test.
- After merging, synchronize the local checkout with GitHub Desktop before starting the next task.

## Windows tray companion

- `tools/FolioManager/` is a Windows-only .NET 10 WinForms system-tray controller for the existing local Node.js application. Do not port website behavior into the desktop utility.
- The tray manager controls the local checkout through `Start.bat`. Its private loopback control endpoints must remain disabled in production and must require the generated per-installation token; never expose that token in the repository, logs, or browser UI.
- The tray manager's GitHub update action is limited to a clean local `main` checkout of this repository. It must use the user's existing Git credential manager, refuse local changes/divergent commits, use fast-forward-only updates, check the app build, and roll back to the previous commit if the update cannot be validated.
- The tray manager build is produced by `.github/workflows/folio-manager-build.yml`; it must remain self-contained for Windows x64 and must not require the .NET runtime to be installed on the user's PC.
- Keep the tray-manager install, startup, update, and recovery instructions current in `README.md`.

## Verification

- `npm run check` runs server/browser and UI TypeScript checks, the Node built-in test suite, the browser IIFE build and the React/Vite build. The tests are not a substitute for browser-level interaction and visual verification.
- After a behavior change, run the relevant existing check and inspect the affected flow in the app when browser access is available. For UI changes, include the relevant screen size, theme, keyboard, and recovery state in the review.
- Add a focused regression test when the project has suitable test infrastructure for the behavior being changed. Report exactly which checks ran; do not claim unperformed browser or test verification.
- Update `PRODUCT.md`, `DESIGN.md`, and this file in the same change when the product, interface, or project workflow rules change.
