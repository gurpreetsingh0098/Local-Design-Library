# Web Awesome compatibility POC

This is a disposable compatibility fixture for Folio's Phase 1 component-system evaluation. It is deliberately outside the production application entrypoints.

## Isolation

- The root package manifest and lockfile are not changed.
- CI installs exactly @awesome.me/webawesome 3.15.0 into its ephemeral runner with --no-save and --no-package-lock.
- Bundled JS/CSS is written to the ignored poc/web-awesome/dist directory and served locally by the fixture Express server.
- Nunjucks, React 19 and HTMX each render or insert the same wa-* custom elements.
- The form endpoint uses a disposable POC CSRF token and is not an application route.
- All test data is in memory; no user image folder, catalog or production configuration is touched.

## Run in the repository

    npm ci
    npm install --no-save --no-package-lock --ignore-scripts @awesome.me/webawesome@3.15.0
    ./node_modules/.bin/tsc --noEmit -p poc/web-awesome/tsconfig.json
    ./node_modules/.bin/vite build --config poc/web-awesome/vite.config.mjs
    node poc/web-awesome/scripts/measure-bundles.mjs
    npx playwright install --with-deps chromium
    node poc/web-awesome/tests/run.mjs

The CI workflow runs these checks on changes to this fixture. It uploads machine-readable results and browser screenshots for inspection.

## What the fixture exercises

- Nunjucks-rendered buttons, inputs, dropdown, popovers, dialog, tabs, disclosure, toast, progress and animation.
- The same Web Awesome buttons and inputs inside a React 19 island, with the package's TypeScript custom-element declarations.
- HTMX fragment insertion followed by React island mounting, plus a popover and anchor inserted together in the same swap.
- A project-membership-picker-style dropdown inside the modal dialog, including dismissal without closing the parent dialog.
- Named form-associated wa-input submission through HTMX and the disposable CSRF-protected Express endpoint.
- Explicit type=submit and action-button semantics, because wa-button defaults to button.
- Popover concurrency, anchor timing, Escape and light-dismiss; dialog focus entry/return; dropdown keyboard operation.
- Light/dark mapping of Folio Studio surface, text, focus, brand and shared `--wa-form-control-*` tokens, with measured WCAG contrast for input values, placeholders, labels, button text and input boundaries; also covers CSS parts, a Material Symbols slot, the 44px project action target, a user-triggered fade-out exit and reduced-motion suppression for both entry and exit.
- A combined fixture bundle report, per-component stand-alone import builds for all exercised controls, and a current Folio React-island asset reference. Stand-alone component sizes are non-additive because shared dependencies are repeated.
- A Folio-style polite live-region adapter alongside Web Awesome Toast; the library's own guidance calls out transient-toast accessibility limitations, so the custom element does not replace Folio's notification authority or announcements.

## Interpretation

This is evidence gathering, not a component selection. A failed compatibility assertion is reported as a blocker to evaluate, not papered over by production code. Do not add this package to the root app or migrate a production surface from this branch alone.
