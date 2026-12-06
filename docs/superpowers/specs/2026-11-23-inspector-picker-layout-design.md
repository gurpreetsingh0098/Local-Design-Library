# Inspector Picker and Layout Fix — Design

**Date:** 2026-11-23

## Intent

Make the image inspector's desktop layout use its full bounded dialog area, keep the project picker attached to the Add control without covering file actions, and show each project's saved color consistently in the picker as it already does in the sidebar.

## Goals

- Keep the desktop inspector header fixed and let its preview/details row fill the remaining dialog height.
- Keep the file-information rail independently scrollable.
- Place the project picker above and to the left of Add when space permits; use CSS anchor fallbacks when the viewport is constrained.
- Render the same saved project color in the picker dot and project name.
- Preserve project add/remove/create actions, search, keyboard dismissal, and the existing mobile stacked layout.

## Non-goals

- No new positioning library or JavaScript coordinate engine.
- No new project-color model or palette.
- No changes to project ordering, project actions, or the gallery.
- No redesign of the inspector's visual identity.

## Approaches

1. **Native popover + CSS anchor positioning + existing dynamic stylesheet (chosen).** Correct the anchor area/fallbacks, use the existing `/project-colors.css` endpoint for picker colors, and make the desktop grid row fill its container. This stays within existing browser and app conventions.
2. **JavaScript-measured placement and inline positioning.** Could calculate available space exactly, but adds state and resize/scroll handling and conflicts with the app's no-inline-style rule.
3. **Fixed viewport placement.** Simple, but repeats the current failure: the picker can detach from Add and cover file actions.

## Constraints

- The app's Content Security Policy uses `style-src 'self'`; project colors must come from the external stylesheet, not style attributes.
- Keep authored interface styles in CSS.
- Do not add dependencies.
- Preserve mobile layout and all existing inspector/project workflows.

## Acceptance

- The picker stays visually attached to Add, prefers the above-left position, and flips when necessary without covering the file-action controls.
- Picker names and dots use the same saved colors as the sidebar; projects with color `none` remain neutral.
- Desktop preview/details fill the available inspector content height with no unused strip below the preview.
- Mobile remains stacked and scrollable.
- The regression tests and repository CI pass. Browser-level visual confirmation remains required when a browser session is available.
