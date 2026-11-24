# Notification center module extraction

**Status:** Approved for a behavior-preserving first extraction.

## Intent
Move notification state and DOM behavior out of the large browser application coordinator so notification changes can be understood and tested locally.

## Approach
Create `client/notifications.ts` with an `initNotifications()` entrypoint. The module owns notification DOM lookup, deduplication state, toast timers, accessibility announcements, dismissal, scan-progress handoff, and notification-specific document/element listeners. It returns a small interface the application coordinator needs: `processSources`, `updateAges`, `syncControls`, `pauseForDialog`, `notify`, and `announce`.

## Alternatives considered
- Leave all notification logic in `client/app.ts`: no code churn, but retains the current cross-feature coupling.
- Split notifications into several smaller files: rejected for this first pass because it would add interfaces and indirection before the module's own cohesion is proven.
- Extract the complete notification subsystem behind one module: selected because it has a clear responsibility and can preserve the current DOM and event contracts.

## Constraints and non-goals
- No markup, styling, message copy, timing, accessibility, scan behavior, route, or user-visible behavior changes.
- Preserve HTMX after-swap, out-of-band swap, and history-restore integration.
- Keep the existing `/static/js/app.js` URL; the app imports the generated `/static/js/notifications.js` module.
- Do not redesign or add notification capabilities.
- Keep `app.ts` as the application lifecycle coordinator.

## Verification
Test the notification level fallback and deduplication signature at the module seam. Run the full `npm run check` CI pipeline and review the generated client output. Live browser interaction remains a manual check.
