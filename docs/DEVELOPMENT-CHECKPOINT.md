# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Repository baseline

- **Snapshot date:** 2026-12-03
- **Default branch:** `main`
- **Main baseline used for this checkpoint revision:** `da74030ef2fb94d07a9bf9255a7dc8600c0da083`
- **Scope correction completed:** Instagram, Threads, YouTube capture, external-media resolution and visual Timeline work do not belong to Folio. The roadmap/checkpoint reconciliation in [PR #224](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/224) merged as `da74030` after exact-head CI, MariaDB/Chromium + Docker runtime, and full-history secret-scan gates passed. The misplaced implementation and planning were removed in [PR #223](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/223), merged as `8cf79a9`. Its exact head `1c29aa0aba0a0ab0c1e4d2fdacef3fa4e0583caa` passed [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995170), [MariaDB/Chromium + Docker Compose runtime](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995221), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47051995273). The feature is tracked in the Personal Intelligence Ecosystem repository.
- **Persistent Development Continuity Protocol:** merged in [PR #218](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/218) as `dd68bfa`. Its exact latest PR head `910ca02575b00693ebd9406c5a2260e9edba1874` passed all four gates: [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888507), [runtime MariaDB/Chromium](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161266), [Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161672), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888525).
- **Live PR state:** [PR #225](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/225) is open as a draft on `test/behavioral-gallery-filter-submission-contract-20261203`; its latest head is being verified. Re-query on every resume.

## Current GitHub work

- **Repository-quality Phase 3 — IN PROGRESS:** [PR #225](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/225), branch `test/behavioral-gallery-filter-submission-contract-20261203`, based on `main` at `da74030ef2fb94d07a9bf9255a7dc8600c0da083`.
- Replaces the remaining gallery hidden-filter exclusion source assertion with an exact live MariaDB/Chromium request contract: expected parameter values and cardinality plus the full query-key set. Updates the test-quality audit and roadmap. No product source, schema, deployment, or generated assets changed.
- **Implementation commit:** `aef56fd5fdd6885e29d4d8c2b3ceba6a17a5879c` contains the test and roadmap changes; the checkpoint was committed afterward. The live PR #225 head is authoritative for current checks. GitHub API commits do not run local hooks or local tests.

## Outstanding owner/local-environment gates

- Docker readiness Phase 1 operator acceptance: local Docker-host backup/restore drill with app and worker stopped during restoration.
- One-time legacy catalog cutover verification against the user's actual database and original image folders.
- Cross-phase shell/sidebar/gallery screenshot review in the Docker-hosted app.
- Master redesign Phase 5 manual acceptance (responsive, themes, keyboard/focus, touch, zoom/reduced motion and screen-reader review). Phase 6 remains gated on Phase 5.
- These cannot be completed from GitHub source inspection or CI alone. Do not mark them passed without owner/device/local evidence.

## Next action

1. Verify every required PR #225 gate against its latest head, inspect any failures, and merge only after all required gates are green.
2. Complete the local Docker restore and catalog cutover acceptance when the owner-controlled environment is available.
3. Resume the visual QA / master Phase 5 manual run sheet only with actual Docker-host browser/device evidence.

## Resume checklist

- [x] Reconcile live GitHub state and merge PR #224 after its exact-head CI, runtime and secret-scan gates passed.
- [x] Reconcile and start the incremental repository-quality Phase 3 work in PR #225.
- [ ] Verify and merge PR #225 after every required latest-head gate passes.
- [ ] Record local restore/catalog and manual UI acceptance when actually performed.
