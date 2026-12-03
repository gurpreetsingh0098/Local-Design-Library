# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Repository baseline

- **Snapshot date/time:** 2026-12-03 21:29 Asia/Kolkata
- **Default branch:** `main`
- **Main baseline used for this checkpoint revision:** `121123cb5d8f2685e4f527cb63215c37ff7da1c5`
- **Scope correction completed:** Instagram, Threads, YouTube capture, external-media resolution and visual Timeline work do not belong to Folio. The roadmap/checkpoint reconciliation in [PR #224](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/224) merged as `da74030` after exact-head CI, MariaDB/Chromium + Docker runtime, and full-history secret-scan gates passed. The misplaced implementation and planning were removed in [PR #223](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/223), merged as `8cf79a9`. Its exact head `1c29aa0aba0a0ab0c1e4d2fdacef3fa4e0583caa` passed [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995170), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995221), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995273). The feature is tracked in the Personal Intelligence Ecosystem repository.
- **Persistent Development Continuity Protocol:** merged in [PR #218](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/218) as `dd68bfa`. Its exact latest PR head `910ca02575b00693ebd9406c5a2260e9edba1874` passed all four gates: [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888507), [runtime MariaDB/Chromium](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161266), [Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161672), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888525).
- **Live GitHub reconciliation (2026-12-03 21:29 Asia/Kolkata):** PRs #224, #225 and #226 are merged; live queries returned zero open PRs and zero open issues. The default branch is `main` at `121123cb5d8f2685e4f527cb63215c37ff7da1c5`. Always re-query current PRs, branches, issues and Actions before resuming.

## Most recent verified GitHub work

- **Continuity records reconciliation — MERGED—VERIFIED:** [PR #226](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/226) merged into `main` as `121123cb5d8f2685e4f527cb63215c37ff7da1c5`.
- PR #226 updated the development checkpoint, test-quality audit and master-roadmap baselines after PR #225. Its exact PR head was `b9b9dd4680d1e379d04e8ad88da3407f17478e28`. [Application CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47085053937), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47085053975), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47085054136) all completed successfully on that exact head. The change was documentation-only.
- **Repository-quality Phase 3 slice — MERGED—VERIFIED:** [PR #225](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/225) merged into `main` as `47a6512c75afba13525cdaf250c355deacd09594`.
- The MariaDB/Chromium browser test now asserts every gallery filter query parameter's exact value list and the complete key set, catching missing, duplicated or unexpected fields. The redundant hidden-field exclusion source assertion was removed; unrelated source contracts remain.
- **Exact PR head:** `90f420ca61504cc992dffad3bb0e5e7e72b6a83f`. [Application CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47084485890), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47084485623), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47084486266) all completed successfully on that head.
- This was a test and documentation change only. No production application behavior, schema, deployment, generated frontend assets or user data changed. GitHub API commits do not run local hooks or local tests.

## Outstanding owner/local-environment gates

- Docker readiness Phase 1 operator acceptance: local Docker-host backup/restore drill with app and worker stopped during restoration.
- One-time legacy catalog cutover verification against the user's actual database and original image folders.
- Cross-phase shell/sidebar/gallery screenshot review in the Docker-hosted app.
- Master redesign Phase 5 manual acceptance (responsive, themes, keyboard/focus, touch, zoom/reduced motion and screen-reader review). Phase 6 remains gated on Phase 5.
- These cannot be completed from GitHub source inspection or CI alone. Do not mark them passed without owner/device/local evidence.

## Next action

1. Complete the separate local Docker-host backup/restore drill with both app and worker stopped throughout restoration; retain the original image folders, MariaDB volume and app-data volume.
2. Verify the one-time legacy catalog cutover against the actual legacy database and original image folders; retain the original catalog until the Docker copy is trusted.
3. Review and explicitly accept ADR-001 before any Docker readiness Phase 3 runtime implementation.
4. Complete cross-phase shell/sidebar/gallery visual review and the master Phase 5 manual acceptance using real Docker-host browser/device evidence. Phase 6 remains gated on Phase 5.

## Resume checklist

- [x] Reconcile live GitHub state and merge PR #224 after its exact-head CI, runtime and secret-scan gates passed.
- [x] Merge PR #225 after all four required latest-head gates passed; reconcile the verified result into this checkpoint.
- [x] Merge PR #226 after all four required latest-head gates passed; reconcile the default-branch baseline and live PR/issue state.
- [ ] Record the local Docker-host restore drill and actual legacy catalog cutover when performed.
- [ ] Record owner acceptance of ADR-001 and manual UI/device acceptance when performed.
