# Folio consistent radio-selection motion

**Acceptance policy:** AI-led review and exact-head automated regression checks are the delivery gates. Human visual approval, physical touch-device review and live screen-reader sessions are optional and non-blocking; never claim they ran when they did not.

**Status:** MERGED — VERIFIED in [PR #328](https://github.com/gurpreetsing0098/Local-Design-Library/pull/328), squash commit `721b5bb810f18f1237dad4a0284baecd30f46c88`, exact tested head `f620070b5f2347b58f887c47557a44ceb69b610a`
**Approved:** 2026-12-07
**Workstream:** Cross-phase refinement to the shared native-control language; scheduled within master redesign Phase 6 under the automated acceptance policy.
**Reference:** [Animate UI Base UI Radio Group](https://animate-ui.com/docs/primitives/base-ui/radio-group)
**Design authority:** [DESIGN.md](../../../DESIGN.md) and the [Folio component-system contract](../../development/component-system-contract.md)

This is a supporting plan, not a new numbered master phase. It preserves Folio's native HTML radio controls and server-first rendering. It does not authorize implementation before the existing Phase 5 automated baseline is complete and the automated prerequisites are ready.

## 1. Goal

Make radio selection feel like one coherent Folio interaction everywhere: a selection should visibly settle, the indicator should pop in without drifting, and a press should acknowledge the action. Different radio purposes may keep different visual materials, but their timing, state rules, interruption behavior, focus behavior and reduced-motion response must be consistent.

## 2. Source audit and current gap

The Animate UI Base UI reference describes three distinct effects: a 70%-to-full selected fill over 300ms, a spring-like indicator dot pop, and a 0.97 pressed response. It also specifies that initial server-rendered selections appear settled, arrow-key changes animate like pointer selection, interrupted motion reverses from its current state, and reduced motion removes scale while retaining a fade.

Folio records the approved motion contract in `DESIGN.md` and the 2026-12-04 Animate UI motion plan. The verified `main` baseline after PR #325 is `c019ea23a9b9f436fcb8fe237ad0d8bd1fdd8635`:

- `static/css/app.css` already gives standard `.gallery-orientation-option` choices a 300ms selected-surface reveal and a 220ms centered-dot response, plus the shared 0.97 press feedback. Native checked state, initial rendering and arrow-key behavior remain authoritative.
- Project-colour radios now share the circular swatch wrapper, outer 40px/44px halo and check badge from [PR #325](https://github.com/gurpreetsing0098/Local-Design-Library/pull/325). This slice aligns the Project Editor check-badge pop with the standard indicator's 220ms response without changing the hue, layout or independent focus ring.
- Standard radio markup is in `views/gallery.html`; project-colour radios and their separate native colour input are in `views/index.html`.

This slice completes the consistency pass and adds browser-level coverage for native pointer/arrow-key behavior, initial state and responsive/reduced-motion behavior.

## 3. Approved motion contract

### Shared interaction grammar

| Part | Target behavior | Folio adaptation |
|---|---|---|
| Selected surface | A dedicated layer grows from 70% to 100% while fading in, about 300ms | Animate a layer behind the selected option content; do not scale the text, label layout or full group |
| Indicator | The dot scales and fades in with a restrained spring-like pop; it stays centered | Use an approximately 220ms CSS/WAAPI-compatible spring-like cue; the indicator container itself does not move |
| Press | The active option briefly scales to 0.97 | Reuse Folio's 120ms fast-motion response; no hover scale |
| Selection change | Pointer and native arrow-key changes use the same feedback | Let the native checked state remain authoritative; do not add delayed or optimistic React state |
| Initial state | An already-selected server-rendered or HTMX-rendered option appears at rest | No entrance animation on initial paint, dialog open or fragment insertion |
| Interruption | A second selection during animation reverses from the current visual state | Prefer interruptible CSS transitions; do not queue stale selection animations |
| Reduced motion | Remove spatial scale and retain a short opacity cue | Keep selection unmistakable without scale, travel or bounce |

The timing above is a shared target, not an invitation to add several stacked animations. Keep selection immediate; motion confirms the new state and never delays form submission or filtering.

### Visual variants that share the same motion grammar

1. **Standard option radios — Gallery orientation and future ordinary radio groups**
   - Keep the selected option surface theme-aware and restrained, using the existing Folio accent-wash/selected tokens.
   - Reveal the selected surface through its own layer, from 70% to 100%, over about 300ms.
   - Pop the centered radio indicator in with opacity and scale. Keep it optically centered and never animate the indicator's position.
   - The option's label text, group geometry and surrounding controls do not scale or shift.

2. **Project-colour radios — preset swatches**
   - Keep each real swatch hue fully visible at every frame. Never cover it with a solid accent fill or place a generic dot over the chosen colour.
   - Use the shared circular swatch contract from [the circular colour-swatch plan](2026-12-07-folio-circular-color-swatch-system.md): a theme-aware outer selection ring with a surface gap and a small high-contrast check badge, while the user's colour remains visible. The ring/halo follows this plan's selection-in/out timing and interruption behavior; do not create a duplicate indicator.
   - The ring/check treatment must not change the swatch's dimensions, move neighboring options, or obscure the native focus-visible outline.

3. **Custom-colour mode**
   - Use the same halo/ring treatment around the existing custom hue-wheel surface when its radio mode is selected.
   - Preserve the separate native `input[type=color]`, its accessible name, keyboard access and current custom-color value behavior. Selecting the radio mode must not disable or intercept the actual color control.

The variants are intentionally not pixel-identical: ordinary options use a selected surface and centered dot; colour choices retain their hue and use an outer selection halo. Consistency comes from the shared motion grammar and state rules, not from forcing a dot into a colour swatch.

## 4. Architecture and implementation boundaries

- Keep native `input[type=radio]`, `name`, `value`, `checked`, `required`, `disabled`, labels, fieldsets and legends as the only selection/state authority.
- Preserve the Gallery filter form, submitted orientation value, OR/AND semantics, Reset/Apply behavior and existing HTMX request/fragment contracts.
- Preserve the project editor's `color` / `custom_color` form values, server validation, selected-value restoration and custom color input.
- Use the existing shared Folio CSS tokens and CSS classes/data attributes. A small decorative span or pseudo-element may be added where a stable animation layer is needed, but it must remain hidden from assistive technology and must not become a second state source.
- Prefer CSS transitions/keyframes for these bounded effects. Use the existing Web Animations API only if a real browser test proves CSS cannot handle interruption reliably.
- Do not add `@animate-ui/react`, `motion`, Base UI, Radix, React Aria, a React radio abstraction or a new runtime dependency just to reproduce this interaction. The component-system contract deliberately keeps Radio native; the Animate UI reference is a behavior/style reference, not a migration mandate.
- Keep all authored styling in CSS. Do not use inline styles, React `style` props, `element.style` or `style.setProperty()`.
- Keep the fill, dot and halo behind the focus treatment. Do not remove native keyboard semantics or introduce `role=radio` / roving tabindex behavior over native inputs.

## 5. Accessibility, responsive and theme requirements

- Preserve native radio arrow-key navigation, Space activation, form association, label activation and checked-value submission.
- Use the existing fieldset/legend grouping and explicit group labels. Do not add redundant ARIA roles where native semantics already expose the group.
- Keep focus-visible rings immediate, high-contrast and outside animated layers; animation must never clip or cover focus.
- Maintain at least 44px coarse-pointer hit areas even when the visible dot or swatch is smaller.
- Keep selected state legible in light and dark themes without relying on hue alone: use the dot, ring, border or label contrast as a secondary cue.
- Disabled choices do not scale on press and do not gain hover selection styling.
- Under `prefers-reduced-motion: reduce`, remove scale/overshoot and retain only a brief opacity/color transition. Respect the user's preference on pointer and keyboard paths alike.

## 6. Delivery sequence

1. **Entry gate:** start implementation when this slice reaches its approved priority and its focused automated tests are defined; no human sign-off is required. This work remains part of Phase 6 and follows the approved execution order.
2. **Reconcile contract:** update the stale “implemented slice” wording in the Animate UI motion plan to reflect the source-backed gap, then keep the radio motion contract synchronized across `DESIGN.md`, the full visual-overhaul specification and current/legacy surface briefs.
3. **Markup/CSS audit:** map all current and future radio groups; inspect the selected input, label, visual indicator, swatch, custom color input, focus, disabled and touch states. Avoid a shared React component unless a later architecture decision explicitly requires one.
4. **Implement shared motion tokens and variants:** define the shared selection timings/easing once; add the surface/dot and swatch/halo variants with static initial state and interruptible transitions.
5. **Add focused automated coverage:** unit/contract checks for CSS tokens and absence of layout animation; Chromium tests for pointer and arrow-key changes, rapid reselection, server-rendered initial values, HTMX filter swaps, project-editor validation restoration, custom color input, focus, disabled state, both themes and reduced motion.
6. **Visual acceptance:** inspect both themes at desktop/mobile sizes and high zoom; verify the halo does not hide hues, focus rings remain visible, and coarse-pointer targets remain reachable. Record physical-device and screen-reader review separately from CI.

## 7. Acceptance criteria

- Every native radio group uses the same selection timing, press response, interruption rules and reduced-motion policy. Project-colour radios share their static circular shape and ring/check affordance with the Gallery swatch plan; this plan owns the radio motion only.
- Standard option radios reveal the accent surface and centered dot; project-colour radios reveal a separate halo while preserving the actual swatch hue; Custom uses the same halo around its wheel.
- Initial selected states render settled on first paint and after HTMX fragment insertion or dialog opening.
- Pointer selection and native keyboard arrow-key selection trigger equivalent animation.
- Rapid selection changes do not queue stale animations or leave an option visually selected after its native checked value changes.
- The checked value, submitted form state, validation restoration, filter semantics and project-color persistence remain unchanged.
- Focus, disabled, dark/light, high zoom and 44px coarse-pointer behavior remain correct.
- Reduced motion removes scale/overshoot while preserving clear state feedback.
- No full row, label text, surrounding group or page layout is animated; no new runtime dependency is added.
- Source, tests and rendered behavior agree with the design docs before the section is marked implemented or verified.
- Any voluntarily supplied human observations are recorded separately from automated checks and never gate delivery.

## 8. Not in scope

- Replacing native radio inputs with Animate UI or Base UI components.
- Converting forms or filter state to React.
- Changing radio values, form semantics, project-color persistence or gallery filter behavior.
- Applying radio motion to checkboxes, toggles, selects, segmented buttons or color swatches that are not radio choices.
- Adding overshoot-heavy, hover-scale, layout-shifting or decorative animations.
- Closing the Phase 5 automated acceptance gate or advancing master redesign Phase 6.


## 8. Completion record

PR #328 passed the exact-head application suite, MariaDB/Chromium runtime (1 test, 0 failures), Docker Compose deployment smoke test, full-history secret scan, backup/restore recovery proof and advisory TypeScript lint. No runtime dependency or form-state migration was introduced.
