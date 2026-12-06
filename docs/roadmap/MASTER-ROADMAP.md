# Folio master roadmap and phased-plan register

**Last audited:** 2026-12-06
**Repository baseline:** `main` at `6bee64eb16c87f5f6b93bd5e8020b6010956d818` (PR #285 animated gallery pagination merge).
**Verified implementation baseline:** PR #279's squash commit `a30c2c44397d0af4b34e2a1e4222150984cf8ab4`, documentation-only PR #280's commit `96c82e3db1427df1722370bfd257cc0b8b62549b`, documentation-only PR #281's commit `4010f8f3d04c8743f93c4ae19aa193761cb73d58`, implementation PR #282's squash commit `d827f4f6bd0ee9335f54d8e64c63f32b5100771b`, documentation PR #283's squash commit `f9da4362c43c84fc2eed9f3d4ba084e1953f6908`, and animated pagination PR #285's squash commit `6bee64eb16c87f5f6b93bd5e8020b6010956d818` are on `main`.
**Purpose:** One index of every material phased plan found in the repository, with a reconciled status and a single ordered path forward.

This is a register and coordination document. The detailed specifications and implementation plans linked below remain the source of task-level requirements. Do not create a second numbering system for the same product redesign.

## 1. Executive status

There is one canonical, top-level product redesign plan: [Folio full visual overhaul](../superpowers/plans/2026-11-24-folio-full-visual-overhaul.md), with Phases 0–6.

The current position is:

- **Master redesign Phases 0–4:** implementation merged.
- **Master redesign Phase 5:** implementation slices merged; the manual acceptance gate is still open.
- **Master redesign Phase 6:** not started; it is gated on Phase 5 acceptance.
- **Animated numbered gallery pagination — MERGED — VERIFIED:** [PR #285](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/285) squash-merged to `main` as `6bee64eb16c87f5f6b93bd5e8020b6010956d818` from exact head `0f23d9035cb2ec7bb98fbf53dda2165f80f21976`. Replaces incremental loading with 80-image pages, numbered/Previous/Next links, bookmarkable `?page=N` URLs and a spring-like active-page indicator. Keeps Nunjucks/HTMX server rendering, request-only applied-filter values and page state through inspector navigation. Exact-head application CI [#47577913002](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577913002), MariaDB/Chromium and Docker Compose runtime [#47577912940](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577912940), advisory TypeScript lint [#47577912927](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577912927), and full-history secret scan [#47577912956](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577912956) all passed. Generated browser assets were synchronized by [run #47577700047](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577700047). Owner screenshot, physical touch and screen-reader acceptance remains Not run.
- **Projects sidebar ordering and unlabelled-list correction — MERGED — VERIFIED:** [PR #279](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/279) supplied server-authoritative pinning, pinned-first ordering, pin-to-end sort order and server-confirmed FLIP movement; its squash commit is `a30c2c44397d0af4b34e2a1e4222150984cf8ab4` from exact head `01b2e04b0bab5ba70a3519a2b1c90e079a2b9795`. User clarification was completed in [PR #282](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/282), squash-merged on 2026-12-06 IST as `d827f4f6bd0ee9335f54d8e64c63f32b5100771b` from exact head `91378f0de10804d825bcdb1d7c58e2f6961f89a0`. The final sidebar is one continuous, unlabelled list ordered pinned first, then unpinned; pin icons communicate state; Archived stays in its separate disclosure; no Projects-header filter or Pinned/Unpinned section labels are present. Pinning appends to the end of pinned projects, and the affected/displaced rows animate after server confirmation. Exact-head Verify application [#47571649460](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47571649460), MariaDB/indexing/Chromium runtime and production Compose smoke [#47571649614](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47571649614), full-history secret scan [#47571649469](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47571649469), and advisory TypeScript lint [#47571649526](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47571649526) all passed on PR #282's exact head. Production `compose.yaml`, `Dockerfile` and port 5057 are unchanged. Manual owner visual, touch and accessibility acceptance remains outstanding.
- **Default-app Projects and gallery-density refinement — MERGED — VERIFIED:** [PR #275](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/275) squash-merged on 2026-12-05 as `8a8472b725580f64048c8eea57dea0428bf14fb4` from exact head `ceda97f164bf1a2a16a51783297ef9afb39761c0`. It removes the custom tooltip overlay, replaces Pinned / All projects headings with a continuous server-ordered list and Projects dropdown, retains the separate Archived disclosure, preserves server-authoritative pinning and FLIP motion, and adds the sliding Roomy / Balanced / Compact selection indicator. Exact-head application CI [#47562954646](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47562954646), MariaDB/Chromium + Docker Compose Runtime [#47562954703](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47562954703), full-history secret scan [#47562954619](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47562954619), Biome [#47562954652](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47562954652) and generated-asset sync [#47562949135](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47562949135) all passed. Production `compose.yaml` and `Dockerfile` are unchanged; the default app remains on port 5057. Manual rendered/touch/screen-reader acceptance remains open.
- **The recent “Phase 5 Stage A” shell/sidebar/gallery QA slice:** this is a cross-phase QA tranche, not the master plan's top-level Phase 5. Its focused code corrections and automated browser assertions merged in PR #172. Human screenshot-based visual review remains outstanding.
- **Docker deployment foundation:** the Compose app/database stack, backup/restore and background indexing worker are implemented. The owner reports the local database-catalog and original-image-folder backup/restore drill completed on 2026-12-03 and confirms the legacy catalog cutover complete on 2026-12-04. The transitional Windows export, SQLite import and source-path remapping tools are retired in PR #236; these were never Docker runtime requirements. Docker-only runtime retirement (Phase 2) merged in PR #177. Phase 3 network/secrets design is documented as a proposal; implementation has not started. The owner-stated eventual target is a server accessed over the public internet through a domain name, so Phases 3–6 and the public-readiness gates are prerequisites before exposure.
- **TypeScript migration:** implementation Phases 0–7 are merged. Remaining browser/visual acceptance is tracked in the redesign gates; legacy Windows folder-picker and Start.bat/MariaDB startup checks were superseded by Docker-only Phase 2 in PR #177 and are no longer active requirements.
- **Repository quality/test-quality plan:** Phases 1, 2 and 4 are implemented; Phase 3 remains an incremental testing-quality workstream. It is not a separate product release phase.
- **Architecture and framework audit:** source/configuration audit is complete. Recommendation: keep Node/Express, Nunjucks/HTMX, React islands, MariaDB/mysql2, Vite and Docker Compose. Workstreams A1 Node 26.14.0 alignment ([PR #266](https://github.com/gurpreetsing0098/Local-Design-Library/pull/266)), A2 private thumbnail cache ([PR #270](https://github.com/gurpreetsing0098/Local-Design-Library/pull/270)) and A3 default 10k asset/runtime baseline are complete. A3's successful disposable 10k run [#47498777686](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47498777686) produced inspected artifact [#15924051870](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47498777686/artifacts/15924051870); the report records SQL plans and p50/p95, six browser profiles, preview timings, 24/24 worker throughput and the asset comparison. The 100k/500k tiers remain opt-in and unrun. Workstream A4 contributor-check commands and advisory Biome pilot are merged in PR #276; its explicit development Compose overlay is the current in-progress slice in PR #277. Database migrations/least-privilege roles and module boundaries remain unstarted. The implementation register is [Folio architecture audit and modernization plan](../superpowers/plans/2026-12-04-folio-architecture-audit-and-modernization-plan.md). No framework rewrite or production component runtime was introduced.
- **Gallery toolbar/sidebar control refresh:** merged and verified in PR #229 (`0a58fe5`); the latest PR head `7712da1` passed application CI, MariaDB/Chromium + Docker Compose runtime and full-history secret scan. Human screenshot/device acceptance remains open. This is a cross-phase refinement to completed shell/gallery work, not a new top-level redesign phase.
- **Guarded direct-merge workflow:** MERGED — VERIFIED in [PR #233](https://github.com/gurpreetsing0098/Local-Design-Library/pull/233) as squash commit `59891784539a0f6e28cced925ac82d6734020f30`. The continuity protocol, AGENTS.md and ChatGPT Project instructions now use direct merge after latest-head verification, ruleset review and diff/thread checks. PR #233 passed application CI [#47197205538](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47197205538), MariaDB/Chromium + Docker Compose runtime [#47197205461](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47197205461), and full-history secret scan [#47197205453](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47197205453). GitHub accepted a direct squash merge pinned to the verified head SHA while allow_auto_merge remained disabled; no branch-protection bypass was used.
- **Gallery controls and anchored project picker:** MERGED — VERIFIED in [PR #232](https://github.com/gurpreetsing0098/Local-Design-Library/pull/232) as squash commit `f5d342774fc4a51e5859d3f65bba4975d8335a12`. It delivers the global lazy picker, card/inspector triggers, category-only card label, density capsule, neutral Filters/search controls, softer picker borders and modal-context correction. The PR's final head passed application CI, MariaDB/Chromium + Docker Compose runtime and full-history secret scan. Owner screenshot/device/screen-reader acceptance remains outstanding. PR #230 remains closed unmerged and must not be reused.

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

### Cross-phase refinement: gallery toolbar and sidebar controls

**Status: MERGED — VERIFIED in PR #229 as `0a58fe5`; its latest PR head `7712da1` passed all four required automated gates; human visual acceptance remains open.** The owner subsequently clarified that Roomy/Balanced/Compact should reuse the former Masonry/Grid capsule geometry without restoring a grid mode. The gallery now has one natural-proportion masonry presentation and three labeled density choices. The category rail shows real category labels, fades its edges when options overflow and provides left/right scroll arrows on hover or keyboard focus; touch users can swipe the rail and use 44px arrow targets. Filters keeps its existing query semantics and 40px target while matching the density control's neutral surface and border.

The durable task plan is [Gallery toolbar and sidebar-control refresh](../superpowers/plans/2026-12-03-folio-gallery-toolbar-sidebar-control-refresh.md). It preserves the Folio Studio visual identity, existing filter semantics and the independent density preference shared by library/project galleries. The separate Grid toggle and gallery-layout preference have been removed. Category/sort/density controls use 36px desktop pills; Filters remains 40px; top-bar icon controls are 44px circles and coarse-pointer targets are at least 44px. The collapsed rail remains 86px for fine pointers and 92px for coarse pointers, retaining 40px navigation rows and the 28px Projects heading. The desktop collapse control is inside the sidebar brand row; the mobile menu stays in the top bar. Source and generated assets are committed on PR #229, including removal of the stale layout controller through the corrected asset-sync workflow. The earlier source head `66de633` passed its then-current gates; the full follow-up implementation and generated assets now pass [application CI](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47138537340), [MariaDB/Chromium + Docker Compose](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47138537420) and [full-history secret scan](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47138537670) on `95ebab3`. A checkpoint-only PR update triggers another exact-head run. Human screenshot/device acceptance remains open. This work is a cross-phase refinement, not a new redesign phase.

### Cross-phase refinement: numbered gallery pagination

**Status: MERGED — VERIFIED in [PR #285](https://github.com/gurpreetsing0098/Local-Design-Library/pull/285) as squash commit `6bee64eb16c87f5f6b93bd5e8020b6010956d818` from exact head `0f23d9035cb2ec7bb98fbf53dda2165f80f21976`.** The main library gallery now uses numbered, bookmarkable pagination (80 images per page), Previous/Next links, a bounded page window, a live result-range summary and a spring-like active-page indicator. The current page is encoded in `?page=N` (including page 1); clean links retain search/category/sort, while applied filters are carried in HTMX request parameters only. Inspector links and adjacent-image navigation preserve page state. The renderer remains Nunjucks/HTMX with the native Web Animations API; no React rewrite or production animation dependency was added. Static first paint, keyboard semantics, 44px coarse-pointer targets, reduced-motion feedback and the first-images-after-indexing path are covered by implementation and tests. Exact-head application CI [#47577913002](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577913002), MariaDB/Chromium and Docker Compose runtime [#47577912940](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577912940), advisory TypeScript lint [#47577912927](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577912927), and full-history secret scan [#47577912956](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577912956) all passed. Generated frontend assets were synchronized by [run #47577700047](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47577700047). Owner visual, physical touch and screen-reader acceptance remains Not run.

### Cross-phase refinement: gallery controls and anchored project picker

**Status: MERGED — VERIFIED in [PR #232](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/232) as squash commit `f5d342774fc4a51e5859d3f65bba4975d8335a12`.** This is a cross-phase refinement, not a new numbered master redesign phase. The merged PR head was `c57c2e7eddf88e983a0d0f83fc52543f4b3c6791`; implementation/test code last changed in `35a499f`.

**All required automated gates passed on the exact PR head:** application CI [#47194452591](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47194452591); MariaDB/Chromium runtime plus Docker Compose smoke [#47194452933](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47194452933); full-history secret scan [#47194452641](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47194452641). Generated frontend assets are synchronized by run [#47181515523](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47181515523), producing `11abf2c172c6198d81bbb849194445ad03030d53`; no client/UI source changes followed that sync. The earlier browser timeout in #47191257847 was a test predicate checking the first project row; corrected on `35a499f`, and the subsequent full browser runtime passed.

The complete 25-file PR diff was reviewed; PR #232 merged to `main` with no unresolved review threads. The active `main` ruleset required zero approving reviews, resolved threads, and the application/MariaDB checks; all required checks passed. The squash merge was accepted while repository metadata reported `allow_auto_merge=false`, confirming that direct merging does not require the auto-merge setting. Owner screenshot/touch/screen-reader acceptance remains **Not run** and is separate from automation.

The owner re-reviewed the running local UI using two current-state screenshots and the original Osenary/Grid inspiration reference. The supplied screenshots show an unaccepted result: categories still wrap, the density control does not use the intended segmented-capsule visual language, Filters is not the matching filled neutral pill, and card Add opens the image viewer before the picker. The inspector's Add and picker borders are too dark.

- PR #230 is closed as superseded and must not be reused. Its automated checks did not constitute the owner's visual acceptance.
- Use the former Masonry/Grid control only as the **visual shape** for a three-option icon-led Roomy/Balanced/Compact density capsule; preserve the one masonry presentation and existing `local-design-library-density` storage value.
- Enforce a single-row horizontal category rail at every viewport, with subtle neutral inactive chips, dark active chip, overflow fades and arrows.
- Give Filters the same soft neutral filled pill surface as inactive categories; retain its icon, count, chevron and existing filter semantics.
- Give each image card one bottom-left category pill; do not render filename/file-type captions. Preserve filename/category accessibility. Keep image, Add and Open original actions independent.
- Replace the card Add click-through-to-inspector flow with one shared, lazy-loaded project picker in the browser top layer, anchored to the actual card Add trigger. Reuse the inspector's existing project-choice and membership routes; do not create a duplicate membership system or preload choices for every card.
- Keep the one shared picker interactive in both contexts: page-level for gallery-card use, temporarily reparented inside the active native modal inspector dialog when opened by the inspector Add trigger, because content outside a modal dialog is inert.
- Soften all project-picker-family border declarations to `--line`, including Add hover/expanded, picker shell, search field, popover override and inspector-specific Add override. Do not weaken the global `--line-strong` token or unrelated borders.
- Follow the detailed [implementation and motion plan](../superpowers/plans/2026-12-03-folio-gallery-controls-and-project-picker-redesign.md). Preserve reduced-motion, keyboard/focus, light/dark and 44px coarse-pointer requirements.

Acceptance requires Chromium checks that card Add never requests the image-inspector route, the picker anchors to the clicked trigger and adds/removes/creates for the correct image, categories never wrap, density/Filters/category styles match in both themes, and project-picker borders use `--line`. All four exact-head GitHub gates must pass. Human screenshot/device/screen-reader acceptance remains separate; do not claim it from automation.

### Cross-phase refinement: single-row Gallery toolbar, shared image cards, project identity, primitives and motion

**Status: IN PROGRESS — Slices 1–5 implementation are merged; Slice 6 now produces cross-surface visual evidence in CI, while owner visual/accessibility/device acceptance remains open.** This extends the existing Gallery Phase 3 and Projects Phase 5 work; it is not a new numbered redesign phase and does not replace or close the Phase 5 manual acceptance gate.

**Slice 1 — MERGED — VERIFIED:** [PR #242](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/242) directly squash-merged as `9522bd0e6997f12a823a461c884c026d654749cf` from exact head `e0264f9750fc0a3ef3ca2cd7d3799d7919d22b12`. It implements the single-line horizontal control rail, circular density actions, Sort/Filters pills, active-filter pills and labeled Search. Application CI [#47264271633](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47264271633), MariaDB/Chromium plus Docker Compose [#47264271610](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47264271610), and full-history secret scan [#47264271617](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47264271617) passed. Generated React output was synchronized in [run #47263147660](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47263147660) and committed as `a25d59d`. Human visual/device/keyboard/screen-reader acceptance remains Not run.

The owner supplied three comparison screenshots on 2026-12-04: the desired curated-gallery control language, Folio's current project detail, and Folio's current gallery with toolbar callouts. The new direction is recorded in the [Gallery toolbar, shared cards, project identity, primitives and motion plan](../superpowers/plans/2026-12-04-folio-gallery-toolbar-cards-project-identity-primitives-motion.md).

The plan covers:
- One horizontal row for categories, the Roomy/Balanced/Compact density capsule, Sort and Filters; truly circular density buttons inside one capsule; Sort and Search as labeled pills; active filters as pills.
- A shared image-card presentation across the main gallery, project collection and project suggestions, retaining context-specific Add/Remove/Open-original actions and project drag reordering.
- Full-row active-project highlighting including pin and More-options controls, neutral sidebar labels, and a project detail title/identity lockup with a small project-color marker rather than colored title text.
- A scoped primitives decision: Folio has shadcn-style configuration and three React islands but no actual Radix/Base UI/React Aria dependency. Evaluate progressive Base UI adoption in a real React island, leaving simple native elements and the Nunjucks/HTMX architecture intact.
- A surface-specific motion thesis with feedback and continuity, reduced-motion/keyboard/touch guarantees, and an explicit dependency/bundle gate before introducing Motion or Animate UI.

**Execution order:** baseline screenshots and source inventory (complete) → single-row toolbar/control geometry (Slice 1, PR #242 merged) → shared image-card contract (Slice 2, PR #244 merged) → sidebar and project identity (Slice 3, PR #247 merged) → one-component primitive pilot/evidence review (Slice 4, PR #248 closed with a decision to retain native controls) → purposeful motion (Slice 5, PR #249 merged) → cross-surface browser/accessibility/performance and owner acceptance (Slice 6, remaining).

**Slice 2 — MERGED — VERIFIED:** [PR #244](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/244) squash-merged as `5c56af4b449ade68cc712a372dccb3e900206b1c`. One shared Nunjucks image-card presentation now serves Gallery, Project Collection and suggestions while preserving context-specific actions and existing routes.

**Slice 3 — MERGED — VERIFIED:** [PR #247](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/247) squash-merged as `249280c9de4748271d4506c2e8e96c0e6b223c3f`. Project selection spans the full sidebar row and saved color remains a neutral-title identity marker.

**Slice 4 — CLOSED — DECISION RECORDED:** [PR #248](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/248) merged as `ce55c2a616665522c783b010c37b8d98e1d4ce17`. The audited React density control retains its native implementation; no Base UI dependency or blanket primitive migration was justified.

**Slice 5 — MERGED — VERIFIED:** [PR #249](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/249) squash-merged as `6cee2a3b34746ec353ea017e2a3511a17f867ade` from exact head `43e31112273c3b2383a3c8c1e4360eab8684bb66`. Saved project-color markers use a 120ms background/border-only transition, no first-paint animation and an exact 0ms reduced-motion path. Application CI [#47335387591](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47335387591), MariaDB/Chromium plus Docker Compose [#47335387675](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47335387675), and full-history secret scan [#47335387677](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47335387677) all passed on the exact PR head. No complex coordinated transition justified adding Motion/Animate UI; keep such a dependency deferred until a real use case warrants its bundle and lifecycle cost.

**Slice 6 — AUTOMATED VISUAL EVIDENCE — MERGED — VERIFIED:** [PR #251](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/251) adds temporary Chromium captures for Gallery, Project Collection and Suggestions in light and dark themes (six PNGs, 1440×900 CSS px). The MariaDB/Chromium run uses only disposable filesystem/database fixtures and uploads artifact `folio-cross-surface-visual-evidence` [run #47342400081](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47342400081), ID `15845846223`, retained until 2026-12-11. Exact-head CI [#47342400086](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47342400086), runtime/Docker [#47342400081](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47342400081) and full-history secret scan [#47342400115](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47342400115) all passed. The captures are comparison material only; Phase 5 manual visual, physical touch, keyboard and screen-reader acceptance is still open.

The prior gallery-control and project-picker implementations remain the source of their preserved behavior contracts. The new plan supersedes neither their data/query semantics nor the current manual QA result tables. Update the existing Phase 5 acceptance run sheet for the affected surfaces; do not start redesign Phase 6 until the complete manual gate passes.

### Unified component system and Animate UI motion refinement (2026-12-04)

**Status: PHASE 0 INVENTORY MERGED — PHASE 1 POC VERIFIED — PHASE 2 TARGET SELECTED — PHASE 3 CANONICAL API/TOKEN CONTRACT COMPLETE — PHASE 4 REAL-APP PILOT GATED.**

The [component-system and Animate UI motion plan](../superpowers/plans/2026-12-04-folio-animate-ui-motion-audit.md) has two linked tracks: consolidate repeated native, Nunjucks, HTMX and React patterns into one canonical component contract; then apply Animate UI's role-aware motion principles component by component. Phase 3's [canonical API, token mapping and native exceptions](../development/component-system-contract.md) are complete and merged in [PR #264](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/264); production runtime adoption remains gated by Phase 4's real-app pilot and owner acceptance.

**Phase 0 — inventory:** [PR #259](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/259) merged the source-backed coverage map for 16 Nunjucks templates/HTMX fragments/macros, three React feature islands, two React primitives, eight central behavior modules and the visual/CSS contract. Its original application, MariaDB/runtime and secret-scan gates passed.

**Phase 1 — compatibility POC:** [PR #261](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/261) merged by squash as `6cb81d4a1b539efe95acaa3801d6e47af7981af3` from exact head `f16ac0a57f71e4e263b5a59fd80829867208b195`. The isolated fixture pins Web Awesome Core `3.15.0` and passes **22/22** Chromium checks across Nunjucks, React 19 and HTMX. Exact-head application CI [#47449898062](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898062), MariaDB/SQLite import + Docker runtime [#47449898056](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898056), full-history secret scan [#47449898273](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898273) and the dedicated POC [#47449898128](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898128) all passed. The 14-file PR changed only the isolated fixture and path-filtered workflow; production dependencies, routes, UI, generated assets and data were untouched. Light/dark screenshot-pixel checks measured `#FFFFFF` and `#0F1011`; entry/exit and reduced-motion checks passed. The temporary evidence artifact is `folio-web-awesome-compatibility-poc`, ID `15902635374`, retained through 2026-12-18.

**Phase 2 — target decision:** [ADR-002](../decisions/ADR-002-web-awesome-core-component-runtime.md) selected **Web Awesome Core 3.15.0** for Phase 3 canonical API/token design, now completed in PR #264. Weighted score: **83/100**, versus **69/100** for the desk-researched shadcn + Base UI + Animate UI alternative. Web Awesome wins primarily because one custom-element runtime spans existing Nunjucks/HTMX and React 19; no material POC criterion justified the conditional React-first fallback POC. The alternative was not equivalently browser-tested. The audited Folio screens do not require Pro-only Date Picker, Combobox or File Input features.

**Decision boundary:** the selected runtime remains a target, not an installed production dependency. Phase 3's canonical component/token contract is complete. No screen migration or broad React conversion is authorized. Keep the existing Express, Nunjucks, HTMX and React-island architecture. Phase 4 must resolve ADR-002's residual form/menu/notification cases, test a measured cross-renderer cherry-pick against `npm run perf:assets`, and pass the accessibility, package/license/SBOM and owner-acceptance gates before production adoption.

The shared button-press, radio-selection and dropdown-popover slices are CSS-only and add no animation runtime. Enabled action buttons and radio choices use a 0.97 press scale over the 120ms fast-motion token. Native gallery radios animate a 300ms selected surface and spring-like dot; project-colour choices animate a halo behind the hue. Dropdown-style project, sort, shared picker and notification popovers use an anchored 0.8-to-1 scale/fade with a 440ms spring-like settle and a reversed exit; reduced motion keeps opacity feedback only. These slices do not close the remaining native dialog, filter disclosure, toast lifecycle, reorder, full inspector or full-app motion audit. The POC proves only its own entry/exit and reduced-motion behavior; the full-app Animate UI CLI audit and owner live browser/device motion review remain unrun. Owner Phase 5 visual, physical-touch, keyboard and screen-reader acceptance remains open; this work does not permit master Phase 6. Docker readiness Phase 3 remains independently blocked pending ADR-001 acceptance.

### Phase 6 entry rule

Phase 6 starts only after Phase 5's manual result table is complete and all required groups pass. Its work is:

- Responsive review including mobile landscape and high zoom.
- Accessibility review of focus, semantics, contrast, status announcements and assistive technology.
- Reduced-motion and physical touch review.
- Performance comparison to the Phase 1 baseline, including critical-path assets, image priority/lazy loading, layout stability and inspector/database query cost.
- Evidence-based removal of obsolete CSS/code and final documentation/diff review.


## 3. Docker-only deployment and production-readiness workstream

This is a separate cross-cutting runtime/deployment workstream, not another numbered phase of the visual redesign. **The master roadmap is the canonical status register and execution order.** The [Docker-only production-readiness audit and detailed phase plan](DOCKER-ONLY-PRODUCTION-READINESS.md) contains the full architecture findings, removal inventory and phase-level acceptance criteria. The [Docker deployment guide](../deployment/docker.md) remains the operator setup, backup/restore and recovery guide.

### Deployment policy

- **Docker Compose is the only supported application deployment path.** Run the app, background worker, MariaDB and maintenance utilities as Linux containers orchestrated by Compose.
- Supported Docker hosts are Docker Engine with the Compose plugin on Linux and Docker Desktop using Linux containers on Windows. Windows is a host platform only; it is not an application runtime.
- Do not retain a host-run Node.js/MariaDB installation, Windows launcher, native tray manager, shared-hosting deployment or host cron job as an alternative way to run Folio.
- The normal deployment keeps the source image library mounted read-only and persists the catalog and generated app data in Docker volumes. The database is not published to the host network.
- The one-time Windows catalog exporter, SQLite importer and source-path remapper were retired in PR #236 after the owner confirmed the real catalog cutover complete. Do not reintroduce them as runtime or recurring maintenance modes.
- Keep contributor-only utilities (for example local Git hook and agent-skill installers) when they do not start, stop or deploy the application.

### Completed Docker foundation

| Delivery | Status | Evidence / note |
|---|---|---|
| Compose app + MariaDB, read-only library mount, persistent volumes, non-root app and health checks | **Merged** | PR #137 |
| Node.js 26 container base | **Merged** | PR #138 |
| Database backup/restore, checksum/metadata validation and pre-restore safety backup | **Merged** | PR #141 |
| One-time Windows catalog export, Docker restore and source-path remapping | **Owner-confirmed complete; tools retired** | PR #142 supplied the tooling; the owner confirmed the real catalog cutover on 2026-12-04; PR #236 removed the one-time utilities |
| Docker loopback HTTP session/CSRF behavior | **Merged** | PR #144 |
| Historical native Folio Manager Docker controls | **Merged, now superseded** | PR #145; retirement is included in readiness Phase 2 |
| Retire Windows launcher/Explorer runtime checks from the active CI matrix | **Merged** | PR #150; this retired CI checks, not the native runtime itself |

The earlier Docker migration delivered the foundation, but **it did not complete the Docker-only decision**. The Win32 manager and legacy launcher remained after PR #145, and the production Compose stack still needed a dedicated indexing worker. Do not mark this workstream complete merely because the initial Compose conversion merged.

### Docker-only production-readiness phase register

| Phase | Scope | Current status | Dependency / exit condition |
|---|---|---|---|
| 0 | Audit existing runtime paths and establish Docker-only policy | **Complete** | Audit captured in [detailed plan](DOCKER-ONLY-PRODUCTION-READINESS.md); Docker Compose is the sole supported runtime target |
| 1 | Complete production Docker runtime with an indexing/visual-analysis worker | **Implementation merged; local backup/restore acceptance owner-reported complete** | PRs #174 and #176 merged; automated restore and scan-resumption checks pass. The owner confirmed successful local catalog and original-image-folder backup/restore on 2026-12-03; broader clean-host recovery remains in Phase 4 |
| 2 | Retire native Windows and shared-hosting deployment paths | **Merged** | PR #177 merged on 2026-12-02 (`6c6ec88`); PR #236 later retired the completed one-time migration tools |
| 3 | Production network and secret boundary | **Design documented; implementation not started** | Proposed architecture in [ADR-001](../decisions/ADR-001-docker-ingress-and-file-secrets.md) and [implementation plan](../superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md), including explicit IPv4 IPAM validation, service-scoped secrets, exact proxy/cookie pairing, ACME egress and local-CA client trust procedures; runtime work is blocked until ADR-001 is Accepted |
| 4 | Data durability and recovery | **Planned** | [Phase 4 implementation plan](../superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md); independently protect originals, secrets and Caddy certificate/CA private keys; implement only after Phase 3/ADR-001 is accepted and verified, then complete the clean-host recovery drill |
| 5 | Reproducible image build and release | **Planned** | Publish immutable versioned images with SBOM/provenance, vulnerability scanning and promotion of the exact tested image digest |
| 6 | Operations and streamlined development workflow | **Planned** | Add worker/queue health visibility and an operator runbook; use Docker as the shared integration environment while keeping fast source checks distinct from deployment |

#### Phase 1 — Merged worker and operational hardening

[PR #174](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/174) merged on 2026-12-02. It adds a dedicated worker that waits for app initialization, processes folder scans and palette analysis continuously, runs non-root with a read-only filesystem and read-only `/library` mount, and is exercised by a Docker fixture that verifies indexing and palette storage.

PR #176 merged on 2026-12-02 and closes both post-merge ECC lifecycle findings. Its latest-head CI passed the MariaDB runtime recovery test (including interrupted scan/re-index of 50 fixture images), Docker Compose backup/restore test with both writers stopped, application checks and full-history secret scan. **Owner-reported local acceptance:** on 2026-12-03 the owner confirmed successful backup and restore of the MariaDB catalog and original image folders using the previously supplied commands. This closes the separate local Docker-host backup/restore drill on owner report; GitHub CI and this assistant did not inspect the private host data. The database procedure requires both app and worker stopped throughout restore. The owner separately confirmed the one-time legacy catalog cutover complete on 2026-12-04; Phase 4 clean-host/off-host recovery remains separate.

#### Phase 2 — Native runtime retirement boundary

**Merged in [PR #177](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/177) on 2026-12-02.** The change removes the following application runtime paths:

- `Start.bat`, `Start-MariaDB.ps1`, host-runtime `.env.example`, and `tools/FolioManager/` including its Win32 build/test path.
- The tray-manager token/control endpoints, PowerShell folder picker, supervised restart endpoint and Windows browser auto-launch in `server.ts`.
- Settings → Server, the restart UI/client handler, the Windows “Browse this PC” control and `/sources/browse` route. Keep Libraries; source paths must refer to mounted container paths below `/library`.
- The direct-host `npm start` and cron-driven `index:batch` deployment path once the worker is proven. Remove Hostinger/shared-hosting setup and associated tests/docs.
- Obsolete manager build workflow references, styles, test contracts, ignore entries and setup instructions across README, PRODUCT, DESIGN, AGENTS and current planning docs.

The one-time Windows catalog exporter, SQLite importer and source-path remapper were retired in PR #236 after the owner confirmed the real catalog cutover complete. Keep PowerShell contributor utilities where they support the Windows development host; remove obsolete application migration paths without dropping Windows Docker Desktop support.

**Windows host / application-runtime boundary audit — COMPLETE; PR #238 MERGED — VERIFIED (2026-12-04).** The live `main` tree and relevant configuration were re-audited after PR #236. No native Windows app runtime remains and no further functionality needs to be ported into Docker. Preserve only the supported Windows-host/developer surface:

- Impeccable's `impeccable.cmd` and bundled Windows executable are authoring-skill tooling, excluded from the Docker build context.
- `scripts/install-agent-capabilities.ps1` and `scripts/install-git-hooks.ps1` are optional contributor setup scripts; they do not launch or deploy Folio.
- PowerShell/Robocopy backup and restore procedures are needed on Windows Docker Desktop hosts because original image folders remain host-side and read-only in containers. The Windows bind-mount example in `.env.example` is also current.
- The `win32` branch in `src/database/database.ts::pathHash` preserves Windows path identity for host-side execution/tests; it is not an application runtime path.
- Defensive ignores for a leftover secret-bearing `docker.env` and historical SQLite/database files remain protective. The Docker guide's old-`docker.env` section is a one-time migration note; Compose reads root `.env` only.
- The historical runtime-smoke job label mentioning SQLite remains because the active `Protect main` ruleset requires that exact status context. The importer itself and package dependency are gone; rename the check only as a coordinated ruleset update.

The audit covered the recursive repository tree (525 tracked files), all 13 first-party server modules under `src/`, scripts, workflows, Docker/Compose files, package metadata/lockfile, deployment/agent documentation and PR #236's removal diff. No Windows runtime runner, launcher, Explorer integration, SQLite package dependency or remaining Windows application feature was found. This was a GitHub source/configuration review, not a local Windows-machine test.

PR #238 merged as `2da8c70460fca0398c6e06cda8f80136ebd248f9`; its exact PR head `7ff50be5d8c90a365069f38a4a9924f356f0d389` passed application CI [#47214378617](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47214378617), MariaDB/Chromium + Docker Compose runtime [#47214378700](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47214378700), and full-history secret scan [#47214378793](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47214378793).

#### Phase 3 — Production network and secret boundary

**Design documented; implementation not started.** The proposed architecture is recorded in [ADR-001](../decisions/ADR-001-docker-ingress-and-file-secrets.md) and the task-level sequence is in the [Phase 3 implementation plan](../superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md).

The proposal keeps the current direct app endpoint loopback-only and introduces an opt-in Caddy ingress profile. The app and proxy share a dedicated ingress network; database, worker and maintenance services remain on a separate backend network. Express trusts only the explicitly configured proxy address, never every forwarded header or an assumed hop count. App, worker and maintenance credentials move to service-scoped Compose file secrets; production rejects plaintext secret environment fallback. The proposed Caddy container skips trust-store mutation; operators export only `root.crt`, verify its fingerprint and install it into each required host/browser trust store. The private `root.key` remains protected in Caddy `/data`. The host secret files remain plaintext files protected by host ACLs and are not a substitute for an external secrets manager.

Do not enable the ingress profile for public access until a real domain, DNS records, host firewall/router rules, persistent Caddy certificate storage, proxy trust configuration and secure-cookie settings have been reviewed. The default deployment remains loopback-only. Compose file-backed secrets are mounted files, not encrypted host storage; this limitation is part of the ADR and operator documentation.

PR #180 merged on 2026-12-02. It hardens the proposal with explicit Caddy non-root/read-only/capability requirements and regression coverage for all three forwarded headers, unconfigured Host rejection and a backend-only peer bypass. These changes remain design and test guardrails only: ADR-001 is still **Proposed**, Phase 3 runtime implementation has not started, and the default deployment remains loopback-only. The owner has now stated the future target is a server accessed over the public internet through a domain name; review this exact proposal against that target before explicitly accepting it. This does not authorize public DNS, firewall or host-binding changes.

#### Public production-readiness exit gate

The existing Compose default is a private, loopback-only HTTP installation. It must not be described as public-internet ready. Do not mark the Docker production-readiness workstream complete until:

1. Phases 1–6 have passed their automated gates and documented operator acceptance.
2. Fresh install, upgrade and rollback have been exercised on a clean Docker host.
3. Container background indexing and palette analysis are verified against real fixture content.
4. TLS, reverse proxy, trusted proxy configuration, secure cookies, secret-file handling and network boundaries are verified.
5. Database backup/restore and source-library recovery have passed a clean-host drill; private environment/secrets have a separate recovery path.
6. Release images are immutable, scanned and traceable to the source revision and build provenance.
7. The owner-confirmed one-time catalog migration is recorded as complete (2026-12-04); CI fixtures do not independently prove the integrity of private user data.

The local Docker Compose foundation can be used before this public-production gate is complete, provided the documented loopback-only boundary is respected.

### One-time legacy catalog cutover — owner-confirmed complete

**Status: OWNER-REPORTED COMPLETE (2026-12-04).** The owner has directed that all legacy catalog migrations be treated as complete. PR #142 supplied the historical Windows catalog export, Docker restore and source-path remapping tools; PR #236 removes those no-longer-needed utilities and their runtime/test wiring. The assistant did not independently inspect the private Windows catalog, Docker database or original image folders. Preserve the completed backup/restore procedures for future recovery, but do not keep the one-time migration utilities as active application capabilities.

This historical migration record remains for traceability. It is not an open task or a reason to retain host-side Windows application runtime code.
## 4. TypeScript migration plan

**Detailed records:** [TypeScript migration audit and phases](../superpowers/plans/2026-11-24-typescript-migration-audit-and-phases.md) and [full TypeScript migration implementation plan](../superpowers/plans/2026-11-24-typescript-migration.md).

**Status: implementation complete.** The audit and rollout, application/browser conversion, strict server/domain typing, React UI typing and final integration were merged through PRs #68–#77 (with focused backend/runtime deliveries including #70–#75). The repository now authors first-party application and test code in TypeScript and retains generated/vendor/config exceptions deliberately.

Residuals recorded by the old migration plan:

- Live desktop/mobile browser and visual regression is a manual acceptance task. It is consolidated under the master visual-overhaul acceptance gate rather than tracked as a second visual QA phase.
- Interactive Windows folder-picker and full user-profile Start.bat/MariaDB startup checks were superseded by Docker-only Phase 2 in PR #177. The completed legacy catalog exporter/importer/remapper were retired on 2026-12-04 after owner confirmation; they are no longer active acceptance requirements.
- A local MariaDB smoke item in the old migration checklist is superseded for shared verification by the disposable MariaDB/Chromium Runtime smoke workflow. Do not duplicate that test as a separate development phase.

The migration's implementation phases should not be restarted. The historical implementation plan's status header and residual checklist were reconciled in PR #192; the remaining Docker-host restore and browser acceptance checks are tracked in their owning workstreams.

## 5. Repository quality and test-quality plan

**Detailed records:** [Repository quality gates](../development/repository-quality-gates.md), [test-quality audit](../development/test-quality-audit.md), and [recurring engineering errors](../development/recurring-errors.md).

| Quality-plan phase | Status | Evidence / remaining work |
|---|---|---|
| 1 — Error prevention (clone-local hooks, formatting/line endings) | **Implemented** | PR #115 |
| 2 — GitHub Actions responsibility/trigger audit | **Implemented** | PR #115 and later workflow reconciliation |
| 3 — Testing quality | **In progress; incremental** | PR #116 began filter-state behavior seams; PR #158 and #160–#171 substantially expanded Chromium coverage. [PR #225](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/225) completed another targeted slice: hidden-field duplication coverage now runs through the live MariaDB/Chromium gallery request boundary. Continue targeted conversion of source-coupled assertions only when a meaningful executable seam exists; do not delete tests merely to reduce their count |
| 4 — ChatGPT-assisted development protocol | **Implemented** | PR #159; PR template, exact-head checks, manual-check status and evidence-linked error ledger |

Phase 3 is a continuous engineering-quality backlog, not a second user-facing product phase and not a reason to delay the Phase 5 manual acceptance run. Keep its audit current as tests are added or source-coupled checks are replaced.

## 6. Architecture audit and streamlined development plan

**Status: SOURCE / CONFIGURATION AUDIT COMPLETE — A1/A2 COMPLETE — A3 HARNESS IMPLEMENTED, BASELINE RUN PENDING AFTER WORKER-QUEUE FIX.** The [Folio architecture audit and modernization plan](../superpowers/plans/2026-12-04-folio-architecture-audit-and-modernization-plan.md) records the whole-application review. Node 26.14.0 alignment merged in PR #266; private authenticated thumbnail caching merged in PR #270. PR #274's animated tooltips, project pinning and accessible Sort By control are now merged to main. The disposable 10k/100k/500k asset/runtime benchmark harness is implemented in `perf/a3-runtime-baseline-2026-12`; the first run completed auth, 13 SQL cases and six browser profiles but exposed a worker-queue fixture isolation defect. The latest PR commit hides the metadata-only catalogue source during the worker phase; await a successful complete artifact before claiming PP1 or starting A4. Schema migrations, least-privilege DB roles and module boundaries remain unstarted.

**A3 benchmark execution — IN PROGRESS:** Run [#47498261007](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47498261007) passed authentication, all 13 SQL cases and all six browser profiles, then timed out because the global visual-analysis queue processed the 10k metadata-only catalogue before the 24 real worker fixtures. The 571-byte partial artifact is not baseline evidence. PR #273 now hides that disposable catalogue source before worker measurement, preserving the 24/24 completion assertion. Keep PP1 open pending a complete rerun.

**Documentation delivery — MERGED — VERIFIED:** [PR #255](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/255) merged directly by squash on 2026-12-04 as `205d1c5446000ce996b9d64710e45197a6e77d25` from exact PR head `c78a5555adb32af612c6aaa872a27cda7832f54e`. It adds the architecture audit, official research references and ordered modernization plan; reconciles this roadmap and the checkpoint. Exact-head application CI [#47392967992](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47392967992), MariaDB/Chromium + Docker Compose runtime [#47392967911](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47392967911), and full-history secret scan [#47392967903](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47392967903) all passed. Documentation only: no application code, dependencies or runtime configuration changed.

**Focused security/performance roadmap — MERGED — VERIFIED:** [PR #256](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/256) merged directly by squash on 2026-12-05 as `a92a27953e42ab54abf9aecb09d83530d2044d6e` from exact head `d2a05061e8042c41872714b9d0bd1591129c1b44`. It expands the audit with precise cache, identity/session, DB privilege, network, image parser, gallery query, inspector navigation, thumbnail generation, worker and first-view asset findings; adds negative security acceptance tests and a disposable scale benchmark contract. Exact-head application CI [#47401421117](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47401421117), MariaDB/Chromium + Docker Compose runtime [#47401421296](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47401421296), and full-history secret scan [#47401421054](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47401421054) all passed. Documentation only; no application code, dependencies, schema or deployment settings changed.

**Final checkpoint/roadmap reconciliation — MERGED — VERIFIED:** [PR #258](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/258) merged directly by squash as `88bb1d1100e749ed5e145065fecace51f6274f14` from exact head `0b2ad1d79ddd6685ccf2eda12d2b26907e135d19`. It records PR #257's reconciled baseline as the current recovery point. Exact-head application CI [#47402542323](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47402542323), MariaDB/Chromium + Docker Compose runtime [#47402542282](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47402542282), and full-history secret scan [#47402542275](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47402542275) all passed. Documentation only.
**Unified component-system Phase 0 inventory — MERGED — VERIFIED:** [PR #259](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/259) merged directly by squash as `b1043c91f8f48ae3be3d963038acfec3ea7a6177` from exact head `4c0626aa1bff0a6b608c02a81a8e609a9b97a629`. It adds [the component coverage map](../development/component-inventory.md) for 16 server-rendered Nunjucks templates/HTMX fragments/macros, three React islands, two shared React primitives, eight central client modules and CSS ownership; it records preserved behavior contracts and Web Awesome POC risks. Application CI [#47407920042](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47407920042), MariaDB/Chromium + Docker Compose runtime [#47407920146](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47407920146), and full-history secret scan [#47407919941](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47407919941) passed on exact head `4c0626aa1bff0a6b608c02a81a8e609a9b97a629`. Documentation only; Phase 1 Web Awesome compatibility POC is verified and merged in PR #261; Phase 2 target selection is recorded in ADR-002.

**Final checkpoint/roadmap reconciliation — MERGED — VERIFIED:** [PR #257](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/257) merged directly by squash as `d359507eebc4e20e5b101a5627809f973988e811` from exact head `537e06c3fdfd3d2fad6258f0c2a2cab8d69476da`. It updates the checkpoint snapshot and master-roadmap baseline after PR #256 and dates the focused review to 2026-12-05. Exact-head application CI [#47401986945](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47401986945), MariaDB/Chromium + Docker Compose runtime [#47401989121](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47401989121), and full-history secret scan [#47401987066](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47401987066) all passed. Documentation only.

**Architectural decision: retain the current stack.** Continue Node.js 26 LTS, TypeScript, Express 5, Nunjucks + HTMX as the primary page model, React 19 as the interactive island layer, Vite/Tailwind CSS, MariaDB/mysql2 with parameterized SQL, the DB-backed worker and Docker Compose. Unify components and design contracts, not the rendering frameworks. Do not rewrite Folio in Next.js, TanStack Start, SvelteKit, Fastify, NestJS or Hono; no measured bottleneck or product requirement justifies that migration.

**Security/performance source audit — actionable findings:**

- **P0 before shared/public caching — COMPLETE:** [PR #270](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/270) changes both authenticated WebP branches to `private, max-age=31536000, immutable`. MariaDB/Chromium tests prove anonymous redirect, authenticated generation and warm reuse, stable ETag and 304 revalidation. Original media remains `private, max-age=0, must-revalidate`; unavailable previews remain `no-store`.
- **P0 before public exposure:** current access is one shared password, a signed 12-hour client-side session and an in-memory login limiter; Compose deliberately sets Secure cookies false for loopback HTTP. Keep this local-only. Before internet exposure, choose an MFA-capable OIDC/access gateway, decide revocable session behavior, require HTTPS/Secure cookies and preserve app-side authorization.
- **P0 persistence boundary:** app and worker share one DB identity while app startup performs DDL. Introduce a one-shot migrator, versioned migrations and distinct least-privilege app/worker users; keep root for DB initialization/maintenance only.
- **P1 parser isolation:** current format limits and SVG checks are valuable, but Sharp commonly uses `failOn: 'none'`, and worker CPU/memory are not explicitly bounded in Compose. Validate decoder strictness against real-format fixtures, cap conversion concurrency and add container resource limits before public use.
- **P1 network/supply chain:** keep the proposed Caddy-only ingress, exact proxy-peer trust and isolated backend network; worker/DB must not join ingress or have internet egress. Add CodeQL plus release-time dependency/container scanning, SBOM and provenance.
- **P1 gallery/database scaling:** `pageData` runs category aggregation, total count and page queries; substring/normalized search uses leading-wildcard `LIKE`/repeated `REPLACE()`; deep pages use OFFSET; inspector navigation currently loads every matching image ID into a Node array. Benchmark, then replace the full-ID neighbor lookup with bounded predecessor/successor queries and optimize search/indexing/pagination from `EXPLAIN ANALYZE`.
- **P1 preview/rendering throughput:** cold thumbnails are generated synchronously on HTTP requests and simultaneous cache misses can duplicate Sharp work. Measure cold/warm p95 and concurrency; use single-flight/bounded conversion first, then move cold generation into the existing worker only if measurements justify it.
- **P1 first-view payload:** the local symbol font is 4,001,808 raw bytes and the React UI bundle 345,419 raw bytes. Keep intrinsic image dimensions, lazy loading and first-visible-image priority; profile actual network transfer, subset icons and split React islands only when route waterfalls show a benefit.

**Measurement contract:** benchmark disposable 10k/100k/500k catalogues, representative generated image fixtures, MariaDB `EXPLAIN ANALYZE`, cold/warm thumbnail timing, worker queue age/throughput/resource use, and browser LCP/INP/CLS plus p50/p95 server timing. Use Core Web Vitals as the user-experience goals (LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1); establish Folio-specific p95 budgets from a reproducible baseline. Never benchmark against the owner's real image library/database.

**Highest-value findings and planned responses:**

- **Security:** authenticated thumbnail caching is fixed and verified in PR #270. Remaining P0 work is the current-schema baseline/one-shot migration service and separate least-privilege app/worker database identities. Public access remains blocked by ADR-001 acceptance and Docker readiness gates.
- **Runtime consistency — COMPLETE:** [PR #266](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/266) pins `.nvmrc` to Node.js 26.14.0, constrains package engines to `>=26.14.0 <27`, updates `@types/node`, switches all Node workflows to the same version file, pins both Docker stages to the corresponding exact image tag and updates the local pre-push guard.
- **Maintainability:** modularize the large Express composition/routes and browser coordinator in small behavior-preserving slices; expand strict TypeScript coverage and split integration-test files without weakening tests.
- **Performance:** refresh the stale asset baseline with real browser timings and a deterministic large catalogue. The current tracked Material Symbols font is 4,001,808 raw bytes and the React UI bundle is 345,419 raw bytes; measure compressed transfer and actual route use before changing either.
- **Developer workflow:** add an opt-in Docker development profile with source watch/rebuild, one Node version, fast/full check tiers and a low-noise TypeScript/TSX lint pilot. Production Compose behavior and the read-only original-image mount must remain unchanged.
- **Supply chain:** Dependabot already covers npm, GitHub Actions and Docker. Add focused CodeQL and release-time dependency/container scanning rather than overlapping scanner products.

**P0 security sequence:** private thumbnail cache (**complete in PR #270**) → current-schema baseline and migration runner → least-privilege app/worker DB roles → MFA/OIDC + revocable session decision → ADR-001 exact-peer TLS ingress and internal backend network → parser/resource limits. Do not expose public DNS/ports before this is accepted and verified.

**P1 performance sequence:** synthetic benchmark first → bounded inspector neighbor queries → measured search/index/pagination changes → cold-preview deduplication/worker decision → measured font/UI/static-delivery optimization → regression guardrails. Do not add cache tiers, Redis, an ORM or a new framework without evidence.

**Execution order:** source audit is complete; implementation workstreams A–E are registered in the linked plan. Preserve the current owner-only Phase 5 visual/touch/keyboard/screen-reader acceptance gate. The architecture work does not grant permission for public ingress, data migration, DNS/firewall changes or a framework rewrite. Runtime-dependent claims remain Not run until isolated GitHub Actions/authorized device evidence exists.

## 7. Completed or superseded one-off implementation plans

These are historical task plans, not open roadmap phases:

- [Homepage/inspector regressions](../superpowers/plans/2026-11-23-homepage-inspector-regressions.md) — implemented in PR #61.
- [Inspector picker/layout](../superpowers/plans/2026-11-23-inspector-picker-layout.md) — implemented in PR #60.
- [Sidebar simplification](../superpowers/plans/2026-11-23-sidebar-simplification.md) — implemented in PR #63.
- [Preferred development skills router](../superpowers/plans/2026-11-23-preferred-development-router.md) — implemented in PR #54.
- The earlier sidebar-brand-in-header plan is explicitly superseded; follow the later correction that keeps the brand in the sidebar and preserves the collapsed icon rail.

The Phase 2 shell plan (PR #94) and Phase 3 gallery plan (PR #95) are implementation records for master phases, not extra parallel phases. The gallery plan's implementation tasks and PR record are already marked complete against PR #95; any remaining visual acceptance is tracked under the cross-phase QA tranche above.

## 8. Ordered next work

1. **OWNER ACCEPTANCE — highest-priority human gate:** complete the Phase 5 manual acceptance run sheet on the owner's Docker-hosted app. Review the temporary PR #251 screenshot artifact before it expires on 2026-12-11; test desktop/tablet/mobile, both themes, expanded/collapsed navigation, hover/focus, touch, keyboard/focus restoration, reduced motion and screen-reader announcements. Record actual evidence; keep unperformed groups Not run.
2. **Phase 4 — run the tests-first real-app component pilot** using the completed [component-system contract](../development/component-system-contract.md) and [ADR-002](../decisions/ADR-002-web-awesome-core-component-runtime.md), after the owner manual acceptance gate. Prove form reset/disabled-fieldset behavior, the real nested project menu and inspector picker reparenting, single-owner notification lifecycle, one primitive across Nunjucks/HTMX and React, measured asset payload, accessibility and package/license/SBOM. Do not add the production dependency or migrate screens until the pilot passes.
3. **Complete architecture Workstream A4's explicit development Compose overlay (PR #277).** The first slice is merged in [PR #276](https://github.com/gurpreetsing0098/Local-Design-Library/pull/276): check:fast/check:full with legacy aliases, named pre-push/CI use, and a pinned four-rule Biome 2.6.10 TypeScript-only advisory pilot (no formatting). PR #277 starts with six RED contract tests for the second slice. Preserve production compose.yaml and runtime image behavior; require an explicit development overlay and project name, keep source/library mounts read-only, keep .env and Docker socket out of containers, and isolate all writable volumes. The development smoke must verify effective merged config, host port binding, non-root/rootfs/capability controls, source watchers, synthetic-library immutability and cleanup. Do not mark A4 complete until exact-head CI, MariaDB/Chromium + Docker Compose runtime, full-history secret scan and the new development Compose smoke all pass. Keep 100k/500k A3 stress runs opt-in/scheduled.
4. **Implement the persistence/security boundary** in the architecture plan: baseline the current MariaDB schema without data conversion; add versioned forward migrations and concurrency locking; then split migrator, app and worker database users and verify restricted grants. Back up and verify recovery before/after migration work.
5. **Refactor architecture seams incrementally:** separate Express route groups, break the large browser coordinator into feature-owned controllers with init/cleanup, increase strict TypeScript coverage and split runtime smoke tests without changing behavior or losing coverage.
6. **Migrate shared component primitives and surfaces** only after Phase 4's measured pilot is approved. Keep Nunjucks/HTMX and React as separate rendering layers using the completed Folio component contract; migrate controls and surfaces in tests-first slices.
7. **Complete evidence-led security/performance work:** CodeQL, dependency/container release scanning, measured font/bundle/query/thumbnail/worker tuning and resource limits. Dependabot and the full-history secret scan already exist; avoid duplicate tooling.
8. **Complete master redesign Phase 5 manual acceptance** before starting redesign Phase 6. The component and architecture work does not close this gate.
9. **Review and explicitly accept ADR-001 before implementing Docker readiness Phase 3** (revise the proposal first if review requires changes, then explicitly accept the revised ADR). Keep public ingress disabled; do not configure public DNS, expose host ports or apply secrets/TLS changes before the readiness gate is accepted.
10. **Keep Docker readiness Phases 4–6 behind Phase 3** and repository-quality Phase 3 incremental. Phase 4 retains the clean-host recovery drill; Phase 5 owns immutable image release/provenance; Phase 6 owns operations and development workflow. Do not restart the retired legacy catalog cutover.

## 9. Plan-management rules

- This register is the canonical index and status source for all material project workstreams. The full visual overhaul plan owns the Folio redesign phase numbers 0–6; Docker readiness owns its separately named phases 0–6.
- Supporting plans may define their own internal phases, but the master register must include their phase statuses, dependencies and place in the execution order. Label them with their workstream name (for example, “Docker readiness Phase 2”, “TypeScript migration Phase 3” or “Repository quality Phase 3”) rather than calling them Folio redesign master phases.
- A PR merge marks an implementation task complete; it does not automatically satisfy manual acceptance or operational migration checks.
- Do not close an acceptance gate on source inspection, unit tests or CI alone where the acceptance record requires real browser/device evidence.
- Preserve historical plan files, but update their status headers/checklists when later PRs complete or supersede the recorded work.
- Before starting a new phase, verify the latest `main`, read this register and the linked detailed plan, and confirm its entry criteria.
