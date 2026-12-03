# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Repository baseline

- **Snapshot date:** 2026-12-04
- **Default branch:** `main`
- **Main baseline:** `06129e05ca6bb5fb3949ab29088f97decc090858` — PR #231 (gallery redesign specification) is merged.
- **Active work branch:** `feat/gallery-shared-project-picker-20261204`, draft [PR #232](https://github.com/gurpreetsingh0098/Local-Design-Library). Latest implementation/test commit is `35a499f801e04f25df3537083587e4ac281719ff`; the verified docs/checkpoint snapshot is `3085ad5b71338c0720c4fa7aeecc3863f6726b7d` (documentation-only after that implementation/test commit). The implementation source commit is `86455e80d0dca69a49a82c7460577ed248b14114`; generated frontend assets were synchronized by automation commit `11abf2c172c6198d81bbb849194445ad03030d53`.
- **Scope correction:** Instagram, Threads, YouTube capture, external-media resolution and Timeline work do not belong to Folio. PR #223 removed the misplaced implementation (merged as `8cf79a9`); the reconciliation in PR #224 merged as `da74030`. That feature belongs in the Personal Intelligence Ecosystem repository.
- **Continuity protocol:** merged in PR #218 as `dd68bfa`. This file, `docs/DEVELOPMENT-CONTINUITY.md`, `AGENTS.md`, and `docs/roadmap/MASTER-ROADMAP.md` remain the recovery and execution authorities.

## Owner-reported local verification and deployment direction

- **Docker catalog and original image-library backup/restore — OWNER-REPORTED COMPLETE (2026-12-03):** The owner reports successfully backing up and restoring the MariaDB catalog and original image folders using the supplied operator commands. The assistant did not inspect local files or independently execute the restore. The Docker guide documents Windows PowerShell/Robocopy and Linux/rsync image-folder procedures. During database restore, both `app` and `worker` must remain stopped for the full restore.
- **Future deployment direction (owner-stated 2026-12-03):** The intended destination is a server accessible over the public internet through a domain name. This is a future target, not the current deployment and not authorization to expose ports, change DNS or configure production infrastructure. ADR-001 must be explicitly reviewed and accepted before Docker readiness Phase 3 implementation. Keep public ingress disabled until all readiness gates pass.

## Most recent merged work

- **Gallery controls and anchored project-picker specification — MERGED — VERIFIED:** [PR #231](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/231) merged into `main` as `06129e05`. It records the approved gallery control, card label, shared picker, accessibility, motion and responsive requirements.
- **Gallery toolbar/sidebar controls — MERGED — VERIFIED:** [PR #229](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/229) merged into `main` as `0a58fe5`. It delivered visible category labels, the overflow-aware category rail, one masonry presentation, Roomy/Balanced/Compact density choices, the neutral Filters treatment, and the sidebar desktop/mobile control split. The separate grid-layout preference/controller and stale generated asset were removed. The previous implementation's automated gates passed; owner screenshot, physical touch and screen-reader acceptance remain open.
- **Local backup/restore and deployment-direction documentation — MERGED — VERIFIED:** [PR #228](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/228) merged as `339ebaa974ec11a332d363bac7b9cce892d14588`. The local restore drill is owner-reported; actual legacy catalog cutover remains a separate check.
- **Repository-quality filter-request verification — MERGED — VERIFIED:** PR #225 merged as `47a6512c75afba13525cdaf250c355deacd09594`.
- **Checkpoint/continuity reconciliation:** PRs #226 and #227 merged as `121123cb` and `8f222438` respectively.
- **Superseded UI attempt:** [PR #230](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/230) is closed unmerged. Do not merge or reuse its incomplete implementation as accepted work.

## Active task — gallery controls and anchored project picker

- **Status:** IN PROGRESS — [draft PR #232](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/232), branch `feat/gallery-shared-project-picker-20261204`. The approved plan merged in PR #231 as `06129e0`; the implementation must not be duplicated on another branch.
- **Implemented on the feature branch:** image-card Add opens the picker directly without an inspector request or URL change; inspector and gallery Add share one lazy picker and existing project membership/create flows; card previews show one bottom-left category pill; search submit is a circular icon-only arrow; density uses three circular icon controls in one capsule with Roomy/Balanced/Compact labels and unchanged `comfortable` storage; Filters/category chips use the neutral pill treatment; picker-family borders use `--line`.
- **Modal-context correction:** the inspector is a native modal dialog. A shared popover left outside that dialog is inert while the modal is open. The shared picker is temporarily reparented into the active dialog for inspector invocation and restored to its page-level home for gallery invocation or after close. Chromium interaction coverage is in the latest MariaDB runtime run.
- **Preserve:** one natural-proportion masonry gallery; existing density key/value semantics; category/filter/sort behavior; existing membership authorization, CSRF and idempotency; project colors through `/project-colors.css`; project creation and sidebar refresh; Folio Studio visual identity. No social-media capture or Timeline work belongs in Folio.
- **Latest complete automated verification:** implementation/test commit `35a499f` was followed by the documentation snapshot `3085ad5b71338c0720c4fa7aeecc3863f6726b7d`. On the verified snapshot, application CI [run #47192680184](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47192680184) passed; MariaDB/Chromium runtime and Docker Compose smoke [run #47192680202](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47192680202) passed both jobs; full-history secret scan [run #47192680137](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47192680137) passed. The earlier runtime failure [#47191257847](https://github.com/gurpreetsing8/Local-Design-Library/actions/runs/47191257847) was a test assertion waiting for the first picker row, not the specifically searched row; corrected in `35a499f`, then the full runtime suite passed on `3085ad5`. The generated-asset sync workflow [#47181515523](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47181515523) completed and committed `11abf2c172c6198d81bbb849194445ad03030d53`; no client/UI source changes followed that synchronization. The next checkpoint-only metadata commit will trigger the same exact-head gates again; use those new results before declaring the branch fully verified.
- **Generated assets:** build/sync is run by repository automation. Do not edit `static/js/app.js` or `static/ui/app.js` by hand; verify the automation commit is included in the final diff.
- **Manual acceptance:** owner screenshot review in the local Docker-hosted app, physical touch-device review, and keyboard/screen-reader acceptance remain Not run. Source-level and CI results do not establish rendered visual acceptance.
- **Review state:** PR #232 is open, draft and mergeable; latest GitHub query found no submitted reviews or unresolved review threads. The `main` ruleset requires zero approving reviews and requires resolved review threads; none are open. The complete 25-file diff has been reviewed. Keep it draft until the checkpoint-only latest-head workflows pass, then mark ready and request GitHub auto-merge.
- **Merge blocker:** repository metadata reports `allow_auto_merge=false`. Do not manual-merge or bypass branch protection. The repository owner must enable **Settings → General → Pull Requests → Allow auto-merge**; only then may auto-merge be enabled once all PR gates are satisfied.

## Outstanding owner/local-environment gates

- Owner screenshot review of the shell/sidebar/gallery and the updated controls in the Docker-hosted app at desktop/tablet/mobile widths, both themes, and expanded/collapsed navigation.
- Physical touch-device review and keyboard/screen-reader acceptance.
- One-time legacy catalog cutover comparison against the actual legacy database and original image folders, if it has not already been completed; retain the original catalog until the Docker copy is trusted.
- Master redesign Phase 5 manual acceptance. The run sheet still has the responsive, theme, keyboard/focus, touch, reduced-motion/zoom, screen-reader and notification-lifecycle groups marked Not run. Phase 6 remains gated on Phase 5 acceptance.
- Docker readiness Phase 3 remains **BLOCKED pending explicit ADR-001 acceptance**. Phases 4–6 remain dependent on Phase 3. Do not enable public ingress or configure public DNS before the complete production-readiness exit gate.

## Next actions

1. Finish the MariaDB/Chromium run on the latest PR #232 head and fix any remaining runtime failure at its root.
2. Re-run all required gates on the checkpoint-only latest head, then mark PR #232 ready and enable GitHub auto-merge if repository settings permit. Do not manual-merge.
3. The owner must enable repository auto-merge in Settings → General → Pull Requests → Allow auto-merge. Never use a manual merge fallback; enable PR auto-merge only after all checks and review gates pass.
4. Record owner screenshot/device/screen-reader acceptance separately from CI.
5. Verify the real legacy catalog cutover if still outstanding.
6. Review and explicitly accept or revise ADR-001 before Docker readiness Phase 3; complete Phases 3–6 before any public exposure.
7. Complete master redesign Phase 5 manual acceptance before starting Phase 6.

## Resume checklist

- [x] Reconcile the scope correction and remove external-media/Timeline work from Folio.
- [x] Merge PR #225 after its exact-head automated gates passed.
- [x] Merge PR #226, #227 and #228; reconcile the checkpoint and deployment documentation.
- [x] Record owner-reported local database-catalog and original-image-folder backup/restore completion.
- [x] Merge PR #229 with its single masonry layout, density controls, category rail and sidebar-control refinement.
- [x] Close PR #230 as superseded; do not reuse its partial implementation.
- [x] Merge PR #231's approved gallery-controls/shared-picker specification into `main`.
- [ ] Complete PR #232 implementation, exact-head verification and required review; then use GitHub auto-merge.
- [ ] Complete owner-only local migration, visual, touch and screen-reader acceptance; accept ADR-001 before deployment Phase 3.
