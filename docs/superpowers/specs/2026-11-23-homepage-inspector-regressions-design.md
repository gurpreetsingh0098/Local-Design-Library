# Homepage and inspector regression fixes — Design

**Date:** 2026-11-23

## Intent

Correct four observed regressions without changing the established Folio interaction model.

## Required behavior

1. The More filters disclosure is collapsed on page load, including when advanced filters are active. If filter validation errors exist, it may open to expose the errors.
2. The image inspector dialog is not rendered when closed. Its desktop flex layout applies only while the native dialog has the `open` attribute.
3. The inspector project picker opens below and remains anchored to Add, outside the inspector's visual boundary. It may flip horizontally to remain within the viewport, but must not prefer flipping above the trigger. The native popover top layer must remain the mechanism that escapes ancestor clipping.
4. Successful add/remove actions update the membership action state and project sidebar, without success copy or duplicate toast messages. Error feedback remains visible.

## Constraints

- Preserve filter query state, active-filter count, validation errors, and Apply behavior.
- Preserve native dialog and popover semantics, project membership, search, create, keyboard dismissal, and CSP-safe project colors.
- Do not add dependencies, JS coordinate calculations, or inline styles.
- Keep mobile behavior and existing routes intact.

## Acceptance

- Static/template regression tests fail against the current source for each reported behavior.
- Tests pass after the smallest source changes.
- `npm run check` passes on the final branch.
- Browser visual testing is reported separately; CI is not a substitute for visual confirmation.
