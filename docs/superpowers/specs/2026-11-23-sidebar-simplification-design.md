# Sidebar simplification — Design

**Date:** 2026-11-23

## Intent

Make the Folio sidebar easier to scan by removing the boxed-panel treatment and giving the existing navigation groups a clearer, quieter hierarchy.

## Goals

- Present Projects and Browse by category as sections on one continuous sidebar surface.
- Separate the Projects group from categories with a single subtle divider.
- Keep the category search directly above its category links.
- Present library connection status and Settings as a compact vertical footer group, separated from navigation by one top divider.
- Preserve the current Projects-first order, category-based All images destination, collapsed sidebar icons, and independent sidebar scrolling.

## Non-goals

- Do not add a duplicate All images navigation item.
- Do not change routes, templates, project data, project ordering, archive behavior, or category filtering.
- Do not introduce a new navigation component, framework, dependency, or JavaScript behavior.
- Do not redesign the top bar, gallery, inspector, Settings page, or mobile drawer.

## Approach

Keep the existing Nunjucks structure and interaction hooks. Make the change in `static/css/app.css`: remove borders/backgrounds from the Projects and category section containers, use spacing and one separator between them, and convert the footer from a horizontal card into a stacked status/Settings group with a top divider. Keep the existing icon and row treatments, hover/focus states, touch controls, collapsed-mode behavior, and responsive drawer.

## Constraints

- Preserve the existing Node.js, Express, Nunjucks, HTMX, and CSS architecture.
- Keep authored styles in CSS; do not introduce inline styles or JavaScript style writes.
- Preserve project colors, pin/More actions, create and collapse controls, archived-project disclosure, category search, theme support, and keyboard focus.
- Add no dependencies.

## Acceptance

- Projects and Browse by category no longer render as separate bordered cards.
- A single divider separates Projects from category navigation.
- The footer stacks source status above Settings and uses a top divider rather than a card border.
- Project and category links retain their existing targets, states, accessible names, and interactions.
- The collapsed desktop sidebar still exposes meaningful icons and usable link targets.
- The mobile drawer remains expanded, scrollable, and usable with touch.
- Focus, hover, dark-theme, and reduced-motion behavior continue to use existing shared styles.
- The focused Node tests and full repository CI pass. Browser visual confirmation is reported separately.
