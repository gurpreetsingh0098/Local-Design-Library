# Folio — Animate UI motion audit and integration plan

- **Status:** SOURCE AUDIT AND PHASE 0 INVENTORY COMPLETE — PHASE 1 POC VERIFIED — PHASE 2 TARGET SELECTED — PHASE 3 CANONICAL API/TOKEN CONTRACT COMPLETE — PHASE 4 REAL-APP PILOT READY TO START — PRODUCTION ADOPTION STILL GATED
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

This is a **source-backed audit**, not a live visual/performance audit. No Folio checkout or interactive browser was available in this session, so the upstream `npx @animate-ui/cli audit` command and real-browser motion inspection were not run. The six CI image-card screenshots from PR #251 are static captures at 1440×900; they do not show the interaction states reviewed here. Any implementation slice must therefore add or extend real Chromium checks and receive AI-led source/diff/design review. Owner visual/device observations are optional and non-blocking.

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
| Press / immediate control feedback | 120ms | Enabled native and React action buttons use a shared 0.97 activation scale; omit spatial movement under reduced motion. |
| Small color/opacity state change | 120–150ms | Calm, direct, no delay or overshoot. |
| Menus and anchored popovers | 150–180ms in; 120–140ms out | Small scale (roughly 0.94–0.98) and opacity; transform origin at trigger. |
| Dialog surfaces | 180–220ms in; 120–160ms out | Subtle translate/scale and opacity; centered, no large perspective tilt on a large frequently opened inspector. |
| Disclosure / short layout continuity | 180–240ms | Height/opacity in one coordinated movement; no stretched content. |
| Reorder settle | 160–220ms | FLIP/transform only for affected visible neighbors, with the item order updated immediately. |
| Image-to-inspector focal transition | 220–300ms, experimental | Shared-element only if source/target image, focus and modal lifecycles remain correct. |

### Shared button press feedback — implemented slice

The Copy Button reference's press phase is adopted across enabled native and shared React action buttons: a 0.97 scale over Folio's 120ms fast-motion token. This uses CSS and native `:active` state only; it adds no Motion/Animate UI runtime, click handler, or action delay. Disabled controls do not press, fullscreen filter backdrops are excluded, and the category-scroll control retains its vertical centering transform. Under reduced motion, the scale is removed while existing immediate colour and focus feedback remains. Folio has no copy action surface, so no clipboard confirmation/checkmark behavior is added by this slice.

Use existing Folio easing as the default. The Animate UI recipes provide role-specific alternatives—`spring.pop`, `spring.dialog`, `spring.toast`, `spring.selection`, `spring.reflow`, `scale.menu`, `scale.popover`, `scale.toast`—but these are reference behavior values, not a reason to add a Motion package or copy every overshoot. The inspector and everyday menus should be calmer than Animate UI's most expressive defaults.

### Radio-group selection feedback — documented target; source reconciliation required

The Base UI Radio Group reference remains the selected behavior reference for Folio's two native radio surfaces. The target is a 70%-to-full accent-wash layer over about 300ms, a centered dot opacity/scale pop adapted to about 220ms, and the shared 0.97/120ms press response with no hover scale. Project-colour swatches must retain their real hue and use a separate selection halo rather than a dot or opaque fill.

**Correction from source review (2026-12-07):** do not treat this subsection as implemented. The current `main` source at `61815df25ec84953339e6926e08cb739506e17f0` has only a 140ms border/background/color transition on `.gallery-orientation-option`; its checked radio fill/inset dot has no matching transition. `.project-color-option` has a static checked/focus outline; no animated halo is present in its current CSS selectors. The code therefore does not yet satisfy the documented 300ms fill, 220ms dot or halo behavior.

The [consistent native radio-selection motion plan](2026-12-07-folio-radio-selection-motion.md) is now the source for closing this gap. Keep native inputs, checked form values, arrow-key selection, the project editor's custom hue input and the Gallery HTMX filtering form as the state authorities. Do not introduce Base UI, Animate UI, Motion, a custom React radio abstraction or JavaScript selection state. Server-rendered selected values must appear at rest; only subsequent pointer/keyboard checked-state changes animate. Under reduced motion remove scale/overshoot and retain a short opacity cue. This remains NOT STARTED and does not close the full-app motion audit. Master Phase 6 is unblocked under automated acceptance; this individual slice follows the published UI priority sequence.

### Native dropdown popover entry/exit — implemented slice

The Animate UI Base UI Popover reference is adapted to Folio's native Popover API. Project action menus, project colour submenus, the gallery Sort By listbox, the shared Add-to-project picker and the notification panel use one anchored scale/fade transition: start at 0.8, settle at full size with a restrained spring-like 440ms curve, and reverse on close. The transform origin follows the panel's anchored side; the unsupported-anchor gallery-sort bottom-sheet fallback uses a bottom-centre origin. Where `transition-behavior: allow-discrete` and `overlay` are supported, CSS keeps the native top-layer popover rendered through its exit. `@starting-style` provides the first-open transition; repeated open/close reverses the current interpolation.

The implementation remains CSS-only for presentation, with a small TypeScript geometry helper measuring the invoking control's centre against the final untransformed popover border box. The helper runs after `showPopover({ source })` establishes the implicit anchor and the browser resolves `position-area` and flip fallbacks; a temporary CSS measurement state removes the initial scale synchronously before the first painted frame. Exact pixel coordinates are carried as data attributes and consumed by typed CSS `attr()` where supported. A nine-position edge/centre selector is the progressive fallback for browsers without typed `attr()`. Native popover semantics, position-area fallback, click/hover color submenu behavior, keyboard listbox navigation, outside/Escape dismissal, trigger ARIA state, focus restoration, the inspector picker reparenting lifecycle, notification state and HTMX project actions remain intact. Gallery-sort option stagger remains independent. The notification toast stack, gallery filter disclosure, native dialogs and full image inspector surface are not part of this dropdown slice. Under reduced motion, the same panels fade over 120ms without scale or spatial movement. No Base UI, Animate UI or Motion runtime is added.

### Reduced motion must be role-aware

Replace the blanket rule that accelerates *all* transitions/animations to 0.01ms with scoped behavior:

- Drop or neutralize non-essential translate, scale, rotation, height/layout travel and scroll movement.
- Preserve immediate state feedback and short opacity/color cues where they aid comprehension.
- Disable decorative/infinite loops; keep progress meaning clear through status text and static indicators.
- Keep focus rings immediate and never clip them with animation wrappers.
- Do not animate initial server-rendered state or first-paint project colors.
- Preserve PR #249's exact project-marker rule: 0ms transition under reduced motion.

The button press, radio-selection and dropdown-popover slices now have explicit CSS-only reduced-motion paths. Native dialogs, the gallery filter disclosure, notification toast lifecycle, reorder and full inspector transition work remain separately scoped; add focused automated tests as each slice is implemented. The former Phase 5 human acceptance table is optional, not a gate.

## 6. Ordered implementation plan

These are independent cross-phase slices. They require their own focused automated regression coverage; master Phase 6 is unblocked under the automated acceptance policy.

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
- optional owner visual/physical-device/live-screen-reader observations remain separate from CI; the Phase 5 reference is informational and non-blocking.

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


---

# Part II — One Folio component system: library research and consolidation plan

**Requested:** 2026-12-04
**Status:** RESEARCH COMPLETE — PHASE 1 COMPATIBILITY POC VERIFIED — PHASE 2 TARGET SELECTED (ADR-002) — PHASE 3 API CONTRACT COMPLETE — PHASE 4 REAL-APP PILOT READY TO START — PRODUCTION ADOPTION STILL GATED
**Architecture goal:** standardize the entire UI on one component system, with one canonical API, visual language, accessibility contract and motion policy. Avoid a long-term mixture of unrelated component families.

## 11. Current Folio component architecture

**Phase 0 component coverage map — complete:** [docs/development/component-inventory.md](../../development/component-inventory.md) records the audited source-to-component map and migration-sensitive behavior contracts.

The root `package.json` is the only package manifest. It currently includes React 19, React DOM 19, Tailwind CSS 4, Vite, TypeScript, `clsx`, `tailwind-merge` and `class-variance-authority`, but no component primitive or animation runtime such as `@base-ui/react`, `radix-ui`, `react-aria-components`, `@awesome.me/webawesome`, `motion` or `@animate-ui/react`.

The existing `ui/components.json` is a shadcn-compatible configuration (`new-york`, CSS variables, Tailwind 4, `tsx: false`, `rsc: false`), but the project has not installed the shadcn CLI, copied a complete shadcn component set or selected a primitive library. React currently owns three small islands. Most user-visible surfaces are Nunjucks templates, macros, native HTML controls, CSS and HTMX.

This explains the inconsistency the owner sees: components are authored through several different mechanisms, not through several well-governed variants of one component system.

### What “one component system” means

- One canonical catalog and component name/API for common controls and surfaces: Button, IconButton, Input, Field, Select, Checkbox, Radio, Switch, Badge, Card, Menu, Popover, Dialog, Tabs, Disclosure, Toast and Progress.
- One token and semantic-variant vocabulary for light/dark surfaces, size, density, disabled, loading, selected, destructive and focus states.
- One accessibility contract for focus, keyboard movement, roles, names, announcements, touch targets and reduced motion.
- One motion vocabulary and lifecycle contract for enter, exit, press, selection, disclosure, list reflow and cancellation.
- No new unrelated UI library or one-off bespoke control when an existing canonical component covers the need.
- Existing server routes, Nunjucks/HTMX response ownership, CSRF, native form semantics, project membership, drag ordering, image loading and original-image read-only behavior remain intact unless a separately approved architecture change explicitly replaces them.

The target is a single implementation/runtime where practical, not a cosmetic re-skin of many independent component APIs.

## 12. Research method and adoption snapshot

The research compared official library capabilities, current first-party AI documentation/skills, animation support, React 19 and plain-HTML interoperability, accessibility approach, theme/customization model and adoption signals.

A recent third-party usage comparison ranks weekly package downloads for 5–11 November 2026. It reports Base UI at about 29.2M, Radix at 27.5M, the shadcn CLI at 17.8M, Material UI at 13.7M, Headless UI at 9.6M, React Aria at 9.0M, Ant Design at 5.1M, Mantine at 3.7M and Chakra UI at 2.0M. These numbers are a directional adoption signal, not unique application counts: Base UI and Radix are transitive dependencies, and shadcn's number is its CLI package rather than component-runtime usage. Source: [Better Design, 12 best React component libraries in 2026](https://better-design.com/blog/react-component-library), weekly range 5–11 November 2026.

For a framework-agnostic candidate, the available npm snapshot for `@awesome.me/webawesome` showed roughly 265K weekly downloads, with a 3.x release line and an actively updated project. This is materially smaller than the leading React primitive packages, and the snapshot is from a different date/package page; it must not be compared as an exactly synchronized ranking. Source: [npm package page](https://www.npmjs.com/package/@awesome.me/webawesome).

Popularity does not decide the architecture. The important distinction is that a React-only component library cannot be dropped into Nunjucks templates as the same component implementation. A component that works in both Nunjucks and React needs a web-standard runtime, or Folio must deliberately migrate the server-rendered UI to React.

## 13. Candidate comparison

| Candidate | Adoption / ecosystem | AI-agent support | Components and animation | Fit for Folio |
|---|---|---|---|---|
| **Web Awesome (successor to Shoelace)** | About 265K weekly npm downloads in the queried npm snapshot; smaller ecosystem than leading React libraries. | First-party `webawesome` and `webawesome-design` Agent Skills plus generated API references. They are documented as experimental today. | Framework-neutral Web Components; 90+ catalog entries on the current site; `wa-animation` offers nearly 100 Web Animations API presets. CSS tokens, parts and states allow theming. | **Best direct fit to test first:** the same custom elements can be emitted by Nunjucks and used in React 19. Shadow DOM styling, event/form behavior, premium-only components and the smaller ecosystem are risks to prove in a POC. |
| **shadcn/ui + Base UI + Animate UI** | One of the strongest current React ecosystems: Base UI and Radix are among the most downloaded primitive packages; shadcn is among the most starred UI projects. New shadcn projects default to Base UI from July 2026, while Radix remains supported. | **Best React-specific agent workflow:** official shadcn Agent Skill reads `components.json`, teaches composition/base-specific APIs, and discovers components; official MCP browses, searches and installs from public/private registries. | shadcn provides copied, owned component source; Base UI supplies headless accessible behavior; Animate UI adds Motion-powered animated primitives that support Base UI, Radix and React Aria. | **Best if Folio becomes React-first.** Does not make a React component usable in a Nunjucks template. A full conversion to React SSR/islands would be a separate architectural migration with significant HTMX, form, focus and server-rendering risk. |
| **Radix UI + shadcn + Animate UI** | Very mature and widely used; broad community patterns. | Benefits from the same shadcn Skill and MCP workflow. | Accessible, unstyled primitives; Animate UI supports them. | Viable, but no reason to pick it over Base UI for a new standard after shadcn made Base UI its default. Keep Radix only when existing components already depend on it; do not mix the two bases. |
| **Material UI (MUI)** | Very high adoption: about 13.7M weekly `@mui/material` downloads and roughly 99K GitHub stars in the cited November comparison. | First-party MUI MCP gives AI tools access to official documentation and examples. | Large styled React catalog; built-in Fade, Grow, Slide, Zoom and Collapse transitions; configurable reduced motion. | Powerful but React-only, carries a recognizable Material visual language and its own styling/theming model. It would require significant adaptation to Folio Studio and does not unify Nunjucks. |
| **Chakra UI** | Around 2.0M weekly downloads in the cited comparison, with a substantial community. | First-party Chakra v3 builder, migrate and refactor Agent Skills. | Complete styled React system; compound APIs; CSS animation support for entering and exiting `data-state` surfaces and reduced-motion variants. | Good agent instructions and animation support, but React-only and introduces a second styling/token system beside Folio's own CSS. |
| **Mantine** | Around 3.7M weekly downloads in the cited comparison. | Strong documentation and conventional React APIs; no equivalent official registry/MCP workflow surfaced in this comparison. | Broad styled React catalog and a reusable Transition component with premade fade, scale, slide, pop and custom transitions. | Fast implementation, but React-only, and its styled system would compete with Folio's current token/CSS system. |
| **Ant Design** | Around 5.1M weekly downloads and about 100K GitHub stars in the cited comparison. | Conventional documentation and community examples; no comparable component registry Agent Skill/MCP workflow was verified here. | Large business/enterprise React catalog. | Component-rich but its visual language is strongly associated with enterprise admin interfaces; less suitable for Folio's image-first studio and cannot serve Nunjucks directly. |
| **React Aria Components** | Around 9.0M weekly downloads in the cited comparison. | Good source documentation; no shadcn-style registry workflow is intrinsic to it. | Accessible, composable React components and robust collection/form behaviors; explicitly supported by Animate UI. | Strong accessibility option for complex React widgets, but still React-only and has a more involved composition model. |
| **Headless UI** | Around 9.6M weekly downloads in the cited comparison. | Common Tailwind/React/Vue patterns and broad agent-training exposure. | Headless components for React and Vue, with transition hooks and state attributes. | Useful primitives, but no equivalent one-runtime Nunjucks + React solution or first-party agent registry surfaced here. |

### Primary research sources

- [shadcn/ui — official AI Skills](https://ui.shadcn.com/docs/skills): the skill reads `components.json`, injects project configuration, enforces component composition/base APIs and discovers components/docs.
- [shadcn/ui — official MCP Server](https://ui.shadcn.com/docs/mcp): browse, search and install components from the official or configured third-party registries; supports common MCP clients including Codex.
- [shadcn/ui — July 2026 Base UI default](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default): new projects default to Base UI; Radix remains fully supported.
- [Base UI — About](https://base-ui.com/react/overview/about) and [Accessibility](https://base-ui.com/react/overview/accessibility): unstyled React components, no bundled CSS, WAI-ARIA patterns, keyboard, pointer and focus behavior.
- [Animate UI — Introduction](https://animate-ui.com/docs): Motion-powered primitives for Base UI, Radix and React Aria with interruptible, reduced-motion-aware patterns.
- [Animate UI — Installation](https://animate-ui.com/docs/installation): install its React/Motion packages and animate shadcn-compatible components.
- [MUI — MCP](https://mui.com/material-ui/getting-started/mcp/) and [Transitions](https://mui.com/material-ui/transitions/): official AI documentation connection and transition components.
- [Chakra — AI Skills](https://chakra-ui.com/docs/get-started/ai/skills) and [Animation](https://chakra-ui.com/docs/components/concepts/animation): v3 builder/migration/refactor skills and CSS entry/exit motion.
- [Mantine — Transition](https://mantine.dev/core/transition/): mounted/unmounted animation lifecycle and premade transitions.
- [Radix — Introduction](https://www.radix-ui.com/primitives/docs/overview/introduction): unstyled, composable, accessible and incrementally adoptable React primitives.
- [Web Awesome — About and framework support](https://webawesome.com/support): Web Components usable in plain HTML, Nunjucks and React 19; successor to Shoelace.
- [Web Awesome — Agent Skills](https://webawesome.com/docs/resources/agent-skills): generated component API skill plus hand-authored design skill, designed for progressive disclosure.
- [Web Awesome — Component catalog](https://webawesome.com/docs/components): 90+ components, including dialogs, popovers and `wa-animation`.
- [Web Awesome — Animation](https://webawesome.com/docs/components/animation/): nearly 100 declarative Web Animations API presets.
- [Web Awesome — Customizing & Theming](https://webawesome.com/docs/customizing): CSS parts, custom properties and custom states for Shadow DOM customization.

## 14. Provisional recommendation

**Run a Web Awesome proof-of-concept first because it is the strongest candidate for one actual component implementation across Folio's existing Nunjucks and React 19 surfaces.** It is the only shortlisted option in this research that directly addresses the current two-renderer boundary without first converting the majority of the product to React. The same `<wa-button>`, `<wa-input>`, `<wa-dialog>`, `<wa-popover>`, `<wa-menu>`, `<wa-tab-group>` etc. can be emitted in server-rendered templates and used in React islands.

This recommendation is provisional, not a package-selection ADR. Web Awesome's smaller adoption footprint and Shadow DOM styling model are meaningful risks. Its Agent Skills are documented as experimental; its `wa-animation` catalog provides common effects but is not a complete replacement for Motion's shared-layout and React lifecycle primitives. Its premium component boundaries must be checked before adoption.

**Keep shadcn/ui + Base UI + Animate UI as the fallback if the team chooses a React-first application architecture.** This combination has the strongest dedicated agent tooling, a large usage ecosystem, a high-quality headless primitive API and the strongest direct fit for Animate UI. It cannot be used as the same runtime component set inside Nunjucks.

Do not combine Web Awesome and shadcn/Base UI as two competing component systems. The POC must recommend exactly one long-term component runtime. Use Animate UI's motion principles as design references even if Web Awesome is selected; do not install two animation engines.

## 15. Autonomous execution plan — component-system consolidation

This plan is the approved execution order for the new cross-phase workstream. Begin with read-only inventory and candidate POCs; then continue independently through implementation slices when their criteria pass. Keep all current master Phase 5/Phase 6 and Docker-readiness gates intact. This is a cross-phase workstream, not a renumbering of the master visual redesign phases.

### Phase 0 — Complete the component inventory

- **Status: COMPLETE — 2026-12-05.** The source-backed coverage map is recorded in [Folio component inventory and coverage map](../../development/component-inventory.md).
- The map covers Nunjucks templates/macros, native HTML controls, HTMX fragment behavior, the three React islands, the two React primitives, client controllers, CSS ownership, state/variant surfaces and the existing behavior/test contracts.
- It distinguishes shared primitives from Folio-specific compositions such as the image card, inspector, shared project picker, filter state, sidebar/drawer and notification lifecycle.
- The inventory records concrete Web Awesome risks from current official documentation: one-open-popover behavior, anchor registration timing, button submit defaults, form validation, dialog focus lifecycle, Shadow DOM styling and reduced-motion gating.
- **Implementation remains unchanged:** no application source, dependency, generated asset, route or production stylesheet was changed.

**Exit: MET.** The current repeated controls, implementation mechanisms, ownership boundaries and migration-sensitive contracts are accounted for. Phase 1 can now start from the mapped baseline rather than a partial inventory.

### Phase 1 — Web Awesome compatibility spike (primary candidate)

**Status: COMPLETE — AUTOMATED ACCEPTANCE VERIFIED — PR #261 MERGED.**

The isolated, disposable fixture is in `poc/web-awesome/`; [PR #261](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/261) merged by squash as `6cb81d4a1b539efe95acaa3801d6e47af7981af3` from exact head `f16ac0a57f71e4e263b5a59fd80829867208b195`. It pins Web Awesome Core `3.15.0` in the dedicated workflow's ephemeral install only. The root package manifest and lockfile, production routes/templates/styles/generated assets, database, runtime configuration and user image folders were not changed.

**Exact-head verification — all passed:**

- Application CI — [run #47449898062](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898062).
- MariaDB/indexing/SQLite-import and Docker Compose runtime smoke — [run #47449898056](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898056), both jobs passed.
- Full-history secret scan — [run #47449898273](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898273).
- Nunjucks/React 19/HTMX compatibility — [run #47449898128](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898128), **22/22 browser checks passed**.

The browser fixture verifies the same custom elements in server-rendered Nunjucks, a React 19 island and an HTMX-swapped fragment. It exercises custom-element properties/events, native form association and constraint validation, fixture-only CSRF POST, popover anchor/concurrency/dismissal, dropdown keyboard handling, dialog focus entry/return, tabs, toast/live-region and progress semantics, CSS parts, a 44px coarse-pointer action and single-iteration entry / user-triggered exit motion. Reduced motion suppresses both entry and exit. Screenshot-pixel assertions measure the painted input surface in both themes: `#FFFFFF` in light mode and `#0F1011` in dark mode; text, placeholder, label, button and input-boundary contrast assertions pass.

The workflow artifact `folio-web-awesome-compatibility-poc` (artifact ID `15902635374`, temporary retention through 2026-12-18) contains the full-page light/dark captures, mobile action crop, test result and payload reports. The combined fixture is 780,196 bytes raw / 176,330 gzip / 162,975 Brotli; it contains React 19, all POC controls and test harness, so it is **not** an incremental production dependency estimate. Eleven stand-alone component builds are measured separately and are non-additive because shared dependencies are duplicated. Existing Folio React-island assets are included as a reference. A real-app cherry-pick and `npm run perf:assets` comparison remains a Phase 4 pilot gate.

**Residual limits are explicit:** this fixture does not prove the real nested project action/color menu and inspector reparenting end-to-end; native form reset and disabled-fieldset edge cases are not yet covered; the toast is not Folio's production notification/history authority; and no physical-device or real screen-reader audit was performed. The browser role/keyboard checks are not a substitute for assistive-technology acceptance. Close actionable pilot coverage gaps with automated Chromium/ARIA/keyboard regression tests. Physical-device and live screen-reader behavior remain not automatically verified and non-blocking; they are not reasons to reopen the broad renderer comparison.

**Exit: MET for automated cross-renderer compatibility evidence.** No production component package is installed and no Folio screen has been migrated.
### Phase 2 — Compare the fallback and decide the architecture

**Status: DECIDED — WEB AWESOME CORE 3.15.0 SELECTED AS THE TARGET FOR PHASE 3.**

The weighted decision is recorded in [ADR-002 — Web Awesome Core component runtime](../../decisions/ADR-002-web-awesome-core-component-runtime.md). Web Awesome Core scores **83/100** against the desk-researched shadcn + Base UI + Animate UI alternative at **69/100**. The strongest differentiator is the one-runtime path across Folio's existing Nunjucks/HTMX surfaces and React 19 islands. The alternative's React-first strengths do not justify converting the majority server-rendered application simply to share its runtime.

No material Phase 1 criterion failed, so the plan's conditional shadcn/Base UI fallback POC was **not** built. This is intentional, not an incomplete comparison. The alternative score is a desk-research estimate, not an equivalent browser benchmark; the Web Awesome score is supported by the isolated Chromium POC.

Select Web Awesome **Core** only. The current inventory identifies no required Pro-only component: date filters remain native `input[type=date]`, project membership keeps the existing HTMX picker, and image libraries are mounted read-only folders rather than an upload workflow. No Pro entitlement or purchase is part of this decision. Core's upstream repository license is MIT; Pro components/assets have separate paid terms.

**Decision boundary:** this selects the target runtime for canonical API/token design and a measured pilot. It does **not** authorize adding the production dependency, migrating screens, replacing native controls without benefit, or changing the server/client architecture. Pin the reviewed release for the pilot; re-check release/security/license state when the actual production dependency PR is prepared.

**Exit: MET for target selection.** There is one target runtime for Phase 3 design; no parallel fallback runtime is to be installed.
### Phase 3 — Define Folio's canonical component API and visual contract

**Status: COMPLETE — canonical API, token aliases, renderer boundaries, motion/accessibility guidance and production-isolation regression guard merged in [PR #264](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/264).**

- [x] Define Folio-semantic Button, IconButton, Field, Input, Select, Menu, Popover, Dialog, Toast, Badge, Card/ImageCard, Tabs, Disclosure, Progress, Search, Drawer and image-action contracts.
- [x] Keep Button variant/size/type vocabulary stable across Nunjucks and React; preserve explicit submit/reset semantics and current React primitive values.
- [x] Map Web Awesome 3.15 token surface to Folio theme tokens, with Folio remaining the sole design-token authority.
- [x] Record native exceptions and Folio-owned compositions, including native Select/Checkbox/Radio, density, ImageCard, Inspector, Search, Drawer and notification lifecycle.
- [x] Define typed API notation, focus/keyboard/form/error states, standard/touch geometry, reduced-motion behavior and role-based motion timing.
- [x] Add the regression guard that keeps production dependencies and custom-element markup isolated until the measured pilot is approved.

**Exit: MET — VERIFIED:** the catalogue, API vocabulary, theme-token mapping, native exceptions, motion and usage conventions are cross-linked from the roadmap, design system and inventory. PR #264 exact-head CI [#47453769116](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47453769116), MariaDB/Chromium + Docker Compose [#47453769123](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47453769123) and full-history secret scan [#47453769043](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47453769043) passed. The isolated POC supplies light/dark/touch/reduced-motion compatibility evidence; real-app form/menu/notification/performance/accessibility gates remain Phase 4 pilot requirements.

### Phase 4 — Tests-first real-app component pilot, then shared high-frequency primitives

The current UI/UX priority sequence is complete: circular swatches (PR #325), radio/checkbox motion (PR #328), category-rail refinement (PR #329), and thumbnail Blur Fade/elevation (PR #331) are merged and verified. The bounded Web Awesome Button pilot is now in progress under [the focused pilot plan](2026-12-07-folio-phase4-button-pilot.md). Start with one representative high-frequency primitive on one Nunjucks/HTMX surface and one React island, using tests-first. Prove the residual cases in ADR-002 before broadening: native form reset and disabled-fieldset behavior; the real nested project action/color menus and shared-picker reparenting inside the native inspector dialog; one authoritative notification lifecycle; keyboard/focus, responsive/theme/reduced-motion/coarse-pointer behavior and accessibility-tree assertions; a measured asset comparison; and exact package provenance, license and SBOM review. Physical-device touch and live screen-reader observations remain optional and non-blocking. Do not treat the pilot as approval for broad screen migration or an unreviewed production dependency.

Migrate one category at a time using tests-first (ECC TDD), not a large-bang rewrite:
1. Buttons, icon buttons, fields, input, select and form states.
2. Checkbox, radio, switch, toggle, segmented selection, badge and tooltip.
3. Menu, dropdown, popover and context actions.
4. Dialog, confirmation, drawer and toast.
5. Tabs, disclosure, progress, empty/loading/error states.
6. Shared image-card action slots and project identity primitives.

Each migration replaces the old rendering rather than adding a second version. Preserve routes, Nunjucks context data, HTMX targets and events, form fields/names, CSRF, status messages, local storage, focus return and existing browser tests. Remove superseded CSS declarations, React wrappers and duplicate templates only after the last use has migrated.

### Phase 5 — Convert remaining surfaces and remove duplicate systems

- Migrate all remaining repeated UI controls and patterns in Gallery, Project Collection, Suggestions, Inspector, Projects navigation, Settings, Source Manager and Notifications to the selected component runtime.
- Keep domain behavior in existing server and browser modules; visual components do not own project/database authority.
- Remove unused legacy component CSS, wrappers, duplicate templates and stale imports in the same logical PR after usage search proves they are unreferenced.
- Keep image tiles/masonry as a purpose-built Folio visual component unless the chosen library can demonstrably preserve intrinsic sizing, lazy loading, keyboard actions and reorder without fighting the gallery architecture.
- Do not remove native semantic elements where the library offers no improvement. The canonical system may intentionally wrap native elements for plain content and static layout.

### Phase 6 — Unified motion integration

- Apply Part I's priority order after component APIs are stable.
- Use the selected runtime's native transition hooks for dialogs/popovers/disclosures/toasts.
- Adopt Animate UI-style role-aware motion, interruption, retargeting, transform-only reflow and reduced-motion rules. If Web Awesome wins, use its WAAPI layer plus small CSS/WAAPI choreography; do not install `@animate-ui/react` simply to animate web components.
- If shadcn/Base UI wins, use Animate UI's Base UI primitives for the specific dialogs, menus, popovers, disclosures, lists and toasts that benefit.
- Keep the existing 120ms project-color marker with exact 0ms reduced-motion behavior.
- Remove competing old CSS and JS animation paths when the new behavior replaces them.

### Phase 7 — Automated verification, AI review and closure

- Extend the real Chromium/MariaDB suite for each migrated component and each major surface.
- Run the responsive matrix, light/dark, keyboard-only, touch/coarse pointer, forced/reduced motion, 200%/400% zoom and browser history / HTMX swap cases.
- Add automated accessibility tree/role/name assertions. A real screen-reader session is optional; do not claim automated tree assertions constitute a screen-reader audit.
- Capture before/after screenshots for each surface and compare CSS/JS payload, render/interaction performance and layout shift.
- Remove duplicate styles/templates and confirm generated assets are synchronized.
- Record the component system choice in an ADR and update DESIGN.md, README where installation/developer workflow changed, relevant Impeccable surface indexes, roadmap and checkpoint.
- Master Phase 6 is unblocked under the automated acceptance policy. Close this component/motion workstream when its focused Chromium, keyboard, reduced-motion, accessibility-DOM and exact-head PR gates pass. Human visual/device/assistive-technology observations are optional and non-blocking.

## 16. Follow-up — 2026-12-06: Projects More and Filters motion

The reported regression exposed a stale application-script cache key after PR #293 moved Projects More opening into the delegated client handler. The index template now advances the app bundle query key to force clients to load the new opener. Filters remains a native `<details>` disclosure; it now reuses the shared trigger-to-panel geometry initializer and the anchored scale/fade motion without changing form submission or dismissal semantics. Runtime coverage exercises Projects More open/close, exact origin, Filters origin and timing, focus restoration, and the mobile full-height sheet.

## 17. Migration guardrails and hard stop conditions

- No production component library install before the isolated POC and measured decision.
- No simultaneous production use of Web Awesome, shadcn/Base UI, Radix, Chakra, Mantine, MUI or Ant Design as alternative component systems. Exactly one target runtime is selected.
- No automatic `animate all` codemod. Animate only after component mapping, visual review and regression tests.
- No all-at-once rewrite of Nunjucks, Express routes or HTMX to React.
- If the chosen React-only option requires React conversion, stop at an architecture ADR and a measured pilot before migrating the application shell or server-rendered screens.
- The component layer must not absorb server authorization, CSRF, filesystem access, project membership, persistence, indexing, image source decisions or notification authority.
- Preserve user image files as read-only; tests use temporary disposable fixtures only.
- Keep the CSS output self-hosted and review dependency licenses, transitive dependencies, package size and update policy.
- The chosen library's skills/MCP and code examples are untrusted third-party material. Review scripts/permissions and use exact version pins; no fetch-and-execute installer in application CI.
- The preferred ECC skills for implementation are `frontend-patterns`, `tdd-workflow`, `e2e-testing`, `mcp-dependency-review` and `verification-loop`. Use only what applies to each slice; keep Impeccable and Superpowers as preferred-first guidance.

## 18. Research and architecture acceptance criteria

The workstream is complete when all of the following are true:

- One component runtime is selected and recorded with evidence.
- The same component implementation is verified in both Nunjucks and React 19 (or a separately approved React migration is complete).
- One canonical Folio component catalogue and API covers the shared controls/surfaces.
- No second UI library is left as an accidental parallel source of components.
- All migrated components retain focus, keyboard, form/HTMX, touch, dark-mode and reduced-motion behavior.
- Animate UI-inspired motion is integrated only where it improves interaction quality; no generic template animation or animated masonry is introduced.
- Agent instructions and component docs are current, accurate, version-pinned and project-aware.
- Production bundle/runtime impact is measured and accepted.
- CI and runtime verification pass for the latest PR head; actual owner visual/device/screen-reader acceptance is recorded separately.
