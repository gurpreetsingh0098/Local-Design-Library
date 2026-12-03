# Reference-inspired global search and gallery-card treatment

**Status:** IMPLEMENTED — AUTOMATED VERIFICATION PENDING on `feat/reference-inspired-gallery-polish-20261203`.
**Date:** 2026-12-03
**Scope:** Cross-phase refinement of the existing Folio Studio shell and gallery. This is not a new redesign phase.

## Source and interpretation

The owner supplied a website screenshot with six numbered visual notes. Apply the useful component patterns, not the source site's visual identity, logo, copy, promotional artwork, orange sale treatment or PRO badge.

1. **Filters:** the neutral pill treatment already shipped in PR #229; retain its matching surface and border.
2. **Search:** use the reference's generous pill silhouette and compact circular trailing action while preserving Folio's current query behavior.
3. **Categories:** retain the quiet, single-line inactive category pills and correct visible labels already shipped in PR #229.
4. **Image cards:** replace visible filename and file-type captions with one bottom-left category pill over the preview. Preserve filename and category in the image link accessible name, and full metadata in the inspector.
5. **Inspiration:** the screenshot is a reference for selected details, not a new Folio brand or full-page redesign.
6. **Icon-only controls:** use a circular hover surface in a theme-aware neutral tint, similar to the reference's search-icon hover.

## Interaction and motion thesis

- **Focal moment:** none. Search and gallery controls are utility interactions, not a marketing hero.
- **Continuity:** preserve global-search query, keyboard shortcuts, HTMX navigation, applied-filter context, card-to-inspector behavior, original-file action and image ordering.
- **Feedback:** the search submit action is a compact circular arrow; icon-only controls use a circular neutral hover surface. Existing focus rings, pressed states and disabled states remain authoritative.
- **Budget:** no animation dependency, scroll choreography or per-card entrance. Keep feedback brief and avoid moving hover targets. Respect reduced-motion preferences.

## Implementation

- Global search remains 44px high and capped by the existing desktop width. Its field uses a full pill radius and its submit action is a 32px circular, icon-only button with an accessible name.
- Card previews show exactly one bottom-left category pill. Remove the visible filename/file-type caption and preserve the file name in the image link's accessible name, image alt text and inspector.
- Icon-only controls use circular silhouettes and a quiet theme-aware neutral hover tint. Active, selected and focus states continue to use existing Folio tokens.
- Keep the category rail, Filters, density, sidebar and all query/filter behavior from merged PR #229 unchanged.

## Acceptance criteria

- Source tests assert the accessible icon-only submit, full-pill search shape, circular icon hover and in-image category pill without a visual filename caption.
- MariaDB/Chromium runtime smoke verifies computed search, icon-hover and card-label states.
- Review desktop, laptop, tablet, mobile and narrow mobile; both themes; keyboard focus; coarse-pointer targets; no horizontal overflow; and reduced motion.
- Build and synchronize generated React assets before merge.
- Run application CI, MariaDB/Chromium runtime, Docker Compose smoke and full-history secret scan on the exact PR head.
- Human screenshot/device review remains open until the owner inspects the Docker-hosted app. Automated CSS/DOM checks are not a substitute.
