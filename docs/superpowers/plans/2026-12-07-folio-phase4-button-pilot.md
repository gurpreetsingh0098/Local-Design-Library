# Folio Phase 4 — Web Awesome Button real-app pilot

**Status:** ISOLATED POC GATE VERIFIED — 24/24 Chromium checks; real-app renderer-contract baseline MERGED in PR #341 as `c1fb740c3bdc06b59963072adcdcd6a4a7679870`; two-surface production adapter implementation is in progress on `feat/phase4-button-adapters-20261210`; exact-head acceptance remains pending
**Decision:** ADR-002's isolated native reset, disabled-fieldset and HTMX form/CSRF compatibility gate passes. This does not prove the real Folio renderer seams or authorize a production dependency, adapter or screen migration.
**Baseline branch:** `test/phase4-button-real-app-contract-20261208` was merged through PR #341; do not recreate or reuse it for the production adapter pilot
**Merged baseline:** PR #341's tests-only changes are part of current `main`; merge commit `c1fb740c3bdc06b59963072adcdcd6a4a7679870`. The production adapter work must branch from the latest verified `main`, not the historical PR #341 base.

## Goal

Prove one canonical Folio Button contract across two actual renderer boundaries:

1. **Nunjucks/HTMX:** the More-options trigger in `views/project-actions-menu.html`. Preserve the existing document-level click delegation, native Popover API, project action/color popovers, HTMX requests, CSRF fields, and focus restoration.
2. **React 19 island:** the existing Search-submit control mounted by `ui/src/main.tsx` into `[data-shadcn-widget="search-submit"]`. Preserve `form` ownership, GET/HTMX submission, native search input, keyboard shortcuts and accessible name.

Only these two controls are in pilot scope. Other React Button consumers (Category Filter, Density Control), nested project/color menu actions, project persistence, inspector, image cards, the notification panel/toast controller and all other forms remain unchanged.

## Red/green implementation sequence

1. Extend the isolated `poc/web-awesome/` browser fixture tests first:
   - Explicit `type=reset` resets the associated native/form control state.
   - A `wa-button` inside a disabled fieldset is actually disabled and cannot activate.
   - Retain explicit submit vs action-button semantics, keyboard activation, focus and accessible name checks.
   Run the pinned 3.15.0 POC workflow. If either native contract fails, stop the production pilot and record the failure; do not paper it over or weaken the assertion.
2. Add failing real-app assertions for the two selected renderer seams:
   - Nunjucks project-action trigger is a registered `wa-button`, exposes the correct role/name, works with pointer and keyboard activation, updates `aria-expanded`, opens and closes the outer action popover and nested color popover, and leaves the remaining HTMX-backed actions intact.
   - React Search-submit island mounts the same Folio semantic contract, is discoverable as a named button, and submits the actual existing search form through its existing HTMX target without changing URL/filter serialization.
   - The native inspector remains an `HTMLDialogElement`; the shared project-membership picker still re-parents into the open dialog, opens/dismisses without closing its parent, and restores the expected focus.
   - Notification history/timers/pausing/live-region announcements continue to have exactly one owner in `client/notifications.ts`; no Web Awesome Toast is introduced.
3. Implement one thin renderer adapter per boundary:
   - Exact dependency pin `@awesome.me/webawesome@3.15.0` only; load only the Web Awesome button definition from the production UI entrypoint; do not load the global native-element reset stylesheet.
   - Map Folio `variant`, `size`, `type`, disabled/loading and accessible naming into the documented button API and CSS parts. Default action type stays `button`; search declares `submit` explicitly.
   - Use a small Nunjucks macro as the server-rendered adapter. Do not change unrelated React Button consumers or replace the native nested menu actions.
   - Use Folio theme tokens and scoped CSS parts; no global `!important`, remote assets, second icon library or second component/animation runtime.
4. Complete real-browser acceptance on the exact PR head:
   - MariaDB/Chromium runtime with light/dark, keyboard/focus, reduced-motion, high-zoom and 44px coarse-pointer coverage for the selected controls.
   - Explicit button type, form-reset, disabled-fieldset, form/CSRF/HTMX and native inspector/picker checks.
   - Existing notification controller behavior unchanged; no `wa-toast` registration/import.
   - Compare `npm run perf:assets` and shipped asset payload against the main baseline. Record compressed delta for the exact production assets; do not use the combined POC bundle as the incremental estimate.
   - Inspect exact package tarball/version, integrity/provenance, install scripts, transitive dependencies, SPDX license and SBOM. Do not use `@latest`, CDN imports or Pro-only features.

## Stop conditions

Stop before broadening if:
- Reset or disabled-fieldset behavior does not match the native form contract.
- Pointer/keyboard events do not cross the custom-element boundary reliably.
- The real project menu loses open/close, nested-color, Escape/outside-dismiss or focus behavior.
- The React submit button fails to submit the existing search form correctly.
- The native inspector dialog/shared picker or the single-owner notification lifecycle changes.
- A11y, theme, reduced-motion, coarse-pointer, high-zoom, package provenance/license, or measured asset budget is unacceptable.

A failed gate is evidence to keep that surface native and reconsider the candidate, not permission to relax acceptance.

## Real-app renderer contract baseline — PR #341 (merged)

The tests-only baseline adds production-runtime assertions before any Web Awesome production dependency or renderer adapter is installed.

- The actual Nunjucks Projects More-options trigger is checked for its project-specific accessible name, button semantics, explicit `type="button"`, Enter/Escape activation, native auto-popover state, `aria-expanded` and focus retention.
- The real project-pin HTMX sidebar replacement is checked to ensure the newly rendered More-options button still has its accessible name, controlled native popover and keyboard activation.
- The React Search-submit island is checked for its accessible name, explicit submit type, ownership by the existing search form, the existing GET/HTMX target, query and non-empty hidden-field serialization, successful `#content-region` swap and unchanged browser URL.
- PR #341 was merged on 2026-12-08. Its merged commit is `c1fb740c3bdc06b59963072adcdcd6a4a7679870`; the tests-only renderer contract is now part of `main`. The pre-merge historical failures and base-sha synchronization notes below explain the earlier test sequence; they are not current pending checks.

The merged baseline deliberately tests user-visible semantics rather than Web Awesome implementation class names. It is designed to be retained when the native buttons are later replaced by the thin Web Awesome adapters. It does not authorize installing the production dependency, changing Nunjucks/React markup, generating production assets or migrating any other control. Keep inspector/shared-picker, notifications, the measured production asset delta and package provenance/license/SBOM as separate acceptance gates.

## Reassessment of the first red gate — 2026-12-08

The initial POC reset assertion on PR head `0d1b570edf24d8bb9db80136b072d4146c80738d` expected `wa-input.value === ""` after resetting a control with no `value` attribute. Inspection of the pinned Web Awesome Core 3.15.0 source shows that this is the wrong public-property expectation for an unset default: `wa-input.formResetCallback()` sets its value to `null`, while the form-associated base normalizes that null to an empty string for `ElementInternals.setFormValue()`. The component also clears its interacted state and recalculates validity. Sources: [v3.15.0 input implementation](https://github.com/shoelace-style/webawesome/blob/v3.15.0/packages/webawesome/src/components/input/input.ts) and [form-associated base](https://github.com/shoelace-style/webawesome/blob/v3.15.0/packages/webawesome/src/internal/webawesome-form-associated-element.ts).

The reset probe is corrected to assert all public behavior: the nullable component value, empty `FormData` value, invalid required state, and a dispatched form `reset` event. The fixture then refills the field in a `finally` block so a reset assertion failure cannot leave the next HTMX-submit probe invalid. This does not waive the reset gate; the exact 3.15.0 POC must now pass both reset and POST/CSRF submission independently.

On the same head, application CI [#47894175986](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47894175986) also failed a stale `tests/master-roadmap.test.ts` expectation: the roadmap had moved from “Phase 4 real-app pilot ready” to “Phase 4 Button pilot in progress.” The regression expectation is updated to the canonical current status. POC [#47894176041](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47894176041) reported 22/24 checks passing; the disabled-fieldset behavior passed. Runtime [#47894176068](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47894176068), migration recovery [#47894176026](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47894176026), and full-history secret scan [#47894176020](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47894176020) passed. The two failures are treated separately until the corrected POC proves the HTMX path.

## Required PR gates

Application CI, MariaDB/Chromium plus Docker Compose runtime, full-history secret scan, migration backup/restore recovery, advisory Biome lint, POC compatibility tests, exact asset payload comparison, complete diff review and verified branch-protection-compliant merge. Keep PR draft until all required checks pass.


## Observed first-gate result — 2026-12-07

The exact PR head `b3c73d69d672745c11caa9a0b750930402af1fe8` did not pass the isolated compatibility gate.

- POC run [#47892624679](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47892624679), job `146886632279`: **22/24 passed**.
- `wa-button type=reset resets associated form controls`: FAIL — Playwright timed out waiting for the form-associated `wa-input` value to return to its initial empty value.
- `wa-button inside a disabled fieldset is disabled and cannot activate`: PASS.
- Existing `HTMX submits form-associated wa-input through the fixture POST/CSRF contract`: FAIL — timed out waiting for the submitted result after the reset test failed and left fixture state changed. Treat this as potentially coupled until a clean-state reproduction establishes otherwise.
- Application CI run [#47892624562](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47892624562), job `146886633685`: failed at `git diff --check` due to trailing spaces in this plan's status header; application tests/build were skipped.
- Runtime run [#47892624437](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47892624437), migration recovery [#47892624530](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47892624530), and secret scan [#47892624513](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47892624513) passed.

**Decision:** The reset assertion is an explicit ADR-002 / pilot stop condition. Keep the production dependency absent and do not implement either production adapter yet. Next investigation is limited to a clean, isolated reproduction and the exact pinned package's supported form-reset contract. Do not weaken the assertion or infer native reset parity from disabled-fieldset success.


## Corrected first-gate verification — 2026-12-08

The corrected isolated Web Awesome Core 3.15.0 fixture passed **24/24 Chromium checks** on exact PR head `6bc8590cef0fb4ef8636f52ee3a5cca3e806a4f1`.

- POC workflow [#47904873013](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47904873013): PASS, 24 passed / 0 failed. This includes the nullable `wa-input.value`, empty FormData value, required validity, one reset event, disabled-fieldset non-activation, and an independent HTMX POST/CSRF submission after the reset probe.
- Application CI [#47904872829](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47904872829): PASS.
- MariaDB/Chromium and Docker Compose runtime [#47904873180](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47904873180): both jobs PASS.
- Migration backup/restore recovery [#47904873166](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47904873166): PASS.
- Full-history secret scan [#47904873319](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47904873319): PASS.
- Advisory TypeScript lint [#47904873624](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47904873624): PASS.
- POC artifact [16099295813](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47904873013) was downloaded and inspected. `results.json` confirms 24/24. Desktop light-theme and mobile project-action captures were inspected. The bundle report distinguishes the combined fixture from stand-alone component builds and explicitly warns that these figures are not an incremental production asset estimate.

**Scope decision:** This PR remains a test-first compatibility slice. It adds no production dependency, adapter, route, generated asset or screen migration. The real Nunjucks project-actions and React Search-submit seams, actual production asset delta (`npm run perf:assets`), and package provenance/transitive-license/SBOM review remain required in the next implementation slice. Do not treat the combined POC bundle or the stand-alone button figure as the production delta. Keep all unrelated React Button consumers, native inspector/picker and single-owner notification lifecycle unchanged.

The initial 22/24 failure on head `0d1b570edf24d8bb9db80136b072d4146c80738d` is historical and superseded by the corrected 24/24 result above. The test was corrected to assert the component's documented nullable reset property and the empty submitted FormData value; the native reset expectation was not weakened.


## Runtime test synchronization follow-up — 2026-12-08

The first real-app PR #341 runtime run failed at the Escape-dismissal assertion for the Nunjucks project More-options popover. The actual log recorded the native popover as closed while the trigger temporarily still exposed `aria-expanded="true"`. The application updates that state from the native popover `toggle` event; the test had observed the closed pseudo-state before that queued event was delivered. The regression assertion now waits for both conditions (popover closed and trigger `aria-expanded=false`) rather than reading the asynchronous state immediately. The same synchronization is asserted after the HTMX-replaced sidebar trigger. This changes tests only; it does not weaken the behavior contract or modify production code. Pre-fix head `a2f859ac006b74f5c66b44286c869e5f229afc1c`; exact-head CI run 47937101934 failed only in the MariaDB/Chromium runtime job at this assertion, while Verify application, Docker Compose deployment, migration recovery, secret scan and Biome passed. Fresh verification is required for the corrected head.


## Second runtime regression follow-up — 2026-12-08

The corrected exact-head runtime run [#47942263797](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47942263797) passed the Docker Compose deployment job but failed the MariaDB/Chromium job in the existing project-pin layout scenario at the new HTMX replacement uniqueness assertion. The actual failure was `2 !== 1` for a page-wide role/name query after the sidebar replacement. The contract is uniqueness within the refreshed project row, not across every surface that may expose the same project-specific action name. The assertion is now scoped to `refreshedProjectRow`, retaining the accessible-name and single-trigger guarantees for the replaced component without imposing page-global uniqueness. This remains a tests-only correction; no production markup or behavior changed. On the same exact head, Verify application [#47942264047](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47942264047), Docker Compose deployment (job in [#47942263797](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47942263797)), migration recovery [#47942264282](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47942264282), full-history secret scan [#47942264005](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47942264005), and advisory Biome [#47942263842](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47942263842) passed. Fresh exact-head CI is required; no tests are claimed locally.

## Production adapter implementation packet — 2026-12-10

**Branch:** `feat/phase4-button-adapters-20261210`

**Base:** `ba88324cebf181fa02ddb62fcfa65ba4dd3baaab`

The first implementation packet pins `@awesome.me/webawesome@3.15.0` with the registry tarball integrity recorded in `package-lock.json`, adds the UI entrypoint's button-definition import without the global native-element reset stylesheet, and introduces:
- `WebAwesomeButton` for the React Search-submit island, mapping the Folio Button variant/size/type contract to Core attributes.
- `folio_button` for the Nunjucks Projects More-options trigger, preserving its explicit action type, project-specific accessible name, `aria-expanded`, `aria-controls` and document-level `data-project-action-trigger` delegation.
- Scoped CSS-part styling that uses Folio theme tokens and retains the existing button dimensions, reduced-motion policy and touch target requirements. The global Web Awesome native reset stylesheet is intentionally excluded because it changes unrelated native button geometry across the app.
- Runtime assertions for the custom-element tag/attributes, the existing GET/HTMX form owner and URL behavior, dark theme, reduced motion, 200% zoom and coarse-pointer dimensions. The project smoke test also exercises the HTMX-replaced trigger and touch drawer path.
- A `FOLIO_ASSET_BASELINE` override for the asset report so the pilot can measure the exact incremental delta against the PR's main base, rather than only the historical project baseline.

**Not yet verified:** root `npm ci`, the generated UI build, exact-head MariaDB/Chromium and Docker runtime, package signatures/provenance, transitive lifecycle scripts, SPDX SBOM, real shipped asset delta, full accessibility/keyboard/focus behavior, inspector/shared-picker non-regression and all required security/recovery gates. The PR must remain draft until every acceptance row is evidenced on the latest PR head. A failed gate means keep the affected control native; do not widen scope or weaken assertions.

### Global style isolation correction — 2026-12-10

The first real-app runtime pass exposed that `webawesome.css` is not a component-only stylesheet: it includes native element resets (including a fixed height for every native `button`). Loading it globally collapsed Folio's independent fixed-position mobile navigation backdrop. The production entry now imports only `button/button.js`; it does not load the Web Awesome global stylesheet. The two `wa-button` instances use their shadow-DOM component styles and Folio's explicit `::part(button)` CSS. A source-level regression assertion prevents the global reset import from returning. This correction is intentionally kept in scope because it protects every existing native button and overlay across the app.


### Shadow button accessible-name correction — 2026-12-10

The first production MariaDB/Chromium runtime run on PR #405 failed the existing More-options role/name assertion in `tests/runtime-smoke/projects.ts` (`0 !== 1`). The rendered `wa-button` host carried `aria-label`, but the accessible button is the native control inside Web Awesome's Shadow DOM. Web Awesome documents the default slot as the button's label; a host-level label is not a substitute for slotted button text. The Nunjucks macro now places its existing project-specific label in Folio's `.visually-hidden` span inside the default slot and removes the misleading host-level `aria-label`. The decorative Material Symbol remains `aria-hidden`. This preserves the icon-only appearance while making the actual button name available to assistive technology and Playwright's role/name query.

Regression coverage asserts the macro's slotted-label contract and keeps the real Chromium checks for the initial render, keyboard activation, Escape/focus return, and the HTMX-replaced trigger. No role query was weakened and no native popover/delegation behavior was changed.
