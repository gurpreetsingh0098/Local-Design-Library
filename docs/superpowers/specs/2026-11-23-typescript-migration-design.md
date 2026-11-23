# TypeScript Application Migration — Design

**Date:** 2026-11-23
**Status:** Approved by the user's instruction to proceed with the full migration in one pass.

## Intent

Convert all maintainable first-party application, browser, React and test code from JavaScript/JSX to TypeScript/TSX in one coordinated pull request. The purpose is to make cross-module contracts explicit, detect invalid data shapes and unsafe refactors before runtime, and give future feature work stronger editor and CI feedback.

The migration must preserve the current user experience, server routes, Nunjucks template contracts, HTMX behavior, database schema and original-image read-only guarantee. It must not become a framework rewrite.

## Goals

- Convert Node server modules, shared logic and command-line scripts to `.ts`.
- Convert React components and entry points to `.tsx`, and shared UI utilities to `.ts`.
- Convert authored browser controllers and Node tests to TypeScript.
- Define shared domain types for images, projects, sources, gallery filters, scan/analysis results and browser state.
- Run TypeScript checking in CI as a required part of `npm run check`.
- Retain deterministic, committed browser/UI build output and the existing static script URLs.
- Preserve Node.js 24.15+ as the runtime floor and avoid a production TypeScript loader/transpiler dependency.

## Non-goals

- Replacing Express, Nunjucks, HTMX, React, Vite, Tailwind or MariaDB.
- Changing routes, page behavior, SQL schema, data or catalog contents.
- Migrating the separate Windows C++ tray manager, PowerShell/Batch scripts, vendored HTMX or generated `static/ui/` bundle by hand.
- Introducing runtime validation libraries or changing existing validation semantics.
- Reorganizing the whole application into new architectural layers solely to suit TypeScript.

## Approaches considered

1. **Native Node type stripping + Vite browser builds + TSX UI (chosen).** Node 24.15+ can execute erasable TypeScript syntax directly, so the Express server and CLI keep their existing project-root path behavior and CommonJS architecture. Vite compiles TypeScript browser controllers into classic IIFE JavaScript files at the existing `static/js/` paths, preserving parser-blocking first-paint scripts and deferred controllers. The current Vite UI build handles TSX. TypeScript's compiler separately validates server modules, typed browser controllers, tests and the React UI. The large legacy imperative HTMX controller is the one exception: its file is TypeScript and is built, but its selector/event-heavy body uses a documented `@ts-nocheck` directive while its observable contracts are covered by regression tests.
2. **Compile the server into a `dist/` tree.** Rejected because existing `__dirname`-relative views, assets, data and shared-hosting paths would need a broad runtime-path rewrite. That adds migration risk without improving the product.
3. **Run the server through `tsx`.** Rejected because Node 24.15+ is already the supported floor and has stable native type stripping. A production loader would add runtime dependency and startup complexity without a necessary capability.

## Architecture

### Node application and CLI

- Keep the package in CommonJS mode; do not add `"type": "module"`.
- Rename first-party backend modules and scripts to `.ts`.
- Keep existing `require`/`module.exports` module boundaries and update local requires to explicit `.ts` extensions, as required by Node's native TypeScript loader.
- Start with `node server.ts`; run batch/import commands from their `.ts` sources.
- Use only erasable TypeScript syntax. Do not use runtime enums, parameter properties, decorators, namespaces with runtime values or compiler path aliases.
- Keep `__dirname` rooted at the repository because the TS files remain in their current folders.

### Shared contracts

Create focused types under `types/` for domain records, filter state, query values, page/template data, worker results and global browser surfaces. Prefer precise unions and nullable values over broad `any`. SQL driver values must retain their real runtime types: in particular, identifiers and byte/timestamp fields configured as strings must not be silently treated as JavaScript numbers.

Types describe trusted internal contracts; existing runtime validation remains responsible for untrusted HTTP, environment, file and database inputs.

### Browser scripts

- Move authored browser TypeScript into `static/ts/`.
- Build each browser entry as a separate minified IIFE into its existing `static/js/<name>.js` path using Vite's build API.
- Retain the current script tags and their load attributes/order in `views/index.html`; the sidebar and density pre-loaders must remain parser-blocking before the stylesheets. The other controllers remain deferred.
- Preserve the inspector geometry global used by the main app and its test seam.
- Treat the output under `static/js/` (excluding vendored `htmx.min.js`) as generated; source edits belong in `static/ts/`.

### React UI

- Rename `ui/src/**/*.jsx` to `.tsx` and `ui/src/**/*.js` to `.ts`.
- Keep component exports, mount IDs, props, callbacks, class names, accessibility behavior and Vite output paths stable.
- Add a dedicated UI TypeScript configuration using bundler resolution and the React JSX transform.

### Tests and CI

- Rename Node tests to `.test.ts`, keep using Node's built-in test runner and convert local requires to explicit `.ts` source paths.
- Add separate no-emit checks for Node/browser sources and React TSX, then run all tests and both generated asset builds. Keep strict mode enabled for React TSX; retain a less strict root configuration while legacy server/template code is annotated. Do not add more `@ts-nocheck` exceptions.
- Update the generated-assets workflow to regenerate browser and React output and refresh the lockfile when package manifests change. CI continues to install with `npm ci`.

## Constraints and compatibility

- Runtime floor: Node.js 24.15+ (already declared by the repository).
- Use native Node type stripping only for backend/CLI/test `.ts` files; Node's loader does not type-check them, so `tsc --noEmit` is mandatory.
- Browser source remains TypeScript, but deployed browsers receive generated JavaScript.
- The project remains deployable through Start.bat and Hostinger's Node.js app/scheduled job setup.
- The app remains local-first; source image folders stay read-only and database contents are unchanged by this migration.
- Keep generated `static/ui/` and `static/js/` synchronized from their respective source trees; do not edit generated output directly.

## Acceptance criteria

1. All first-party runtime source and tests in the audited scope use `.ts`/`.tsx`; only configs, automation scripts where TypeScript adds no value, platform shell scripts, third-party code and generated assets remain JavaScript or native formats.
2. `npm start`, `npm run index:batch`, `npm run import:sqlite`, Start.bat, Folio Manager supervised restart, and the documented Hostinger scheduled command point to the TypeScript entry files and work on Node 24.15+.
3. Existing tests pass after conversion.
4. Root and UI no-emit TypeScript checks pass; React TSX is strict-checked and shared domain contracts are explicit. The legacy HTMX application controller is the sole `@ts-nocheck` exception, with regression coverage and Vite compilation.
5. Browser scripts are emitted as classic JS to the exact existing asset URLs; parser-blocking first-paint scripts remain parser-blocking.
6. CI installs from the committed lockfile and runs type checks, tests and builds.
7. Documentation, generated-asset workflow and project instructions describe the new source/runtime model.
8. No SQL schema or application behavior changes are included.
