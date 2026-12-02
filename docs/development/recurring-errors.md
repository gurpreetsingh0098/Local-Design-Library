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
