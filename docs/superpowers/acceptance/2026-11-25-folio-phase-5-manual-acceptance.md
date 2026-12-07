# Folio Phase 5 — Automated acceptance reference and optional feedback

- **Status:** REFERENCE ONLY — automated PR gates are authoritative; human review is optional and non-blocking
- **Main baseline:** `31043e6e4448604cb0efb413841d2a192fa5e449`
- **Phase 5 implementation baseline:** `832de69e8a3c21302db2bb0cb7ad0ac21aaf4ee3` (PRs #100–#110); later automated coverage and cross-phase fixes are recorded below and in the [master roadmap](../../roadmap/MASTER-ROADMAP.md).
**Plan:** [Folio full visual overhaul implementation plan](../plans/2026-11-24-folio-full-visual-overhaul.md)

This reference preserves the historical Phase 5 QA scenarios and maps them to automated acceptance. The former manual-review requirement is retired by the 2026-12-07 AI-led development policy. A **Not run** entry in the optional human-observation table is not a failure and must not block a PR, merge or Phase 6.

## What is already verified (not a substitute for browser QA)

- [CI run #45569567155](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/45569567155) — completed successfully for PR #111 head `8f2e24f54aa43bf846001a10bac1130b87d7b295`; the PR reports strict TypeScript checks, regression tests, production builds, and shipped-asset comparison.
- [Runtime smoke run #45569567194](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/45569567194) — completed successfully for the same PR head; the PR reports Windows launcher/Explorer, Folio Manager update validation, MariaDB indexing, preview/palette generation, and SQLite import/rollback coverage.
- Relevant Node tests include `project-workspace.test.ts`, `settings-workspace.test.ts`, `source-manager-workspace.test.ts`, `dialog-touch.test.ts`, `notification-touch.test.ts`, `notifications.test.ts`, and `scan-progress.test.ts`.

The current tests use Node's built-in test runner and the Linux/MariaDB runtime job's Playwright Chromium browser. Source-level touch and template contracts remain useful, while browser tests exercise real rendered layout/interaction behavior. Neither automated layer exercises a physical touch screen or a screen reader.


Since the original run sheet was written, Chromium interaction coverage has expanded. PR #160 covers pending/already-failed inspector previews and zoom recovery; #161 covers server-backed scan progress and completion; #163 covers keyboard Clear all focus; #164 covers sidebar drawer close/focus; #165 covers global-search shortcuts; #166 covers workspace controls; #167 covers sidebar computed layout; #168 covers already-failed previews; #169 covers the inspector project picker; #170 covers gallery Filters focus restoration; #171 covers density preference persistence across reload; and #172 covers selected-category theme tokens, hover retention and runtime theme metadata. The corresponding CI, MariaDB/Chromium, Docker and secret-scan checks passed for PR #172 head `44b2001d6cd4477c776e85ec70998732da7351fa`.

The optional human-observation table remains **Not run** unless someone voluntarily supplies actual screenshots/device/browser evidence. Automated geometry and interaction assertions do not prove physical touch usability or a real screen-reader session; those limitations are explicitly recorded, not promoted into sign-off gates.

PR #251 also produces six disposable Chromium image-card captures for Gallery, Project Collection and project suggestions in both themes at 1440×900 CSS px. They are available as the `folio-cross-surface-visual-evidence` artifact from [runtime run #47342400081](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47342400081) (artifact ID `15845846223`, retained until 2026-12-11). Use them as supporting comparison material for AI-led visual analysis when the artifact is retrievable. The responsive, theme, keyboard/focus, touch, reduced-motion/zoom, project identity and screen-reader rows below are optional human observations; their **Not run** status does not block automated acceptance.

The runtime smoke suite also includes an automated Chromium responsive-layout matrix. It visits the gallery, Settings → Libraries, Settings → Server, and image inspector at 1440×900, 1280×800, 768×1024, 390×844, 844×390, and 320×568 CSS pixels. It checks document and content-region horizontal overflow, inspector bounds, filter-panel and Add-folder dialog bounds, and long project-name, folder-path, inspector-path, and notification-message fixtures. This is a real-browser automated regression check. It is the acceptance evidence for the responsive behaviors it asserts; it does not claim physical-device touch or real screen-reader testing. Those remaining limitations are non-blocking.

No real-browser QA was performed in the connected review session because no interactive browser/computer-use capability was available. This is **Not run**, not a pass or a product failure.

## Automated acceptance coverage

The following automated suites form the repeatable baseline; the required application and runtime workflows execute them on the exact PR head:

- `tests/runtime-smoke.test.ts` — real Chromium interactions, computed layout, viewport/responsive behavior, sidebar/dialog/notification flows, HTMX transitions, focus restoration, project/gallery controls and MariaDB-backed scan lifecycle.
- `tests/dialog-touch.test.ts` and `tests/notification-touch.test.ts` — source contracts for minimum coarse-pointer target sizing and dialog/notification affordances.
- `tests/notifications.test.ts`, `tests/project-workspace.test.ts`, `tests/settings-workspace.test.ts`, `tests/source-manager-workspace.test.ts` and related Node tests — state, validation, lifecycle and server contracts.
- `tests/master-roadmap.test.ts` — guards this phase policy and the automated acceptance reference.
- Exact-head GitHub gates: `Verify application`, MariaDB/Chromium runtime, Docker Compose smoke and full-history secret scan; include generated asset sync when client/UI source changes.

Agents must add a focused regression test whenever the current suite does not exercise a changed behavior. Capture/inspect available CI screenshots and traces as supporting evidence; do not claim unavailable artifacts were reviewed.

## Optional owner observations (not a gate)

- [ ] Sync the local checkout with GitHub Desktop and confirm the tested application revision.
- [ ] Use an isolated local test installation/database and a disposable folder containing copied sample images. Do not use a production database or treat original image folders as test output locations; configured source folders remain read-only.
- [ ] Prepare long but valid project names, long Windows paths, a long notification message, empty/archived project states, and a scan that takes long enough to observe progress.
- [ ] Record OS, browser name/version, device or emulation method, date, and tested application SHA.
- [ ] Capture screenshots for failures and representative passed layouts. Do not commit screenshots containing private folder names, personal data, or library content.

## Responsive layout matrix

Test each profile against Projects (list and detail), Settings → Libraries, Settings → Server, the project editor, folder add/edit dialogs, shared confirmation dialog, notification toasts, and notification history.

| Profile | Viewport (CSS px) | Result |
|---|---:|---|
| Desktop | 1440 × 900 | Not run |
| Laptop | 1280 × 800 | Not run |
| Tablet portrait | 768 × 1024 | Not run |
| Mobile portrait | 390 × 844 | Not run |
| Mobile landscape | 844 × 390 | Not run |

For every profile:

- [ ] No unintended horizontal page overflow.
- [ ] No clipped, overlapping, or unreachable content or actions.
- [ ] Dialogs and popovers remain within the usable viewport and their content can scroll.
- [ ] Long project names, folder paths, and notification messages wrap or truncate without covering controls.
- [ ] Active project selection fills the complete sidebar row behind the name, pin and More options controls; verify expanded, collapsed and mobile drawer states.
- [ ] Project color markers stay accurate in the sidebar and detail heading in both themes while project names remain neutral; long detail titles wrap at 320 CSS px. After a saved color change, verify the 120ms background/border-only feedback, no marker resize or first-paint animation, and immediate application under reduced motion.
- [ ] Settings navigation, server actions, and project/source controls remain reachable.
- [ ] Mobile landscape remains usable at its constrained height, not merely its width.

## Theme matrix

Run the responsive and interaction checks in both themes. Include project identity colours, source rows, form validation, disabled/loading controls, dialogs, nested popovers, toasts, notification history, and empty states.

| Theme | Result | Evidence / notes |
|---|---|---|
| Light | Not run | |
| Dark | Not run | |

Pass only when text, borders, status indicators, focus rings, disabled states, and destructive actions remain distinguishable and consistent with Folio Studio tokens. Confirm normal text contrast is at least 4.5:1 and large text/non-text control boundaries at least 3:1.

## Keyboard and focus flows

Complete these without a mouse. Record the active element after every HTMX swap or dialog close.

- [ ] **Project editor:** create and edit a project; verify initial focus, sensible tab order, validation, submit/loading state, and focus return.
- [ ] **Nested project popover:** open the project editor from a nested project popover; close with its close control and Escape; verify focus returns to the outer visible invoker.
- [ ] **Sidebar project actions:** pin, change colour, archive, restore, and remove. Focus returns to the refreshed control; archive/remove select the nearest surviving project row, falling back to Create project when none remain.
- [ ] **Gallery density toolbar:** enter the Roomy/Balanced/Compact toolbar with one Tab stop; ArrowLeft/ArrowRight move focus without changing selection; Home/End reach the first/last choice in browsers using the fallback; Enter/Space changes the selected density.
- [ ] **Source manager:** add a folder, submit invalid input, correct/save a path, hide/show, and remove. Errors remain beside the field and preserve the submitted value. After swaps, focus returns to the relevant refreshed row/control; removal selects the nearest surviving row or Add folder.
- [ ] **Confirmation dialog:** Cancel has initial focus; Tab/Shift+Tab stay within the modal; Cancel and Escape close and restore focus; Confirm submits the original form and the subsequent HTMX update restores focus appropriately.
- [ ] **Notification history:** open and close the native popover using the keyboard; dismiss an individual entry; clear all with the keyboard and verify focus moves to the empty-history message.
- [ ] **Pointer distinction:** activate Clear all with the pointer and verify the application does not programmatically steal focus.

Fail if focus is lost to the document body, moves to a detached element, escapes an open modal, or becomes trapped after a dialog/popover closes.

## Touch and pointer flows

Use a physical touch device where available. Browser touch emulation can help inspect layout, but record it as emulation and do not describe it as physical-device verification.

- [ ] Project create/edit, More options, pin, colour selection, archive/restore/remove, and image membership actions are reachable without hover.
- [ ] Source add/edit/hide/show/remove and folder-dialog actions are reachable without hover.
- [ ] Notification dismissal, Clear all, history, and dialog actions are reachable without hover.
- [ ] Controls specified as touch-sized provide at least 44 × 44 CSS px hit areas; adjacent targets do not overlap.
- [ ] Color-picker targets can be activated reliably and do not require pixel-precise tapping.

## Motion, zoom, and assistive technology

- [ ] Enable the operating-system/browser reduced-motion preference. State changes and loading feedback remain understandable without nonessential animation.
- [ ] At 200% browser zoom, dialogs, settings, project actions, and notification history remain operable.
- [ ] At 400% browser zoom (approximately 320 CSS px wide from a 1280 CSS px desktop viewport), content reflows without loss of essential controls or two-dimensional page scrolling.
- [ ] Keyboard focus indicators remain visible in both themes and at high zoom.
- [ ] Screen-reader pass: landmarks, headings, form labels/errors, dialog names, expanded/collapsed states, and notification status announcements are meaningful. Progress updates do not announce on every insignificant increment.
- [ ] Verify status is not communicated by colour alone.

Record the actual screen reader and browser combination used. If no screen reader was available, leave this item Not run.

## Notification lifecycle

Use a disposable folder and a scan long enough to observe the transitions.

- [ ] Discovery shows an indeterminate progress indicator until the folder's discovered total is known.
- [ ] Processing switches to measured processed/total progress for the current folder.
- [ ] Progress updates the same notification entry (and corresponding toast copy) rather than flooding history with new entries.
- [ ] Successful completion updates the notification to its completion state.
- [ ] Warning and error outcomes remain visible and provide a useful recovery path.
- [ ] Toast countdown and expiration behave consistently; expired toasts remain in notification history.
- [ ] Open a modal while a toast is counting down; its timer pauses. Open another modal; it remains paused. Close one while another remains open; it remains paused. Close the last modal; countdown resumes.
- [ ] Clear all using keyboard returns focus to the empty-history message; pointer activation does not steal focus.

## Results and evidence

This table is retained only for optional owner-supplied observations. Use **Not run**, **Pass**, or **Fail** only when an actual manual observation is voluntarily performed. It is not required for PR readiness or phase transitions.

| Group | Result | Browser/device + viewport | Theme | Evidence / issue |
|---|---|---|---|---|
| Responsive matrix | Not run | | | |
| Light theme | Not run | | Light | |
| Dark theme | Not run | | Dark | |
| Keyboard and focus | Not run | | | |
| Touch and pointer | Not run | | | |
| Reduced motion and zoom | Not run | | | |
| Screen reader | Not run | | | |
| Notification lifecycle | Not run | | | |
| Project row and identity markers | Not run | | Light and dark | |
| Density toolbar keyboard navigation | Not run | | | |

Suggested screenshot names: `phase5-<group>-<viewport>-<theme>-<case>.png`. Keep evidence in the associated review/QA record rather than committing personal library screenshots to the repository.

## Phase 5 automated exit rule

Phase 5 implementation is already merged. Phase progress is assessed from the automated coverage and exact-head PR gates, not from completion of the optional observation table.

- Keep behavior-level tests for project creation/editing, source management, dialogs, notifications, keyboard/focus restoration, responsive layout, theme tokens, reduced-motion preferences and touch-target contracts.
- When an uncovered behavior is changed or found, add or extend an automated regression test first and run it in the required exact-head CI/Chromium/Docker workflows.
- Advance to Phase 6 when the relevant automated checks are green and the AI-led review confirms no known regression or unaddressed test gap. No owner screenshot review, physical touch session or manual screen-reader sign-off is required.
- Never represent a physical-device touch session or a live screen-reader session as completed by Chromium automation. State that such behavior is not automatically verified and keep it non-blocking.
- Optional owner observations may be added later as product feedback, but they do not reopen Phase 5 or block subsequent work.
