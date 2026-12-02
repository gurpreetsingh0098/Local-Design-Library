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

## Manual checks and limitations

| Manual check | Status (`Run`, `Not run`, `Not applicable`) | Notes / evidence |
|---|---|---|
| Local Docker visual review | Not run | |
| Physical touch-device review | Not run | |
| Keyboard / screen-reader review | Not run | |
| Other task-specific acceptance | Not applicable | |

<!-- CI browser automation is not a substitute for checks requiring a human, physical device, or the owner's local deployment. -->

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
- [ ] Manual checks are explicitly marked Run, Not run, or Not applicable.
- [ ] Review findings and unresolved threads have been addressed or explicitly documented.
- [ ] Relevant product, design, setup, or engineering documentation has been updated.

<!-- Keep this PR in draft until every applicable latest-head gate above is green. Do not weaken branch protection or required checks to merge. -->
