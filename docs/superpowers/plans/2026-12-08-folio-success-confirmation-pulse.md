# Folio success-confirmation pulse

**Status:** IMPLEMENTED ON TOPIC BRANCH — DRAFT PR #342; LATEST-HEAD VERIFICATION PENDING
**Requested:** 2026-12-08
**Scope:** Reusable, restrained confirmation feedback for state-changing Folio actions whose controls remain available after success.
**Baseline:** `main` at `aff9247e2c36e27d1bc750940d8655df255d92e2`

## Intent

Add a brief success pulse that confirms a completed action on the control the user just used. It is distinct from the existing 0.97 press response: press feedback acknowledges input; confirmation feedback follows an authoritative successful state change.

The pulse is a semantic-success ring around the button. It uses the existing theme-aware `--success` token, does not change button dimensions or action timing, and never steals focus, disables the control, changes its accessible name, or creates a second live announcement. Existing notifications remain the single owner of status announcements.

## Eligible controls

- Project picker image membership: Add image / Remove image, after the server returns and the updated row is safely applied.
- Project pin / unpin in the sidebar and shared project picker, after the server-rendered order/state has been applied.
- Settings source actions: Save path and Show/Hide folder after a successful HTMX response; Add folder on the retained Add folder trigger after the new source has been accepted and the dialog closes.

These are actions with a clear post-success state and a stable control for confirmation.

## Explicit exclusions

Do not pulse the existing menu/disclosure controls (More options, popovers, filters), navigation or original-image links, dialog Cancel/Close, density/theme/grayscale toggles, swatches, pagination, or any control whose selected/pressed state already communicates the result. Do not pulse destructive/remove actions when their initiating control or row disappears. Do not pulse pending requests, validation failures, HTTP errors, network errors, malformed responses or aborted/stale requests.

The existing project pin icon wiggle and server-confirmed FLIP reordering remain intact; the confirmation ring is an additional, success-only cue. Do not add a new animation dependency or global all-buttons listener.

## Interaction and visual contract

- Opt-in through a dedicated `data-confirmation-pulse` attribute on eligible buttons.
- A short expanding ring (about 460–500ms) appears outside the control using the semantic success token. Animate only opacity and transform; the ring uses a pseudo-element and must not affect layout, pointer targets or click behavior.
- Repeated successful actions on the same button restart the single pulse rather than stacking animations or timers.
- `prefers-reduced-motion: reduce` removes the expansion/scale and preserves only a short opacity cue at a fixed size.
- The ring must work for circular icon buttons and text buttons, in light/dark themes, while preserving focus-visible styling and existing hover/press feedback.
- The confirmation is visual feedback, not a live region. Do not duplicate notification announcements.

## Implementation seams

1. A small client helper owns pulse start/restart/cleanup; the CSS owns animation and reduced-motion treatment.
2. HTMX Settings feedback runs only for a successful 2xx response and only when the expected post-swap control remains present.
3. Project pin feedback runs after the new server-rendered sidebar row is installed; shared-picker pin feedback runs after its refreshed result row is received.
4. Project membership feedback runs only after `response.ok`, a valid picker fragment is found, and that fragment is applied to the still-current image/picker. A stale response must not pulse a different image's row.
5. Templates explicitly mark eligible buttons; unmarked controls are unaffected.

## Regression coverage

- Verify Add and Remove membership pulses after the row changes to its opposite action; verify repeat activation restarts a single pulse.
- Verify sidebar and picker pin controls pulse only after successful state refresh; preserve the existing icon/FLIP animation and focus behavior.
- Verify Settings Save path and Show/Hide folder controls pulse only after successful 2xx swaps; errors must not pulse.
- Verify the Add folder trigger can receive success feedback after a valid add without breaking dialog close/focus restoration.
- Assert the animated pseudo-element name, semantic success border color, unchanged button geometry, and no focus loss.
- Emulate reduced motion and assert the opacity-only animation with no scale expansion.
- Preserve existing HTMX targets, routes, CSRF fields, request serialization, membership/pinning order, notifications, and keyboard/touch behavior.
- Run exact-head application CI, MariaDB/Chromium runtime, Docker Compose smoke, migration recovery, full-history secret scan and advisory Biome. No local checkout or production library/database is modified.

## Rollback

Remove the opt-in attributes, helper calls and isolated CSS block. No routes, persistence schema, user data or dependencies change.


## Implementation evidence — 2026-12-08

- Source changes: `client/app.ts`, `static/css/app.css`, `views/project-sidebar-row.html`, `views/inspector-project-picker-results.html`, `views/source-manager.html`, and app/login stylesheet/script cache keys.
- Browser regressions: `tests/runtime-smoke.test.ts` covers membership Add/Remove, sidebar and picker pin/unpin, Settings Add folder, Save path and Show/Hide folder, reduced-motion opacity-only feedback, unchanged membership-button geometry, rejected source-path validation and an HTTP-200 membership error fragment that must not pulse. Settings pulse assertions pin normal motion explicitly; the separate reduced-motion test verifies its fixed-size opacity-only treatment.
- Membership success requires both a response without an error fragment and the server-rendered opposite action state. A 200 response alone is insufficient. Pin feedback targets only the control the user invoked; the synchronized duplicate is not pulsed.
- **Add-folder root cause and correction:** the real Chromium trace showed `htmx:beforeSwap` with `event.detail.elt.tagName === "DIV"` inside the Add-folder form, despite HTTP 200 and a successful source-row replacement. Form-only event handling dropped the pending dialog focus-return intent. The client now resolves the enclosing HTML form from the nested HTMX request element in both `beforeSwap` and `afterRequest`; it retains the success intent through swap completion and clears it for unsuccessful requests. The temporary trace listener and diagnostic error wrapper were removed after the cause was isolated. A focused source-contract test protects the resolver.
- **Generated assets:** latest source build and sync passed in [run #47950311716](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47950311716); bot commit `a791860` is included. A previous bot push hit a non-fast-forward race and the successful retry is recorded in `docs/development/recurring-errors.md`.
- The PR is [#342](https://github.com/gurpreetsing0098/Local-Design-Library/pull/342), currently draft. On bot-generated head `a791860f18b852664f7162a9f5d41622dd096540`, the PR workflow API returned `action_required` with no jobs, which is not a passing verification result. This documentation synchronization is intended to start fresh PR checks on a regular connected-integration commit. Only exact-head completed green gates count.
- No local checkout, local hooks, local commands, production database or configured image library were accessed.
