# Development Checkpoint — Folio

> Durable recovery pointer. Reconcile this snapshot with live GitHub before resuming; the master roadmap remains the priority and dependency authority.

## Repository baseline

- **Snapshot date:** 2026-12-03
- **Default branch:** `main`
- **Main baseline:** `0a58fe5ac76eef65116389d7ce38c41ca0da87de` — PR #229 is merged.
- **Active work branch:** `docs/gallery-controls-project-picker-redesign-20261203`, PR #231. The PR head immediately before this checkpoint cleanup was `3dd38c707cd8b637a26cdec17d059a74cfa6343f`; this checkpoint update creates a newer head and requires fresh exact-head checks.
- **Scope correction:** Instagram, Threads, YouTube capture, external-media resolution and Timeline work do not belong to Folio. PR #223 removed the misplaced implementation (merged as `8cf79a9`); the reconciliation in PR #224 merged as `da74030`. That feature belongs in the Personal Intelligence Ecosystem repository.
- **Continuity protocol:** merged in PR #218 as `dd68bfa`. This file, `docs/DEVELOPMENT-CONTINUITY.md`, `AGENTS.md`, and `docs/roadmap/MASTER-ROADMAP.md` remain the recovery and execution authorities.

## Owner-reported local verification and deployment direction

- **Docker catalog and original image-library backup/restore — OWNER-REPORTED COMPLETE (2026-12-03):** The owner reports successfully backing up and restoring the MariaDB catalog and original image folders using the supplied operator commands. The assistant did not inspect local files or independently execute the restore. The Docker guide documents Windows PowerShell/Robocopy and Linux/rsync image-folder procedures. During database restore, both `app` and `worker` must remain stopped for the full restore.
- **Future deployment direction (owner-stated 2026-12-03):** The intended destination is a server accessible over the public internet through a domain name. This is a future target, not the current deployment and not authorization to expose ports, change DNS or configure production infrastructure. ADR-001 must be explicitly reviewed and accepted before Docker readiness Phase 3 implementation. Keep public ingress disabled until all readiness gates pass.

## Most recent merged work

- **Gallery toolbar/sidebar controls — MERGED — VERIFIED:** [PR #229](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/229) merged into `main` as `0a58fe5`. It delivered visible category labels, the overflow-aware category rail, one masonry presentation, Roomy/Balanced/Compact density choices, the neutral Filters treatment, and the sidebar desktop/mobile control split. The separate grid-layout preference/controller and stale generated asset were removed. The previous implementation's automated gates passed; owner screenshot, physical touch and screen-reader acceptance remain open.
- **Local backup/restore and deployment-direction documentation — MERGED — VERIFIED:** [PR #228](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/228) merged as `339ebaa974ec11a332d363bac7b9cce892d14588`. The local restore drill is owner-reported; actual legacy catalog cutover remains a separate check.
- **Repository-quality filter-request verification — MERGED — VERIFIED:** PR #225 merged as `47a6512c75afba13525cdaf250c355deacd09594`.
- **Checkpoint/continuity reconciliation:** PRs #226 and #227 merged as `121123cb` and `8f222438` respectively.
- **Superseded UI attempt:** [PR #230](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/230) is closed unmerged. Do not merge or reuse its incomplete implementation as accepted work.

## Active task — gallery controls and anchored project picker

- **Status:** PLANNED — NOT IMPLEMENTED. [PR #231](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/231) contains the documentation, design contract and regression-test registration only. Implementation must start from the latest `main` after this plan PR merges.
- **Resolved density direction:** the visible/accessibility labels are Roomy, **Balanced**, and Compact. Preserve the existing internal value `comfortable` and `local-design-library-density` preference; do not rename or migrate saved values.
- **Required UI work:** icon-led three-segment density capsule; one-row horizontally scrollable categories with conditional fades/arrows; a soft neutral Filters pill; image-card Add opens one lazy shared project picker anchored to the actual Add trigger without opening the inspector; picker-family borders use `--line`, not `--line-strong`.
- **Preserve:** one natural-proportion masonry gallery, existing search/filter/sort semantics, membership routes and server authorization/CSRF behavior, project colours through `/project-colors.css`, the existing inspector, and Folio Studio's visual identity.
- **Root cause:** the current card Add handler synthetically clicks the image link and waits for the inspector swap before opening the picker. Replace that click-through with direct shared-picker opening; do not create a second membership model.
- **Previous exact-head verification (before this checkpoint cleanup):** on `3dd38c707cd8b637a26cdec17d059a74cfa6343f`, application CI [run 47170994772](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47170994772), Docker Compose smoke within [runtime run 47170994748](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47170994748), and full-history secret scan [run 47170994698](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47170994698) passed. The MariaDB/Chromium runtime job was still running when this checkpoint was refreshed. **These results do not apply to the new checkpoint commit**; all four required gates must be re-verified for the resulting latest PR head.
- **Generated assets:** not applicable to this documentation/test-contract PR; no browser-source/build inputs changed.
- **Manual acceptance:** the supplied screenshots are the visual authority for the plan but were not independently rendered here. Local Docker screenshot review, physical touch-device review and keyboard/screen-reader acceptance remain Not run.
- **Review state:** no review submissions or inline review threads were present at the last live query. Keep the PR draft until the latest-head gates, complete diff review and any required approvals are satisfied.
- **Merge blocker:** repository metadata reports `allow_auto_merge=false`. The continuity protocol prohibits a manual merge fallback. The repository owner must enable **Settings → General → Pull Requests → Allow auto-merge**; then enable auto-merge on PR #231 once all merge conditions are satisfied.

## Outstanding owner/local-environment gates

- Owner screenshot review of the shell/sidebar/gallery and the updated controls in the Docker-hosted app at desktop/tablet/mobile widths, both themes, and expanded/collapsed navigation.
- Physical touch-device review and keyboard/screen-reader acceptance.
- One-time legacy catalog cutover comparison against the actual legacy database and original image folders, if it has not already been completed; retain the original catalog until the Docker copy is trusted.
- Master redesign Phase 5 manual acceptance. The run sheet still has the responsive, theme, keyboard/focus, touch, reduced-motion/zoom, screen-reader and notification-lifecycle groups marked Not run. Phase 6 remains gated on Phase 5 acceptance.
- Docker readiness Phase 3 remains **BLOCKED pending explicit ADR-001 acceptance**. Phases 4–6 remain dependent on Phase 3. Do not enable public ingress or configure public DNS before the complete production-readiness exit gate.

## Next actions

1. Complete and re-check the latest exact-head gates for PR #231; review the complete diff and resolve any required review/approval conditions.
2. Resolve the repository auto-merge setting through GitHub repository settings. Do not manually merge or weaken branch protection. Once eligible, enable GitHub auto-merge and verify the eventual merge commit on `main`.
3. After PR #231 merges, implement its approved plan from the latest `main` on a coherent feature branch/PR. Do not reuse PR #230.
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
- [ ] Merge PR #231 through the required GitHub auto-merge path after exact-head verification and review.
- [ ] Implement the approved shared-picker/gallery-controls plan after PR #231 merges.
- [ ] Complete owner-only local migration, visual, touch and screen-reader acceptance; accept ADR-001 before deployment Phase 3.
