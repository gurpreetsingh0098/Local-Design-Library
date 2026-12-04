# Folio component inventory and coverage map

**Status:** Phase 0 inventory complete; Web Awesome compatibility POC not started
**Snapshot:** 2026-12-05
**Audited source:** `main` at `88bb1d1100e749ed5e145065fecace51f6274f14`
**Owning plan:** [Animate UI motion and unified component-system plan](../superpowers/plans/2026-12-04-folio-animate-ui-motion-audit.md)

## Purpose and limits

This is the source-backed inventory required before the component-system proof of concept. It identifies the existing component mechanisms, the surfaces they serve, the behavior each one owns, and the most plausible canonical component boundary. It is not a visual acceptance report, a production library decision, or permission to replace the current markup.

The inventory is based on the committed Nunjucks templates, React TypeScript components, client controllers, CSS and relevant regression tests at the snapshot SHA above. No local app, browser, device or assistive technology was run for this inventory. The owner-only Phase 5 visual/touch/keyboard/screen-reader acceptance remains a separate gate.

## Current rendering and styling model

Folio deliberately keeps its current server-first architecture:

- **Nunjucks + native HTML** renders the application shell, most controls, forms, menus, dialogs, cards and HTMX fragments.
- **HTMX** submits and swaps server-rendered fragments. Existing form actions, CSRF fields, route authorization, response targets and focus restoration are product contracts, not presentation details.
- **React 19** is limited to three feature islands: `CategoryFilter`, `DensityControl` and `SearchSubmit`. The shared React primitives are `Button` and `Input`; they do not automatically supply the equivalent Nunjucks implementation.
- **TypeScript client controllers** own page-level behavior such as sidebar state, gallery filter coordination, inspector navigation and notification lifecycle.
- **CSS ownership is split intentionally:** `DESIGN.md` is the visual contract; `static/css/app.css` styles the main Nunjucks/HTMX surface and shared Folio control classes; `ui/src/index.css` and the Vite UI build provide the React island stylesheet. The app loads both built stylesheets.
- **No third-party component or animation runtime is installed.** The root package has React, Tailwind, Vite, TypeScript and class utilities, but no Web Awesome, Base UI, Radix, React Aria, Motion or Animate UI runtime.

A `data-slot` attribute is currently a styling/identification hook in server markup. It is not evidence that the server-rendered and React controls share one component implementation.

## Inventory scope at a glance

The source map records these concrete implementation counts within the audited Folio surfaces:

| Mechanism | Count in the audited scope | Notes |
|---|---:|---|
| Nunjucks templates, fragments and macros | 12 principal files | `index`, `gallery`, `projects`, `inspector`, `settings`, `settings-panel`, `source-manager`, `project-sidebar-list`, `project-actions-menu`, `project-notification`, `login` and the shared `macros/image-card` |
| React feature islands | 3 | `CategoryFilter`, `DensityControl`, `SearchSubmit` |
| Shared React primitives | 2 | `Button`, `Input`; server-rendered markup does not invoke these components |
| Client behavior modules central to this map | 8 | `app`, `gallery-controls`, `sidebar-state`, `gallery-density-state`, `notifications`, `inspector-geometry`, `inspector-navigation`, `inspector-preview` |
| Folio visual contract / CSS entrypoints | 3 | `DESIGN.md`, `static/css/app.css`, `ui/src/index.css` |
| Third-party component / motion runtimes installed | 0 | Web Awesome and React primitive/animation alternatives remain uninstalled |

These are scoped file/component counts, not claims that Folio has only twelve templates or eight client modules. The coverage table below records the repeated control families and their renderer-specific implementations.

## Component coverage map

| Canonical concept | Current surface and source | Existing implementation and state | Contracts that must survive | POC direction |
|---|---|---|---|---|
| **Button** | Global shell and gallery: `views/index.html`, `views/gallery.html`; project actions: `views/project-actions-menu.html`, `views/project-sidebar-list.html`; settings: `views/source-manager.html`; login: `views/login.html`; React: `ui/src/components/ui/button.tsx` | Native `button` elements dominate Nunjucks. React `Button` wraps a native button and maps six variants (default, destructive, outline, secondary, ghost, link) and six size classes to Folio CSS. Some server buttons reproduce `data-slot`/variant attributes without using the React primitive. | Explicit `type`, submit vs action semantics, disabled/loading, focus-visible, icon-only accessible names, 36px standard / 44px touch targets, CSRF and HTMX form behavior. | Test `wa-button` as the same custom element in Nunjucks and React. Set `type="submit"` explicitly; Web Awesome documents a default of `button`, unlike native HTML. |
| **IconButton** | Sidebar/top bar, project controls, inspector, notification dismiss, dialogs: `views/index.html`, `views/inspector.html`, `views/project-actions-menu.html`, `views/project-sidebar-list.html`, `views/source-manager.html` | Native buttons with locally hosted Material Symbols and dedicated classes. No standalone React IconButton exists. | Accessible label/title, 44px top-bar/touch geometry, visible focus, disabled state, correct action-specific semantics; preserve Material Symbols rather than silently introducing a second icon language. | Compose from the same Button primitive plus the existing icon slot/content contract; verify 44px coarse-pointer dimensions. |
| **Input / Field** | Global/category search, filters, sign-in, folder editor and project forms: `views/index.html`, `views/gallery.html`, `views/login.html`, `views/source-manager.html`, `views/projects.html`; React: `ui/src/components/ui/input.tsx` | Most fields are native inputs with labels, hidden CSRF values, constraints and adjacent error messages. React `Input` wraps native `input` and applies `.folio-input`. A separate shared Field/error component does not exist. | Native form value, name, required/maxlength/pattern, browser validation, label association, `aria-invalid`/described-by, error retention after HTMX validation, password/autofill behavior and server POST. | Test `wa-input` in a real HTML form (including `name`, `required`, validation and submit) and as a React 19 element. Avoid a visual-only replacement that loses form participation. |
| **Search** | Global search in `views/index.html`; category filter in the category sidebar; submit island in `ui/src/components/search-submit.tsx`; category island in `ui/src/components/category-filter.tsx` | Search input and form are server markup; SearchSubmit and CategoryFilter are React islands. CategoryFilter composes React Button/Input and filters existing category links. | Existing search route/query semantics, shortcuts, category link visibility, keyboard use, clear action and accessible status announcement. | Treat search as a composed product feature, not a library widget. Prove the shared Button/Input elements work inside React without taking ownership of search state or routes. |
| **Switch / ToggleButton** | Workspace controls in `views/index.html` (theme and grayscale preview); category/color and pin actions in `views/gallery.html` / project templates | State toggles are native buttons with `aria-pressed`, not a dedicated `role="switch"` custom widget. Checkbox inputs remain native form controls for filters. | Pressed state must be exposed, keyboard activation retained, labels must express the action/state, and toggle buttons must not be converted into form switches with different submission semantics. | Keep toggle-button and form-switch semantics distinct. Test one `wa-button` pressed state in both renderers; do not introduce a Switch component without a real product use case. |
| **Select / Checkbox / Radio** | Gallery filters, sort and colour selection: `views/gallery.html` | Native `select`, `input`, `fieldset`, `legend`, `label` and role semantics. Filter groups have their own OR/AND and Apply/Reset behavior. | Native submitted values, complete filter state, selection persistence within the current view, HTMX navigation and keyboard/touch affordances. | Test only the control primitives needed by the coverage plan. Do not migrate filter logic, grouping semantics or form serialization into a widget runtime. |
| **Density segmented control** | Library and project gallery: `ui/src/components/density-control.tsx`, prepaint helper `client/gallery-density-state.ts`, project/gallery markup | React toolbar with Roomy, Balanced and Compact buttons, `aria-pressed`, arrow/Home/End keyboard movement and the existing `local-design-library-density` browser preference (`comfortable` is the stored Balanced value). | Saved density before first paint, identical library/project behavior, exact labels and tooltips, roving focus, circular geometry and responsive hit area. | Use as a high-value React island regression case; the library must not silently change the preference key/value or first-paint timing. |
| **Disclosure** | Gallery filter groups and project/sidebar sections: `views/gallery.html`, `views/index.html`, `views/project-sidebar-list.html` | Native `details/summary` in some surfaces and explicit buttons with `aria-expanded`/controlled-region links in others. | Keyboard activation, open/closed state, stable content relationships, correct focus after collapsing and no unexpected page movement. | Prefer Disclosure over Tabs in the POC because disclosure behavior exists in the current product. |
| **Menu / Popover** | Project action and color menus, shared project membership picker, notification panel and filter controls: `views/project-actions-menu.html`, `views/project-sidebar-list.html`, `views/inspector.html`, `views/gallery.html`, `views/index.html`; behavior in `client/app.ts` | Native popover/details patterns and client-managed anchored content. The shared project picker is lazy-loaded; when opened from the native modal inspector it is reparented into that dialog so it remains interactive inside the modal boundary. | Anchor timing, outside/Escape dismissal, nested menu/color choice, only-one-open assumptions, focus return, modal inertness, dynamic HTMX content and project membership/CSRF flow. | High-risk POC. Web Awesome documents that only one `wa-popover` can be open at a time and that its anchor must exist before the popover connects. Explicitly test the nested project color menu and HTMX fragment insertion. |
| **Dialog / Confirmation** | Inspector shell and partial: `views/index.html`, `views/inspector.html`; Add folder: `views/source-manager.html`; project editor and confirmation flows in the app shell/client controller | Native `dialog` plus app-owned open/close, focus and domain behavior. Not all dialogs are interchangeable: inspector contains a large image viewport and a project picker. | Focus entry/return, Escape/backdrop rules, nested picker containment, body inertness, scroll locking, form state, error recovery and destructive confirmation. | Test a simple disposable Dialog, not the full inspector replacement. Compare `wa-dialog` lifecycle and focus behavior against the native dialog contract. |
| **Toast / Notification** | Server notification sources in `views/project-notification.html`, `views/gallery.html`; runtime in `client/notifications.ts` and app coordination | One shared client controller creates toast copies from source markup, tracks notification IDs/history, timers/countdowns, hover/focus pauses, modal pauses, progress updates and announcements. | Keep a single notification authority, deduplication, history after toast expiry, pause/resume, progress-to-result transition, announcement timing and focus-safe dismiss/Clear all. | POC a disposable Toast/Progress pair and test its events/announcements; do not replace or split the production notification controller. |
| **Progress / Status** | Scan and indexing feedback in `views/gallery.html`, `client/notifications.ts` and scan controllers | Native progress/status markup and shared notification progress state, including indeterminate discovery then determinate processed/total progress. | Accessible progress label/value, live status, stable notification identity and completion/warning/error outcome. | Test Web Awesome Progress and screen-reader semantics against the existing native markup. |
| **Badge / Tag** | Image category, inspector category and project state: `views/macros/image-card.html`, `views/inspector.html`, `views/projects.html` | Small semantic text spans with `data-slot="badge"` and surface-specific CSS. | Correct text, colour/contrast in both themes, no false interactive role and preservation of the category-only card label. | Candidate for a shared visual primitive if its styling parts/tokens can match Folio without global overrides. |
| **Card / ImageCard** | Gallery, Project Collection and suggestions: `views/macros/image-card.html`, `views/gallery.html`, `views/projects.html` | One shared Nunjucks image-card macro with context-specific Inspect/Add/Remove/Open original actions; other card-like structures include configured source rows and empty states. | Natural image proportions, lazy loading, image-first presentation, independent actions, keyboard focus, project reorder, archived-project rules and original-file read-only behavior. | Keep ImageCard as a Folio composition. A generic library Card may be used only as a neutral wrapper if it does not interfere with layout/loading/reordering. |
| **Drawer / Navigation** | Responsive sidebar and mobile drawer in `views/index.html`; behavior in `client/sidebar-state.ts` and `client/app.ts` | Bespoke navigation structure that becomes an inert-background mobile drawer; desktop collapse is a separate icon rail state. | Mobile full wordmark/labels, Escape/backdrop, focus restoration, scroll locking, `aria-controls`/expanded state, independent desktop scroll and stable icon geometry. | Do not replace the application shell in this POC. A library drawer is only relevant if it can satisfy the existing split desktop/mobile semantics. |
| **Icon** | All server and React surfaces | Locally hosted Material Symbols, usually rendered as text glyphs in an `aria-hidden` span. | Keep icon font assets self-hosted, consistent names, decorative-vs-semantic labeling and existing sizing/alignment. | Preserve the existing Material Symbols slot; do not make icon-library migration part of component selection. |
| **Tabs** | No current tabbed product surface found in the audited templates. | Not implemented as a product control at this snapshot. Settings is a single Libraries page. | No migration obligation at present. | Not required. Use Disclosure in the POC because it exercises an existing behavior. |

## Behavior ownership and regression evidence

| Owner | Responsibility | Existing source / tests |
|---|---|---|
| Design tokens and styling | Folio Studio tokens, control dimensions, light/dark styling, focus and reduced-motion rules | `DESIGN.md`, `static/css/app.css`, `ui/src/index.css`, `tests/control-system.test.ts` |
| React primitive layer | Button variants/sizes and input wrapper | `ui/src/components/ui/button.tsx`, `ui/src/components/ui/input.tsx` |
| React island layer | Category filter, density and search submit | `ui/src/components/category-filter.tsx`, `ui/src/components/density-control.tsx`, `ui/src/components/search-submit.tsx` |
| App/HTMX coordination | Delegated interactions, project picker, dialogs, menu and fragment lifecycle | `client/app.ts`, `client/gallery-controls.ts` |
| Sidebar state | Desktop collapse, mobile drawer and navigation interaction state | `client/sidebar-state.ts`, `client/app.ts` |
| Notification lifecycle | Toasts, history, timers, progress and announcements | `client/notifications.ts`, `tests/notifications.test.ts`, `tests/notification-touch.test.ts`, `tests/notification-progress.test.ts` |
| Inspector behavior | Preview geometry, navigation and fallback behavior | `client/inspector-geometry.ts`, `client/inspector-navigation.ts`, `client/inspector-preview.ts` |
| Shared cards and control contract | Image-card composition and size/variant consistency | `views/macros/image-card.html`, `tests/shared-image-cards.test.ts`, `tests/control-system.test.ts` |
| Runtime acceptance | Real Express/MariaDB/Chromium interaction coverage | `tests/runtime-smoke.test.ts`, `tests/dialog-touch.test.ts`, `tests/gallery-filter-controls.test.ts`, `tests/homepage-inspector-regressions.test.ts` |

Other relevant coverage includes `tests/inspector-navigation.test.ts`, `tests/inspector-presentation.test.ts`, `tests/sidebar-first-paint.test.ts`, `tests/sidebar-simplification.test.ts`, `tests/notification-progress.test.ts` and `tests/theme-palette.test.ts`. Existing tests are a baseline, not proof that an alternative component runtime behaves identically.

## Web Awesome POC risk register

Web Awesome remains the provisional first candidate because its components are standard custom elements usable from plain HTML and React 19. The current official documentation confirms React 19 can render them without legacy wrappers and includes TypeScript JSX declarations. It also warns that custom events need framework-specific handling; standard native events such as `input` can be handled with React's `onInput`. See [React integration](https://webawesome.com/docs/frameworks/react/) and [component usage](https://webawesome.com/docs/usage/).

The spike must treat these as explicit pass/fail checks rather than assumptions:

1. **Popover concurrency:** only one Web Awesome popover can be open at a time. Prove or reject compatibility with Folio's nested project action/color menus and shared project picker; see [Popover](https://webawesome.com/docs/components/popover/).
2. **Anchor lifecycle:** a popover anchor must exist before the popover connects. Exercise an HTMX response that inserts the anchor and popover together, and a response that updates content around an existing anchor.
3. **Native form behavior:** Web Awesome inputs document name/value form submission and validation. Test required/invalid state, submit, reset, disabled fieldsets and the current CSRF/HTMX request shape; see [Input](https://webawesome.com/docs/components/input/) and [Forms](https://webawesome.com/docs/forms/).
4. **Submit semantics:** Web Awesome Button defaults to `type="button"`, unlike the native button's submit default. Every form action in the prototype must declare and test its type; see [Button](https://webawesome.com/docs/components/button/).
5. **Dialog lifecycle:** compare show/hide, Escape, backdrop/light-dismiss, focus entry and focus return; test whether the shared picker can live inside the active dialog; see [Dialog](https://webawesome.com/docs/components/dialog/).
6. **Reduced motion:** `wa-animation` plays regardless of the user's motion preference. The POC must gate decorative motion itself and prove exact zero-motion behavior under `prefers-reduced-motion: reduce`; see [Animation](https://webawesome.com/docs/components/animation/).
7. **Folio token fidelity:** prove light/dark mapping through Web Awesome custom properties and CSS parts. No global `!important`, broad wrapper layer or second icon system is acceptable; see [Customizing & Theming](https://webawesome.com/docs/customizing/).
8. **Self-hosting and weight:** import only needed components from npm, build the POC assets locally, and record per-component JS/CSS output against `npm run perf:assets`. No production third-party CDN.

Form-associated custom elements must be tested against native form semantics rather than inferred from markup. Modern Web Guidance specifically recommends `ElementInternals` for form-associated controls and implementing reset, disabled-fieldset and state-restore callbacks where a control owns form behavior; the browser support guidance is available in [Form-Associated Custom Elements](https://developer.chrome.com/docs/modern-web-guidance/guides/html/form-associated-custom-elements).

## POC acceptance matrix

| Context | Proof | Must pass |
|---|---|---|
| Nunjucks / Express | Render the shared button, input, popover, dialog and status controls from a server template | Correct initial semantics, theme, focus and native form behavior |
| React 19 island | Render the exact same custom-element tags from TSX | Correct properties, standard events, custom event subscription, types and no hydration/runtime warnings |
| HTMX swap | Return the exact same element markup in an HTMX fragment and swap it after initial registration | Elements upgrade, event listeners still work, anchor relationships attach, no duplicate registrations or stale handlers |
| Forms | Submit a required named field through the disposable authenticated/CSRF-protected POC route using both normal submit and HTMX | Native constraint validation, request payload, CSRF and server response remain correct |
| Menus and popovers | Open, dismiss with Escape/outside click, focus return, then open the nested color choice and project picker | No stranded focus, no overlapping/incorrect anchors, existing nested interaction can be represented |
| Dialog | Open, focus into, close with Escape and restore focus to invoker | Same contract as the native dialog behavior used by Folio |
| Notifications | Announce a Toast and update Progress through completion | Appropriate role/name/value announcements; no second history/timer authority |
| Disclosure | Toggle by pointer and keyboard; test Home/End only where the chosen pattern specifies them | Expanded state and controlled content remain accessible |
| Themes and motion | Light/dark tokens, show/hide/entry/exit and reduced-motion preference | Folio appearance, no unrequested animation, reduced motion suppresses every decorative transition |
| Touch and payload | 44px coarse-pointer target; record component and total JS/CSS payload | Touch target passes; payload and cherry-pick footprint are measured and reviewed |

The POC should stay in a disposable, isolated branch or fixture. It must not add Web Awesome to the root application manifest, modify production routes/templates/styles, touch original image folders, or replace current production controls. If Web Awesome fails any material requirement, record the failing case and only then build the narrow shadcn/Base UI comparison described in the owning plan.

## Exit decision

Phase 0 is complete at the audited source SHA above: the existing control families, rendering mechanisms, styling owners and critical behavior contracts are mapped. Phase 1 remains **NOT STARTED**. No component runtime is selected, no production dependency is authorized, and no product migration has begun.
