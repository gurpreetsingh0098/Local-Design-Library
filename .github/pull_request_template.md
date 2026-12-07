## Summary

<!-- What changed, why it is needed, and the smallest diff sketch / component or call-flow outline that explains it. -->

## Scope and preserved behavior

<!-- State what changed and what deliberately did not change. Call out data-safety boundaries and existing routes/contracts preserved. -->

## Evidence and verification

Fill in the result and link for the latest PR head. Do not mark a gate successful until its completed run is green.

| Gate | Result | Latest-head evidence |
|---|---|---|
| CI — Verify application | Pending | |
| Runtime — MariaDB server, indexing and SQLite import | Pending | |
| Runtime — Docker Compose deployment smoke test | Pending | |
| Security — Scan current files and complete Git history | Pending | |
| Generated frontend assets (when applicable) | N/A / Pending | |

<!-- Include failing-before / passing-after evidence for regressions where useful. State which local commands you actually ran; GitHub API/ChatGPT Web commits do not run clone-local hooks. -->

## Root cause and prevention (bug fixes and regressions)

- **Observed symptom:**
- **Evidence / first meaningful failure:**
- **Root cause:**
- **Correction:**
- **Regression coverage:**

<!-- For feature-only or documentation-only changes, write Not applicable and briefly say why. Do not guess at a root cause. -->

## AI-led review and limitations

| Review area | Result / evidence |
|---|---|
| AI-led complete-diff, design-system and regression review | Pending |
| Automated browser, responsive, theme, keyboard/focus and accessibility-DOM coverage | Pending / N/A |
| Physical touch / live screen-reader observations | Not automatically verified; optional and non-blocking |
| CI artifacts (screenshots/traces), when produced and retrievable | Pending / N/A |

<!-- Do not solicit routine owner review or manual sign-off. Never imply automation verified physical touch hardware or a live screen-reader session. -->

## Risk and rollback

- **Door:** Two-way / One-way
- **Blast radius:**
- **Rollback or recovery:**

## Merge readiness

- [ ] Latest PR head is the one verified; no newer commits are waiting on checks.
- [ ] `Verify application` completed successfully.
- [ ] `MariaDB server, indexing and SQLite import` completed successfully.
- [ ] `Docker Compose deployment smoke test` completed successfully.
- [ ] `Scan current files and complete Git history` completed successfully.
- [ ] Generated frontend assets are present in this PR when frontend sources/build inputs changed; otherwise N/A.
- [ ] Failed checks have been diagnosed from their logs; cancellations/superseded runs are not counted as failures or passes.
- [ ] Bug-fix root cause and regression coverage are recorded, or marked Not applicable.
- [ ] AI-led diff/design/accessibility/regression review is recorded; unverified physical-device or live screen-reader behavior is labeled optional and non-blocking.
- [ ] Any required review threads are resolved; request human approval only when the live branch ruleset explicitly requires it.
- [ ] Relevant product, design, setup, or engineering documentation has been updated.

<!-- Keep this PR in draft until every applicable latest-head gate above is green. Do not weaken branch protection or required checks to merge. -->
