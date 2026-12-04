# Folio — Animate UI motion audit and integration plan

- **Status:** SOURCE AUDIT COMPLETE — IMPLEMENTATION NOT STARTED
- **Requested:** 2026-12-04
- **Audited baseline:** `main` at `29e752edd60c0c9e5ec555a2aa9acc8ca793f2f9`
- **Workstream:** Cross-phase refinement of the existing Folio shell, Gallery, Projects, Inspector and Settings surfaces. This is not a new master redesign phase.
- **Design authority:** [DESIGN.md](../../../DESIGN.md), [PRODUCT.md](../../../PRODUCT.md), [AGENTS.md](../../../AGENTS.md), and the existing [Gallery toolbar, shared cards, project identity, primitives and motion plan](2026-12-04-folio-gallery-toolbar-cards-project-identity-primitives-motion.md).

## 1. Outcome

Improve Folio's interface motion by making state changes feel connected, responsive and deliberate. Use the motion language and component recipes in [imskyleen/animate-ui](https://github.com/imskyleen/animate-ui) as the reference, while preserving Folio's neutral-first visual identity and its existing application architecture.

The goal is **not** to animate everything. Folio is a creative reference workspace that people operate for long periods. Motion should explain where an overlay came from, show which control changed, preserve spatial continuity when an item moves, and confirm a user action. It must not delay searching, filtering, sorting, opening an image or submitting a form.

### Motion thesis

- **Focal moment:** opening an image should retain a clear connection to the selected reference; the inspector is the one place where a larger, more considered transition may be justified.
- **Continuity:** menus and dialogs should enter and leave from the right spatial origin; cards should settle into their new positions when reordered; disclosures should unfold rather than suddenly push content.
- **Feedback:** a pressed control answers on the interaction frame; a changed selection has one moving indicator; a notification enters and leaves with a clear lifecycle.
- **Budget:** frequent actions stay short; large surfaces are restrained; no page-wide choreography, mass stagger, persistent decorative loops, parallax or gratuitous hover motion.

## 2. Audit method, source inventory and limits

The audit inspected the current `main` source for:

- `static/css/app.css` (3,043 lines), including motion declarations, reduced-motion rules and keyframes;
- `client/app.ts`, `client/notifications.ts` and `client/gallery-controls.ts`;
- the three small React islands in `ui/src/components/`;
- Nunjucks views and macros for the shell, gallery, projects, inspector, source manager, project actions and shared image cards;
- `DESIGN.md`, the existing cross-phase motion plan and the Animate UI skill's catalog, tokens, rules, overlay/menu/modal/disclosure/indicator/press/card/toast and interaction recipes.

This is a **source-backed audit**, not a live visual/performance audit. No Folio checkout or interactive browser was available in this session, so the upstream `npx @animate-ui/cli audit` command and real-browser motion inspection were not run. The six CI image-card screenshots from PR #251 are static captures at 1440×900; they do not show the interaction states reviewed here. Any implementation slice must therefore add or extend real Chromium checks and still receive owner visual/device acceptance.

### Current motion inventory (source facts)

A scan of `static/css/app.css` found:

- 51 transition declarations and no `transition: all` declaration.
- 11 `prefers-reduced-motion: reduce` blocks and six keyframe definitions.
- A broad timing range: 120, 140, 150, 160, 180, 200, 220, 240 and 300ms, plus progress/countdown loops.
- Existing good motion: 120ms project-color marker paint feedback; a 220ms mobile drawer slide; 2px fine-pointer card lift with a restrained 1.025 image zoom; 0.97 button press feedback; progress-width feedback; and a short filter/chevron rotation.

The largest consistency gap is the reduced-motion policy: the root motion tokens are set to zero and a global selector reduces practically every transition/animation to 0.01ms. This removes spatial motion, but it also removes useful opacity and colour confirmation. Animate UI keeps fades and blur where they still communicate state while neutralizing movement, scale and layout travel. Folio should adopt that role-based approach. **Keep the already-verified project-color marker exception at exactly 0ms under reduced motion** and keep its no-first-paint-animation behavior.

## 3. Architecture decision: use Animate UI's patterns, not a blanket library conversion

Folio contains:

- server-rendered Nunjucks and HTMX views for most of the website;
- native HTML `<dialog>`, `popover`, `<details>`, forms and buttons;
- small React islands for category filtering, density controls and search submit;
- a `ui/components.json` shadcn configuration, but custom/simple UI wrappers rather than a broad set of Radix, Base UI or React Aria components.

The current application does not depend on `motion` or `@animate-ui/react`, and the inspected surfaces do not use Radix, Base UI or React Aria primitives. Therefore:

1. Use Animate UI's recipes and tokens as the behavior specification.
2. For native Nunjucks/HTMX components, prefer CSS transitions and the Web Animations API; keep the native focus, dismissal, form and top-layer behavior.
3. Do not run a blanket `animate all` codemod or add `@animate-ui/react` just to reproduce a small CSS transition.
4. Reconsider a Motion/Animate UI runtime dependency only for a measured interaction that needs coordinated layout, interruption, sequencing or shared-element continuity and cannot be expressed cleanly with CSS/WAAPI. Measure production bundle cost before adopting it.
5. Do not replace server-owned routes, form submission, membership logic, project reorder semantics or the shared Nunjucks card macro with React state.

Animate UI's current skill explicitly separates shadcn codemods, primitive import swaps and custom/plain-markup recipes. Folio's existing server-rendered surfaces mostly follow the custom/plain-markup path. See [Animate UI skills documentation](https://animate-ui.com/docs/skills) and the [upstream skill](https://github.com/imskyleen/animate-ui/blob/main/skills/animate-ui/SKILL.md).

## 4. Component-by-component comparison

| Folio element and current behavior | Animate UI analogue | Recommendation for Folio | Priority |
|---|---|---|---|
| **Desktop shell / sidebar width:** `.app-shell` transitions the grid width over 200ms. | Drawer / navigation surface | Keep the existing width transition; it is functional continuity, not decoration. Do not add a second transition to the same grid. | Keep |
| **Mobile sidebar drawer:** already slides from offscreen over 220ms; the backdrop appears without a matching fade. | Drawer + overlay | Keep the existing slide and timing. Add a restrained backdrop opacity/color fade in the same lifecycle; do not add a springy bounce. | P2 |
| **Projects sidebar disclosure:** `client/app.ts` switches `list.hidden` immediately; the chevron currently has a short rotation. | Disclosure / Collapsible | Animate the list height and opacity together with the chevron. Preserve `aria-expanded`, the persisted expanded state, focus and hidden/inert semantics after the exit completes. | P1 |
| **Archived-project disclosure:** native `<details>` with a rotating chevron. | Disclosure | Use a short height/opacity reveal only if it can remain robust with native `details` state; otherwise keep the existing chevron feedback. Avoid an extra JavaScript state copy. | P2 |
| **Category navigation rail:** active/hover colors and horizontal overflow controls; no shared moving active surface. | Highlight / navigation indicator | Optional shared active-surface glide is worth testing only if it survives HTMX navigation and overflow scrolling without duplicate highlight surfaces. The active state must update immediately. Not a prerequisite. | P3 |
| **Category filter search:** unmatched links are hidden as the user types. | Filtered list | Keep filtering immediate. It is a high-frequency interaction; do not animate each keystroke or cascade a long list. A brief empty-state text fade is optional. | Keep |
| **Global search and result swaps:** the submit control already has press feedback; results update through HTMX. | Search / filtered results | Keep submit immediate. Avoid a full-page or mass-card fade on every search. If needed, fade only the small result-count/status label, not the entire masonry wall. | Keep |
| **Density selector (Roomy / Balanced / Compact):** selected fill/color changes, but no shared indicator moves between the circular buttons. Grid columns/gaps change immediately. | Highlight / Toggle Group | Add one circular selected indicator that glides between the three buttons. Keep the buttons true circles and the grid resize prompt; do not animate masonry heights or all cards. | P1 |
| **Sort pill:** native select with color/border hover feedback. | Select / Menu | Keep the native select and its keyboard behavior. Give the trigger only press/color feedback; if a custom dropdown is ever adopted, use a short anchored menu recipe. | Keep |
| **Filters disclosure:** trigger/chevron animate, but the filter panel itself is shown/hidden immediately. | Disclosure + Popover | Add an anchored opacity/short-scale entrance and reverse exit for the panel. The origin should be the Filters trigger; Escape/outside close and focus behavior stay immediate. Color swatches and check states respond only when selected. | P1 |
| **Active filter chips:** color and border hover feedback; removal is an HTMX navigation/state change. | Press + list removal | Fade/blur only the removed chip as the state changes; do not animate unrelated chips or delay the filter request. | P2 |
| **Shared image cards:** fine-pointer cards already lift about 2px with shadow and zoom the clipped image to 1.025. | Card | This is already within the restrained card recipe. Keep it. Do not add full-card scale, tilt or large image zoom. | Keep |
| **Card action cluster:** currently fades in with opacity only; actions remain visible on coarse pointers. | Card hover / reveal | On fine pointers, pair the opacity fade with a very short 3–4px vertical reveal. Keep focus-within equivalent to hover, keep touch actions permanently visible, and keep the focus ring unclipped. | P2 |
| **Project image reorder:** pointer and keyboard reorder move DOM nodes immediately; the current drag/focus/announcement contract is already established. | Reorder / FLIP list | Add FLIP-style settling for the affected visible siblings after a pointer drop or one keyboard move. Do not animate the card under the pointer during direct manipulation. Preserve DOM order, keyboard announcements, focus and rollback on save failure. | P2 |
| **Project Add/Remove membership:** HTMX updates the relevant card/collection and announces operation status. | List add/remove / status feedback | Animate only the changed card's state (brief icon/label crossfade or fade of the card leaving its current surface). Do not stagger all suggestions or block the request. | P2 |
| **Project action menu and nested color menu:** native `popover="auto"` surfaces, no authored entrance/exit. | Menu / Popover | Add a short fade plus subtle scale from each real trigger origin; the nested color panel gets its own origin. Use a shared active-item highlight only if menu keyboard/pointer focus remain synchronized. | P1 |
| **Global project picker:** native manual popover, anchored to the gallery card or inspector trigger; current open/close is immediate. | Popover / anchored selection list | Add trigger-origin fade/scale and reverse exit. Do not change picker reparenting into the modal inspector, lazy loading, membership routes or focus restoration. | P1 |
| **Project color marker:** background/border transition 120ms; exactly 0ms under reduced motion; initial stylesheet blocks first-paint animation. | Color/state feedback | Keep exactly as implemented and verified in PR #249. Do not add size, scale or movement. | Keep |
| **Project pin:** the current keyframe runs 300ms, rotating from -28° through 8° and scaling from 0.72 to 1.18 before settling. | Animated icon / state feedback | Reduce the large overshoot. Use one brief, restrained pin rotation/settle on the actual pin state change, with no hover animation and no movement under reduced motion. | P2 |
| **Inspector dialog:** currently opens with a 180ms 7px/0.99 entrance and backdrop animation; no equivalent authored exit was found. | Modal / card-to-view | Add a matching exit that is shorter than entry, while keeping native dialog focus/top-layer behavior. Keep the large dialog's movement subtle. Investigate a separate thumbnail-to-inspector shared-element transition as an advanced enhancement only after a Chromium proof-of-concept. | P0 |
| **Inspector previous/next image:** image source swaps through HTMX; pan/zoom/navigation state must remain stable. | Swap / content transition | Fade/clear a light blur on the newly loaded preview only. Never animate the user's existing zoom/pan transform or slide the whole inspector panel. | P2 |
| **Project editor / confirm / Add Folder dialogs:** native dialogs; no shared authored entrance/exit motion found. | Modal / Alert Dialog | Give all three a consistent subtle centered fade/translate/scale entrance, quicker reverse exit and matching backdrop transition. Preserve initial focus, Escape/cancel, form submission, pause-for-dialog notification timers and focus return. | P0 |
| **Notification history panel:** native popover; currently no authored entry/exit. | Popover | Add a brief anchored fade/scale entrance and exit. Preserve its open/close state, clear-all focus behavior and Escape handling. | P1 |
| **Notification toasts:** appended to the toast stack and removed immediately on dismissal/expiry; countdown and pause/resume logic already exist. | Toast / animated list | Add a restrained edge-origin rise/fade/blur entry, fade/scale exit in place, and a short positional settle for remaining toasts. Exit animation must not reset timers, remove the history record incorrectly or steal focus. | P0 |
| **Scan progress:** progress width and indeterminate stripe animate; progress icon spins. Reduced motion disables these loops. | Progress / status | Keep progress numeric and textual. Do not add count-rolling, extra shimmer or background loops. In reduced motion, never leave an ambiguous frozen spinner; prefer a static status glyph with clear "Scanning" text. | Keep |
| **Settings source rows:** HTMX replaces source-manager content; no row enter/exit motion. | List add/remove | Optionally animate only a newly added or removed row, with focus moved before its exit. Do not replay an entrance on every save, scan update or full-panel refresh. | P3 |
| **Form validation / input focus:** focus rings appear immediately; errors are placed beside the field. | Press / field error | Keep focus immediate. No shaking field or bouncing error text; a short color/opacity feedback on the error message is sufficient. | Keep |
| **Theme switch:** body foreground/background transition already uses the standard token. | Theme transition / color | Keep the quiet color transition. No radial wipe, full-page blur or animated palette sweep. | Keep |
| **Empty states / login / page navigation:** no meaningful motion is currently needed. | Page / entrance effects | Leave static. No scroll-reveal, staggered hero, split-text or content-on-load choreography in this operate-focused product. | Keep |

## 5. Motion language to adopt

These roles extend, rather than replace, the existing Folio tokens in `DESIGN.md`.

| Role | Recommended range | Behavior |
|---|---:|---|
| Press / immediate control feedback | 100–120ms | Answers on the interaction frame; 0.97 scale is acceptable for compact controls only. |
| Small color/opacity state change | 120–150ms | Calm, direct, no delay or overshoot. |
| Menus and anchored popovers | 150–180ms in; 120–140ms out | Small scale (roughly 0.94–0.98) and opacity; transform origin at trigger. |
| Dialog surfaces | 180–220ms in; 120–160ms out | Subtle translate/scale and opacity; centered, no large perspective tilt on a large frequently opened inspector. |
| Disclosure / short layout continuity | 180–240ms | Height/opacity in one coordinated movement; no stretched content. |
| Reorder settle | 160–220ms | FLIP/transform only for affected visible neighbors, with the item order updated immediately. |
| Image-to-inspector focal transition | 220–300ms, experimental | Shared-element only if source/target image, focus and modal lifecycles remain correct. |

Use existing Folio easing as the default. The Animate UI recipes provide role-specific alternatives—`spring.pop`, `spring.dialog`, `spring.toast`, `spring.selection`, `spring.reflow`, `scale.menu`, `scale.popover`, `scale.toast`—but these are reference behavior values, not a reason to add a Motion package or copy every overshoot. The inspector and everyday menus should be calmer than Animate UI's most expressive defaults.

### Reduced motion must be role-aware

Replace the blanket rule that accelerates *all* transitions/animations to 0.01ms with scoped behavior:

- Drop or neutralize non-essential translate, scale, rotation, height/layout travel and scroll movement.
- Preserve immediate state feedback and short opacity/color cues where they aid comprehension.
- Disable decorative/infinite loops; keep progress meaning clear through status text and static indicators.
- Keep focus rings immediate and never clip them with animation wrappers.
- Do not animate initial server-rendered state or first-paint project colors.
- Preserve PR #249's exact project-marker rule: 0ms transition under reduced motion.

This is a foundational implementation slice; do not add new animations until the reduced-motion policy and its Chromium tests are updated.

## 6. Ordered implementation plan

These are independent cross-phase slices. They do not close the Phase 5 manual acceptance gate or authorize Phase 6.

### Slice A — Motion foundation and native overlays

1. Introduce role-based reduced-motion rules and regression coverage.
2. Add enter/exit transitions to native `<dialog>` surfaces and the native project/filter/notification popovers.
3. Use CSS `@starting-style` and discrete `display` / `overlay` transitions where supported, with a progressive fallback. These mechanisms are specifically intended for top-layer dialog/popover entry and exit; see [MDN: `@starting-style`](https://developer.mozilla.org/en-US/docs/Web/CSS/@starting-style), [MDN: dialog transitions](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog#transitioning_dialog_elements) and [MDN: `overlay`](https://developer.mozilla.org/en-US/docs/Web/CSS/overlay).
4. Verify entry, exit, rapid reopen, Escape, backdrop dismissal, nested popovers, focus restoration, both themes and reduced motion in Chromium.

**Exit:** native dialogs and popovers have consistent, role-appropriate motion, no focus regression, and no dependency addition.

### Slice B — Notification lifecycle

1. Give newly created toasts an edge-origin entrance and dismissed/expired toasts a short exit.
2. Let the stack reflow only after the outgoing toast begins leaving.
3. Preserve Map identity, pending notifications, deduplication, persistent progress toasts, countdown duration, pause/resume around dialogs and history entries.
4. Move focus to a surviving item or the notification trigger before an interactive toast exits; keep status announcements separate from visual motion.
5. Test dismissal and timeout racing, pause/resume, rapid duplicate IDs, persistent progress, panel-open suppression and reduced motion.

**Exit:** toast motion is interruptible and does not alter timer, history, announcement or focus behavior.

### Slice C — Selection and disclosure continuity

1. Add one moving circular highlight for Roomy/Balanced/Compact; keep exact square geometry and immediate `aria-pressed` state.
2. Animate the Projects sidebar disclosure height and chevron together.
3. Add an anchored Filter panel entrance/exit.
4. Keep search typing, select changes and category filtering immediate.

**Exit:** selection moves as one surface, disclosure does not jump, controls remain keyboard/touch compatible and no masonry layout animation is introduced.

### Slice D — Project reorder and image transitions

1. Add transform-only FLIP settle to affected visible siblings after project image reorder, including keyboard moves.
2. Keep pointer-dragged content under direct manipulation; don't animate the dragged tile away from the pointer.
3. Preserve DOM order, focus, live announcements and rollback behavior.
4. Add a preview-only fade/blur when Inspector navigation loads a different image.
5. Prototype the gallery-card-to-inspector shared-element transition separately using the View Transition API; retain the native dialog as fallback and skip the transition under reduced motion. See [MDN: View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API).

**Exit:** no image stretching, no zoom/pan interruption, no off-screen grid-wide work and no focus/read-order regression.

### Slice E — Micro-feedback polish

1. Reveal the card action cluster with a short 3–4px fade/translate on fine-pointer hover and keyboard focus; keep coarse-pointer actions always visible.
2. Simplify the project-pin success feedback.
3. Optionally apply insertion/removal feedback to single source rows and changed membership cards.
4. Keep theme, inputs, buttons and status controls otherwise quiet.

**Exit:** each effect has an identifiable state change, is shorter than any associated surface transition, and does not delay the underlying action.

## 7. Explicitly not recommended

Do not integrate these Animate UI catalog/effect patterns into Folio by default:

- scroll-triggered page reveals or staggered entrance for every image card;
- full-page parallax, cursor-following surfaces, magnetic controls or 3D card tilt;
- ripple on every action button, large hover scale or bouncy menu/dialog overshoot;
- animated masonry height/column transitions across the whole library;
- count-rolling search results, rotating/scrambling headings or decorative text effects;
- looping gradients, animated backgrounds or non-semantic ambient motion;
- animation of focus rings, touch-only hover states or hidden/inert content.

These effects would add delay, visual noise, GPU work or touch/focus edge cases without improving the reference-browsing workflow.

## 8. Acceptance criteria and test strategy

For every shipped slice:

- state changes begin immediately; motion never delays the request, selection, dismissal or keyboard response;
- entrance and exit are both present where a surface can open and close; exit is shorter where appropriate;
- anchored surfaces use the actual trigger origin; centered dialogs remain centered;
- no `transition: all`, heavy blur, unbounded animation, animated layout property or broad grid cascade is introduced;
- touch does not depend on hover, all existing hit target sizes are preserved, and keyboard interactions receive equivalent feedback;
- reduced motion removes spatial travel/scale while retaining useful state feedback; project color markers remain exactly 0ms;
- focus remains visible, follows the content and is moved before an element becomes inert or exits;
- animations retarget safely when opened, closed or changed rapidly;
- actual Chromium computed styles and interactions are tested in light/dark and relevant viewport sizes; performance is checked on large galleries;
- bundle delta is measured before any new animation dependency is accepted;
- owner manual visual/physical-device/screen-reader acceptance remains separate from CI and is recorded in the existing Phase 5 run sheet.

## 9. References

- [Animate UI skills documentation](https://animate-ui.com/docs/skills)
- [Animate UI upstream skill](https://github.com/imskyleen/animate-ui/blob/main/skills/animate-ui/SKILL.md)
- [Animate UI component and effect catalog](https://animate-ui.com/docs/components)
- [Animate UI motion rules and recipes](https://github.com/imskyleen/animate-ui/tree/main/skills/animate-ui/references)
- [MDN: `@starting-style`](https://developer.mozilla.org/en-US/docs/Web/CSS/@starting-style)
- [MDN: native dialog transitions](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog#transitioning_dialog_elements)
- [MDN: `overlay` property](https://developer.mozilla.org/en-US/docs/Web/CSS/overlay)
- [MDN: View Transition API](https://developer.mozilla.org/en-US/docs/Web/API/View_Transition_API)

## 10. Audit status

- Source audit: **complete** on `29e752edd60c0c9e5ec555a2aa9acc8ca793f2f9`.
- Animate UI skill and recipes reviewed: **complete**.
- `@animate-ui/cli audit`: **not run** (no local checkout or shell in this review session).
- Live browser/device visual review: **not run**.
- Implementation: **not started**.
- New packages, CSS/JS source changes, generated assets and runtime behavior: **none**.
