# Folio component-system contract

**Status:** Phase 3 canonical API/token contract — COMPLETE (PR #264); Phase 4 Button adapter pilot implementation is in progress; broader component adoption remains gated
**Selected runtime:** Web Awesome Core 3.15.0, recorded in [ADR-002](../decisions/ADR-002-web-awesome-core-component-runtime.md)
**Scope:** Shared visual primitives across Nunjucks/HTMX and React 19, without moving product behavior into the component layer.

This is the canonical semantic API and renderer-mapping contract for Folio's shared controls. It defines component meaning, supported states and cases that intentionally remain native or Folio-owned. It does not install a package, authorize production migration or replace the real-application pilot gates in ADR-002.

## 1. Sources of truth and boundaries

| Concern | Authority |
|---|---|
| Product behavior, routes, permissions, CSRF, persistence, filesystem and image-library rules | Existing server routes, client controllers and [PRODUCT.md](../../PRODUCT.md) |
| Colors, typography, spacing, radii, visual states and motion values | [DESIGN.md](../../DESIGN.md) and its source CSS tokens |
| Component names, semantic props, variants, renderer mapping and native exceptions | This document |
| Selected library, version and production-adoption gates | [ADR-002](../decisions/ADR-002-web-awesome-core-component-runtime.md) |
| Current source locations and migration-sensitive behavior | [Component inventory](component-inventory.md) |

The public Folio contract is semantic. Web Awesome attributes, CSS parts and events are adapter details; routes, templates and React feature state must not become coupled to a vendor API. A renderer adapter translates the Folio contract to the pinned library while preserving HTML form, focus, keyboard and HTMX behavior.

The server-first architecture remains: Nunjucks renders most surfaces, HTMX owns server round-trips and fragment swaps, React 19 remains limited to feature islands, and TypeScript controllers own cross-surface behavior. React must not become a prerequisite for Nunjucks.

The production Button pilot adds only two Web Awesome Core 3.15.0 renderer adapters: the Nunjucks Projects More-options trigger and the React Search-submit island. The existing server form, client-side project-popover delegation and search route remain authoritative. The shared React Button remains native for CategoryFilter, DensityControl and every other consumer until the pilot's separate acceptance gates pass.

## 2. Canonical component catalogue

| Folio component | Canonical API and states | Renderer / selected-runtime mapping | Deliberate boundary |
|---|---|---|---|
| **Button** | variant: default, destructive, outline, secondary, ghost, link. size: default, xs, sm, lg, icon, icon-sm. type: button, submit, reset. Disabled and loading states. | wa-button through the Nunjucks `folio_button` macro and React `WebAwesomeButton` adapter. | The pilot is limited to Projects More-options and Search-submit. Every server action has an explicit type; submit/reset are never inferred from appearance. Other button consumers remain native. |
| **IconButton** | Button contract plus required accessible name, decorative icon slot and optional pressed/expanded/haspopup state. | Compose from Button and self-hosted Material Symbols. | No unnamed icon-only actions or second icon package. |
| **Field** | Label, control ID, optional hint, required/disabled state and one adjacent validation message. Invalid state is derived from the error. | Folio field composition around wa-input or a native control. | Field does not own submission, validation policy, server errors or persistence. Preserve focus after HTMX validation. |
| **Input** | Native name/value/type, autocomplete, placeholder, required, disabled, read-only and browser constraints; label and hint are explicit. | wa-input for a proven single-line text use case; preserve form association and value/event behavior in Nunjucks, HTMX and React. | Date filters, color inputs, file-related and specialized controls remain native unless separately proven. |
| **Select** | Native name/value, option order, disabled options, required and multiple-selection semantics where used. | Native select remains the default; the POC did not prove a custom Select. | Preserve browser keyboard behavior, submitted values and filter serialization. |
| **Checkbox / Radio** | Native checked/value/name/required/disabled semantics, fieldset and legend grouping. | Native inputs and labels. | No custom widget merely to change appearance. |
| **ToggleButton / SegmentedControl** | Real button with aria-pressed; density retains Roomy/Balanced/Compact values, roving focus and persisted preference. | Existing React Button for density island; native button semantics in server surfaces. | A toggle button is not a form switch. Preserve local-design-library-density, stored comfortable Balanced value and prepaint behavior. |
| **Menu** | Anchored action list with visible focus, keyboard activation, Escape dismissal and clear labels. Use menu roles only with the full keyboard contract. | wa-dropdown and wa-dropdown-item are tested candidates for simple action menus. | Project action/color controls retain button-group semantics; no implied role=menu. |
| **Popover** | Content associated with an existing trigger; viewport-aware placement; outside/Escape dismissal and focus return. | wa-popover is the tested candidate for anchored panels. | Only one open popover at a time; anchor exists before connection. Real nested color menu, shared picker, HTMX insertion and inspector reparenting remain pilot checks. |
| **Dialog** | Labelled modal surface with initial focus, Escape/cancel policy, close behavior and focus return. | wa-dialog is a candidate for simple editor/confirmation dialogs. | Image inspector remains its native dialog; viewport, navigation, zoom and nested shared picker are not generic dialog behavior. |
| **Toast / Notification** | Existing notification ID/severity; progress updates reuse the same entry; history, pause/resume, deduplication and announcements are preserved. | Web Awesome Toast may render the transient surface; Folio notification controller remains the single lifecycle/live-region authority. | No second timer, history store, pause controller or completion authority. Form errors are not toasts. |
| **Badge** | Short, non-interactive status/category text with neutral, success, warning or danger intent. | Plain semantic span in first production pilot; library badge is not required. | Keep Gallery's single category label and neutral-first appearance. |
| **Card / ImageCard** | Generic Card is neutral container only. ImageCard owns image, category and context-specific Inspect/Add/Remove/Open-original action slots. | Folio's shared Nunjucks image-card macro remains ImageCard. | No generic card may alter image ratios, lazy loading, masonry order, keyboard reorder, read-only originals or independent action semantics. |
| **Tabs** | Genuine tabbed peer panels with tab/list/panel relationships and keyboard activation only. | wa-tab-group passed the POC, but no current Settings/navigation surface is reclassified as tabs. | Navigation and Settings section switching remain navigation/state. |
| **Disclosure** | Summary/trigger, expanded state, controlled content and focus behavior. | wa-details is a tested candidate; native details and existing button-controlled disclosures remain valid. | One state authority; preserve aria-expanded, persisted sidebar state and hidden/inert exit behavior. |
| **Progress** | Accessible label, determinate value or indeterminate state, maximum and textual status. | wa-progress-bar is the visual adapter candidate; current controller supplies values and process identity. | No decorative count rolling or frozen spinner. Reduced motion retains text and static status. |
| **ImageAction** | Separate named Inspect, Add/Remove membership and Open original actions, with independent disabled/focus states. | Button/IconButton slots inside Folio ImageCard and Inspector compositions. | Add opens shared picker, not inspector. Inspect opens inspector. Membership and file access remain server-authorized. |
| **Search** | Input, clear, submit and result status as a composition with current route/query semantics. | Compose Field/Input and Button; retain React SearchSubmit island and server form. | Search is not a library widget. Query/filter/route state does not move into visual components. |
| **Drawer / Navigation** | Mobile drawer and desktop collapsible navigation are distinct modes with separate focus, inertness and scroll-lock behavior. | Keep existing native Folio sidebar/drawer. | No generic drawer replacement. Preserve collapsed desktop icon rail and full-label mobile drawer. |

## 3. Button and field type contract

These names and unions are normative API vocabulary. Renderer-specific wrappers must expose equivalent TypeScript types; wrappers must not widen values or silently translate unknown variants.

    export type FolioButtonVariant =
      | "default" | "destructive" | "outline"
      | "secondary" | "ghost" | "link";

    export type FolioButtonSize =
      | "default" | "xs" | "sm" | "lg" | "icon" | "icon-sm";

    export type FolioButtonType = "button" | "submit" | "reset";

    export interface FolioFieldContract {
      id: string;
      label: string;
      hint?: string;
      error?: string;
      required?: boolean;
      disabled?: boolean;
    }

The existing React Button defaults to type=button; retain that safe action default. Forms declare type=submit explicitly and reset actions declare type=reset. Icon-only Button usage requires an accessible name. Toggle state is represented by aria-pressed, not a Button variant.

For Input, Select, Checkbox and Radio, the browser's native form contract remains authoritative: preserve names, values, native constraints, FormData, constraint validation, reset behavior and disabled-fieldset behavior. Do not reduce a control to a visual shell with a hidden native input unless real-app tests prove equivalent behavior.

## 4. Folio token mapping

Folio tokens remain the only authored visual values. The isolated [Web Awesome 3.15.0 fixture](../../poc/web-awesome/README.md) proves these token aliases and Shadow DOM part styling in light/dark themes; it is a compatibility reference, not production CSS to copy verbatim.

| Folio semantic source | Web Awesome adapter token | Rule |
|---|---|---|
| --canvas | --wa-color-surface-default | Page/canvas surface |
| --surface | --wa-color-surface-raised | Raised panel/control surface |
| --preview | --wa-color-surface-lowered | Lowered preview surface |
| --line | --wa-color-surface-border | General surface boundary |
| --ink | --wa-color-text-normal | Primary text |
| --muted | --wa-color-text-quiet | Quiet metadata/help text |
| --accent / --accent-strong | --wa-color-brand-fill-normal / --wa-color-text-link | Brand actions and links |
| --accent-ink | --wa-color-brand-on-normal | Text on brand fill |
| --focus | --wa-color-focus | Visible keyboard focus |
| --font-ui | --wa-font-family-body | System-first UI font |
| Folio control radius | --wa-form-control-border-radius | 8px control radius; keep 13px surfaces and 16px dialogs |
| Theme-specific control boundary | --wa-form-control-border-color | Use a contrast-tested boundary role, not subtle --line |

The POC also exercises --wa-form-control-background-color, --wa-form-control-border-style, --wa-form-control-border-width, --wa-form-control-activated-color, --wa-form-control-label-color, --wa-form-control-value-color, --wa-form-control-placeholder-color and --wa-form-control-hint-color. Map them to Folio surface, contrast boundary, one-pixel solid border, accent, ink-soft, ink and muted roles. The fixture's dedicated contrast-boundary values are light #92949C and dark #5F626B; when the pilot needs this mapping, promote those values to one named Folio control-boundary token rather than copying literals into component rules.

Set Web Awesome's light/dark scheme from Folio's existing theme state. Do not activate a library palette as a second theme authority. Component styling targets documented CSS parts and scoped --wa-* tokens. Do not use global !important, broad wrapper overrides, remote CSS/CDN assets or a second icon font. Material Symbols remain the icon language.

## 5. Motion and state contract

Use role-based motion from [DESIGN.md](../../DESIGN.md) and Part I of the [motion plan](../superpowers/plans/2026-12-04-folio-animate-ui-motion-audit.md):

| Role | Timing contract | Behavior |
|---|---:|---|
| Press / immediate feedback | 120ms | Enabled native and React action buttons briefly scale to 0.97 on activation; the scale is omitted under reduced motion |
| Radio selection | 220–300ms | Native radio dots pop with a spring-like scale/fade over a 300ms expanding selection surface; project-colour options animate a halo behind the swatch. Initial server-rendered values stay settled; reduced motion fades only |
| Checkbox selection | 180–220ms in; 120–150ms out | Native checked state updates immediately; a local accent fill reveals with a drawn tick. Initial server/HTMX values stay settled, rapid changes retarget, and reduced motion removes scale/stroke travel while retaining a short opacity/colour cue |
| Color / opacity state | 120–150ms | Short feedback without travel |
| Anchored menus/popovers | 440ms in/out | Native dropdown panels scale from 0.8 with opacity from the trigger origin and a restrained spring-like settle; close reverses in place. Reduced motion fades only |
| Dialog surfaces | 180–220ms in; 120–160ms out | Restrained transition and matching backdrop |
| Disclosure | 180–240ms | Coordinated height/opacity, one state authority |
| Reorder settling | 160–220ms | Only affected visible siblings; direct manipulation remains immediate |

The `prefers-reduced-motion: reduce` media preference removes non-essential movement, scale, layout travel and decorative loops. Short opacity/color feedback may remain only when it communicates state. Progress retains textual status and a static indicator, not a frozen spinner. Keep PR #249's project-color marker transition at exactly 0ms under reduced motion and preserve its no-first-paint-animation rule. No component animates server-rendered initial state.

Web Awesome's animation element is opt-in; never auto-play decorative animation on load. The caller gates entry/exit motion against the user's reduced-motion preference. Do not install Animate UI or another animation runtime to animate Web Components.

## 6. Usage, accessibility and test conventions

1. Import the selected runtime once from a single production bootstrap when the real-app pilot is approved. Nunjucks emits the same custom-element tags; React 19 uses the package's maintained JSX declarations. Do not scatter registration imports across feature components.
2. Keep the Folio semantic API above the raw Web Awesome API. Do not import Web Awesome component types into server/domain modules or expose vendor attributes as business contracts.
3. Reuse an existing primitive before creating another wrapper. Keep native controls where the catalogue says native; keep ImageCard, Inspector, Search, Drawer and Notifications as Folio-owned compositions.
4. Visual components receive state and callbacks. They do not authorize, persist, query the filesystem, mutate projects, submit network requests or own notification history.
5. Actions are buttons; navigation is links. Icon-only actions have accessible names; invalid fields connect error text; disabled/loading states are exposed; focus is visible and restored to the invoking control.
6. Standard controls retain 36px design height; compact desktop controls may use documented 32px/24px roles; coarse-pointer actions and top-bar controls retain at least 44px target geometry.
7. Test externally observable behavior, not implementation class names. Use the Node suite for pure contracts and MariaDB/Chromium coverage for real routes, forms, HTMX swaps, keyboard/focus, themes, touch targets and reduced motion.
8. Production dependency remains absent until the pilot PR deliberately updates the boundary test, pins exactly @awesome.me/webawesome@3.15.0, reviews transitive dependencies/licenses/SBOM and records npm run perf:assets before/after. No @latest, CDN or competing component/animation runtime.

The regression test tests/component-system-contract.test.ts guards this boundary: production source cannot import Web Awesome or emit wa-* tags while the runtime remains isolated in poc/web-awesome/. The pilot must update that guard in the same reviewed change that introduces the approved production entrypoint.

## 7. Required real-application pilot gates

The isolated POC is not the real-app pilot. Before any production dependency or migrated screen:

- Verify native form reset, disabled-fieldset behavior and all validation/CSRF/HTMX request shapes actually used by Folio.
- Exercise the real nested project action/color menu, shared picker, HTMX insertion and picker reparenting inside the native modal inspector; verify one-open-popover behavior, focus and dismissal.
- Prove notification IDs, history, timers, hover/focus/dialog pause, progress updates and polite announcements retain one authority.
- Cherry-pick one shared primitive into one Nunjucks/HTMX surface and one React island; compare application bundle output and npm run perf:assets.
- Review package provenance, transitive dependencies, license boundary and SBOM; keep Core 3.15.0 pinned.
- Inspect actual accessibility tree, responsive light/dark appearance, keyboard/focus and coarse-pointer target. Owner physical-device and screen-reader acceptance remains human work.
- Stop and reopen ADR-002's candidate comparison if a material gate fails; do not silently add a second runtime.

## 8. Phase 3 completion criteria

Phase 3 completion criteria are met: the catalogue, normative API vocabulary, theme-token mapping, native exceptions, motion contract, usage convention and regression guard are cross-linked from the roadmap, DESIGN.md, component inventory and implementation plan. PR #264 verified the documentation/test change with application CI [#47453769116](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47453769116), MariaDB/Chromium and Docker Compose [#47453769123](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47453769123), and full-history secret scan [#47453769043](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47453769043). Phase 3 completion does not authorize production installation, screen migration or close owner visual/accessibility acceptance.
