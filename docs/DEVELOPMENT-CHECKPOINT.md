# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Repository baseline

- **Snapshot date:** 2026-12-03
- **Default branch:** `main`
- **Main baseline used for this checkpoint revision:** `faf8ac8bf87b6b95c654fc6ea053f4fe682118f5`
- **Scope correction:** Instagram, Threads, YouTube capture and provider-resolution work is not part of Folio. The accidental work introduced by PRs #211, #212, #216, #220 and #221 is being removed by the scope-correction PR. Keep that product in the Personal Intelligence Ecosystem repository.
- **Persistent Development Continuity Protocol:** merged in [PR #218](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/218) as `dd68bfa`. Its exact latest PR head `910ca02575b00693ebd9406c5a2260e9edba1874` passed all four gates: [CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888507), [runtime MariaDB/Chromium](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161266), [Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888494/job/144052161672), and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47047888525).
- **Open PRs/issues:** none returned at the post-merge live query. Re-query on every resume.

## Outstanding owner/local-environment gates

- Docker readiness Phase 1 operator acceptance: local Docker-host backup/restore drill with app and worker stopped during restoration.
- One-time legacy catalog cutover verification against the user's actual database and original image folders.
- Cross-phase shell/sidebar/gallery screenshot review in the Docker-hosted app.
- Master redesign Phase 5 manual acceptance (responsive, themes, keyboard/focus, touch, zoom/reduced motion and screen-reader review). Phase 6 remains gated on Phase 5.
- These cannot be completed from GitHub source inspection or CI alone. Do not mark them passed without owner/device/local evidence.

## Next action

1. Complete the local Docker restore and catalog cutover acceptance when the owner-controlled environment is available.
2. Resume the visual QA / master Phase 5 manual run sheet only with actual Docker-host browser/device evidence.

## Resume checklist

- [x] Reconcile live GitHub state, merge PR #218 and verify its exact-head gates.
- [ ] Obtain owner ADR decisions and complete host-level egress validation before Stage 2 implementation.
- [ ] Record local restore/catalog and manual UI acceptance when actually performed.
