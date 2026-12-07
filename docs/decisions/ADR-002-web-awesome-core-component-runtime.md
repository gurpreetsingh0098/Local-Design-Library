# ADR-002: Web Awesome Core as Folio's target component runtime

## Status

Accepted — target runtime selected for Phase 3 API/token design and a gated production pilot. This ADR does **not** authorize an immediate production dependency installation or screen migration.

## Date

2026-12-05

## Decision owners and scope

This decision applies to Folio's shared component contract across its existing server-rendered Nunjucks/HTMX surfaces and React 19 feature islands. It does not change the application architecture: Express remains the server framework, Nunjucks + HTMX remain the primary rendering path, and React remains limited to feature islands unless a separate measured architecture decision is accepted.

## Context

Phase 0's source-backed inventory is complete in [the component coverage map](../development/component-inventory.md). It records 16 Nunjucks templates/HTMX fragments/macros, three React feature islands, two React primitives, eight central client behavior modules, styling ownership and the contracts that must survive migration.

The immediate architectural constraint is not lack of React widgets. It is that repeated controls are implemented through multiple mechanisms across server-rendered Nunjucks/HTMX and React 19. A React-only library would require converting most product surfaces or maintaining parallel implementations. The plan therefore requires one practical runtime across both renderers, while preserving server-owned routes, CSRF, membership, filesystem and notification behavior.

The isolated [Web Awesome compatibility fixture](../../poc/web-awesome/README.md) was built and merged in [PR #261](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/261) as `6cb81d4a1b539efe95acaa3801d6e47af7981af3`. It pins Web Awesome Core `3.15.0` in an ephemeral POC workflow only; the root package manifest and lockfile were not changed. The release is [v3.15.0](https://github.com/shoelace-style/webawesome/releases/tag/v3.15.0), published 2026-11-17. The upstream Core repository license is MIT; Pro-only components/assets have separate paid terms.

## Candidate evaluation

Candidates are scored from 1 (poor fit) to 5 (strong fit), using the weights defined in the component-system plan. Weighted points are `weight × score`; 500 points equals 100/100.

| Criterion | Weight | Web Awesome Core 3.15.0 | shadcn + Base UI + Animate UI | Evidence / confidence |
|---|---:|---:|---:|---|
| One runtime across Nunjucks and React | 25% | 5 | 1 | **POC evidence for Web Awesome:** same custom elements render in Nunjucks, React 19 and HTMX swaps. The alternative is React-centric and would require a Nunjucks migration or parallel implementation. |
| Accessibility, keyboard, touch, focus and forms | 20% | 4 | 4 | Web Awesome: automated role, keyboard, focus, form/CSRF, contrast and 44px checks passed; no real screen-reader/device audit. Alternative: desk research only; not exercised in Folio. |
| Folio Studio fidelity, light/dark and token control | 15% | 4 | 4 | Web Awesome: actual field pixels and text/boundary contrast were measured in both themes, with CSS parts/custom properties and no global `!important`; full-app visual parity is not yet proven. Alternative: flexible styling model, not applied to Folio. |
| Animation lifecycle and reduced motion | 15% | 4 | 5 | Web Awesome: entry/exit lifecycle and reduced-motion suppression passed in the fixture; shared-layout choreography is not covered. Animate UI/Base UI has richer React-focused motion patterns, but was not integrated or tested. |
| AI skills/MCP quality and documentation accuracy | 10% | 3 | 5 | Web Awesome has first-party component/design Agent Skills and API docs, but the skills are documented as experimental and its ecosystem is smaller. shadcn has a more developed registry/MCP workflow. Neither score represents an automated agent-task benchmark. |
| Package weight, runtime cost, maintenance and version stability | 10% | 4 | 3 | Web Awesome: pinned 3.15.0 build and 11 separate component import reports; figures are non-additive and the combined fixture is not an incremental dependency estimate. No real-app cherry-pick yet. Alternative: no equivalent Folio bundle/runtime measurement; multiple packages and source-owned components require governance. |
| License and premium-feature boundary | 5% | 4 | 5 | Web Awesome Core is MIT; Pro is separate. The audited Folio screens do not require a Pro-only component. shadcn/Base UI/Animate UI are open-source-oriented, subject to verifying each exact package license during dependency review. |
| **Weighted total** | **100%** | **415 / 500 = 83 / 100** | **345 / 500 = 69 / 100** | Web Awesome is the only candidate with an executed cross-renderer browser POC; the fallback score is desk-researched and lower-confidence. |

The scores are an explicit decision aid, not a benchmark with statistical precision. The 14-point lead is mainly the direct shared-runtime fit. If Folio later becomes deliberately React-first, the architecture constraint and this comparison must be revisited.

## Decision

Select **Web Awesome Core 3.15.0** as Folio's single target component runtime for Phase 3 canonical API and token design, followed by one narrowly scoped, tests-first real-application pilot.

Do not build the shadcn/Base UI fallback POC now. The Phase 1 checks found no material cross-renderer, form, popover, dialog, keyboard, theme, touch or motion failure that requires that branch of the plan. This is a deliberate conditional skip, not approval to combine libraries.

Use Core only. The inventory identifies no current requirement for a Pro-only component:
- Gallery date filters use native `input[type=date]`; a Pro Date Input/Date Picker is optional.
- Project membership retains the existing HTMX-backed picker; Pro Combobox is optional.
- Read-only mounted image-library folders are not an upload/dropzone use case; Pro File Input is not required.
- The audited product surfaces do not identify a required Pro video, chart or data-grid component.

Keep native semantic controls where Web Awesome adds no material value. The icon language remains the existing self-hosted Material Symbols. Image masonry/cards remain Folio compositions. Components must not own authorization, CSRF, project membership, filesystem access, persistence, indexing, image source decisions or notification history.

## Verified evidence

On exact PR head `f16ac0a57f71e4e263b5a59fd80829867208b195`, all required repository gates and the POC workflow passed:

- [Application CI #47449898062](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898062).
- [MariaDB/indexing/SQLite import and Docker Compose runtime #47449898056](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898056).
- [Full-history secret scan #47449898273](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898273).
- [Web Awesome compatibility POC #47449898128](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47449898128): 22/22 Chromium checks passed.

The POC covers Nunjucks, React 19 and HTMX fragment insertion; Web Component properties/events; named form participation, constraint validation and fixture-only CSRF POST; popover timing/concurrency/dismissal; dropdown keyboard behavior; dialog focus entry/return; tabs; toast/live-region and progress roles; Folio light/dark tokens; rendered input pixels `#FFFFFF` and `#0F1011`; value/placeholder/label/button/boundary contrast; a 44px coarse-pointer action; and entry/exit/reduced-motion behavior.

The CI artifact `folio-web-awesome-compatibility-poc` (ID `15902635374`) includes screenshots and size reports and is retained only until 2026-12-18. The combined fixture build is 780,196 bytes raw / 176,330 gzip / 162,975 Brotli, but includes React 19, all fixture controls and test code. It is not an incremental Web Awesome production estimate. Eleven per-component builds are separately measured and non-additive due to repeated shared dependencies. Existing Folio React-island assets are reference values only. A production cherry-pick and full `npm run perf:assets` comparison are still required.

## Residual risks and required pilot gates

The POC is a representative compatibility proof, not a whole-product migration rehearsal. Before adopting the dependency in production:

1. Test native form reset, disabled-fieldset behavior and any additional form-associated custom-element edge cases required by Folio forms.
2. Exercise the **real** nested project action/color menus and shared picker reparenting inside the native modal inspector. Preserve current authorization, membership, CSRF, idempotency, lazy-loading, focus return and HTMX behavior.
3. Keep Folio's production notification controller as the single history/timer/pause/progress authority; test any visual adapter without creating a second lifecycle.
4. Build a small real-app cherry-pick with exact pinned dependencies, review the transitive dependency/license/SBOM surface, and compare production asset output with `npm run perf:assets` and the existing performance baseline. Do not extrapolate from the combined POC bundle.
5. Automate accessibility-tree role/name/state assertions, keyboard-only navigation and focus return, responsive/high-zoom, light/dark, reduced-motion and coarse-pointer coverage. Physical touch-device testing and a live screen-reader session are optional owner observations, not merge or phase gates; never claim browser automation is an assistive-technology audit.
6. Verify CSS-part styling in the real Folio surfaces; retain a single source of truth for design tokens and avoid global `!important`, pervasive wrappers or a second icon library.

If a material pilot gate fails, stop before expanding the dependency and reopen the candidate comparison with a targeted shadcn/Base UI proof. Do not silently adopt a second component runtime.

## Consequences

### Positive
- One custom-element runtime can serve the current Nunjucks and React 19 boundaries without first rewriting the product in React.
- Core covers the current primitive needs while preserving native HTML and Folio-specific compositions where appropriate.
- The isolated fixture and tests provide a repeatable compatibility regression baseline.

### Negative / trade-offs
- Shadow DOM parts and custom properties require deliberate styling and browser inspection.
- Custom event handling, form-associated behavior and WAAPI motion require explicit contracts and regression tests.
- Web Awesome's smaller ecosystem and experimental Agent Skills/MCP story are weaker than the React-first shadcn workflow.
- Pro-only components are outside this decision and require separate licensing approval.

## Implementation sequence

1. **Phase 3 — canonical API/tokens:** define Folio Button, IconButton, Field, Input, Select, Menu, Dialog, Toast, Badge, Card, Disclosure, Progress and image-action contracts; map variants/states, semantic native exceptions, design tokens, keyboard/focus and motion behavior. Preserve existing domain behavior owners.
2. **Pilot — tests first:** choose one representative shared primitive and one Nunjucks/HTMX surface plus a React island; verify both renderers, production routes/forms, focus, keyboard, theme and assets.
3. **Dependency review:** pin exact `@awesome.me/webawesome@3.15.0` for the first pilot, review package provenance/scripts/transitive dependencies/licenses, and document the update policy. No `@latest`, mutable tags or fetch-and-execute setup scripts.
4. **Expand only on evidence:** migrate repeated high-frequency primitives one category at a time, replace old rendering rather than add parallel versions, and keep Phase 5/manual accessibility acceptance open.
5. **Motion:** use the Web Awesome WAAPI layer only where it fits the selected component; apply Animate UI's role-aware principles without installing `@animate-ui/react` just to animate Web Components. Preserve PR #249's exact 0ms reduced-motion project-marker rule.

## Guardrails

- No production dependency installation or broad UI migration is part of PR #261 or this ADR.
- No wholesale Nunjucks/HTMX-to-React conversion.
- No Pro purchase or Pro-only component import.
- No second production component or animation runtime.
- No production route, authorization, CSRF, filesystem, image-library, indexing or notification authority moves into visual components.
- Owner Phase 5 manual acceptance, master Phase 6, and Docker readiness/ADR-001 gates remain independent and unchanged.
