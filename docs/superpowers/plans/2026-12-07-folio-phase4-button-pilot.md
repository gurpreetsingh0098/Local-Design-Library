# Folio Phase 4 — Web Awesome Button real-app pilot

**Status:** IN PROGRESS — tests-first, production scope restricted to two surfaces  
**Decision:** ADR-002 selects Web Awesome Core 3.15.0 as the candidate runtime; this pilot does not approve broader adoption or screen migration.  
**Branch:** `feat/phase4-web-awesome-button-pilot-20261207`  
**Base:** `main` at `689fe117b0ae2ea830cc5ea30611bc7b9efcd00a`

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
   - Exact dependency pin `@awesome.me/webawesome@3.15.0` only; load the small Web Awesome button definition and stylesheet once from the production UI entrypoint.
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

## Required PR gates

Application CI, MariaDB/Chromium plus Docker Compose runtime, full-history secret scan, migration backup/restore recovery, advisory Biome lint, POC compatibility tests, exact asset payload comparison, complete diff review and verified branch-protection-compliant merge. Keep PR draft until all required checks pass.
