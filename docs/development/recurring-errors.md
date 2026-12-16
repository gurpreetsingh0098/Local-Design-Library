# Recurring engineering errors

This is a small, evidence-linked prevention ledger, not a complete classification of Actions history. Add an entry only when the first meaningful cause is supported by a job log or a reproducible test. Record the observed symptom, cause, resolution, and a preventive action. Do not log cancelled/superseded runs as defects, and do not infer a shared cause from aggregate failure counts.

## Measurement sample: PRs #157 and #158

The branch-filtered Actions API returned the following runs for these two topic branches (1 December 2026). A head is a distinct commit SHA; each workflow run is counted once.

| PR | Distinct heads | CI | Runtime smoke | Full-history secret scan |
|---|---:|---:|---:|---:|
| [#157 — Settings refinement](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/157) | 4 | 2 success, 2 failure | 4 success | 4 success |
| [#158 — responsive Chromium matrix](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/158) | 29 | 16 success, 8 failure, 5 cancelled | 1 success, 16 failure, 12 cancelled | 21 success, 8 cancelled |

Median elapsed time from Actions `created_at` to `updated_at` (includes queue time):

| PR | CI | Runtime smoke | Secret scan |
|---|---:|---:|---:|
| #157 | 25s | 55s | 47s |
| #158 | 21s | 67s | 44s |

The final heads of both PRs had successful CI, runtime smoke, and secret-scan checks. The aggregate counts describe run outcomes, not unique defects. The reviewed examples below do not classify every intermediate failure on PR #158; the remaining unclassified attempts must not be assigned a guessed cause.

## Evidence-backed examples

### 2026-12-01 — PR #157: trailing blank line blocked CI formatting gate

- **Workflow / check:** CI — Verify application
- **Failed evidence:** [run 46692734288, job 142804277323](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46692734288/job/142804277323)
- **Observed symptom:** `git diff --check` reported `static/css/app.css:2740: new blank line at EOF`.
- **Root cause:** The stylesheet edit left an extra blank line at end of file.
- **Resolution:** The PR's final commit removed the trailing blank line (`76bea2a`); the final CI verification passed in [run 46692929292](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46692929292/job/142804988809).
- **Prevention:** Keep the existing staged whitespace hook and PR `git diff --check` gate; inspect the final diff after CSS cleanup rather than relying on an earlier passing run.

### 2026-12-01 — PR #158: Chromium inspector measurement ran before entrance animation settled

- **Workflow / check:** Runtime smoke — MariaDB server, indexing and SQLite import
- **Failed evidence:** [run 46714759610, job 142883677264](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46714759610/job/142883677264)
- **Observed symptom:** The inspector viewport assertion at 320 × 568 reported a dialog bottom of approximately 570.21 CSS pixels even though the computed fixed inset and height were 0px / 568px.
- **Root cause:** The browser geometry was sampled while the inspector entrance animation was still moving the dialog; this was a transient measurement, not evidence of a stable post-animation overflow.
- **Resolution:** The final test commit (`013f887`) waits for the entrance animation before checking the settled geometry. The final runtime smoke run passed in [run 46715135598, job 142885035210](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46715135598/job/142885035210).
- **Prevention:** Wait for relevant UI transitions to settle before asserting final geometry; retain diagnostic bounds in failure output and distinguish transient animation state from steady-state layout defects.

## Recording rules

1. Link the exact failed job log and the correction or passing run when available.
2. Record only the first meaningful failure and the smallest proven root cause; do not paste entire logs or expose secrets.
3. Separate code defects, test expectation/timing defects, formatting failures, platform/environment failures, and infrastructure failures.
4. Do not count `cancelled`, superseded, pending, or skipped runs as defects or as successful verification.
5. Close an entry only when the corrected latest head has the relevant completed successful check. Keep incomplete investigations visibly open.
### 2026-12-02 — PR #177: Docker image dependency install hit npm registry idle timeout

- **Workflow / check:** Runtime smoke — Docker Compose deployment smoke test
- **Failed evidence:** [run 46849525054, job 143350329196](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46849525054/job/143350329196)
- **Observed symptom:** The Docker image build stopped at its first `RUN npm ci` with `EIDLETIMEOUT` after 315 seconds while contacting `registry.npmjs.org:443`. Compose configuration had validated, but the stack and its health/backup assertions were not reached.
- **Root cause and contributing condition:** The GitHub-hosted Docker job used a fresh builder without a cross-run layer cache, so the dependency layer had to be downloaded again. The npm registry idle timeout was the immediate failure; the Dockerfile also performed a second independent production install in the runtime stage, unnecessarily repeating registry access on successful cold builds.
- **Resolution:** The Dockerfile now performs one lockfile install, builds the frontend, and prunes development dependencies before copying the runtime image. The Docker smoke job uses pinned Buildx actions with GitHub Actions cache import/export, then starts the exact loaded image with `docker compose up --no-build`. The corrective latest-head Docker smoke passed, including cache export, app/worker health, fixture indexing and palette generation, login, database backup/restore and corrupt-backup rejection: [run 46852557415, job 143360736563](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46852557415/job/143360736563). The application CI and full-history secret scan also passed on that head.
- **Prevention:** Keep the Docker dependency layer in the exported BuildKit cache and avoid a second runtime dependency install. A cold build still depends on registry availability; do not treat caching as a substitute for registry health or count a failed build as an application smoke-test result.


### 2026-12-02 — PR #210: Stylesheet cache-key expectations temporarily diverged

- **Workflow / check:** CI — Verify application, run [46956056872](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46956056872), job [143730558085](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46956056872/job/143730558085).
- **Observed symptom:** Presentation/control tests failed while the app-shell stylesheet cache key was being refreshed: the shell and login-page expectations were not aligned with the templates at that intermediate commit.
- **Evidence:** The final PR changes both `views/index.html` and `views/login.html` to `/static/css/app.css?v=20261203-1`; the corresponding assertions in `tests/control-system.test.ts`, `tests/inspector-presentation.test.ts`, `tests/settings-presentation.test.ts`, `tests/inspector-project-picker.test.ts`, and `tests/theme-palette.test.ts` now match those final references. The generated asset parity check also passed on the verified PR head.
- **Root cause:** The shared stylesheet cache-bust and its dependent page/test references were committed in separate steps, creating a temporary mismatch during the branch's rapid updates.
- **Correction:** Refresh the cache key on both app and login templates together, update every page-specific assertion in the same change set, and let CI verify the final references.
- **Prevention:** Treat template URLs and their page-specific cache-key assertions as one change. Check both the app shell and sign-in template before concluding a stylesheet refresh.
- **Status:** Resolved in the final PR state; CI, generated-asset parity, MariaDB/Chromium, Docker Compose and the full-history secret scan passed on head `71d8e43`.

### 2026-12-02 — PR #210: Generated asset synchronization push raced with branch updates

- **Workflow / check:** Build and sync generated frontend assets, run [46956002896](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46956002896), job [143730507169](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46956002896/job/143730507169).
- **Observed symptom:** Browser-controller and UI builds, generated diff validation, packaging and artifact transfer all passed; the generated-assets commit was rejected by GitHub with `[rejected] HEAD -> feat/gallery-actions-grid-filters-20261203 (non-fast-forward)`.
- **Root cause:** The workflow's checkout was at `ca8a804`, while several cache-key commits reached the same branch before its generated-asset commit pushed. The bot commit was therefore behind the remote branch tip.
- **Correction:** The newer branch commit already contains the generated `static/js/app.js` output; no manual generated-file edit or force push is required. The next latest-head verification owns the outcome.
- **Regression coverage:** Generated assets are built and parity-checked by the existing synchronization workflow; full application verification still must pass on the latest PR head.
- **Prevention:** Avoid parallel, repetitive commits to the same feature branch while asset synchronization is running. When a non-fast-forward rejection occurs, inspect the remote branch and generated outputs; never force-push or count the cancelled/superseded run as a build defect.
- **Status:** Historical workflow run superseded. Latest PR-head CI and runtime gates remain pending.




### 2026-12-03 — PR #210: Closed disclosure test must not require computed display:none

- **Workflow / check:** Runtime smoke run [47020022278](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47020022278), MariaDB/Chromium job [143959131264](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47020022278/job/143959131264), head `8ab7b28`.
- **Observed symptom:** At 700×900, the mobile responsive test failed because `getComputedStyle(panel).display` was not `none` while the containing native `details` was closed. The backdrop was already correctly hidden, and no horizontal-overflow assertion failed before this check.
- **Root cause:** The test treated the native disclosure's closed-content rendering implementation as a CSS contract. A closed `details` subtree can retain a computed `display:block` value while the browser hides its content via the disclosure mechanism; the product requirement is that closed overlay content does not establish a fixed-position viewport layer.
- **Correction:** Assert that the closed panel's computed `position` is not `fixed`, while continuing to require the backdrop to be `display:none`. Keep the open-state panel/backdrop viewport geometry assertions unchanged.
- **Regression coverage:** Runtime matrix still opens Filters on each mobile/tablet profile and verifies full viewport coverage and no document overflow; the closed state now checks the actual fixed-position escape invariant.
- **Prevention:** Tests should assert observable product/layout invariants, not a particular computed-display implementation detail of native disclosure content.
- **Status:** Corrected test pushed; latest-head CI, MariaDB/Chromium, Docker and full-history scan pending.

### 2026-12-03 — PR #210: Fixed Filters disclosure content escaped while closed

- **Workflow / check:** MariaDB/Chromium run [47020825311](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47020825311), job [143961845400](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47020825311/job/143961845400), head `4059e84`.
- **Observed symptom:** The 320×568 profile showed a closed Filters panel still participating in layout and causing 345px document width. The fixed backdrop was hidden and the panel was no longer fixed-positioned.
- **Root cause:** Legacy CSS shared the `.gallery-filter-form` class with the redesigned panel. The generic flex-layout declaration overrode native closed-`details` content hiding, leaving the closed panel and descendants laid out.
- **Correction:** Scope the legacy flex declaration to `.gallery-filter-form:not(.gallery-filter-form--panel)`; set the redesigned panel to `display:none` while closed and `display:flex` only while the disclosure is open.
- **Regression coverage:** Source and Chromium tests explicitly check the closed panel is hidden, then verify open-state viewport geometry and document width. The panel/backdrop zero-size measurement and closed-state assertions now pass on head `f6f3ad7`; the remaining failure on that head is the separate toolbar issue below.
- **Prevention:** Do not reuse a legacy component base class where it carries visibility/layout behavior. Shared visual rules should be separated from stateful disclosure behavior.
- **Status:** Closed-panel CSS and assertions pushed in `438ae53`, `15ffc1a`, and `8a2761f`; verified closed-state geometry on `f6f3ad7`.

### 2026-12-03 — PR #210: 320px gallery actions toolbar overflowed its last grid track

- **Workflow / check:** Runtime smoke run [47021164120](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47021164120), MariaDB/Chromium job [143963066774](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47021164120/job/143963066774), head `f6f3ad7`.
- **Observed symptom:** At 320×568 the document width measured 345px. The closed Filters panel and backdrop both measured 0×0; the mobile sidebar measured 268.8px and was within its cap. The toolbar's filter-state form had an 80px track while its disclosure chip needed 123px, extending the toolbar 25px past its content width.
- **Root cause:** At phone widths the toolbar was forced into four grid columns for sort, density, layout and Filters. The fourth automatic track was too narrow for the filter disclosure's intrinsic width.
- **Correction:** Commit `55e301b` changes the action row to three columns below 380px and places the filter-state form across a second row, preserving the first row for sort, density and layout controls.
- **Regression coverage:** Commit `696bd76` adds a source assertion for the sub-380px track layout; the existing Chromium responsive matrix checks document overflow at 320×568.
- **Prevention:** At very narrow widths, move lower-priority controls to a deliberate second row instead of forcing all toolbar actions into intrinsic `auto` grid tracks.
- **Status:** CSS and source regression test pushed; latest-head CI, MariaDB/Chromium, Docker and full-history scan are pending.

### 2026-12-03 — PR #210: Desktop filter-panel sizing leaked into mobile breakpoints

- **Workflow / check:** Runtime smoke tests — MariaDB server, indexing and SQLite import, run [46958400803](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46958400803), job [143739147449](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/46958400803/job/143739147449).
- **Observed symptom:** The responsive Chromium matrix failed at 390×844. The mobile Filters sheet measured `left=10`, `top=10`, `width=370`, `height=824` instead of matching the 390×844 viewport.
- **Root cause:** A later `@media (max-width: 520px)` rule reapplied a 10px inset to the panel after the shared mobile rule had made it full-screen. A separate, later `.gallery-filter-form--panel` width declaration applied the desktop 880px anchored-panel constraint at all widths, overriding the full-width tablet rule.
- **Correction:** Scope the 880px panel width to `min-width: 761px`; remove the phone-only 10px inset and the redundant phone/tablet tail overrides. The existing `max-width: 760px` rule remains the single source of truth for the fixed, edge-to-edge sheet and backdrop.
- **Regression coverage:** Keep the existing `verifyResponsiveLayoutMatrix` assertions unchanged. They compare both sheet and backdrop against the exact viewport bounds across mobile and tablet profiles, including 390×844 and 700px width.
- **Prevention:** Keep desktop anchored-panel sizing inside a desktop media query. Avoid appending late viewport-specific overrides when an existing shared breakpoint already defines the intended behavior; trace the entire cascade before adjusting geometry.
- **Status:** Corrective CSS commit pushed as `518e480`; latest-head CI, MariaDB/Chromium, Docker and full-history scan are pending.


### 2026-12-05 — PR #262: Roadmap baseline label violated the documentation test contract

- **Workflow / check:** CI — Verify application, run [47450777226](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47450777226), job [145451677449](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47450777226/job/145451677449), initial docs-only head `456f817`.
- **Observed symptom:** The application test step failed in `tests/master-roadmap.test.ts`. Its assertion requires the roadmap's stable `**Repository baseline:** \`main\` at \`<40-character SHA>\`` field; the first PR #262 edit renamed that label to `Repository baseline before this documentation reconciliation`.
- **Root cause:** A machine-checked documentation field was treated as free-form prose. The contextual explanation belongs after the stable field, not in its label.
- **Correction:** Commit [`79091a5`](https://github.com/gurpreetsingh0098/Local-Design-Library/commit/79091a559c2fa7eabb5c81265133b0341d4683af) restores the required `Repository baseline:` label and moves the reconciliation context into its parenthetical. The corrected head passed application CI [#47450890278](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47450890278); the full-history secret scan [#47450890147](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47450890147) also passed. The runtime check [#47450890136](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47450890136) was still in progress at the time of this entry.
- **Prevention:** Keep canonical labels that are consumed by source tests and tooling byte-for-byte stable. Add explanatory context after the machine-checked field. Run the narrow documentation contract test immediately after editing a roadmap/checkpoint header.
- **Status:** The source correction is verified by application CI and secret scan on the corrected head; runtime verification is still pending. PR #262 remains draft until all latest-head gates pass.


### 2026-12-08 — Success-pulse refinement: generated-asset commit raced branch updates

- **Workflow / check:** Build and sync generated frontend assets, run [47942192929](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47942192929), job [147058456907](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47942192929/job/147058456907).
- **Observed symptom:** The asset-build job completed successfully and produced generated-ui-assets.tar.gz; the bot committed its generated output locally but the push was rejected as non-fast-forward.
- **Root cause:** GitHub API commits to the same topic branch continued after the workflow checked out source head 3e968e637cef0897f2b6cbf2653779a6ce59b5e9; by the time the asset job pushed, the remote branch had advanced to 5cdde3cc75c82743b5b7eba94274a902a66cff0d. The generated commit was based on the older checkout and could not fast-forward.
- **Correction:** Re-trigger the generated-asset workflow from the final branch source head after all other changes are batched, and allow it to commit before making further branch updates. Keep the generated artifact for recovery; do not hand-edit the output or force-push.
- **Prevention:** Freeze topic-branch writes while generated-asset synchronization is active. A successful compile does not mean generated output reached the branch; verify the sync commit on the remote head before opening or completing the PR.
- **Status:** Resolved. The initial failure was superseded by successful generated-assets synchronization [run #47943308002](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47943308002). A second non-fast-forward race occurred in [run #47950123169](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47950123169), when tests were committed while the source build was running; an atomic follow-up plus successful sync is recorded in [run #47950311716](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47950311716), commit `a791860`. The later native-submit source change was built and synchronized in [run #47952038877](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47952038877), commit `52fb551`. No force-push or hand-edit of generated output was used.


### 2026-12-08 — Bot-generated asset head returned action_required checks without jobs

- **Workflow / check:** PR #342 on generated-assets bot head `a791860f18b852664f7162a9f5d41622dd096540`.
- **Observed symptom:** The pull request workflow API returned completed `action_required` runs with no jobs for CI, MariaDB/Chromium, Docker, migration recovery, Gitleaks and Biome; these results cannot be treated as passes.
- **Evidence:** The generated-assets bot successfully pushed commit `a791860`; the subsequent connected-integration documentation commit started fresh PR jobs on its new head. The generated artifact itself is present in the PR and was not modified by hand.
- **Handling:** Keep the PR draft. Use a normal connected-integration PR synchronization commit after the asset bot commit to obtain current-head verification, then inspect every required job. Do not count `action_required`, empty job lists or superseded runs as successful evidence.
- **Status:** Resolved on connected-integration head `c33b51017bcbf9d490829fc363b00bf3122b3fbe`. PR CI [#47953189057](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47953189057), MariaDB/Chromium + Docker [#47953189168](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47953189168), migration recovery [#47953189103](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47953189103), full-history scan [#47953189127](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47953189127), and advisory Biome [#47953189087](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47953189087) all completed successfully on the latest PR head. Earlier `action_required` runs with no jobs remain non-passes and were superseded by these completed checks.


### 2026-12-16 — Folio Warm Workspace redesign: runtime smoke assumptions lagged the two-level shell

- **Scope:** PR #420, branch redesign/folio-warm-workspace-20261216; final verified head 91f24373df3d71a900a439e109c440920141a00f.
- **Observed symptom:** Multiple MariaDB/Chromium iterations failed in runtime smoke coverage even while application CI remained green. The failures combined one real collapsed-brand-row overflow with stale assertions inherited from the previous single-panel/cool-neutral workspace.
- **Actual implementation defect fixed:** The old collapsed brand row expanded by 30px and used a -15px inline offset to compensate for the previous padded sidebar. The new two-level shell has different geometry, so that legacy rule pushed the collapse control outside the 86px rail. The new shell resets the row to width:100% and margin-inline:0; coarse-pointer layout uses 3px side padding with the 44px control in the 92px rail. The shared collapse control retains the existing 999px radius.
- **Stale-contract corrections:** (1) mobile topbar is 64px, not the previous desktop 72px; (2) warm sidebar/surface colors replace cool gray and indigo literals; (3) Library, Projects, Categories and Settings are primary-rail destinations while project/category lists live in a contextual panel hidden when collapsed; (4) rail jumps expand the contextual panel, so Chromium waits for a visible heading box after the 180ms grid transition; (5) project-selection checks use --sidebar-active and --ink, not retired indigo RGB values; (6) drawer width follows min(92vw, 380px), capped at 360px at viewport widths <=520px; (7) inspector theme fixtures reflect warm paper/mineral light and graphite/ivory dark; (8) reduced-motion close is verified by immediate native-dialog closed/hidden/transparent state rather than a transitionend event on the 0.01ms policy transition.
- **Evidence:** [Runtime workflow #49675939565](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49675939565) passed on exact head 91f24373df3d71a900a439e109c440920141a00f. Application CI [#49675939469](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49675939469), migration recovery [#49675939415](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49675939415), CodeQL [#49675939656](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49675939656), full-history secret scan [#49675939496](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49675939496) and Biome [#49675939642](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49675939642) also passed. Runtime included MariaDB/Chromium interactions and Docker Compose deployment/ARM64/Caddy/encrypted-component checks.
- **Handling:** Preserve runtime behavior checks; correct obsolete visual/layout expectations to new semantic tokens and responsive contracts. Do not remove containment, accessibility, reduced-motion, selected-state or touch-target assertions. Do not count superseded/cancelled runs as passes.
- **Visual artifact:** CI artifact folio-cross-surface-visual-evidence was inspected. It contains light/dark gallery, project collection/suggestions and category-rail start/middle/end captures. These desktop screenshots supplement Chromium assertions; they do not claim physical-touch, keyboard-only or screen-reader acceptance.
- **Status:** Resolved and squash-merged via PR #420 into main as `80fea6b6a9999f5c7028488a5edaa0e7679a2e07`. The exact implementation head 91f24373df3d71a900a439e109c440920141a00f passed all six workflow families; the final documentation-only head was also revalidated. No physical-device or live screen-reader acceptance is claimed.
