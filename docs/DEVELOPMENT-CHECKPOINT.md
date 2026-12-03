# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Repository baseline

- **Snapshot date:** 2026-12-03
- **Default branch:** `main`
- **Main baseline used for this checkpoint revision:** `339ebaa974ec11a332d363bac7b9cce892d14588`
- **Scope correction completed:** Instagram, Threads, YouTube capture, external-media resolution and visual Timeline work do not belong to Folio. The roadmap/checkpoint reconciliation in [PR #224](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/224) merged as `da74030` after exact-head CI, MariaDB/Chromium + Docker runtime, and full-history secret-scan gates passed. The misplaced implementation and planning were removed in [PR #223](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/223), merged as `8cf79a9`. Its exact head `1c29aa0aba0a0ab0c1e4d2fdacef3fa4e0583caa` passed [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995170), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995221), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995273). The feature is tracked in the Personal Intelligence Ecosystem repository.
- **Persistent Development Continuity Protocol:** merged in [PR #218](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/218) as `dd68bfa`. Its exact latest PR head `910ca02575b00693ebd9406c5a2260e9edba1874` passed all four gates: [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888507), [runtime MariaDB/Chromium](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161266), [Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161672), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888525).
- **Live GitHub reconciliation (2026-12-03):** PR #228 is merged; PR #229 remains an open draft on `docs/reconcile-pr228-20261203`. `main` remains at `339ebaa974ec11a332d363bac7b9cce892d14588`; the latest branch head at this checkpoint is generated-asset sync `9bca83f8b0235ce28d7bc5d3d054919fbe8671eb`, following owner-authored implementation/workflow commit `62d7b82f90503243c58676afe2b6046078ed3c9b`. No open issues were found in the live reconciliation. The earlier source head `d7496aa` passed the four required gates; those results do not carry forward to the new head. Fresh CI, MariaDB/Chromium + Docker Compose, and full-history secret-scan checks must run on the next owner-authored head. Repository auto-merge remains disabled. Always re-query PRs, branches, issues and Actions before resuming.

## Owner-reported local verification and deployment direction

- **Docker catalog and image-library backup/restore — OWNER-REPORTED COMPLETE (2026-12-03):** The owner reports successfully backing up and restoring the MariaDB catalog and original image folders using the previously supplied operator commands. This closes the separate Phase 1 local Docker-host backup/restore drill on owner report. The assistant did not inspect the owner's local files or independently execute the restore. The operator guide now includes explicit independent image-library backup/restore examples for Windows PowerShell/Robocopy and Linux/rsync. The database restore procedure requires both `app` and `worker` to remain stopped for the full restore.
- **Future deployment direction (owner-stated 2026-12-03):** The intended destination is a server accessed over the public internet through a domain name. This is a future target, not the current deployment and not authorization to expose ports, change DNS or configure a production host. Review ADR-001 against this target before Phase 3 implementation; keep its status Proposed until explicitly accepted. Complete the dependent recovery, release and operations gates before public exposure.

## Most recent verified GitHub work

- **Gallery toolbar/sidebar-control follow-up — SOURCE, GENERATED ASSETS AND DOCUMENTATION UPDATED; FRESH GATES PENDING:** [PR #229](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/229) now shows the true category labels, an overflow-aware category rail with edge fades and scroll arrows, one masonry image presentation, visible Roomy/Balanced/Compact density choices, and a Filters pill whose background/border match the density group. The separate grid-layout preference/controller and script include are removed. The sync workflow now deletes stale generated JS/UI before extracting fresh assets; generated cleanup removed `static/js/gallery-layout-state.js` in commit `9bca83f`. Exact-head checks must run after this checkpoint update. Human screenshot, touch-device and screen-reader acceptance remain open.
- **Implemented control behavior:** the desktop collapse control is inside the sidebar brand row; the top-bar menu opens the mobile drawer. Gallery category/sort/density controls are 36px desktop pills, Filters is 40px with the density group's neutral background/border, top-bar icons are 44px circles, and touch targets are 44px. The collapsed desktop rail is 86px for fine pointers and 92px for coarse pointers. Masonry is the single image presentation and density is the only gallery layout choice; filter semantics are unchanged.
- **Still open:** owner screenshot review in the Docker-hosted app, physical touch-device review and screen-reader acceptance. No human visual acceptance is claimed from CI alone.
- **Local backup/restore and future deployment documentation — MERGED—VERIFIED:** [PR #228](https://github.com/gurpreetsing0098/Local-Design-Library/pull/228) merged into `main` as `339ebaa974ec11a332d363bac7b9cce892d14588`. The owner reports a successful local MariaDB catalog and original-image-folder backup/restore drill; the operator guide documents Windows Robocopy and Linux rsync procedures.
- **Checkpoint reconciliation — MERGED—VERIFIED:** PR #227 merged as `8f22243870e429fb92a3e6799ede2da705209e2e`.
- **Continuity records reconciliation — MERGED—VERIFIED:** PR #226 merged as `121123cb5d8f2685e4f527cb63215c37ff7da1c5`.
- **Repository-quality Phase 3 slice — MERGED—VERIFIED:** PR #225 merged as `47a6512c75afba13525cdaf250c355deacd09594`; exact filter-request values and key sets are covered by MariaDB/Chromium.

## Outstanding owner/local-environment gates

- **Gallery toolbar/sidebar control refresh — IMPLEMENTED; HUMAN VISUAL ACCEPTANCE OPEN (2026-12-03):** source and generated bundle are committed on PR #229. Categories, sort and density are 36px desktop pills; Filters remains 40px and shares the density control's neutral canvas background/border; top-bar icon actions are 44px circles; touch targets are 44px. Fine-pointer and coarse-pointer collapsed rails measure 86px and 92px. Desktop collapse sits inside the sidebar brand row; the mobile menu remains in the top bar. Filter query semantics and the single saved density preference are preserved. The category rail fades at overflow edges and reveals directional scroll controls on hover/focus. See [the implementation plan](superpowers/plans/2026-12-03-folio-gallery-toolbar-sidebar-control-refresh.md). The prior owner-authored source heads passed their then-required checks; the latest follow-up and generated sync require fresh exact-head gates. Screenshot/device/screen-reader acceptance remains open.
- One-time legacy catalog cutover verification against the user's actual legacy database and original image folders, if that migration has not already been completed and compared. This remains separate from the successful backup/restore drill.
- Cross-phase shell/sidebar/gallery screenshot review in the Docker-hosted app.
- Master redesign Phase 5 manual acceptance (responsive, themes, keyboard/focus, touch, zoom/reduced motion and screen-reader review). Phase 6 remains gated on Phase 5.
- These cannot be completed from GitHub source inspection or CI alone. Do not mark them passed without owner/device/local evidence.

## Next action

1. Complete the required latest-head CI, MariaDB/Chromium runtime, Docker Compose and secret-scan checks on the owner-authored checkpoint head in PR #229. Keep it draft until checks and review are satisfied; do not manually merge while `allow_auto_merge` is disabled.
2. Complete owner screenshot review in the Docker-hosted app at desktop/tablet/mobile widths, both themes, fine/coarse pointer and expanded/collapsed navigation. Record evidence separately before claiming visual acceptance.
3. Verify the one-time legacy catalog cutover against the actual legacy database and original image folders, if still outstanding; retain the original catalog until the Docker copy is trusted.
4. Review ADR-001 against the stated future public-server/domain target and explicitly accept it—or request changes—before any Docker readiness Phase 3 runtime implementation.
5. After ADR acceptance, implement and verify Phase 3, then Phase 4 encrypted recovery, Phase 5 immutable release images and Phase 6 operations before any public exposure. Keep public ingress disabled until the full production-readiness exit gate passes.
6. Complete cross-phase shell/sidebar/gallery visual review and the master Phase 5 manual acceptance using real Docker-host browser/device evidence. Phase 6 of the redesign remains gated on that acceptance.

## Resume checklist

- [x] Reconcile live GitHub state and merge PR #224 after its exact-head CI, runtime and secret-scan gates passed.
- [x] Merge PR #225 after all four required latest-head gates passed; reconcile the verified result into this checkpoint.
- [x] Merge PR #226 after all four required latest-head gates passed; reconcile the default-branch baseline and live PR/issue state.
- [x] Merge PR #228 after all required latest-head application, MariaDB, Docker Compose and secret-scan checks passed; reconcile the backup/restore documentation and future deployment direction.
- [x] Record owner-reported successful backup/restore of the database catalog and original image folders (2026-12-03).
- [x] Implement the gallery toolbar/sidebar-control refinement, single-masonry layout, category overflow controls and stale-generated-asset cleanup on PR #229; the new exact-head checks and human visual acceptance remain open.
- [ ] Record the actual legacy catalog cutover comparison, owner acceptance or requested revision of ADR-001, and manual UI/device acceptance when performed.
