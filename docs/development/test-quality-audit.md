# Folio test-quality audit

**Status:** Initial inventory completed; Phase 3 improvements are in progress
**Repository baseline:** `main` at `56b560510072789cef228568f91af16bffbe99bc`
**Scope:** Regression-test quality, platform coverage, and practical UI interaction coverage. This is a focused inventory, not a claim that every test or historical Actions run has been exhaustively classified.

## Test categories

### 1. Behavior-oriented unit tests

The strongest existing coverage tests pure behavior through exported functions, with concrete inputs and expected outputs:

- Gallery filter normalization, SQL predicate construction, serialization and active-group counting: `tests/gallery-filters.test.ts`
- Filename normalization and search query construction: `tests/search.test.ts`
- Colour conversion, palette extraction and malformed pixel-buffer handling: `tests/color-space.test.ts`, `tests/visual-analysis.test.ts`
- Image decoding and preview safety: `tests/bmp-decoder.test.ts`, `tests/image-formats.test.ts`
- Scan progress calculation and notification-copy synchronization: `tests/scan-progress.test.ts`, `tests/notification-progress.test.ts`
- Inspector pan limits, zoom anchoring, navigation edge zones and keyboard direction: `tests/inspector-geometry.test.ts`, `tests/inspector-navigation.test.ts`
- Inspector preview loading/available/failed state: the pure cases in `tests/inspector-preview-fallback.test.ts`
- Session/CSRF and flash-message behavior: `tests/session.test.ts`
- Windows Explorer argument construction and grayscale shortcut decisions: `tests/windows-explorer.test.ts`, `tests/grayscale-preview.test.ts`

These tests are generally stable under refactoring because they exercise exported behavior instead of depending on the spelling or layout of implementation code.

### 2. Integration and platform tests

- `tests/runtime-smoke.test.ts` exercises the real Node server, MariaDB indexing, image analysis and preview endpoints, plus transactional SQLite import/rollback. It is enabled explicitly with `FOLIO_RUNTIME_SMOKE=1`.
- `tests/windows-runtime.test.ts` covers the Windows launcher version gate and supervised restart behavior; the Explorer integration is separately enabled with `FOLIO_RUN_EXPLORER_INTEGRATION=1`.
- `Runtime smoke tests` runs MariaDB integration on Linux and launcher/Explorer checks on Windows. Keep this split: Windows behavior is not covered by a Linux-only test run.

The Windows job also runs `npm run check:update`, which overlaps the general regression suite. This currently provides an additional Windows execution of the portable tests, not just duplicated coverage. Do not remove it without evidence that the platform run is unnecessary or too costly.

### 3. Source, template and stylesheet contract tests

Several test files inspect source text, Nunjucks markup, CSS declarations or generated asset entrypoints. Examples include:

- `tests/gallery-filter-controls.test.ts`
- `tests/inspector-project-picker.test.ts`
- `tests/inspector-preview-fallback.test.ts` (DOM wiring assertions)
- `tests/notifications.test.ts`
- `tests/sidebar-navigation.test.ts`, `tests/sidebar-first-paint.test.ts`, `tests/sidebar-simplification.test.ts`
- `tests/project-workspace.test.ts`, `tests/source-manager-workspace.test.ts`, `tests/settings-workspace.test.ts`
- `tests/folio-manager-update.test.ts`, `tests/typescript-migration.test.ts`

These are not all automatically low-value. Some protect cross-file contracts (for example, accessible attributes, generated asset entrypoints, required launcher validation, or focus-return wiring) that current pure tests cannot observe. The weakness is brittleness: a harmless refactor or equivalent markup/CSS change can fail a literal-string assertion without changing user behavior.

Policy for the audit:
1. Prefer a behavior test through an exported function or public runtime boundary when a suitable seam exists.
2. Keep a narrowly scoped contract assertion when it protects an important integration invariant and no practical runtime seam exists.
3. Avoid large regexes that couple unrelated behavior to exact source ordering or formatting.
4. Do not delete an assertion merely because it reads source; first identify the invariant it protects and what would detect a regression instead.

## First improvement: gallery filter state

PR #116 replaces the source-heavy `tests/gallery-filter-state.test.ts` checks with tests against `client/gallery-filter-state.ts`.

The tested behaviors are:
- only recognized filter fields are collected from form data;
- repeated filter values are preserved;
- category navigation keeps its destination category, search and sort context while appending current filters;
- canonical locations remove filter parameters but preserve search, category, sort and hash;
- a missing filter form produces an empty state.

The browser controller now uses the same helpers for filter collection, category-link parameter appending and legacy URL cleanup. The existing ephemeral-state design is unchanged: filter values are carried in the live page's hidden state form for in-app category navigation, not stored as durable preferences.

## Generated browser asset hygiene

The `build:client` command now removes orphaned generated JavaScript from `static/js/` before TypeScript emits the current browser controllers. It preserves the vendored `htmx.min.js` and non-JavaScript assets. This prevents deleted or renamed TypeScript modules from remaining in the shipped output indefinitely; the generated-assets workflow performs the cleanup and commits the resulting output.

## UI interaction coverage: current limitation

The package uses Node's built-in test runner and has no installed Playwright, Puppeteer or jsdom dependency. The current VM-based bootstrap tests are useful for simple first-paint scripts, but they are not a substitute for a browser.

Areas where source contracts remain until a real interaction harness is justified:
- mobile sidebar opening/closing, workspace inertness, Escape/backdrop behavior and focus restoration;
- end-to-end propagation of live scan progress from the HTMX-updated source into the notification history and toast lifecycle;
- inspector image-error handling, accessible unavailable state and zoom-control recovery.

The scan-progress copy update now has a focused executable seam in `client/notifications.ts`. Its tests exercise both history and toast copies, determinate-value clamping, indeterminate reset (removing stale values), accessible value text, and invalid-value recovery. The DOM lookup and HTMX lifecycle still need browser-level coverage.

**Playwright decision:** the dependency and lockfile currently contain no Playwright, Puppeteer or jsdom. The most coherent place for a real browser suite is the Linux/MariaDB runtime-smoke job, because it already starts the real app against a disposable database; the general CI job does not start the server or database. Keep the first browser scope narrow (mobile sidebar keyboard/backdrop/focus behavior, then HTMX scan-progress propagation and inspector recovery). Defer adding Playwright until the lockfile can be generated and validated with the repository's pinned Node/npm toolchain and the browser install/runtime cost can be measured in Actions. Do not replace it with a large hand-written DOM emulator or claim live browser coverage in the meantime.

## Portability and flakiness candidates

- The Linux/MariaDB and Windows jobs provide actual OS separation; retain platform-specific tests and avoid assuming Windows path/process behavior from Linux.
- The runtime-smoke ephemeral-port race identified in the initial audit was addressed in PR #117 by letting the OS assign the application port and reading the bound port from `httpServer.address()`. A follow-up in PR #118 corrected a variable-shadowing regression so all test-side MariaDB connections continue using `DB_PORT`, while HTTP requests use the assigned application port. The final Linux/MariaDB integration and Windows runtime jobs passed on the fix branch.
- Timeouts in the runtime smoke test are bounded and accompanied by process/database cleanup. Do not adjust them without run-duration evidence.
- No test has been labelled flaky or removed in this first pass: the repository's current source inventory alone does not establish a flake rate. Use Actions history and repeat-run evidence before making that classification.

## Next steps

1. Continue converting source-coupled tests only where a meaningful executable seam already exists.
2. Evaluate Playwright setup as a focused addition to the Linux/MariaDB runtime-smoke job; validate lockfile generation, browser installation time and repeatability before enabling it.
3. Prioritize live mobile-sidebar accessibility interactions, followed by HTMX scan-progress propagation and inspector preview recovery.
4. Keep inspector geometry/navigation and preview-state unit tests; improve only missing behavior cases rather than duplicating existing coverage.
5. Preserve Linux/MariaDB and Windows verification until evidence supports reducing overlap.
