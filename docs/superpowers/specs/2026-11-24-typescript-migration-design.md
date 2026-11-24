# Full TypeScript Migration — Design

## Intent

Move all application-owned executable JavaScript into TypeScript in one coordinated migration. The goal is stronger contracts and earlier error detection across backend modules, browser controllers, React UI, maintenance scripts, and tests, without changing the product architecture or user-facing behavior.

## Goals

- Convert the Express application and its first-party backend modules to `.ts`.
- Convert first-party browser controllers to TypeScript, while preserving their existing public script URLs and parser-blocking first-paint behavior.
- Convert the React UI from JSX to TSX and keep Vite as its build system.
- Convert the Node test suite and maintenance scripts to TypeScript.
- Establish explicit domain types for image records, projects, gallery filters, query results, route/template data and browser UI state where those types clarify cross-module contracts.
- Run TypeScript checking, behavior tests, and both frontend builds on every PR.
- Keep install/build/start/import/index commands working on Node.js 24.15+ and retain the shared-hosting deployment model.

## Non-goals

- Do not replace Express, Nunjucks, HTMX, MariaDB, React, Vite, Tailwind or the current shadcn-style components.
- Do not introduce a new ORM, API framework, router, state manager, schema-validation framework or build system.
- Do not rewrite the C++ Folio Manager, third-party HTMX distribution, vendored fonts, generated Vite bundles, CSS, Nunjucks templates or Windows batch/PowerShell scripts into TypeScript.
- Do not change database schemas, routes, HTML contracts, filter semantics, scanner behavior, media safety rules or product features as part of the language migration.
- Do not silence type errors with broad `any`, blanket `@ts-nocheck` or ignored compiler errors.

## Approaches considered

1. **Keep JavaScript and add JSDoc types.** Lowest migration risk, but does not meet the requested move to TypeScript and leaves source files split between weakly checked conventions.
2. **Add a TypeScript runtime loader and compile everything through a new backend bundler.** Provides broad TypeScript syntax support, but adds a production runtime dependency or a new deployment artifact and complicates the current shared-hosting and local launch flow.
3. **Use Node's native TypeScript type stripping for server/runtime code, TypeScript's compiler for static checking and browser-script emission, and Vite for TSX.** Chosen. The project already requires Node 24.15+, and Node 24.12 made type stripping stable. The app can keep its direct Node startup and filesystem-relative deployment. Browser code is emitted to the existing static URLs and React remains on Vite.

## Architecture

- Set the package to ESM and move server/runtime source modules to `.ts`, using explicit `.ts` relative imports as required by native Node TypeScript execution.
- Keep type-only constructs erasable at runtime; avoid enums, parameter properties, runtime namespaces and decorators.
- Add shared domain types at the narrowest useful module interfaces. Keep SQL details in database/scanner modules and keep template rendering contracts explicit.
- Move authored browser source into `client/`. Compile it with a dedicated TypeScript configuration to `static/js/`. The generated files remain tracked build output; `static/js/htmx.min.js` remains vendor code and is never overwritten.
- Convert `ui/src/**/*.jsx` to `.tsx`/ `.ts` and let the existing Vite pipeline emit `static/ui/`.
- Convert first-party Node tests to `.test.ts` and run them using the Node 24 test runner.
- Use separate TypeScript configurations for the server/tests, browser scripts, React/Vite UI, and a strict domain boundary. The strict domain project enables both `noImplicitAny` and `strictNullChecks` for search, gallery-filter normalization/SQL, colour conversion, BMP decoding and shared domain contracts. Keep transitional legacy flags isolated to the larger server/browser/UI projects and progressively expand strict coverage. The primary CI check runs every typecheck, the complete test suite, browser-script emission and the React build.
- Update the generated-assets workflow to rebuild and commit both `static/js/` and `static/ui/` whenever their TypeScript sources or build configuration change.
- Regenerate and commit the npm lockfile through the generated-assets workflow so PR CI remains reproducible.

## Constraints and compatibility

- Minimum supported runtime remains Node.js 24.15+.
- `Start.bat` must continue to install development/build dependencies when needed, build generated assets, start MariaDB and launch the app with the existing supervision behavior.
- Shared-hosting `npm start` and scheduled batch commands must run directly on the supported Node runtime without relying on dev-only packages.
- Original image folders remain read-only.
- Keep `static/js/htmx.min.js`, `static/ui/` generated, and Windows Folio Manager behavior separate from the application migration.
- Preserve current public script URLs, static cache-busting behavior, CSP and first-paint preference initialization.

## Acceptance criteria

- No first-party runtime, browser, React UI, maintenance-script or test source remains JavaScript/JSX where TypeScript is technically suitable.
- Remaining JavaScript files are explicitly documented as third-party/vendor code or build/config glue that is intentionally kept in JavaScript.
- `npm run typecheck:domain` strictly checks the pure domain modules; `npm run typecheck`, all Node tests, `npm run build:client` and `npm run build:ui` pass. The whole application is only described as fully strict after the transitional flags are removed from the server/browser/UI projects.
- CI installs from the committed lockfile and runs the same checks.
- Local Windows startup and shared-hosting instructions are updated and remain aligned with the Node 24.15+ requirement.
- No feature behavior or database schema is intentionally changed.
