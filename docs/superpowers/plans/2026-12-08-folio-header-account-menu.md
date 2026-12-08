# Folio header Account menu

**Status:** In progress  
**Date:** 2026-12-08  
**Workstream:** Cross-phase refinement; isolated from the image-inspector and Web Awesome Button tasks.

## Goal

Place an Account control at the far right of the sticky header and move the primary Settings shortcut and authenticated Sign out action into its anchored popover.

## Product and authentication boundary

Folio currently uses one shared-password session. It has no individual user records, account registration, username, email identity or profile management. The popover therefore identifies the space as **Local workspace** and does not fabricate a person or introduce a profile system.

Settings remains at `/settings`. Sign out remains the existing CSRF-protected `POST /logout` form and is shown only when `auth_required` is enabled. The auth router, cookie policy, session lifecycle and login flow are unchanged.

## Experience and interaction

- Put a 44px circular Account trigger at the far right, separated from Grayscale, Appearance and Notifications.
- Use a native `popover="auto"` surface, anchored to the trigger and animated by Folio's shared 440ms measured-origin dropdown motion.
- Support trigger toggle, outside-click light dismissal, Escape dismissal and explicit focus return.
- Keep Settings available in local-only mode; show Sign out only when authentication is enabled.
- Respect light/dark semantic surfaces, viewport edges, 44px touch rows and reduced motion.
- Remove the primary Settings sidebar shortcut and standalone topbar Sign out button; preserve contextual Settings links elsewhere.

## Implementation sequence

1. Add contract tests before UI changes.
2. Add the shared Nunjucks header structure and remove duplicate standalone actions.
3. Extend the delegated popover controller, not a second interaction framework.
4. Extend shared CSS motion selectors, anchor positioning, themes and reduced-motion handling.
5. Add Chromium coverage for desktop/mobile open/close, Escape focus return, light dismissal, Settings navigation and authenticated Sign out.
6. Update product/design/surface guidance and record exact-head CI and generated asset evidence.

## Acceptance criteria

- Exactly one primary Settings shortcut exists, inside Account.
- No Sign out control remains in Workspace controls.
- The menu appears on Gallery, Projects and Settings through the shared shell.
- Local-only mode can open Settings without exposing Sign out.
- Authenticated mode signs out through the unchanged CSRF-protected endpoint.
- The menu fits the viewport on mobile and all menu rows reach 44px.
- Keyboard, pointer, light-dismiss, Escape, reduced-motion and theme behavior are covered.
- Client build output is synchronized by the repository's generated-assets workflow; generated files are never hand-edited.

## Verification and rollback

Use the repository's full check workflow, MariaDB/Chromium runtime, Docker Compose smoke, migration recovery and full-history secret scan. Keep the PR in draft until every applicable exact-head gate is green. Reverting this isolated PR restores the prior placement without changing the existing Settings or logout routes.
