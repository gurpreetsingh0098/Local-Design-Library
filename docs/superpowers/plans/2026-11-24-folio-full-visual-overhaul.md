# Folio full visual overhaul implementation plan

**Status (reconciled 2026-12-07):** Phases 0–5 implementation merged. Phase 6's five approved cross-phase visual refinements are implemented and verified in PRs #325, #328, #329 and #331; broader responsive, accessibility and performance hardening remains in progress under the AI-led acceptance policy. Optional owner observations do not gate progress.
**Specification:** [Folio full visual overhaul](../specs/2026-11-24-folio-full-visual-overhaul-design.md)
**Baseline:** main at `601b7d53ec6e0e78bfaef19a5b73b0411489374e` (PR #331 thumbnail reveal/elevation merged).

**Current execution:** The approved Phase 6 visual-refinement sequence is complete: circular colour swatches (PR #325), native radio/checkbox motion (PR #328), category-rail alignment/edge treatment (PR #329), and thumbnail Blur Fade/layered elevation (PR #331). Continue remaining Phase 6 responsive, accessibility and performance hardening from the canonical [master roadmap](../../roadmap/MASTER-ROADMAP.md). AI agents own source/diff/design review and CI verification; optional human visual/device observations do not gate.

**Latest Phase 5 implementation slice:** PR #110 (`832de69`) restored keyboard focus to the empty-history message after notification history is cleared. Later browser coverage was added in PRs #158 and #160–#171. The latest cross-phase shell/sidebar correction is PR #172 (`d96879d`), merged on 2026-12-02.

## Delivery strategy

Deliver the redesign in independently reviewable phases. Each implementation phase gets its own topic branch and pull request against main. Advance a phase when its acceptance criteria, AI-led review and exact-head automated gates pass. Do not require routine user review or manual sign-off; ask only for a genuinely unresolved product decision, permission or safety issue. Keep source changes separate from generated output; the existing verification workflow must build and synchronize generated assets.

The design specification is the source of truth. If implementation reveals a conflict between the visual direction and an existing behavior contract, preserve behavior and report the conflict rather than silently removing or changing it.

## Phase 0 — Review and lock the design contract

**Gate:** AI review confirms alignment with the approved Folio Studio design specification. User feedback is welcome but not required for routine delivery.

- Resolve feedback on the Folio Studio visual direction, token palette, shell treatment, gallery, filter sheet, inspector, project workspace, settings, and responsive behavior.
- Confirm that the existing Folio identity, architecture, and feature semantics remain the product contract.
- Record any accepted changes in the specification before coding.
- Do not start product UI implementation before this gate.

**Exit criteria:** The approved specification and repository design contract provide a clear direction; any material ambiguity is resolved before implementation.

## Phase 1 — Baseline, design tokens, and visual foundations

**Goal:** Establish a repeatable baseline and the new design-system foundation without changing product behavior.

### Tasks

1. Record the current main commit and inspect the existing stylesheet/token structure, sidebar markup, top bar, dialogs, popovers, and theme initialization.
2. Establish reproducible checks for desktop, tablet, and mobile viewports; light and dark themes; and a representative library with enough images to exercise masonry and all density modes.
3. Capture a baseline for:
   - initial page request waterfall and blocking assets;
   - CSS, JS, React UI, and icon-font transfer/compressed sizes;
   - first meaningful gallery render and layout shift;
   - first visible and below-the-fold image loading;
   - search, filter application, inspector open/close/next, and project picker;
   - relevant server timings and DB query counts for gallery and inspector routes.
4. Create semantic light/dark CSS tokens for the approved Folio Studio palette, typography, spacing, radius, borders, elevation, focus, and status.
5. Add shared CSS primitives for controls, surface layers, separators, page headings, metadata, interactive states, and reduced-motion behavior.
6. Replace only the visual foundation first. Keep existing markup contracts and interaction state wherever possible.
7. Audit icon glyph usage and compare the options for subsetting the current local Material Symbols font versus local SVGs. Do not add external assets.
8. Update DESIGN.md and the two index surface briefs to describe the approved design system once the new foundation is in use.

### Likely source areas

- static/css/app.css and any focused theme/token stylesheet already used by the app;
- views/index.html and shared shell partials;
- existing theme initialization scripts/controllers;
- relevant tests under tests/;
- DESIGN.md and .impeccable/surfaces/.

### Verification

- Run focused CSS/markup and theme initialization tests where present.
- Verify initial theme is applied before the main interface paints.
- Check the required sidebar brand position, 40px navigation rows, 28px Projects heading, and fixed icon rail in both desktop states.
- Run npm run check and the runtime smoke workflow for the PR.
- Compare asset payloads and first-view behavior to the baseline.
- Chromium interaction/layout/theme/reduced-motion and accessibility-DOM assertions are required where relevant. AI agents inspect available CI screenshots/traces as supporting evidence; human screenshot approval is optional.

**Exit criteria:** The new visual system is in place, both themes work, shell geometry remains valid, and no key interaction or performance regression has been introduced.

## Phase 2 — Application shell, search, and navigation

**Goal:** Give Folio its new identity and make the main workspace easy to orient in.

### Tasks

1. Refine the sidebar surface, brand row, section labels, project rows, category search, status area, and Settings entry.
2. Retain expanded/collapsed desktop geometry exactly where AGENTS.md requires it.
3. Refine the sticky top bar, global search, menu toggle, theme control, grayscale control, and notification bell as one coherent utility system.
4. Improve focus, hover, pressed, selected, disabled, and tooltip states.
5. Keep the mobile drawer distinct from desktop collapse; it must always show the full Folio wordmark and labels.
6. Preserve independent scrolling for sidebar navigation and main content.
7. Validate short and long category/project names and large navigation counts.

### Verification

- Test desktop expanded and collapsed sidebar, including initial load and persisted collapsed preference.
- Test mobile drawer opening, closing, focus return, full wordmark, and touch actions.
- Test global search by mouse and keyboard, slash/Ctrl+K behavior, clear action, and navigation.
- Test theme and grayscale controls independently.
- Verify navigation remains usable with keyboard and touch.

**Exit criteria:** Shell and navigation feel like one finished Folio product at desktop and mobile sizes without moving or breaking required controls.

## Phase 3 — Library gallery, categories, filters, sort, and density

**Goal:** Make the image library fast to scan and make filtering easier to understand.

### Tasks

1. Refine page heading, count, content width, toolbar, active-filter chip row, and masonry gallery.
2. Improve image framing, whitespace, captions, category context, and density-specific spacing without reducing the image area.
3. Introduce one coherent Filters panel presentation with grouped sections, clear dividers, validation, and a persistent Apply/Reset footer.
4. Use an anchored desktop panel and full-height mobile sheet while preserving the current filter state model.
5. Improve active-filter chips and Clear all hierarchy.
6. Refine sorting and Roomy/Balanced/Compact controls.
7. Keep loading priority for the first visible image, lazy loading for offscreen images, and reserved dimensions.
8. Review empty library, hidden source, active scan, no results, unreadable image, and failed filter states.

### Behavior invariants to test

- OR within each filter group unless colour matching is explicitly in All mode; AND across groups.
- Applying quick or advanced filters preserves all other active groups.
- Updating a group changes only that group.
- Applied filters carry across in-page category navigation, search, sort, pagination, and inspector previous/next.
- Filter state is never written into the URL or browser storage; reload clears it.
- More filters starts collapsed unless validation errors require it to open.
- Density remains saved in this browser and is applied before first paint to library and project galleries.
- Colour filter retains up to five HEX colours, Any/All mode, and current OKLab tolerance semantics.
- Grayscale remains independent of theme and holds the existing temporary G-key behavior.

### Verification

- Run focused filter/gallery tests and the full npm run check.
- Exercise all filter groups in combination, including empty and invalid values.
- Test all density modes with a representative image set.
- Review masonry and scroll behavior at desktop, tablet, and mobile breakpoints.
- Compare gallery image loading and layout shift with the baseline.

**Exit criteria:** The gallery is image-first, filters are understandable, and every established filter/density/grayscale contract passes.

## Phase 4 — Image inspector and image navigation

**Goal:** Make reference inspection immersive, immediate, and information-rich.

### Tasks

1. Rework the inspector preview stage, header, action rail, metadata grouping, and responsive layout.
2. Preserve the image viewport's available height and independent desktop information-rail scrolling.
3. Refine previous/next and close controls, zoom toolbar, Fit affordance, percentage, and project picker. Add Left/Right arrow navigation through the existing previous/next links, preserving the same HTMX and history behavior as pointer navigation.
4. Make resolution, file type, size, filesystem modification date, source folder, and relative path readable.
5. Preserve the original-image open action and project create/add flow.
6. Review image loading, large dimensions, transparent images, portrait/landscape images, and long filenames.
7. Reuse the normalized gallery page already loaded by the inspector route when calculating previous/next links; fetch an adjacent page only at a page boundary. Preserve filter, sort, pagination, and project-order semantics.

### Behavior invariants to test

- Left and Right arrow keys navigate to the previous or next image when available, without hijacking editable fields, modifier-key shortcuts, composition, or inspector controls.
- The current inspector result page is loaded once; only a previous/next page-boundary crossing loads another page.
- Project navigation retains its explicit manual project ordering.
- Opening and closing the inspector restores the same gallery scroll position and history.
- Previous/next follows the current result/filter/sort context.
- Zoom in/out, Fit, scroll-to-zoom, and panning while zoomed continue to work.
- Navigation controls and tooltips update for the currently displayed image.
- Modification date continues to come from indexed filesystem modification time and is formatted in local time.
- Project picker can extend beyond the inspector boundary and remains viewport-aware.
- Add/create-project updates membership state and accessible labels; failures remain visible.
- Open original continues to use the original file without modifying it.

### Verification

- Add/retain focused regression tests for navigation, scroll restoration, zoom, and project actions.
- Run npm run check and runtime smoke tests.
- Review inspector behavior at desktop, tablet, and mobile.
- Compare open/next interaction and server query timings with the baseline.

**Exit criteria:** The inspector is visually distinctive, image-centred, responsive, and behavior-preserving.

## Phase 5 — Projects, settings, dialogs, and notifications

**Goal:** Give the rest of the product the same level of craft without adding interaction complexity.

### Tasks

1. Refine project headers, descriptions, image counts, More options, project cards, suggestions, and drag insertion affordances.
2. Make empty, archived, and hidden-library project states actionable: link active empty collections to the library, link hidden-library recovery to Settings, and explain the restore requirement for archived projects.
3. Use project colours as consistent identity markers in the sidebar, headings, and inspector picker.
4. Refine settings navigation, library source rows, folder dialogs, server mode/port presentation, and local restart action, including clear unavailable-folder recovery copy, the compact mobile switcher, stacked restart layout, and touch-sized controls.
5. Refine notification toasts, history, scan progress, warning/error/success states, and empty history, including touch-sized dismissal and Clear all controls.
6. Refine shared dialogs, confirmation patterns, form errors, popovers, tooltips, and disabled/loading states, including 44px touch actions and color-picker targets.
7. Consolidate repeated styles into shared CSS primitives instead of introducing multiple one-off component patterns.
8. Keep all activity/status updates in the existing notification system.

### Behavior invariants to test

- Project create/edit/rename/description/colour/pin/archive/restore/remove and image membership remain intact.
- Empty active projects, archived empty projects, and hidden-library collections show accurate recovery guidance with direct navigation where useful.
- Project colour remains available through the custom hue-wheel and existing presets.
- Reorder remains drag-from-anywhere and uses one nearest left/right insertion target; no drag handle or move buttons are introduced.
- Suggestions remain based on image categories already present in the project.
- Unavailable source rows explain how to correct the configured path and save it to reconnect.
- Folder browse/manual entry/edit/hide/show/remove remain read-only with respect to source files.
- After folder edits and visibility changes replace the settings panel, focus returns to the corresponding control; after removal, focus moves to the nearest surviving row or Add folder.
- Local restart remains available only through the existing launcher-enabled flow; hosted settings do not claim to restart the host.
- Scan notification remains indeterminate during discovery, then measured for the current folder, and updates one notification entry through completion/failure.
- Notification dismiss and Clear all actions keep 44px touch targets, with layout space reserved for the larger dismiss control.
- When Clear all is activated from the keyboard, return focus to the empty-history message rather than leaving it on the disabled button; pointer activation must not steal focus.
- Form errors remain beside the form; blocking confirmations use the shared dialog.
- Dialog close/confirm actions and project color controls retain 44px touch targets.
- Native project auto popovers retain Escape/light-dismiss focus behavior; project-editor close restores focus to the outer visible invoker when opened from nested popovers.
- Sidebar pin/color/archive/restore actions restore focus to their refreshed control; archive and remove move focus to the nearest visible project row, then Create project when no rows remain.

### Verification

- Run focused project, source-manager, notification, and dialog regression tests.
- Run npm run check and runtime smoke tests.
- Review long project names, many projects, archived projects, long paths, empty settings, scan in progress, errors, and notification history.
- Check touch access to actions previously revealed on hover.

**Exit criteria:** All secondary surfaces look coherent and every established capability remains usable.

### Phase 5 acceptance status — source review

The implementation slices #100–#110 are merged. Source inspection confirms that the shared confirmation dialog uses a native modal with Cancel initially focused; native close/Escape restores the invoking focus target; Confirm re-submits the original form so the existing source/project HTMX focus recovery applies. Notification toasts pause while any modal dialog is open and resume after the final dialog closes. Notification history uses a native auto popover, and Clear all now moves keyboard focus to its empty state without a pointer-triggered focus jump.

Automated type checks, regression tests, production builds, generated-asset synchronization and MariaDB/Chromium runtime checks passed for the latest implementation slice. Chromium interaction coverage is the acceptance evidence for the behaviors it asserts; physical touch and live screen-reader behavior remain explicitly unverified and non-blocking.

### Automated acceptance baseline and evidence boundary

Use the [Phase 5 automated acceptance reference](../acceptance/2026-11-25-folio-phase-5-manual-acceptance.md) to locate the automated Node/Chromium and touch-target coverage. Human observation rows are optional historical guidance, not required results. Add automated regressions for uncovered behaviors before or with the relevant implementation.

Automated coverage now includes real Chromium interaction and layout checks in addition to Node unit and source-contract tests. PR #158 adds the six-profile responsive matrix; PRs #160–#171 cover inspector preview recovery, scan/notification lifecycle and focus, mobile sidebar drawer behavior, global-search shortcuts, workspace controls, sidebar computed styles, inspector picker, gallery-filter focus restoration and density persistence. PR #172 verifies selected-category computed colours and hover retention across light/dark theme transitions. The latest PR #172 head also passed application CI, MariaDB/Chromium runtime smoke, Docker Compose deployment smoke and full-history secret scan. These checks provide automated acceptance for the behaviors they assert. They do not prove physical-device touch or a live screen-reader session; those limitations are explicitly non-blocking.

### Phase 5 automated coverage inventory

This is a coverage inventory, not a manual sign-off table. Existing tests cover the implemented scenarios below to varying depth. When a change touches an uncovered behavior, add focused automated regression coverage and require exact-head application/runtime/security checks. The former owner observation sheet is optional; physical-device touch and live screen-reader behavior are not automatically verified and do not block Phase 6.

- [ ] Automated Chromium assertions cover desktop, tablet, mobile portrait and mobile landscape layouts; no horizontal overflow with long project names, folder paths and notification messages.
- [ ] Automated theme assertions cover light and dark states, including dialog, popover, toast, disabled and empty states.
- [ ] Automated keyboard/focus assertions cover project create/edit, nested project popovers, source add/edit/remove, confirmation Cancel/Escape/Confirm, notification history, notification dismissal and Clear all.
- [ ] Automated coarse-pointer emulation and 44px touch-target contract tests cover project/source/notification controls. Physical-device touch remains unverified and non-blocking.
- [ ] Automated reduced-motion and high-zoom/reflow assertions cover the affected UI slices.
- [ ] Node and MariaDB/Chromium tests cover long-running scan progress, completion, warning/error recovery and toast pause/resume across dialogs.

Phase 6 is unblocked. Record any discovered defect as a focused issue, add a regression test, and rerun the exact-head automated checks. No owner approval or manual review is a prerequisite.

## Phase 6 — Responsive, accessibility, and performance hardening

**Goal:** Remove inconsistencies and prove the new system is not slower or less accessible.

**Approved supporting refinements (2026-12-07; sequence complete):** (1) [circular colour swatches with inline selection](2026-12-07-folio-circular-color-swatch-system.md) — MERGED/VERIFIED in PR #325; (2) [consistent native radio-selection motion](2026-12-07-folio-radio-selection-motion.md) and [native checkbox-selection motion](2026-12-07-folio-checkbox-selection-motion.md) — MERGED/VERIFIED in PR #328; (3) [category-chip carousel alignment and edge treatment](2026-12-07-folio-category-carousel-refinement.md) — MERGED/VERIFIED in PR #329; (4) [thumbnail Blur Fade and layered elevation](2026-12-07-folio-image-reveal-and-elevation.md) — MERGED/VERIFIED in PR #331 as `601b7d53ec6e0e78bfaef19a5b73b0411489374e`. These are cross-phase refinements, not new master phases. Their five-item visual sequence is complete; remaining Phase 6 hardening continues separately.

### Tasks

1. Review layouts at representative desktop, tablet, and mobile sizes, including mobile landscape.
2. Review light and dark themes, high browser zoom, keyboard-only use, touch access, and reduced-motion preference. Execute the approved [category-chip carousel refinement](2026-12-07-folio-category-carousel-refinement.md): align arrow and icon geometry to the visible chip row, apply bounded theme-aware edge blur with a gradient fallback, and preserve native navigation and overflow behavior.
3. Verify focus order, focus restoration, modal focus management, accessible names, status announcements, and contrast.
4. Consolidate obsolete CSS overrides and repeated selectors only after the new components are stable.
5. Reassess critical-path CSS/JS, icon font subset, site-wide UI mounting, and route-specific loading using the Phase 1 baseline.
6. Check first image priority, below-fold lazy loading, image dimensions, thumbnail caching, and layout stability. Implement and verify the approved decoded-image Blur Fade for gallery thumbnails and the shared theme-aware layered elevation roles under the linked supporting plan; preserve no-JavaScript visibility, bounded row-wise stagger, one-time reveal identity, and reduced-motion behavior. Implement the [radio-selection motion plan](2026-12-07-folio-radio-selection-motion.md) using native checked state, a shared 300ms selected-surface/220ms indicator grammar and variant-specific swatch halo; preserve keyboard, HTMX, form, initial-state and reduced-motion behavior. Implement the [circular swatch plan](2026-12-07-folio-circular-color-swatch-system.md) so project radios and Gallery multi-select swatches share circle geometry, ring/check selection cues and in-place selected state; remove the duplicate selected-colour strip without changing filter values or semantics.
7. Investigate inspector/thumbnail query cost and use EXPLAIN or comparable DB evidence before changing indexes or query structure.
8. Remove genuinely obsolete code only when references, runtime paths, tests, and generated outputs have been checked.
9. Update PRODUCT.md, DESIGN.md, README.md where appropriate, AGENTS.md only for durable rules, and both index surface briefs.
10. Review the entire PR diff, including CI-generated synchronization commits, for accidental generated/source drift.

### Verification

- Run npm run typecheck and npm run check.
- Run CI runtime smoke tests for MariaDB/Chromium application behavior and Docker Compose deployment. The former Windows launcher/Explorer runtime job was retired in PR #150.
- Complete browser checks for every major screen in both themes and at all target sizes.
- Exercise keyboard, touch, focus, reduced motion, and recovery states.
- Compare the same performance measurements and conditions recorded in Phase 1; report actual observations, not assumptions.
- Ensure no external fonts/icons/images were added to the critical path and no unnecessary runtime dependency was introduced.

**Exit criteria:** The visual overhaul is consistent, accessible, responsive, passes project checks, and has no unjustified performance regression.

## Phase delivery and review rules

- Every phase starts from the latest main after the previous phase is reviewed/merged.
- Use one isolated topic branch and one PR per phase; do not merge without explicit user instruction.
- Keep PRs scoped to their stated phase. If a phase uncovers a required cross-phase behavior change, pause and update the spec rather than hiding it in a styling patch.
- The repository CI, generated-asset synchronization when applicable, and MariaDB/Chromium runtime assertions are required. A passing build alone is not behavior proof.
- CI browser fixtures and any retrievable screenshots/traces are the default evidence for UI review. Never point smoke tests at the user's production database or image library. Human observation is optional and non-blocking.
- Report exactly which automated checks ran and which artifacts were inspected. Do not claim Lighthouse, Core Web Vitals, real-device or live screen-reader results that were not measured. Human observations are optional.
