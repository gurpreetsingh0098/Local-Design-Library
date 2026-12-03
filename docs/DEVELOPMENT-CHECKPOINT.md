# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Repository baseline

- **Snapshot date/time:** 2026-12-03 16:43 Asia/Kolkata
- **Default branch:** `main`
- **Main baseline used for this checkpoint revision:** `339ebaa974ec11a332d363bac7b9cce892d14588`
- **Scope correction completed:** Instagram, Threads, YouTube capture, external-media resolution and visual Timeline work do not belong to Folio. The roadmap/checkpoint reconciliation in [PR #224](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/224) merged as `da74030` after exact-head CI, MariaDB/Chromium + Docker runtime, and full-history secret-scan gates passed. The misplaced implementation and planning were removed in [PR #223](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/223), merged as `8cf79a9`. Its exact head `1c29aa0aba0a0ab0c1e4d2fdacef3fa4e0583caa` passed [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995170), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995221), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995273). The feature is tracked in the Personal Intelligence Ecosystem repository.
- **Persistent Development Continuity Protocol:** merged in [PR #218](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/218) as `dd68bfa`. Its exact latest PR head `910ca02575b00693ebd9406c5a2260e9edba1874` passed all four gates: [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888507), [runtime MariaDB/Chromium](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161266), [Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161672), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888525).
- **Live GitHub reconciliation (2026-12-03 16:43 Asia/Kolkata):** PR #228 is merged; live queries returned zero open PRs and zero open issues. The default branch is `main` at `339ebaa974ec11a332d363bac7b9cce892d14588`. Always re-query current PRs, branches, issues and Actions before resuming.

## Owner-reported local verification and deployment direction

- **Docker catalog and image-library backup/restore — OWNER-REPORTED COMPLETE (2026-12-03):** The owner reports successfully backing up and restoring the MariaDB catalog and original image folders using the previously supplied operator commands. This closes the separate Phase 1 local Docker-host backup/restore drill on owner report. The assistant did not inspect the owner's local files or independently execute the restore. The operator guide now includes explicit independent image-library backup/restore examples for Windows PowerShell/Robocopy and Linux/rsync. The database restore procedure requires both `app` and `worker` to remain stopped for the full restore.
- **Future deployment direction (owner-stated 2026-12-03):** The intended destination is a server accessed over the public internet through a domain name. This is a future target, not the current deployment and not authorization to expose ports, change DNS or configure a production host. Review ADR-001 against this target before Phase 3 implementation; keep its status Proposed until explicitly accepted. Complete the dependent recovery, release and operations gates before public exposure.

## Most recent verified GitHub work

- **Local backup/restore and future deployment documentation — MERGED—VERIFIED:** [PR #228](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/228) merged into `main` as `339ebaa974ec11a332d363bac7b9cce892d14588`. Its exact PR head was `fcd2a70a6286f77d5fc2147556c3896b1633ca29`. [Application CI](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47091889174), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47091889421), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47091889327) completed successfully on that exact head. The PR adds independent Windows Robocopy/Linux rsync image-library backup/restore procedures, records the user's catalog/image backup and restore as owner-reported complete, and records the future public-server/domain target without accepting ADR-001 or enabling ingress. It is a documentation and roadmap-test change; no local commands or clone-local hooks ran through ChatGPT Web.
- **Checkpoint reconciliation — MERGED—VERIFIED:** [PR #227](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/227) merged into `main` as `8f22243870e429fb92a3e6799ede2da705209e2e`. Its exact PR head was `95ed88b1adb7cb359b9e224a3563076aa37af470`. [Application CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47086759347), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47086758828), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47086758945) completed successfully on that exact head. It reconciled the checkpoint, test-quality audit and master-roadmap baselines after PR #226.
- **Continuity records reconciliation — MERGED—VERIFIED:** [PR #226](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/226) merged into `main` as `121123cb5d8f2685e4f527cb63215c37ff7da1c5`.
- PR #226 updated the development checkpoint, test-quality audit and master-roadmap baselines after PR #225. Its exact PR head was `b9b9dd4680d1e379d04e8ad88da3407f17478e28`. [Application CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47085053937), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47085053975), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47085054136) all completed successfully on that exact head. The change was documentation-only.
- **Repository-quality Phase 3 slice — MERGED—VERIFIED:** [PR #225](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/225) merged into `main` as `47a6512c75afba13525cdaf250c355deacd09594`.
- The MariaDB/Chromium browser test now asserts every gallery filter query parameter's exact value list and the complete key set, catching missing, duplicated or unexpected fields. The redundant hidden-field exclusion source assertion was removed; unrelated source contracts remain.
- **Exact PR head:** `90f420ca61504cc992dffad3bb0e5e7e72b6a83f`. [Application CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47084485890), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47084485623), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47084486266) all completed successfully on that head.
- This was a test and documentation change only. No production application behavior, schema, deployment, generated frontend assets or user data changed. GitHub API commits do not run local hooks or local tests.

## Outstanding owner/local-environment gates

- One-time legacy catalog cutover verification against the user's actual legacy database and original image folders, if that migration has not already been completed and compared. This remains separate from the successful backup/restore drill.
- Cross-phase shell/sidebar/gallery screenshot review in the Docker-hosted app.
- Master redesign Phase 5 manual acceptance (responsive, themes, keyboard/focus, touch, zoom/reduced motion and screen-reader review). Phase 6 remains gated on Phase 5.
- These cannot be completed from GitHub source inspection or CI alone. Do not mark them passed without owner/device/local evidence.

## Next action

1. Verify the one-time legacy catalog cutover against the actual legacy database and original image folders, if still outstanding; retain the original catalog until the Docker copy is trusted.
2. Review ADR-001 against the stated future public-server/domain target and explicitly accept it—or request changes—before any Docker readiness Phase 3 runtime implementation.
3. After ADR acceptance, implement and verify Phase 3, then Phase 4 encrypted recovery, Phase 5 immutable release images and Phase 6 operations before any public exposure. Keep public ingress disabled until the full production-readiness exit gate passes.
4. Complete cross-phase shell/sidebar/gallery visual review and the master Phase 5 manual acceptance using real Docker-host browser/device evidence. Phase 6 of the redesign remains gated on that acceptance.

## Resume checklist

- [x] Reconcile live GitHub state and merge PR #224 after its exact-head CI, runtime and secret-scan gates passed.
- [x] Merge PR #225 after all four required latest-head gates passed; reconcile the verified result into this checkpoint.
- [x] Merge PR #226 after all four required latest-head gates passed; reconcile the default-branch baseline and live PR/issue state.
- [x] Merge PR #228 after all required latest-head application, MariaDB, Docker Compose and secret-scan checks passed; reconcile the backup/restore documentation and future deployment direction.
- [x] Record owner-reported successful backup/restore of the database catalog and original image folders (2026-12-03).
- [ ] Record the actual legacy catalog cutover comparison, owner acceptance or requested revision of ADR-001, and manual UI/device acceptance when performed.
