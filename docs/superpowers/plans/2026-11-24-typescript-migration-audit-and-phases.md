# TypeScript migration — audit and phased adoption

**Status (reconciled 2026-12-02):** Audit Phase 0 and implementation Phases 1–7 are complete and merged through PRs #68–#77. No unfinished TypeScript conversion remains. Docker runtime and restore acceptance are tracked in Docker-only readiness; live browser, responsive, accessibility and visual acceptance are tracked in the master redesign run sheet. Native Windows launcher, Explorer and folder-picker checks were superseded by Docker-only runtime retirement in PR #177 and are no longer supported requirements.
**Reference implementation:** PR #68 (`chore/full-typescript-migration`), 30 commits ahead of `main`, zero commits behind when audited.

## Goals

Move first-party application code to TypeScript without changing product behavior, data model, deployment architecture, or public URL contracts at the time of conversion. Preserve Node.js 24.15+, Express, Nunjucks, HTMX, MariaDB/MySQL, React, Vite and Tailwind. The native Windows application runtime was subsequently retired by Docker-only readiness Phase 2.

## Audit findings

- `main` remains JavaScript/JSX. Its current package check uses `node --check`, Node's test runner, and the Vite UI build.
- PR #68 covers backend modules, scripts, browser controllers, React TSX, tests, domain types, startup, documentation, and generated assets.
- PR #68 is based on the same base commit as current `main`; compare reported 30 commits ahead, zero behind.
- CI and Folio Manager workflow runs associated with the migration head reported success. The PR body reports 109 passing tests; verify current head/checks again before merge.
- The migration has useful spec/plan docs, but explicitly disables `noImplicitAny` and `strictNullChecks` in server, browser and UI configurations. Treat this as transitional typing, not fully strict TypeScript.
- Browser conversion is high risk: preserve public script paths, parser-blocking sidebar/density bootstraps, deferred controller order, HTMX integration, CSP, and first-paint behavior.
- Native Node type stripping avoids a production TS loader but requires Node 24.15+ and erasable TypeScript syntax. Validate Windows and shared-hosting runtime assumptions.
- Generated browser and Vite assets must be reproducible from tracked TS/TSX source. Never hand-edit generated files.
- PR #67 is an alternate migration approach. Prefer a single canonical integration branch to avoid competing migrations.

## Design decisions

1. Adopt the existing coordinated migration as the basis rather than reimplementing it.
2. Keep migration work on a dedicated branch and submit one PR to `main`; never merge automatically.
3. Use native Node type stripping for Node-executed source, TypeScript compiler checking/emission for browser source, and Vite for React TSX.
4. Keep runtime dependencies unchanged; TypeScript and type packages remain development dependencies.
5. Preserve explicit `.ts` ESM imports in runtime TypeScript and use erasable syntax only.
6. Keep browser sources in `static/ts/`, generated classic JS in `static/js/` (vendor HTMX untouched), React TSX in `ui/src/`, and generated Vite assets in `static/ui/`.
7. Strengthen type strictness incrementally after the conversion; do not combine mass conversion with an unbounded cleanup of legacy dynamic contracts.

## Phases

### Phase 0 — Audit and baseline

- [x] Read project rules, Product and Design docs.
- [x] Inspect current package/runtime, UI build, generated asset workflow and startup contract.
- [x] Inspect both existing TypeScript migration PRs and branch history.
- [x] Confirm PR #68 is based on current `main` and inspect CI evidence.
- [x] Record risks and staged adoption gates.

Exit criteria: select one canonical migration branch; make no source changes to stable `main`.

### Phase 1 — Toolchain and runtime foundation

Scope: package metadata/lockfile, TypeScript project configs, Node runtime contract, CI, generated-asset workflow, migration smoke tests.

- Add TypeScript and required `@types` as development dependencies only.
- Establish separate server, browser, and UI compiler projects.
- Confirm supported Node version and native type-stripping semantics.
- Add tests asserting package scripts, runtime entrypoints, compiler options, generated output paths, and workflow triggers.
- Ensure locked dependency installation is deterministic (`npm ci`).

Exit criteria: focused migration tests pass; each typecheck/build command exists and rejects invalid fixtures; CI reproduces from the lockfile.

### Phase 2 — Pure domain modules and data contracts

Scope: search, gallery filter normalization/serialization, colour-space, BMP decoder and shared domain types.

- Define small domain types at real module boundaries.
- Convert pure modules and tests with minimal logic changes.
- Preserve exact filter semantics, SQL fragments, parameter order, date/nanosecond/byte precision and validation behavior.

Exit criteria: pure-module tests preserve behavior; typecheck passes; output contracts are regression-tested.

### Phase 3 — Database, scanner and image pipeline

Scope: database, image format/decoder, source scanner, visual analysis.

- Type database rows and query result boundaries; model BIGINT values and nullability carefully.
- Type scanner batch state and image inspection/preview results.
- Preserve source path validation, symlink handling, bounded work, image safety checks and read-only originals.
- Keep SQL schema unchanged.

Exit criteria: database-query, BMP, image-format, scanner and analysis tests pass; no DDL or original-image writes are added.

### Phase 4 — Express routes and maintenance commands

Scope: projects, Windows Explorer adapter, server, SQLite import and index batch scripts.

- Convert route dependency and template-context boundaries without changing routes, redirects, form names, HTMX targets or status codes.
- Use native ESM imports with explicit TypeScript extensions.
- Replace CommonJS path assumptions with `import.meta.url`-derived paths.
- Preserve authentication, CSRF/session behavior, restart/manager endpoints and import safety.

Exit criteria: server and maintenance tests pass; server starts on supported Node; local DB-backed startup smoke test passes; shared-hosting commands remain deployable.

### Phase 5 — Browser controllers

Scope: authored browser controllers only.

- Convert source to TypeScript and compile to the exact existing static JavaScript URLs.
- Preserve parser-blocking sidebar and density bootstraps before stylesheets.
- Preserve controller ordering, HTMX integration, event delegation, inspector navigation/zoom, theme, filters, category propagation and URL/history behavior.
- Keep vendored HTMX untouched.
- Allow one documented legacy typing escape only when necessary, with focused behavior coverage and a removal criterion.

Exit criteria: generated browser output is reproducible; browser-contract tests pass; desktop/mobile interaction, first paint and reload checks pass.

### Phase 6 — React UI

Scope: React entry, components, utilities, Vite config and shadcn-style component contracts.

- Convert JSX to TSX with explicit prop/event/ref types.
- Keep React/Vite and current output names unchanged.
- Do not redesign UI or change component behavior during language migration.

Exit criteria: UI typecheck/build pass; `static/ui/` is synchronized; keyboard, form and responsive behavior are preserved.

### Phase 7 — Full regression, documentation and review

- Ensure every first-party executable JS/JSX file is converted or explicitly justified; vendor code and build/config glue may remain JS.
- Run `npm ci`, typechecks, all tests, browser build, Vite build and whitespace/diff checks.
- Review generated assets and verify workflow writes only expected outputs.
- Update AGENTS, PRODUCT, DESIGN, README and design brief for TypeScript source ownership and runtime requirements.
- Independently review startup, script ordering, type escapes, data precision and behavior compatibility.
- Open one PR to `main`; do not merge until CI and required local/manual checks are reviewed.

## Explicit non-goals

- No ORM, API framework, routing/state rewrite, backend bundler or production TypeScript loader.
- No schema migration, feature work, UI redesign, CSS rewrite, Nunjucks rewrite, HTMX replacement or tray-manager port.
- No broad refactoring merely to satisfy the compiler; type at real boundaries and isolate legacy seams.

## Verification record

- Connected GitHub integration has repository push/admin permission.
- Baseline `main` commit observed: `ce752fc012785bd6cb3ce046df499102957d9960`.
- Existing migration head audited: `chore/full-typescript-migration`, head `23d192aa5474c874c467dc0c7c1b4bb1108af715`.
- Compare: 30 commits ahead, 0 behind.
- Workflow runs reported successful: CI run #146 and Folio Manager Build run #99.
- Not performed here: local Windows startup, live MariaDB run, shared-hosting smoke test, interactive browser visual tests, or independent local `npm ci && npm run check`.

## Adoption note

This audit branch documents the strategy only. The actual source conversion remains in PR #68 and must be brought into one reviewed integration PR, not duplicated here.