# Folio test-quality audit

**Status (reconciled 2026-12-03):** Initial inventory complete; browser coverage substantially expanded through PRs #158 and #160–#171; native Windows manager/build retirement was completed in PR #177; live gallery filter-request assertions merged in PR #225; roadmap-contract coverage was extended in PR #228 for backup/restore guidance and owner-reported completion. Source-test cleanup remains incremental.
**Repository baseline:** `main` at `0a58fe5ac76eef65116389d7ce38c41ca0da87de` (PR #229 merged)
**Scope:** Regression-test quality, platform coverage, and practical UI interaction coverage. This is a focused inventory, not a claim that every test or historical Actions run has been exhaustively classified. The [master roadmap](../roadmap/MASTER-ROADMAP.md) records how this work relates to the Folio product phases.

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
- Grayscale shortcut decisions: `tests/grayscale-preview.test.ts`

These tests are generally stable under refactoring because they exercise exported behavior instead of depending on the spelling or layout of implementation code.

### 2. Integration and platform tests

- `tests/runtime-smoke.test.ts` exercises the real Node server, MariaDB indexing, image analysis and preview endpoints, transactional SQLite import/rollback, and the Chromium browser matrix. It is enabled explicitly with `FOLIO_RUNTIME_SMOKE=1` in the Linux MariaDB job.
- The `Runtime smoke tests` workflow has two Linux jobs: MariaDB-backed application/index/import/browser coverage and a Docker Compose deployment smoke covering authentication, storage/network boundaries, backup/restore, and catalog path mapping.
- The Windows launcher and Explorer runtime job was removed in PR #150 after the move to Docker Compose. The native Windows Folio Manager application/runtime and its build workflow were retired in PR #177; neither is an active workflow or supported application deployment path.

### 3. Source, template and stylesheet contract tests

Several test files inspect source text, Nunjucks markup, CSS declarations or generated asset entrypoints. Examples include:

- `tests/gallery-filter-controls.test.ts`
- `tests/inspector-project-picker.test.ts`
- `tests/notifications.test.ts` (remaining notification module-delegation contract)
- `tests/sidebar-first-paint.test.ts`, `tests/sidebar-simplification.test.ts`
- `tests/project-workspace.test.ts`, `tests/source-manager-workspace.test.ts`, `tests/settings-workspace.test.ts`
- `tests/typescript-migration.test.ts`

These are not all automatically low-value. Some protect cross-file contracts (for example, accessible attributes, generated asset entrypoints, mounted-library validation, or focus-return wiring) that current pure tests cannot observe. The weakness is brittleness: a harmless refactor or equivalent markup/CSS change can fail a literal-string assertion without changing user behavior.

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

## UI interaction coverage

The package uses Node's built-in test runner for unit and runtime tests. Playwright 1.65.1 is now a pinned development dependency for a narrow Chromium integration check in the existing Linux/MariaDB runtime-smoke job. The current VM-based bootstrap tests remain useful for simple first-paint scripts, but are not a substitute for a browser.

Chromium now exercises the mobile sidebar's open state, initial focus, workspace inertness, background scroll lock, Escape/backdrop closing, the drawer's own close button, focus restoration and desktop-breakpoint recovery. Visual review and broader keyboard traversal remain manual.

Chromium also exercises the global-search shortcuts through actual keyboard input: `/` and `Ctrl+K` focus and select the search field, typing in the search field remains ordinary text input, Alt-modified shortcuts do not steal focus, and slash closes an open mobile drawer before focusing search. Composition and repeat flags are covered by dispatching keyboard events with those browser event states because they cannot be reliably generated with an ordinary Playwright key press. The corresponding source-string guard test was removed.

The workspace-controls toolbar is covered through Chromium's accessibility tree and real interactions. The test finds the labelled `Workspace controls` group, verifies all three action buttons and their placement after global search, toggles grayscale and light/dark appearance while checking their pressed/label state, and opens/closes the native notifications popover while checking its expanded state. This replaces the former source-string toolbar grouping assertion.

The remaining sidebar CSS-source contract was replaced with rendered Chromium assertions rather than deleted without equivalent coverage. The browser checks the toolbar group's flex alignment and separator, the mobile drawer's hidden/visible states, the full-viewport backdrop's display and accessibility attributes, the mobile-only drawer close control across the desktop breakpoint, the background scroll lock, and the 28px project action alongside the existing 40px collapsed navigation-row checks. The former template-only sidebar structure contract is now covered by rendered Chromium DOM assertions for the sidebar target, close affordance, and the backdrop's direct sibling position and semantics; `tests/sidebar-navigation.test.ts` is no longer needed.

The density selector now has a dedicated MariaDB-backed Chromium interaction check: all three choices are activated through the visible control, the pressed/selected accessibility state and page-level density state are verified, and the final choice is confirmed in local storage after a full reload. The existing pure first-paint state tests remain as unit coverage for invalid values and storage failures; this browser check covers the integration between the React control, page-level controller, and early-load preference script.

The desktop inspector's wrapper/header/content contract is verified in Chromium: the wrapper is a direct child of the dialog, computed flex styles allow it to fill the remaining height, the header and content share exact vertical boundaries, and preview/details fill the two-column row. This rendered geometry replaces the former source-markup and source-CSS wrapper test. The matrix also verifies the effective desktop dialog height cap and preview/details geometry, plus viewport containment; these rendered outcomes replace the remaining `desktop inspector content fills its dialog while the preview and details rail stay bounded` source-CSS test in `tests/inspector-project-picker.test.ts`. That source test asserted an earlier 94dvh declaration which is overridden by the final 90dvh/900px desktop cap, alongside grid and preview sizing declarations now observed through computed layout and measured bounds. The responsive Chromium matrix now covers seven viewport profiles (desktop, laptop, tablet portrait, small-tablet portrait, mobile portrait/landscape, and narrow mobile). It verifies the Settings Libraries layout's computed grid track count is exactly one at every profile, replacing the source-CSS assertion for that rule; the separate source guard against retired server-section styles remains. For the inspector it asserts the rendered stacked flex direction, preview-before-details order, independently scrollable details and inset dialog bounds at widths up to 760px; the 700×900 profile exercises the small-tablet breakpoint, while 390×844 and 320×568 exercise the full-viewport narrow-mobile override. These computed browser checks replace the source-CSS mobile stacked-inspector assertion. The same matrix opens and closes the real Gallery Filters disclosure at every profile and verifies keyboard focus returns to its trigger. At the mobile and small-tablet widths it also checks the rendered backdrop and sheet have fixed positioning and cover the actual viewport, while desktop profiles confirm that the mobile backdrop stays hidden. These computed Chromium assertions replace the former CSS-source test for the mobile filter sheet and backdrop in `tests/gallery-filter-controls.test.ts`. The opened Filters panel also verifies the rendered Shape and dimensions fieldset contains the Orientation label with the combined `screen_rotation_alt` icon and its accessible radio group. This replaces the source-template assertion for orientation icon placement; the rendered structure is checked across all seven viewport profiles. On the desktop profile it also verifies the filter-count badge is absent with no active groups and displays the correct grouped count after applying orientation, format and dimensions. This rendered route check replaces the source-template assertion for the Filters trigger count; `tests/gallery-filters.test.ts` continues to test the pure count calculation. A separate desktop Chromium interaction now exercises the complete shared filter form through the live HTMX request: all filter groups are populated, selected palette colours become successful hidden form controls, the search/category/sort context is retained, an invalid unfinished HEX draft does not block Apply, every populated filter parameter reaches `/gallery`, and the returned gallery restores the selected state. The same interaction then activates the rendered Reset link, verifies the actual request contains only search, category and sort, and confirms the live fragment clears all filter groups and collapses the disclosure while retaining the other context. This replaces the source-template assertions for the complete shared filter form and Reset URLs in `tests/gallery-filter-controls.test.ts`. The request contract now compares every submitted field's full value list and the complete query-key set, so duplicated hidden mirrors and unexpected fields fail the live browser test. This also replaces the former hidden-field exclusion-list source assertion; the other source assertions in that file remain unchanged. The behavioral conversion merged in [PR #225](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/225), with the exact-head application, MariaDB/Chromium, Docker Compose and full-history secret-scan evidence recorded in the development checkpoint.

The documentation-contract test in [PR #228](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/228) checks that the master roadmap records the owner-reported catalog/image backup-and-restore status and that the Docker operator guide contains the Windows Robocopy and Linux rsync image-library procedures. This is a documentation-presence contract only; it does not execute host commands or independently verify the owner's local backup.

PR #229 now implements the gallery toolbar/sidebar-control refinement as a cross-phase change. The MariaDB/Chromium runtime verifies separate desktop-collapse/mobile-menu placement, 36px category/sort/density/grid controls, the 40px Filters trigger, 44px circular top-bar controls, 86px fine-pointer and 92px coarse-pointer collapsed-sidebar geometry, and the mobile drawer/focus behavior. The generated JavaScript bundle was synchronized through workflow 47105569461. Owner-authored head `66de633` passed application CI, MariaDB/Chromium, Docker Compose and full-history secret scan after the generated bundle was synchronized through workflow 47105569461. This checkpoint/plan reconciliation creates a newer head and its exact-head checks must rerun. Human screenshot/device/screen-reader acceptance remains separate and is not claimed.

Server-backed scan-progress and inspector recovery coverage:

The scan-progress path is now exercised through the real running app and its browser polling lifecycle. Chromium loads the actual gallery page while the disposable MariaDB scan row reports an active scan, then waits for the app's normal polling `fetch` request with `HX-Request: true`. The test lets that request reach the real `/gallery` route, asserts the server-rendered `#content-region` fragment contains the updated progress, and verifies the browser synchronizes the history and toast copies under the same notification ID. A second real poll observes the completed scan row and verifies the same notification transitions to the completion message. No source nodes are inserted by the test and no synthetic `htmx:afterSwap` event is dispatched.

The test holds the app's named MariaDB scan lock while changing only the disposable runtime fixture's `scan_state` row. This prevents the background scanner from consuming the controlled progress states; the row is restored to the one-image completed state before the lock is released.

The same browser scenario now opens the actual notification popover after scan completion, focuses Clear all, activates it with Enter, and verifies the history and toast entries are removed, the empty state becomes visible, and keyboard focus moves to that empty state. This replaces the former source-string focus-restoration assertion in `tests/notifications.test.ts`.

The inspector preview and details semantic surface contract is also asserted through their actual computed background colors in Chromium under both themes, replacing the former source-CSS token/selector assertion. The inspector's historical 28px preview grid is now asserted through computed browser styles in both light and dark themes, including its two gradient layers. This replaces the source-CSS grid assertion with the actual rendered grid size. The inspector image-error path is covered by Chromium for both timing cases. One browser page aborts a pending thumbnail request and verifies the accessible unavailable state and disabled zoom controls, then reloads the valid preview and verifies zoom-in, zoom-out and Fit recover. A second page holds the app controller script until a real thumbnail 404 has completed and the image reports `complete` with no intrinsic dimensions; after the controller initializes, the same accessible fallback and disabled controls are verified. This replaces the former source-string assertions for runtime wiring and the already-completed failure branch. The pure state-classifier unit cases remain.

The inspector project picker now has MariaDB-backed Chromium coverage: the rendered project row receives its generated project colour, Add opens the popover below the trigger without overflowing the viewport, search and the no-results state work, and the real add/remove endpoints update the option's action and accessible name. Escape closes the picker and restores focus to Add. This replaces the former source assertions for popover placement and project-ID colour hooks; the pure project-colour helper tests and unrelated inspector layout contracts remain.

The scan-progress copy update retains its focused executable seam in `client/notifications.ts`. Its tests exercise both history and toast copies, determinate-value clamping, indeterminate reset (removing stale values), accessible value text, and invalid-value recovery. PR #161 added a real MariaDB/Chromium test for the visible-folder progress path from the rendered gallery fragment through both notification copies and completion. The duplicate source-string test for the same template/controller linkage was therefore removed from `tests/notifications.test.ts`; its separate module-delegation contract remains; keyboard clear-all focus restoration is now verified through the real MariaDB/Chromium interaction.

**Playwright placement:** keep browser tests in the Linux/MariaDB runtime-smoke job, which already starts the real app against a disposable database. The general CI job does not start the server or database. Pin the Playwright package in the npm lockfile, cache the Chromium browser payload by lockfile hash, and install only Chromium plus its system dependencies. Keep the browser suite narrow and extend it incrementally; do not replace it with a large hand-written DOM emulator.

## Portability and flakiness candidates

- The MariaDB-backed Chromium job and Docker Compose deployment job provide the active runtime coverage. The Windows launcher/Explorer runtime job was retired in PR #150, and the native Windows Folio Manager build/runtime path was removed in PR #177. The active application runtime and verification matrix is Linux/Docker only.
- The runtime-smoke ephemeral-port race identified in the initial audit was addressed in PR #117 by letting the OS assign the application port and reading the bound port from `httpServer.address()`. A follow-up in PR #118 corrected a variable-shadowing regression so all test-side MariaDB connections continue using `DB_PORT`, while HTTP requests use the assigned application port. The final Linux/MariaDB integration and Windows runtime jobs passed on the fix branch.
- Timeouts in the runtime smoke test are bounded and accompanied by process/database cleanup. Do not adjust them without run-duration evidence.
- No test has been labelled flaky or removed in this first pass: the repository's current source inventory alone does not establish a flake rate. Use Actions history and repeat-run evidence before making that classification.

## Next steps

1. Continue converting source-coupled tests only where a meaningful executable seam already exists; keep source contracts that protect a real invariant when no executable seam is appropriate.
2. Keep inspector geometry/navigation and preview-state unit tests; Chromium now covers image error timing, accessible fallback, zoom recovery, project picker interactions, sidebar/search/toolbar flows, Filters focus restoration and density persistence.
3. Preserve the MariaDB/Chromium and Docker Compose runtime jobs. Do not reintroduce Windows launcher/Explorer or native manager build/runtime workflows unless a new product requirement is explicitly accepted.


## Reference-inspired search and card presentation (2026-12-03)

The active refinement adds source and MariaDB/Chromium runtime coverage for the global search pill and its circular accessible submit action, theme-aware circular neutral hover for icon-only controls, and a single category pill over each image preview. The card filename and file-type caption are removed from visible presentation; the filename remains in the image link's accessible name and image alt text, with full metadata in the inspector. Screenshot/device review remains a manual acceptance item.


### Verification result for the 2026-12-03 reference-inspired refinement

All four required latest implementation-head gates passed on `c94bdbf012434b3731c8be9365dcd2ba5f13b817`:
[application CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47161117623),
[MariaDB/Chromium runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47161117567),
[Docker Compose smoke](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47161117567/job/144448542415), and
[full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47161117532).
The Chromium test also verifies that both the filename and category are present in the card link's accessible name while only the category pill is visually rendered. Human screenshot/device acceptance remains open.
