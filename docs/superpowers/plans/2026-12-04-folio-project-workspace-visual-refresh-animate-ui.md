# Folio project workspace visual refresh and Animate UI motion

**Status:** PLANNED — READY FOR AUTONOMOUS EXECUTION; implementation not started.
**Requested:** 2026-12-04
**Workstream:** Cross-phase refinement of the existing Folio projects workspace; not a new master redesign phase.
**Baseline:** main at 8d95ed8e2d1afc52c6888f61ce257224ae569191 (PR #239 checkpoint/roadmap reconciliation merged).
**Surface / mode:** Project detail workspace, Operate mode.
**Visual authority:** Owner-supplied inspiration and current Folio screenshots in the 2026-12-04 conversation. They are intentionally not copied into the repository: the current screenshot contains the owner's private local library content and the inspiration is third-party visual material. This document records the transferable design contract so implementation can continue without those image files.
**Related design authority:** DESIGN.md, PRODUCT.md, docs/superpowers/specs/2026-11-24-folio-full-visual-overhaul-design.md, docs/superpowers/plans/2026-12-03-folio-gallery-controls-and-project-picker-redesign.md, and AGENTS.md.

## 1. Outcome

Bring the project-detail workspace into the same image-first visual language already established for Folio's library gallery. A project should feel like a curated collection of references, not a generic four-column file browser. Make images carry the visual weight, keep actions compact and discoverable, and make collection membership changes feel immediate without slowing down repeated work.

Borrow from the inspiration:
- a confident, simple hierarchy between the page title, category/action controls and image wall;
- image-led cards that respect the visual proportions of each reference;
- minimal labels attached to the image instead of multiple layers of filename/type metadata;
- small circular action controls over the image, visually subordinate to the reference itself;
- deliberate spacing and a content region that uses available space sensibly.

Do **not** copy its marketing hero, website-directory navigation, pricing/sale banner, promotional artwork, orange palette, PRO badge, or oversized black promotional section. Folio remains a task-focused creative workspace using the approved Folio Studio palette and its existing sidebar/topbar.

## 2. Screenshot comparison and source-backed findings

The current screenshot shows the project detail route with a project title, a Collection section, one collection image, a From your library suggestion section, and suggestion cards. Source inspection confirms the following implementation facts.

| Priority | Current implementation | Why it falls short | Planned correction |
|---|---|---|---|
| P1 | views/projects.html renders both .project-image-card and .project-suggestion-card with a fixed 4 / 3 .project-image-frame, and object-fit: cover. | Reference images with tall, wide or unusual aspect ratios are cropped into the same frame. The gallery treats the image itself as the reference. | Use the already-selected image.width and image.height values to preserve each image's intrinsic ratio. Keep a safe fallback when dimensions are missing or invalid. Do not add a database query for metadata already returned. |
| P1 | Project cards display an .image-type badge plus a .project-image-copy footer with filename and category. | Three competing labels reduce the image area and create a different card language from the library gallery, which already uses one bottom-left category pill and keeps filename context accessible. | Align project cards with the existing gallery card contract: one category pill on the preview; keep filename in the image alt/accessibility name and inspector metadata, not as a second visible caption. Retire the extension badge from this card surface unless a separate evidence-backed need is found. |
| P1 | Suggestion cards place a full-width .project-suggestion-add button in a padded footer. Collection removal is a separate small .project-image-remove control. | The action footer dominates the card and changes the silhouette of every suggestion; action geometry is inconsistent between Add and Remove. | Use one consistent, circular, image-overlay action treatment for Add/Remove. Keep the card image link and the membership action as separate controls; use explicit accessible names and titles. Fine-pointer controls may be visually compact; coarse-pointer targets remain at least 44×44 CSS px. |
| P2 | Both sections use the same generic “images in this view” result-count wording. | The reader cannot tell whether the count describes project membership, suggestions or the visible page slice. | Give each count its own meaning: collection count/visible slice, and suggestion count. Preserve accurate pluralization and don't present a truncated result count as a total. |
| P2 | The project grid uses a fixed four-column base and breakpoint overrides; the density control is shared with the library and its saved preference. | A fixed four-column assumption can make sparse collections feel incidental and does not consistently relate card size to the available workspace. | Reassess columns and minimum card width at real CSS viewport sizes, using the existing Roomy/Balanced/Compact preference. Keep the same stored values/key and first-paint behavior. Use auto-fit/bounded responsive tracks only if it works with project ordering and drag targets. |
| P2 | Project cards currently use a hover translate, strong shadow and border treatment; suggestion cards use a full-width CTA. | The reference uses quieter controls and lets imagery lead; the broader Folio design contract rejects decorative lift and heavy chrome as defaults. | Remove routine card lift and heavy shadow. Use theme-aware border/surface feedback, a restrained image zoom only inside its clipped frame if it remains smooth, and clear focus/pressed states. |
| P2 / verify | The screenshot appears to leave a large amount of horizontal space outside the project content. The app currently caps .library-view at --page-max-width: 1440px. | The uploaded screenshot does not expose the browser zoom or CSS viewport, so it cannot prove that the page max width is wrong. | Re-capture at 100% browser zoom and record CSS viewport dimensions before changing the max width. If a real 1440px+ viewport still underuses available space, apply a project-detail-specific width decision; do not blindly widen every library page. |

### Positive findings to preserve

- The Folio sidebar, project identity, page heading and section hierarchy are already present.
- Project images and suggestions are server-rendered through Nunjucks, using existing server-side image data and routes.
- Project image dimensions are already selected by imageSelectSql(); no schema or index work is required for intrinsic image presentation.
- DensityControl already owns Roomy, Balanced (comfortable internally) and Compact, and persists local-design-library-density.
- Project image reordering, image inspection, add/remove membership, hidden-library recovery, archived-project behavior and empty states already exist. This task is a visual/interaction refinement, not permission to remove or replace those capabilities.
- The library gallery already supplies an implementation reference for category-only pills and independent image/action controls. Reuse its established tokens and behavior instead of inventing a second design system.

## 3. Target visual and interaction contract

### 3.1 Workspace layout

- Keep the Folio application shell, sidebar, topbar, search, theme, grayscale and notification controls unchanged.
- Keep the project title, project color identity, pinned/archived states, More options and the count. Project color remains user-selected and must continue to come from /project-colors.css; never hard-code it into markup or inline styles.
- Keep Collection above From your library. Give the sections clear but restrained separation; the image wall should dominate the visual hierarchy.
- Retain the shared density capsule on the project page. Preserve all three labels, accessible names, active state, local-storage key and pre-first-paint application.
- Keep a deliberate maximum content width. Baseline the rendered page at CSS viewport widths 1440, 1920 and 2560 at browser zoom 100%; make a project-only width change only if the screenshots and measured bounding boxes prove it is needed.

### 3.2 Image cards

- Make the image the primary card surface. Preserve intrinsic aspect ratio from the image's indexed width/height; do not stretch or crop the source simply to make every preview identical.
- Use one bottom-left category pill consistent with the library gallery. Keep useful filename/type metadata in the inspector and accessible name rather than stacking it under the image.
- Make the entire image region a single inspection link. Keep Add/Remove as a separate real button/form outside that link; no nested interactive elements and no click-through from the membership action to the inspector.
- Put the membership action in a compact circular surface near the top-right of the image. Use a clear plus/remove icon, accessible name, tooltip/title and visible focus ring. Maintain the same action position and geometry in Collection and From your library.
- Keep a neutral theme-aware border/surface. Do not add large shadows, gradient overlays, ornamental tags, or arbitrary card colors.
- Do not use uniform bento spans or arbitrary large feature cards merely to imitate the inspiration. Let actual image proportions and the density preference create visual variation.
- Preserve drag-from-anywhere project reordering, one nearest left/right insertion indicator, keyboard reorder instructions and current server persistence. Visual overlays must not intercept the drag gesture or obscure the drop indicator.

### 3.3 Responsive behavior and accessibility

- Use measured available width and the saved density to choose card columns. Preserve a useful minimum image width, avoid horizontal overflow and avoid controls being hidden behind hover-only affordances.
- Verify 1440×900, 1280×800, 768×1024, 390×844, 844×390 and 320×568 CSS px. Include long filenames, long project titles, one-image projects, many-image projects and all three density settings.
- Keep 44×44px targets on coarse-pointer devices. Use circular 36px visual controls only when the larger hit area remains available where required.
- Use buttons for Add/Remove and links for inspection. Keep descriptive accessible names, filename alt text, visible focus, correct disabled/loading/pressed states and focus restoration after HTMX swaps.
- Preserve both themes, 200% and 400% zoom, keyboard-only use, reduced-motion preference and the screen-reader contracts. State must never be communicated by movement or color alone.
- Keep image folders read-only. Don't modify, move, rename or delete original image files.

### 3.4 Counts and copy

- The project header describes the project's available collection; the Collection section describes the rendered membership items; From your library describes suggestions.
- Use singular/plural wording that matches the actual number. Where server pagination or PAGE_SIZE limits the collection view, say “Showing X of Y” as the existing model requires; don't label a slice as the project total.
- Do not invent new metadata, category values or project capabilities.

## 4. Animate UI integration thesis

**Motion level:** Subtle. This is an Operate surface used repeatedly; motion confirms actions, clarifies state and preserves spatial continuity. It must never become page-load choreography.

**Focal moment:** None. The project's visual payoff is the reference collection itself, not an animated intro.

**Continuity:** Preserve the relationship between the invoking card and its inspector/project action; when a membership action moves an image between Suggestions and Collection, make that change understandable without making the whole page jump.

**Feedback:** Press, selected density, Add/Remove pending/result, project options, dialogs and notifications receive small, role-appropriate feedback.

**Budget:** no animated masonry/column-width reflow, no parallax, no ambient loops, no per-card first-load entrance, no repeated section stagger and no blur-heavy overlays. Animate only visible, affected elements; keep the first server-rendered view visible immediately.

### 4.1 Compatibility and integration route

Repository facts at plan time:
- React ^19.3.1 and Tailwind CSS ^4.3.5 are already in the UI toolchain.
- The current UI has only three small React islands, mounted from ui/src/main.tsx. The wrappers in ui/src/components/ui/ are custom native-element wrappers, not Radix, Base UI or React Aria primitives.
- views/projects.html is Nunjucks/HTMX. The application is not a React Router, Next.js or TanStack Router application.
- @animate-ui/react and motion are not currently declared in package.json.

Implementation requirements:
1. Install and review the current Animate UI skill from https://github.com/imskyleen/animate-ui using the documented skill installer, and record the skill source in .development/skills/registry.json / skills-lock.json only after reviewing generated files. Do not vendor unrelated upstream tooling.
2. Verify the latest compatible Animate UI and Motion peer requirements at implementation time. The upstream v2 skill currently describes @animate-ui/react 2.x with Motion 14; use the compatible versions recorded in the npm lockfile rather than floating unpinned dependencies.
3. Use Animate UI's custom-markup path (Path C) for the Nunjucks/HTMX project cards. Use the official motion tokens and motion's HTML animation API where appropriate. Do not run animate all, do not blindly swap custom button/input wrappers, and do not add Radix solely to animate elements.
4. Keep Nunjucks/HTMX responsible for page content, server data and requests. A single persistent, small React motion-controller island may coordinate animation around htmx:afterSwap / htmx:historyRestore; do not mount one React root per card or move the project workspace into React.
5. Keep native <dialog>, native Popover API and current focus/dismissal behavior. Animate their existing content without replacing their accessibility, modality, anchor or history contracts with a different primitive.
6. Use the official tokens: spring.press for button press; spring.pop for anchored popover feedback; spring.dialog with the documented dismiss transition for dialogs; spring.toast for toast entry; spring.selection for selected-density state; and spring.reflow plus transition.fade only for the specific membership items that enter/leave or reorder. Pass values through useTempoTransition() or useMotionTokens() as required by the Animate UI skill.
7. Respect the exact trigger as transform origin for anchored UI. Keep modal dialogs centered. Never use generic scaling on the full page or on the entire project card.
8. Apply the Animate UI reduced-motion contract: wrap the relevant motion tree in ReducedMotionConfig, use useShouldReduceMotion() for custom transform strings, remove spatial movement/scale under reduced motion while retaining legible opacity/color/state feedback. Keyboard-opened controls animate like pointer-opened controls; focus rings and focus movement happen immediately.
9. Hand-wired hover motion is enabled only for (hover: hover) and (pointer: fine). Touch interactions must not get stuck in hover state.
10. Keep animation exits faster than entrances, honor interruption/retriggering, and use named transitions rather than transition: all. No animation may leave invisible or exiting content focusable.

### 4.2 Component motion map

| Component / event | Motion | Limits and behavior |
|---|---|---|
| Add/Remove membership button | spring.press press feedback; immediate disabled/pending state and a status message | State change begins on the interaction frame; don't delay the POST or its result. |
| Project cards | Optional 1.01–1.02 image-only zoom on fine-pointer hover; neutral border/fill feedback | No full-card lift or layout shift. No hover-only action availability. |
| Anchored project More options | spring.pop from the actual trigger origin | Keep current disclosure/popover semantics, Escape/outside close and focus return. |
| Project editor / confirmation dialog | spring.dialog entrance, documented faster dismissal | Keep native dialog focus behavior and return focus at close start; no animation delays. |
| Membership item transfer | Animate only IDs that actually move between collection and suggestions using spring.reflow / transition.fade | Do not animate all 8 suggestion cards after every HTMX response. Preserve order, no stale async state, move focus to a valid surviving control. |
| Density capsule | spring.selection on the selected indicator/fill; gallery layout switches promptly | No animated width/height or slow column resize. Retain all three accessible labels. |
| Notification/toast | spring.toast entry and documented dismiss exit | Preserve the shared notification system, live region, pause/resume lifecycle and history semantics. |
| Collection drag reorder | spring.reflow for the existing reorder feedback where it can be safely integrated | Keep current pointer and keyboard reorder implementation; do not replace it with Animate UI Reorder or add move buttons. |

The first render remains server-visible and still. Motion begins only after a user action or a genuine subsequent HTMX update.

## 5. Implementation sequence

This is one cross-phase plan with independently verifiable delivery slices. Use one topic branch/PR per coherent slice only where a separate generated-asset or testing gate requires it; avoid redundant PRs for small follow-ups.

### Slice 0 — Baseline and integration preflight

- Reconcile the live main, this plan, AGENTS.md, DESIGN.md, and the existing gallery controls plan.
- Capture the project page at 100% browser zoom and record the CSS viewport, theme, density, project size and screenshot. Reproduce the supplied comparison without committing private library imagery.
- Inspect actual image.width / image.height values, rendered card boxes, image cropping, card order and drag hit areas.
- Audit current motion and package compatibility with the Animate UI audit tooling. Establish a pre-change UI bundle baseline from the built asset report.
- Install the Animate UI skill and the compatible packages only after the compatibility and bundle check. Do not migrate any primitive that the existing UI does not use.

**Exit:** baseline captures and dependency compatibility are recorded; original images and existing product routes remain untouched.

### Slice 1 — Project card and workspace visual alignment

- Refine views/projects.html and static/css/app.css to align project-card markup and visuals with the library gallery's single category pill and independent image/action controls.
- Use intrinsic image dimensions, preserve aspect ratio and avoid unnecessary image cropping.
- Replace the suggestion footer CTA with the same compact Add/Remove overlay language used for collection membership.
- Clarify section counts and count labels without changing the server's suggestion limit or collection pagination.
- Reassess the project content width and card minimum widths using the baseline viewport/zoom evidence. Keep a project-specific width token if justified.
- Keep saved density preferences and project drag reorder behavior identical.
- Synchronize DESIGN.md and .impeccable/surfaces/views-index-html.md (and its legacy compatibility copy) with the accepted project-card pattern. Update PRODUCT.md only if the visible capability description changes.

**Regression coverage:** extend tests/project-workspace.test.ts and tests/gallery-presentation.test.ts for project-card image proportions, image-only card hierarchy, category label, independent Add/Remove/inspect actions, responsive controls, keyboard names and 44px coarse-pointer targets.

### Slice 2 — Animate UI motion layer

- Add one page-level data-shadcn-widget motion controller in the persistent shell, mounted through the existing ui/src/main.tsx registry. It observes HTMX swaps and coordinates only the visible project workspace elements affected by the completed action.
- Prefer motion's HTML animation API for existing Nunjucks elements. Keep the controller isolated in ui/src/components/project-workspace-motion.tsx; it must not own project membership, reorder state, server data or duplicate HTMX requests.
- Track the pre-request visible membership IDs and compare them after a successful HTMX swap. Animate only genuinely inserted/removed items; discard stale request snapshots and restore focus when the invoked action's old DOM node disappears.
- Apply the component motion map in §4.2 using Animate UI tokens. Keep current native overlays and their dismiss/focus contracts.
- Add ReducedMotionConfig, useShouldReduceMotion and fine-pointer gating where required. Do not add a global app-wide motion provider or tempo change unless the isolated widget needs it and the bundle/runtime test proves the integration safe.
- Keep first paint free of entrance animation and don't animate the whole content region after every HTMX response.

**Regression coverage:** controller unit/source tests for no first-paint hiding, reduced motion, keyboard-triggered motion, stale request suppression, membership-only animations, HTMX history restore, focus preservation and no duplicate root/listeners.

### Slice 3 — Browser, accessibility and performance verification

- Add real Chromium coverage for project detail at desktop/tablet/mobile, light/dark theme, all saved density values, one-image and many-image cases, long titles/filenames and high zoom.
- Assert click on image opens the inspector; Add/Remove only changes project membership; focus remains predictable after HTMX swaps; drag/keyboard reorder still works; no horizontal overflow or clipped popovers.
- Verify reduced-motion behavior, keyboard interaction, 44px coarse-pointer controls, and no animation on initial page paint.
- Compare static/ui/app.js and static/ui/app.css payloads with the baseline. The added runtime must justify its shipped size; avoid bringing in primitives/framework code not used.
- Run npm run check, the full MariaDB/Chromium runtime suite, Docker Compose deployment smoke and full-history secret scan. Let the generated-asset synchronization workflow build static/ui/; never hand-edit it.
- Use Impeccable's final polish pass after browser screenshots and motion are available. Re-run the Animate UI motion audit and resolve every relevant high-priority finding.

### Slice 4 — Manual acceptance and closeout

- Inspect the rendered project workspace at 1440×900, 1280×800, 768×1024, 390×844 and 844×390; capture light/dark and expanded/collapsed sidebar screenshots.
- Test physical touch on an actual device (emulation must be recorded separately), keyboard-only use, screen reader semantics, 200%/400% zoom and operating-system reduced-motion preference.
- Update the existing master Phase 5 manual acceptance run sheet with the new project-card cases; do not mark unrelated rows Pass without evidence.
- Review the full PR diff, including generated assets, tests and design indexes. Merge directly by exact verified head SHA only after required GitHub checks and current ruleset conditions pass.

## 6. Acceptance criteria

- Project detail still uses the existing Folio shell, title/actions, Collection and From your library concepts; no marketing hero or promotional UI is introduced.
- Project images preserve intrinsic proportions, with no forced 4:3 crop when indexed dimensions are available.
- Collection and suggestion cards share the gallery's category-pill and compact circular action language.
- Filename/category/type text is not duplicated under the image; filename remains available in accessible text and inspector metadata.
- The image link, Add/Remove action and Open original (where present) remain distinct, keyboard accessible actions.
- Roomy/Balanced/Compact values, local-storage key, first-paint behavior and one responsive presentation remain unchanged.
- Project image reorder, server order, Add/Remove membership, archived/hidden-library recovery, empty states, project CRUD and current CSRF/idempotency remain intact.
- Counts describe the right set and correctly distinguish collection totals from visible slices and suggestions.
- The page works at all listed viewport sizes, themes, density settings and high zoom; touch targets and focus are valid.
- Motion is subtle and state-specific; no full-page load animation, mass card stagger, parallax or animated masonry resize.
- Reduced motion removes spatial travel/scale while preserving legible feedback. Keyboard and pointer flows retain the same state behavior.
- Added motion stays within measured bundle/performance budgets and respects the HTMX/React-island architecture.
- All required GitHub gates pass on the exact PR head; generated UI assets are current; owner-only visual, touch, keyboard and assistive-technology checks are honestly recorded.

## 7. Risks and rollback

- **Risk:** a motion controller observes broad HTMX swaps and animates unrelated content. Mitigation: scope by project detail selectors and diff membership IDs; don't animate all cards after every swap.
- **Risk:** a new animation dependency increases the browser bundle or duplicates existing transitions. Mitigation: baseline and compare; use only the smallest relevant APIs and remove competing CSS transitions.
- **Risk:** image ratio/layout changes interfere with drag insertion, sorting or focus. Mitigation: keep DOM order, use intrinsic dimensions, add regression tests before broad style work, and test pointer plus keyboard reorder.
- **Risk:** hover-only feedback is unavailable on touch or remains stuck after tap. Mitigation: fine-pointer gating, persistent action targets and coarse-pointer target checks.
- **Rollback:** revert the coherent project card/motion commits. No schema, source image, file migration or server data change is required. Original images remain read-only.

## 8. Autonomous execution rules

- Start from the latest main and this plan; don't recreate prior gallery controls or project picker work.
- Implement the smallest complete slice, add failing regression coverage before behavior changes where practical, then run focused and full checks.
- Preserve user-approved Folio Studio tokens and behavior contracts. Do not ask the owner to re-approve already resolved choices in §3–§4.
- Stop only for a new material product decision, a genuine security/data-loss risk, missing permission, or a GitHub protection blocker. Ordinary implementation details are resolved by this plan.
- Keep owner-only manual checks as Not run until actually performed. Passing CI does not constitute visual, physical touch or screen-reader acceptance.
- Update docs/DEVELOPMENT-CHECKPOINT.md after each coherent verified delivery unit and reconcile this plan's status in docs/roadmap/MASTER-ROADMAP.md.
