# Folio master roadmap and phased-plan register

**Last audited:** 2026-12-02
**Repository baseline:** `main` at `d96879d8e022c608931c05e26ed4c6ee40161d29`
**Purpose:** One index of every material phased plan found in the repository, with a reconciled status and a single ordered path forward.

This is a register and coordination document. The detailed specifications and implementation plans linked below remain the source of task-level requirements. Do not create a second numbering system for the same product redesign.

## 1. Executive status

There is one canonical, top-level product redesign plan: [Folio full visual overhaul](../superpowers/plans/2026-11-24-folio-full-visual-overhaul.md), with Phases 0–6.

The current position is:

- **Master redesign Phases 0–4:** implementation merged.
- **Master redesign Phase 5:** implementation slices merged; the manual acceptance gate is still open.
- **Master redesign Phase 6:** not started; it is gated on Phase 5 acceptance.
- **The recent “Phase 5 Stage A” shell/sidebar/gallery QA slice:** this is a cross-phase QA tranche, not the master plan's top-level Phase 5. Its focused code corrections and automated browser assertions merged in PR #172. Human screenshot-based visual review remains outstanding.
- **Docker Compose and Windows-catalog migration implementation:** merged. The repository contains the deployment, backup/restore, export and source-path remapping tools, and CI exercises the Docker runtime. The repository cannot independently prove the final state of a user's local catalog after a real export/restore/cutover.
- **TypeScript migration:** implementation Phases 0–7 are merged. Remaining items are manual/legacy-runtime checks, not an unfinished source migration.
- **Repository quality/test-quality plan:** Phases 1, 2 and 4 are implemented; Phase 3 remains an incremental testing-quality workstream. It is not a separate product release phase.

## 2. Canonical product redesign plan — Phases 0–6

**Source of truth:** [Full visual overhaul implementation plan](../superpowers/plans/2026-11-24-folio-full-visual-overhaul.md)
**Design contract:** [Full visual overhaul specification](../superpowers/specs/2026-11-24-folio-full-visual-overhaul-design.md)

| Master phase | Scope | Current status | Implementation record / exit condition |
|---|---|---|---|
| 0 | Review and lock the design contract | **Complete** | Specification and direction approved; PR #92 merged |
| 1 | Baseline, tokens and visual foundations | **Complete** | PR #93 merged; baseline recorded in [Phase 1 performance baseline](../performance/2026-11-24-folio-phase-1-baseline.md) |
| 2 | Application shell, search and navigation | **Implementation complete** | PR #94 merged, with later shell refinements including #150 and the category/theme correction in #172 |
| 3 | Gallery, categories, filters, sort and density | **Implementation complete** | PR #95 merged; later gallery refinement and browser coverage include #155, #170 and #171 |
| 4 | Image inspector and image navigation | **Implementation complete** | PRs #96–#99 merged; later browser recovery and picker coverage includes #160, #168 and #169 |
| 5 | Projects, settings, dialogs and notifications | **Implementation merged; manual acceptance blocked** | Main implementation slices #100–#110 merged. Manual acceptance run sheet remains authoritative; see Section 3 |
| 6 | Responsive, accessibility and performance hardening | **Not started; gated** | Start only after the Phase 5 manual acceptance gate is passed and evidence is recorded |

### Phase 5 acceptance is the active master-plan gate

The implementation is not the same as acceptance. The [Phase 5 manual acceptance run sheet](../superpowers/acceptance/2026-11-25-folio-phase-5-manual-acceptance.md) still records the human review groups as **Not run**:

1. Responsive layouts and overflow, including long project names, source paths and notification text.
2. Light and dark appearance across dialogs, popovers, toasts, disabled states and empty states.
3. Full keyboard/focus flows for project and source management, confirmation dialogs, notification history and dismissal.
4. Physical touch-device reachability and 44px target sizing.
5. Reduced motion, 200%/400% zoom and visible focus.
6. Screen-reader semantics and announcements.
7. Long-running scan progress, warning/error recovery and toast pause/resume across dialogs.

Automated browser coverage has advanced considerably since the original run sheet:

- PR #158 added a real Chromium responsive matrix for Gallery, Settings → Libraries, Settings → Server and Image Inspector at six viewport profiles (1440×900, 1280×800, 768×1024, 390×844, 844×390 and 320×568), checking overflow, dialogs/panels and long-content fixtures.
- PRs #160–#171 added or extended real-browser checks for inspector preview recovery, scan/notification lifecycle, notification Clear all focus, sidebar drawer close/focus, global-search shortcuts, workspace controls, sidebar CSS behavior, inspector project picker, gallery-filter focus restoration and density preference persistence.
- PR #172 corrected the selected-category sidebar treatment and runtime theme metadata, and added Chromium checks for computed active colours and hover retention in both themes.

These automated checks are evidence for the behaviors they exercise; they do **not** fill the manual result table. They are not screenshot comparison, human visual review, physical-device touch testing or screen-reader acceptance.

### Cross-phase QA tranche: “Phase 5 Stage A”

The recent Stage A request inspected the shell/sidebar and gallery because those surfaces needed a systematic visual QA pass. Its numbering overlapped the master plan's Phase 5, whose actual scope is projects/settings/dialogs/notifications.

For clarity, keep this work registered as a **cross-phase QA tranche**, not as a new top-level master phase:

- Source-level shell/sidebar finding: selected category styling did not use the quiet theme-aware sidebar active tokens consistently; corrected in PR #172.
- Runtime theme metadata was hard-coded to colours that disagreed with the canvas tokens; corrected in PR #172.
- Chromium now checks the selected category's computed foreground/background and hover retention in both themes, after the theme transition settles.
- Gallery source was audited; no additional confirmed gallery defect was promoted to a code change in that tranche.
- PR #172 merged on 2026-12-02. Its latest-head application CI, MariaDB/Chromium runtime, Docker Compose smoke and full-history secret scan all completed successfully.
- **Still open:** capture and inspect real rendered screenshots of shell/sidebar/gallery in the actual Docker-hosted app. Do not report visual acceptance from the source audit or automated assertions alone.

### Phase 6 entry rule

Phase 6 starts only after Phase 5's manual result table is complete and all required groups pass. Its work is:

- Responsive review including mobile landscape and high zoom.
- Accessibility review of focus, semantics, contrast, status announcements and assistive technology.
- Reduced-motion and physical touch review.
- Performance comparison to the Phase 1 baseline, including critical-path assets, image priority/lazy loading, layout stability and inspector/database query cost.
- Evidence-based removal of obsolete CSS/code and final documentation/diff review.


## Docker-only production readiness

The Docker Compose migration track below records the completed move to containers. A separate, newly approved readiness track now makes Docker Compose the **only** supported application deployment and retires native Windows/shared-hosting runtime paths, while retaining one-time Windows catalog migration tools until the real data cutover is verified. It also closes the missing production indexing-worker gap and defines the remaining security, recovery, release and operations gates. See [Docker-only production readiness plan](DOCKER-ONLY-PRODUCTION-READINESS.md).

## 3. Docker Compose conversion and catalog migration track

This was a separate deployment workstream, not a numbered phase within the visual overhaul.

| Delivery | Status | Evidence |
|---|---|---|
| Local-only Docker Compose app + MariaDB, read-only library mount, persistent volumes, non-root app and health checks | **Merged** | PR #137 |
| Database backup/restore, checksum/metadata validation and pre-restore safety backup | **Merged** | PR #141 |
| Windows catalog export, Docker restore and dry-run/explicit-apply source-path remapping | **Merged** | PR #142 |
| Correct loopback HTTP session/CSRF behavior for Docker | **Merged** | PR #144 |
| Native Folio Manager integration for Docker Compose controls | **Merged** | PR #145 |
| Docker base image Node.js 26 update | **Merged** | PR #138 |
| Retire Windows launcher/Explorer runtime checks from the active CI matrix; keep Docker and MariaDB runtime jobs | **Merged** | PR #150 |

**Conclusion:** there is no remaining Docker deployment implementation phase in the repository. The deployment guide, migration tooling and automated Docker smoke coverage exist. Docker Compose and MariaDB runtime smoke are now first-class required PR checks.

**One-time operational cutover:** PR #142 explicitly leaves the actual export from the user's installed Windows MariaDB catalog and final gallery/project review as a local migration operation. The migration sequence is:

1. Export the Windows catalog to a compressed logical backup with checksum/metadata sidecars.
2. Restore into the Docker MariaDB database, retaining the safety backup.
3. Preview source-root mapping to the read-only `/library` mount.
4. Apply the mapping transactionally only after reviewing the dry run.
5. Start the Docker app and verify source folders, project/pin/archive ordering, gallery counts, filters, image previews and palette search.
6. Keep the original catalog and export backup until the Docker copy is trusted.

The user has indicated Docker is the chosen runtime. The repository confirms the implementation but does not contain evidence of the user's private catalog contents or a final local data comparison. Treat this as a one-time operational verification, not another code-development phase. See [Docker deployment and migration guide](../deployment/docker.md).

**Windows boundary:** the active CI no longer runs the former Windows launcher/Explorer runtime job. The optional Win32 Folio Manager and legacy `Start.bat` files remain in the repository; PR #145 added Docker mode to the tray companion. Do not confuse removal of Windows CI checks with deletion of every Windows-hosted utility. Whether to retire the legacy Start.bat mode is a separate product decision, not a blocker for the Docker deployment code.

## 4. TypeScript migration plan

**Detailed records:** [TypeScript migration audit and phases](../superpowers/plans/2026-11-24-typescript-migration-audit-and-phases.md) and [full TypeScript migration implementation plan](../superpowers/plans/2026-11-24-typescript-migration.md).

**Status: implementation complete.** The audit and rollout, application/browser conversion, strict server/domain typing, React UI typing and final integration were merged through PRs #68–#77 (with focused backend/runtime deliveries including #70–#75). The repository now authors first-party application and test code in TypeScript and retains generated/vendor/config exceptions deliberately.

Residuals recorded by the old migration plan:

- Live desktop/mobile browser and visual regression is a manual acceptance task. It is consolidated under the master visual-overhaul acceptance gate rather than tracked as a second visual QA phase.
- Interactive Windows folder-picker and full user-profile Start.bat/MariaDB startup checks apply only if the legacy Windows launch path remains supported. They are not a prerequisite for the chosen Docker runtime.
- A local MariaDB smoke item in the old migration checklist is superseded for shared verification by the disposable MariaDB/Chromium Runtime smoke workflow. Do not duplicate that test as a separate development phase.

The migration's implementation phases should not be restarted. Update the old status header so it no longer reads as though implementation phases are still gated.

## 5. Repository quality and test-quality plan

**Detailed records:** [Repository quality gates](../development/repository-quality-gates.md), [test-quality audit](../development/test-quality-audit.md), and [recurring engineering errors](../development/recurring-errors.md).

| Quality-plan phase | Status | Evidence / remaining work |
|---|---|---|
| 1 — Error prevention (clone-local hooks, formatting/line endings) | **Implemented** | PR #115 |
| 2 — GitHub Actions responsibility/trigger audit | **Implemented** | PR #115 and later workflow reconciliation |
| 3 — Testing quality | **In progress; incremental** | PR #116 began filter-state behavior seams; PR #158 and #160–#171 substantially expanded Chromium coverage. Continue targeted conversion of source-coupled assertions only when a meaningful executable seam exists; do not delete tests merely to reduce their count |
| 4 — ChatGPT-assisted development protocol | **Implemented** | PR #159; PR template, exact-head checks, manual-check status and evidence-linked error ledger |

Phase 3 is a continuous engineering-quality backlog, not a second user-facing product phase and not a reason to delay the Phase 5 manual acceptance run. Keep its audit current as tests are added or source-coupled checks are replaced.

## 6. Completed or superseded one-off implementation plans

These are historical task plans, not open roadmap phases:

- [Homepage/inspector regressions](../superpowers/plans/2026-11-23-homepage-inspector-regressions.md) — implemented in PR #61.
- [Inspector picker/layout](../superpowers/plans/2026-11-23-inspector-picker-layout.md) — implemented in PR #60.
- [Sidebar simplification](../superpowers/plans/2026-11-23-sidebar-simplification.md) — implemented in PR #63.
- [Preferred development skills router](../superpowers/plans/2026-11-23-preferred-development-router.md) — implemented in PR #54.
- The earlier sidebar-brand-in-header plan is explicitly superseded; follow the later correction that keeps the brand in the sidebar and preserves the collapsed icon rail.

The Phase 2 shell plan (PR #94) and Phase 3 gallery plan (PR #95) are also implementation records for master phases, not extra parallel phases. The Phase 3 gallery plan's unchecked verification/PR boxes are stale and should be reconciled to PR #95.

## 7. Ordered next work

1. **Reconcile roadmap and historical status records** (this documentation PR): make the register discoverable, fix stale phase checkboxes/statuses, and align the Docker guide with the actual Folio Manager Docker mode.
2. **Complete cross-phase QA Stage A human visual review** on the actual Docker-hosted app: shell/sidebar/gallery in desktop, tablet and mobile sizes, light/dark themes, collapsed/expanded sidebar and key hover/focus/selected states. Capture evidence; do not infer a pass from CI.
3. **Complete the master Phase 5 manual acceptance run sheet** for projects, settings, dialogs, keyboard/focus, notifications, physical touch, reduced motion/zoom and screen reader. Record Pass/Fail/Not run with browser/device/theme/viewport and evidence.
4. **Only after Phase 5 passes, start master Phase 6** responsive/accessibility/performance hardening and compare measured performance to the Phase 1 baseline.
5. **Keep quality-plan Phase 3 incremental** as part of normal PR work; do not create another top-level phase numbering system.
6. **Close the Docker operational verification loop** only if the one-time local catalog comparison/backup verification has not already been completed. The deployment code is done; this is a user-data integrity check.

## 8. Plan-management rules

- This register is the index for current project phases. The full visual overhaul plan owns the canonical product phase numbers 0–6.
- Supporting plans may define their own internal phases, but label them with their workstream name (for example, “TypeScript migration Phase 3” or “Repository quality Phase 3”) rather than calling them Folio master phases.
- A PR merge marks an implementation task complete; it does not automatically satisfy manual acceptance or operational migration checks.
- Do not close an acceptance gate on source inspection, unit tests or CI alone where the acceptance record requires real browser/device evidence.
- Preserve historical plan files, but update their status headers/checklists when later PRs complete or supersede the recorded work.
- Before starting a new phase, verify the latest `main`, read this register and the linked detailed plan, and confirm its entry criteria.
