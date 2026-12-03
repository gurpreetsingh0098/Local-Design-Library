# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Repository baseline

- **Snapshot date:** 2026-12-04
- **Default branch:** `main`
- **Main baseline:** `671a879bfa469532983400b86f0f93a3f958e2bc` — PR #236 (default `.env` standardization and completed migration-tool retirement) is directly squash-merged on top of PR #235.
- **Latest merged feature:** [PR #232](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/232) merged on 2026-12-03 at `20:21:17Z` as squash commit `f5d342774fc4a51e5859d3f65bba4975d8335a12`. Its verified PR head was `c57c2e7eddf88e983a0d0f83fc52543f4b3c6791`; the implementation/test commit was `35a499f801e04f25df3537083587e4ac281719ff`; generated frontend assets were synchronized by automation commit `11abf2c172c6198d81bbb849194445ad03030d53`. No active feature branch remains for this completed slice.
- **Scope correction:** Instagram, Threads, YouTube capture, external-media resolution and Timeline work do not belong to Folio. PR #223 removed the misplaced implementation (merged as `8cf79a9`); the reconciliation in PR #224 merged as `da74030`. That feature belongs in the Personal Intelligence Ecosystem repository.
- **Continuity protocol:** merged in PR #218 as `dd68bfa`. This file, `docs/DEVELOPMENT-CONTINUITY.md`, `AGENTS.md`, and `docs/roadmap/MASTER-ROADMAP.md` remain the recovery and execution authorities.

## Owner-reported local verification and deployment direction

- **Docker catalog and original image-library backup/restore — OWNER-REPORTED COMPLETE (2026-12-03):** The owner reports successfully backing up and restoring the MariaDB catalog and original image folders using the supplied operator commands. The assistant did not inspect local files or independently execute the restore. The Docker guide documents Windows PowerShell/Robocopy and Linux/rsync image-folder procedures. During database restore, both `app` and `worker` must remain stopped for the full restore.
- **Legacy catalog cutover — OWNER-CONFIRMED COMPLETE (2026-12-04):** The owner instructs that all database/catalog migrations are complete. The one-time Windows MariaDB exporter, SQLite importer and source-path remapper were retired in [PR #236](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/236). This is owner-reported completion; the assistant cannot inspect the private local database or image library.
- **Future deployment direction (owner-stated 2026-12-03):** The intended destination is a server accessible over the public internet through a domain name. This is a future target, not the current deployment and not authorization to expose ports, change DNS or configure production infrastructure. ADR-001 must be explicitly reviewed and accepted before Docker readiness Phase 3 implementation. Keep public ingress disabled until all readiness gates pass.

## Most recent merged work

- **Default `.env` and completed migration-tool retirement — MERGED — VERIFIED:** [PR #236](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/236) directly squash-merged on 2026-12-03 at `21:19:10Z` as `671a879bfa469532983400b86f0f93a3f958e2bc`. Exact head `d0c4a605f289013e8a80c543cf4964a3503687cb` passed application CI [#47204875794](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47204875794), MariaDB/Chromium + Docker Compose runtime [#47204875803](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47204875803), and full-history secret scan [#47204875964](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47204875964). Compose now uses root `.env` / `.env.example`; the transitional catalog exporter/importer/remapper and SQLite smoke coverage were removed; Windows Docker Desktop and host-side backup support remain.
- **Environment-file role clarification — MERGED — VERIFIED:** [PR #235](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/235) merged as squash commit `561bcef767559d228809392e687586033bd31cbc`. It documented the previous distinction between host-side `.env` and Docker `docker.env`; this is superseded by the current request to consolidate on root `.env`.
- **Direct-merge workflow completion record — MERGED:** [PR #234](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/234) merged on 2026-12-03 at `20:39:31Z` as commit `f1639c54db96a1f44492d6a30a1e314b57d205b8`. It reconciles the checkpoint and master roadmap with the guarded direct-merge delivery in PR #233; it changes documentation only.
- **Guarded direct-merge default — MERGED — VERIFIED:** [PR #233](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/233) merged by direct squash at `59891784539a0f6e28cced925ac82d6734020f30` (2026-12-03 20:35:32Z). Exact PR head `c414aafeefec9dcf3c37759c637bd12e358326f3` passed application CI [#47197205538](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47197205538), MariaDB/Chromium + Docker Compose runtime [#47197205461](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47197205461), and full-history secret scan [#47197205453](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47197205453). This verified the direct merge path without enabling auto-merge or bypassing rulesets.
- **Gallery controls and anchored project picker — MERGED — VERIFIED:** [PR #232](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/232) merged as `f5d342774fc4a51e5859d3f65bba4975d8335a12`. The PR's exact head `c57c2e7` passed application CI [#47194452591](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47194452591), MariaDB/Chromium + Docker Compose runtime [#47194452933](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47194452933), and full-history secret scan [#47194452641](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47194452641). Owner screenshot, physical touch and keyboard/screen-reader acceptance remain Not run.
- **Gallery controls and anchored project-picker specification — MERGED — VERIFIED:** [PR #231](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/231) merged into `main` as `06129e05`. It records the approved gallery control, card label, shared picker, accessibility, motion and responsive requirements.
- **Gallery toolbar/sidebar controls — MERGED — VERIFIED:** [PR #229](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/229) merged into `main` as `0a58fe5`. It delivered visible category labels, the overflow-aware category rail, one masonry presentation, Roomy/Balanced/Compact density choices, the neutral Filters treatment, and the sidebar desktop/mobile control split. The separate grid-layout preference/controller and stale generated asset were removed. The previous implementation's automated gates passed; owner screenshot, physical touch and screen-reader acceptance remain open.
- **Local backup/restore and deployment-direction documentation — MERGED — VERIFIED:** [PR #228](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/228) merged as `339ebaa974ec11a332d363bac7b9cce892d14588`. The local restore drill is owner-reported; the owner subsequently confirmed the legacy catalog cutover complete on 2026-12-04.
- **Repository-quality filter-request verification — MERGED — VERIFIED:** PR #225 merged as `47a6512c75afba13525cdaf250c355deacd09594`.
- **Checkpoint/continuity reconciliation:** PRs #226 and #227 merged as `121123cb` and `8f222438` respectively.
- **Superseded UI attempt:** [PR #230](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/230) is closed unmerged. Do not merge or reuse its incomplete implementation as accepted work.

## Completed implementation — gallery controls and anchored project picker

- **Status:** MERGED — AUTOMATED VERIFICATION PASSED — [PR #232](https://github.com/gurpreetsing0098/Local-Design-Library/pull/232) is closed as merged. Squash merge commit: `f5d342774fc4a51e5859d3f65bba4975d8335a12`.
- **Implemented on the feature branch:** image-card Add opens the picker directly without an inspector request or URL change; inspector and gallery Add share one lazy picker and existing project membership/create flows; card previews show one bottom-left category pill; search submit is a circular icon-only arrow; density uses three circular icon controls in one capsule with Roomy/Balanced/Compact labels and unchanged `comfortable` storage; Filters/category chips use the neutral pill treatment; picker-family borders use `--line`.
- **Modal-context correction:** the inspector is a native modal dialog. A shared popover left outside that dialog is inert while the modal is open. The shared picker is temporarily reparented into the active dialog for inspector invocation and restored to its page-level home for gallery invocation or after close. Chromium interaction coverage is in the latest MariaDB runtime run.
- **Preserve:** one natural-proportion masonry gallery; existing density key/value semantics; category/filter/sort behavior; existing membership authorization, CSRF and idempotency; project colors through `/project-colors.css`; project creation and sidebar refresh; Folio Studio visual identity. No social-media capture or Timeline work belongs in Folio.
- **Exact-head automated verification — PASS:** PR head `c57c2e7eddf88e983a0d0f83fc52543f4b3c6791`. Application CI [run #47194452591](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47194452591) passed. MariaDB/Chromium runtime and Docker Compose smoke [run #47194452933](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47194452933) passed both jobs. Full-history secret scan [run #47194452641](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47194452641) passed. Generated asset sync [run #47181515523](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47181515523) produced `11abf2c172c6198d81bbb849194445ad03030d53`; no client/UI source changes followed that sync. The earlier browser timeout [#47191257847](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47191257847) was a test predicate error: it checked the first picker row rather than the searched row; corrected on `35a499f`, and the subsequent full runtime passed.
- **Generated assets:** build/sync is run by repository automation. Do not edit `static/js/app.js` or `static/ui/app.js` by hand; verify the automation commit is included in the final diff.
- **Manual acceptance:** owner screenshot review in the local Docker-hosted app, physical touch-device review, and keyboard/screen-reader acceptance remain Not run. Source-level and CI results do not establish rendered visual acceptance.
- **Merge record:** the active `main` ruleset permitted squash merge, required `Verify application` and `MariaDB server, indexing and SQLite import`, and required resolved review threads with zero approving reviews. All required PR gates passed on the exact head; no unresolved review threads remained. PR #232 merged successfully despite repository metadata reporting `allow_auto_merge=false`; that setting does not prevent a direct merge.

## Outstanding owner/local-environment gates

- Owner screenshot review of the shell/sidebar/gallery and the updated controls in the Docker-hosted app at desktop/tablet/mobile widths, both themes, and expanded/collapsed navigation.
- Physical touch-device review and keyboard/screen-reader acceptance.
- Master redesign Phase 5 manual acceptance. The run sheet still has the responsive, theme, keyboard/focus, touch, reduced-motion/zoom, screen-reader and notification-lifecycle groups marked Not run. Phase 6 remains gated on Phase 5 acceptance.
- Docker readiness Phase 3 remains **BLOCKED pending explicit ADR-001 acceptance**. Phases 4–6 remain dependent on Phase 3. Do not enable public ingress or configure public DNS before the complete production-readiness exit gate.

## Next actions

1. Complete owner screenshot review of the shell/sidebar/gallery and merged controls in the local Docker-hosted app at desktop/tablet/mobile widths, both themes, and expanded/collapsed navigation.
2. Complete physical touch-device review and keyboard/screen-reader acceptance; keep these separate from automated CI evidence.
3. Treat the owner-confirmed legacy catalog migration as complete; do not rerun it or recreate the retired migration utilities.
4. Review and explicitly accept or revise ADR-001 before Docker readiness Phase 3; complete Phases 3–6 before any public exposure.
5. Complete master redesign Phase 5 manual acceptance before starting Phase 6.
6. Apply the updated direct-merge protocol to future PRs: after exact-head gates and review conditions pass, use the direct merge operation with the verified expected head SHA. Do not depend on GitHub auto-merge.

## Resume checklist

- [x] Reconcile the scope correction and remove external-media/Timeline work from Folio.
- [x] Merge PR #225 after its exact-head automated gates passed.
- [x] Merge PR #226, #227 and #228; reconcile the checkpoint and deployment documentation.
- [x] Record owner-reported local database-catalog and original-image-folder backup/restore completion.
- [x] Merge PR #229 with its single masonry layout, density controls, category rail and sidebar-control refinement.
- [x] Close PR #230 as superseded; do not reuse its partial implementation.
- [x] Merge PR #231's approved gallery-controls/shared-picker specification into `main`.
- [x] Complete PR #232 implementation, exact-head verification, diff review and squash merge to `main`.
- [x] Replace the auto-merge-first continuity rule with guarded direct squash merging; validate the workflow by directly merging PR #233 after all latest-head gates passed.
- [x] Record the owner-confirmed legacy catalog cutover complete and retire the one-time export/import/remap utilities.
- [x] Standardize Docker Compose on root `.env` / `.env.example`; retire completed catalog migration utilities in PR #236 while preserving Docker database and image-library backup/restore.
- [ ] Complete owner-only visual, touch and screen-reader acceptance; accept ADR-001 before deployment Phase 3.
