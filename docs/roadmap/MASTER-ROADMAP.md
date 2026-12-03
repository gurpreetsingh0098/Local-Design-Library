# Folio master roadmap and phased-plan register

**Last audited:** 2026-12-03
**Repository baseline:** `main` at `faf8ac8bf87b6b95c654fc6ea053f4fe682118f5`
**Purpose:** One index of every material phased plan found in the repository, with a reconciled status and a single ordered path forward.

This is a register and coordination document. The detailed specifications and implementation plans linked below remain the source of task-level requirements. Do not create a second numbering system for the same product redesign.

## 1. Executive status

There is one canonical, top-level product redesign plan: [Folio full visual overhaul](../superpowers/plans/2026-11-24-folio-full-visual-overhaul.md), with Phases 0–6.

The current position is:

- **Master redesign Phases 0–4:** implementation merged.
- **Master redesign Phase 5:** implementation slices merged; the manual acceptance gate is still open.
- **Master redesign Phase 6:** not started; it is gated on Phase 5 acceptance.
- **The recent “Phase 5 Stage A” shell/sidebar/gallery QA slice:** this is a cross-phase QA tranche, not the master plan's top-level Phase 5. Its focused code corrections and automated browser assertions merged in PR #172. Human screenshot-based visual review remains outstanding.
- **Docker deployment foundation:** the Compose app/database stack, backup/restore, Windows-catalog export/remapping and background indexing worker are implemented. Docker-only runtime retirement (Phase 2) merged in PR #177 on 2026-12-02. Phase 3 network/secrets design is documented as a proposal; implementation has not started. The real user's catalog cutover and local Docker-host restore drill remain separate manual verifications.
- **TypeScript migration:** implementation Phases 0–7 are merged. Remaining browser/visual acceptance is tracked in the redesign gates; legacy Windows folder-picker and Start.bat/MariaDB startup checks were superseded by Docker-only Phase 2 in PR #177 and are no longer active requirements.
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
| 5 | Projects, settings, dialogs and notifications | **Implementation merged; manual acceptance blocked** | Main implementation slices #100–#110 merged. The manual acceptance run sheet remains authoritative; complete the acceptance gate below |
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

- PR #158 added a real Chromium responsive matrix for Gallery, Settings → Libraries, Settings → Server and Image Inspector. It now covers seven viewport profiles (1440×900, 1280×800, 768×1024, 700×900, 390×844, 844×390 and 320×568), checking overflow, dialogs/panels and long-content fixtures.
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


## 3. Docker-only deployment and production-readiness workstream

This is a separate cross-cutting runtime/deployment workstream, not another numbered phase of the visual redesign. **The master roadmap is the canonical status register and execution order.** The [Docker-only production-readiness audit and detailed phase plan](DOCKER-ONLY-PRODUCTION-READINESS.md) contains the full architecture findings, removal inventory and phase-level acceptance criteria. The [Docker deployment guide](../deployment/docker.md) remains the operator setup and migration guide.

### Deployment policy

- **Docker Compose is the only supported application deployment path.** Run the app, background worker, MariaDB and maintenance utilities as Linux containers orchestrated by Compose.
- Supported Docker hosts are Docker Engine with the Compose plugin on Linux and Docker Desktop using Linux containers on Windows. Windows is a host platform only; it is not an application runtime.
- Do not retain a host-run Node.js/MariaDB installation, Windows launcher, native tray manager, shared-hosting deployment or host cron job as an alternative way to run Folio.
- The normal deployment keeps the source image library mounted read-only and persists the catalog and generated app data in Docker volumes. The database is not published to the host network.
- Keep `export:windows-catalog` and source-path remapping temporarily as one-time legacy data migration tools until the user's real catalog has been exported, restored, remapped and verified. Keep the SQLite importer as a one-time import tool. These are not runtime/deployment modes.
- Keep contributor-only utilities (for example local Git hook and agent-skill installers) when they do not start, stop or deploy the application.

### Completed Docker foundation

| Delivery | Status | Evidence / note |
|---|---|---|
| Compose app + MariaDB, read-only library mount, persistent volumes, non-root app and health checks | **Merged** | PR #137 |
| Node.js 26 container base | **Merged** | PR #138 |
| Database backup/restore, checksum/metadata validation and pre-restore safety backup | **Merged** | PR #141 |
| One-time Windows catalog export, Docker restore and source-path remapping | **Merged** | PR #142; actual user-data cutover remains unverified |
| Docker loopback HTTP session/CSRF behavior | **Merged** | PR #144 |
| Historical native Folio Manager Docker controls | **Merged, now superseded** | PR #145; retirement is included in readiness Phase 2 |
| Retire Windows launcher/Explorer runtime checks from the active CI matrix | **Merged** | PR #150; this retired CI checks, not the native runtime itself |

The earlier Docker migration delivered the foundation, but **it did not complete the Docker-only decision**. The Win32 manager and legacy launcher remained after PR #145, and the production Compose stack still needed a dedicated indexing worker. Do not mark this workstream complete merely because the initial Compose conversion merged.

### Docker-only production-readiness phase register

| Phase | Scope | Current status | Dependency / exit condition |
|---|---|---|---|
| 0 | Audit existing runtime paths and establish Docker-only policy | **Complete** | Audit captured in [detailed plan](DOCKER-ONLY-PRODUCTION-READINESS.md); Docker Compose is the sole supported runtime target |
| 1 | Complete production Docker runtime with an indexing/visual-analysis worker | **Implementation merged; local restore acceptance open** | PRs #174 and #176 merged; automated restore and scan-resumption checks pass. Record the separate local Docker-host restore drill before closing operator acceptance |
| 2 | Retire native Windows and shared-hosting deployment paths | **Merged** | PR #177 merged on 2026-12-02 (`6c6ec88`); native runtime paths retired while one-time migration tools remain |
| 3 | Production network and secret boundary | **Design documented; implementation not started** | Proposed architecture in [ADR-001](../decisions/ADR-001-docker-ingress-and-file-secrets.md) and [implementation plan](../superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md), including explicit IPv4 IPAM validation, service-scoped secrets, exact proxy/cookie pairing, ACME egress and local-CA client trust procedures; runtime work is blocked until ADR-001 is Accepted |
| 4 | Data durability and recovery | **Planned** | [Phase 4 implementation plan](../superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md); independently protect originals, secrets and Caddy certificate/CA private keys; implement only after Phase 3/ADR-001 is accepted and verified, then complete the clean-host recovery drill |
| 5 | Reproducible image build and release | **Planned** | Publish immutable versioned images with SBOM/provenance, vulnerability scanning and promotion of the exact tested image digest |
| 6 | Operations and streamlined development workflow | **Planned** | Add worker/queue health visibility and an operator runbook; use Docker as the shared integration environment while keeping fast source checks distinct from deployment |

#### Phase 1 — Merged worker and operational hardening

[PR #174](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/174) merged on 2026-12-02. It adds a dedicated worker that waits for app initialization, processes folder scans and palette analysis continuously, runs non-root with a read-only filesystem and read-only `/library` mount, and is exercised by a Docker fixture that verifies indexing and palette storage.

PR #176 merged on 2026-12-02 and closes both post-merge ECC lifecycle findings. Its latest-head CI passed the MariaDB runtime recovery test (including interrupted scan/re-index of 50 fixture images), Docker Compose backup/restore test with both writers stopped, application checks and full-history secret scan. The separate local Docker-host restore drill remains **Not run** and must be recorded before operator acceptance is closed.

#### Phase 2 — Native runtime retirement boundary

**Merged in [PR #177](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/177) on 2026-12-02.** The change removes the following application runtime paths:

- `Start.bat`, `Start-MariaDB.ps1`, host-runtime `.env.example`, and `tools/FolioManager/` including its Win32 build/test path.
- The tray-manager token/control endpoints, PowerShell folder picker, supervised restart endpoint and Windows browser auto-launch in `server.ts`.
- Settings → Server, the restart UI/client handler, the Windows “Browse this PC” control and `/sources/browse` route. Keep Libraries; source paths must refer to mounted container paths below `/library`.
- The direct-host `npm start` and cron-driven `index:batch` deployment path once the worker is proven. Remove Hostinger/shared-hosting setup and associated tests/docs.
- Obsolete manager build workflow references, styles, test contracts, ignore entries and setup instructions across README, PRODUCT, DESIGN, AGENTS and current planning docs.

Do **not** remove the one-time Windows catalog exporter/source-path remapper before the user's real catalog cutover is complete. Do **not** remove PowerShell contributor utilities solely because Windows is a possible development host. Remove only application runtime/deployment functionality, not host-neutral contributor workflow support.

#### Phase 3 — Production network and secret boundary

**Design documented; implementation not started.** The proposed architecture is recorded in [ADR-001](../decisions/ADR-001-docker-ingress-and-file-secrets.md) and the task-level sequence is in the [Phase 3 implementation plan](../superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md).

The proposal keeps the current direct app endpoint loopback-only and introduces an opt-in Caddy ingress profile. The app and proxy share a dedicated ingress network; database, worker and maintenance services remain on a separate backend network. Express trusts only the explicitly configured proxy address, never every forwarded header or an assumed hop count. App, worker and maintenance credentials move to service-scoped Compose file secrets; production rejects plaintext secret environment fallback. The proposed Caddy container skips trust-store mutation; operators export only `root.crt`, verify its fingerprint and install it into each required host/browser trust store. The private `root.key` remains protected in Caddy `/data`. The host secret files remain plaintext files protected by host ACLs and are not a substitute for an external secrets manager.

Do not enable the ingress profile for public access until a real domain, DNS records, host firewall/router rules, persistent Caddy certificate storage, proxy trust configuration and secure-cookie settings have been reviewed. The default deployment remains loopback-only. Compose file-backed secrets are mounted files, not encrypted host storage; this limitation is part of the ADR and operator documentation.

PR #180 merged on 2026-12-02. It hardens the proposal with explicit Caddy non-root/read-only/capability requirements and regression coverage for all three forwarded headers, unconfigured Host rejection and a backend-only peer bypass. These changes remain design and test guardrails only: ADR-001 is still **Proposed**, Phase 3 runtime implementation has not started, and the default deployment remains loopback-only.

#### Public production-readiness exit gate

The existing Compose default is a private, loopback-only HTTP installation. It must not be described as public-internet ready. Do not mark the Docker production-readiness workstream complete until:

1. Phases 1–6 have passed their automated gates and documented operator acceptance.
2. Fresh install, upgrade and rollback have been exercised on a clean Docker host.
3. Container background indexing and palette analysis are verified against real fixture content.
4. TLS, reverse proxy, trusted proxy configuration, secure cookies, secret-file handling and network boundaries are verified.
5. Database backup/restore and source-library recovery have passed a clean-host drill; private environment/secrets have a separate recovery path.
6. Release images are immutable, scanned and traceable to the source revision and build provenance.
7. The user's one-time catalog migration and gallery/project comparison are recorded as verified. CI fixtures do not prove the integrity of private user data.

The local Docker Compose foundation can be used before this public-production gate is complete, provided the documented loopback-only boundary is respected.

### One-time legacy catalog cutover

PR #142 provides the export, restore and path-remapping tooling, but the repository cannot inspect or verify the user's private Windows MariaDB catalog or original image folders. Keep the original data untouched while executing the documented migration:

1. Export the legacy catalog to a compressed logical backup with checksum/metadata sidecars.
2. Restore into Docker MariaDB, retaining its pre-restore safety backup.
3. Preview source-root mapping to the read-only `/library` mount.
4. Apply the mapping transactionally only after reviewing the dry run.
5. Verify source folders, projects and ordering, pinned/archived state, gallery counts, filters, previews and palette search.
6. Keep the original catalog and export backup until the Docker copy has been compared and trusted.

See [Docker deployment and one-time migration guide](../deployment/docker.md). This data-integrity task is not a separate deployment phase and is not proof of the container runtime's CI status.

## 4. TypeScript migration plan

**Detailed records:** [TypeScript migration audit and phases](../superpowers/plans/2026-11-24-typescript-migration-audit-and-phases.md) and [full TypeScript migration implementation plan](../superpowers/plans/2026-11-24-typescript-migration.md).

**Status: implementation complete.** The audit and rollout, application/browser conversion, strict server/domain typing, React UI typing and final integration were merged through PRs #68–#77 (with focused backend/runtime deliveries including #70–#75). The repository now authors first-party application and test code in TypeScript and retains generated/vendor/config exceptions deliberately.

Residuals recorded by the old migration plan:

- Live desktop/mobile browser and visual regression is a manual acceptance task. It is consolidated under the master visual-overhaul acceptance gate rather than tracked as a second visual QA phase.
- Interactive Windows folder-picker and full user-profile Start.bat/MariaDB startup checks were superseded by Docker-only Phase 2 in PR #177. They are no longer active acceptance requirements; keep the legacy catalog exporter/remapper only as one-time migration tools until the real data cutover is verified.
- A local MariaDB smoke item in the old migration checklist is superseded for shared verification by the disposable MariaDB/Chromium Runtime smoke workflow. Do not duplicate that test as a separate development phase.

The migration's implementation phases should not be restarted. The historical implementation plan's status header and residual checklist were reconciled in PR #192; the remaining Docker-host restore and browser acceptance checks are tracked in their owning workstreams.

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

The Phase 2 shell plan (PR #94) and Phase 3 gallery plan (PR #95) are implementation records for master phases, not extra parallel phases. The gallery plan's implementation tasks and PR record are already marked complete against PR #95; any remaining visual acceptance is tracked under the cross-phase QA tranche above.

### Separate product workstream — External media capture and visual Timeline

**Priority:** Highest-priority new product workstream requested by the owner, after Gallery Phase 3 PRs #209 and #210 were closed out. Stage 1 was shipped in PR #212. This is a separate product track, not another master redesign phase.

**Status (2026-12-03):** Stage 1 link-only capture shipped in PR #212 (`0eb2b90`). PR #216 then corrected the Timeline URL field's valid/invalid accessible-description association and added MariaDB/Chromium regression assertions; all four latest-head CI, MariaDB/Chromium, Docker Compose and secret-scan gates passed on the PR head. Stage 2 provider resolution and embeds have not started. The 2026-12-03 provider-policy review was merged in PR #220; it specifies the proposed YouTube MFK lookup, API-key, data-retention and privacy/terms gates in ADR-002 and the Stage 2 plan. YouTube remains link-only unless those requirements and a separate `www.googleapis.com:443` egress grant are accepted and implemented. The exact Threads endpoint path remains unresolved. ADR-002 still requires explicit owner acceptance; ADR-001 / Docker readiness Phase 3 remains a separate prerequisite where network/secret decisions apply. Keep all provider requests disabled until those gates and host/policy checks pass. See the [External media capture and Timeline specification](../superpowers/specs/2026-12-03-external-media-capture-timeline-design.md), [implementation plan](../superpowers/plans/2026-12-03-external-media-capture-timeline.md), [ADR-002](../decisions/ADR-002-capture-provider-egress.md) and [Stage 2 restricted-egress plan](../superpowers/plans/2026-12-03-capture-provider-egress-and-stage2.md).

**Target outcome:** Save supported public Instagram, Threads and YouTube links; display them as provider-rendered posts/players in a separate visual /timeline masonry wall; make each saved entry removable. Keep external captures separate from the read-only /library image catalogue, its sources / images tables, scan pipeline, palette search and local project-image relationship.

**Provider and data boundaries:**

- Use current official public-post oEmbed APIs for Instagram and Threads, and the official YouTube embedded player. Meta's current oEmbed documentation says tokenless access to Instagram and Threads public embeds is available from 2026-06-15 with a 1,000-request-per-endpoint/hour limit; legacy author and thumbnail fields were removed in 2025. The new adapter must not depend on those removed fields. See [Meta oEmbed Post](https://developers.facebook.com/docs/graph-api/reference/oembed-post/) and [Instagram oEmbed](https://developers.facebook.com/docs/graph-api/reference/instagram-oembed).
- Do not download/cache YouTube video or thumbnail content; the [YouTube Developer Policies](https://developers.google.com/youtube/terms/developer-policies) prohibit downloading, importing, backing up, caching or storing audiovisual copies without prior written approval. Use its standard [embedded player](https://developers.google.com/youtube/player_parameters), not a downloader or scraper.
- Do not scrape private posts, use browser cookies, bypass access controls, or fetch arbitrary user/media URLs. Sanitize/normalize provider output, preserve a link-only fallback, and give the capture worker no /library mount.
- Coordinate provider API egress with Docker readiness Phase 3 / ADR-001. Stage 1 can implement URL validation, local capture storage, deduplication, Timeline cards and removal without external network requests; Stage 2 must not enable provider calls until the egress boundary and live provider contracts are accepted.

**Internal stages:** 0 — product/provider/security contract (documented); 1 — capture records, Add link, deduplication and Remove lifecycle; 2 — official provider resolution and safe embeds; 3 — responsive masonry Timeline wall; 4 — quota-aware reliability, accessibility and final documentation. The detailed plan owns each stage's tasks, tests and exits.

**Acceptance:** Add and remove links without changing the local library; deduplicate canonical public links; render source-hosted images/carousels/videos only through approved provider embeds; show useful unavailable cards; prove URL/SSRF/XSS/CSRF controls; test MariaDB and Chromium flows at mobile and desktop widths; pass all four current-head repository gates. Physical-device and screen-reader review remain manual.

This workstream does not renumber or waive the Folio redesign Phase 5 manual-acceptance gate, Phase 6 entry rule, or Docker readiness phases. The user-prioritized feature work may proceed in parallel where its dependencies allow it.

## 7. Ordered next work

1. **Gallery Phase 3 and External media Stage 1 are merged:** #209 (`68bbd2c`) added the Filters Reset browser regression; #210 (`3e378f2`) refreshed the gallery toolbar, layout modes and card actions; #211 (`0bf1a29`) registered the external-media spec/plan; #212 (`0eb2b90`) shipped link-only capture and Timeline; and #216 corrected the Timeline URL field's accessible-description association with regression coverage. PR #212 and the later #216 fix passed application CI, MariaDB/Chromium runtime, Docker Compose smoke and full-history secret scan on their respective latest heads.
2. **Review the External media Stage 2 architecture proposals:** [ADR-002 — Restricted provider egress](../decisions/ADR-002-capture-provider-egress.md) and the [Stage 2 implementation plan](../superpowers/plans/2026-12-03-capture-provider-egress-and-stage2.md) remain Proposed. The latest policy review now specifies the conditional YouTube `videos.list` MFK lookup, server-side API-key boundary, 30-day data cap, privacy/terms gates and link-only fallback; it does not authorize the additional `www.googleapis.com:443` egress or any provider request. The exact Threads endpoint path and supported-host egress enforcement remain unresolved. Do not implement a capture worker, gateway, adapter, embed or outbound call until the repository owner explicitly accepts the decisions and every host/policy acceptance check passes.
3. **Complete Phase 1 operator acceptance:** perform the separate local Docker-host backup/restore drill with both app and worker stopped throughout restoration; retain the original image folders, MariaDB volume and app-data volume.
4. **Complete the one-time legacy catalog cutover verification** if it has not already been done: export, restore, preview/remap, compare projects and gallery content, and preserve the original catalog until the Docker copy is trusted.
5. **Review and explicitly accept ADR-001 before implementing Docker readiness Phase 3** from [ADR-001](../decisions/ADR-001-docker-ingress-and-file-secrets.md) and the [implementation plan](../superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md). ADR-001 remains Proposed, so runtime implementation is gated. Once accepted, keep the public ingress profile opt-in and the default deployment loopback-only; do not configure a public domain or expose host ports without an operator decision.
6. **Complete cross-phase QA Stage A human visual review** on the Docker-hosted app: shell/sidebar/gallery in desktop, tablet and mobile sizes, light/dark themes, collapsed/expanded sidebar and key hover/focus/selected states. Capture evidence; do not infer a pass from CI.
7. **Complete the master redesign Phase 5 manual acceptance run sheet** for projects, settings, dialogs, keyboard/focus, notifications, physical touch, reduced motion/zoom and screen reader. Record Pass/Fail/Not run with browser/device/theme/viewport and evidence.
8. **Only after redesign Phase 5 passes, start redesign Phase 6** responsive/accessibility/performance hardening and compare measured performance to the Phase 1 baseline. This gate is independent of Docker readiness phases.
9. **Keep Docker readiness Phases 4–6 planned behind Phase 3.** Phase 4 data durability/recovery now has a [task-level implementation plan](../superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md); it treats original images, secrets and Caddy certificate/CA private keys as separate recovery assets, encrypts sensitive archives, and requires a clean-host restore drill. Phase 5 owns immutable image releases and supply-chain evidence; Phase 6 owns operations and development workflow. Do not implement or mark these phases complete ahead of their dependencies.
10. **Keep repository-quality Phase 3 incremental** as part of normal PR work; do not create another top-level Folio redesign phase numbering system.

## 8. Plan-management rules

- This register is the canonical index and status source for all material project workstreams. The full visual overhaul plan owns the Folio redesign phase numbers 0–6; Docker readiness owns its separately named phases 0–6.
- Supporting plans may define their own internal phases, but the master register must include their phase statuses, dependencies and place in the execution order. Label them with their workstream name (for example, “Docker readiness Phase 2”, “TypeScript migration Phase 3” or “Repository quality Phase 3”) rather than calling them Folio redesign master phases.
- A PR merge marks an implementation task complete; it does not automatically satisfy manual acceptance or operational migration checks.
- Do not close an acceptance gate on source inspection, unit tests or CI alone where the acceptance record requires real browser/device evidence.
- Preserve historical plan files, but update their status headers/checklists when later PRs complete or supersede the recorded work.
- Before starting a new phase, verify the latest `main`, read this register and the linked detailed plan, and confirm its entry criteria.
