# Local Design Library

A personal image browser for design references. **Docker Compose is the only supported way to run or deploy Folio.** The app, MariaDB, indexing worker and maintenance commands run in Linux containers. Windows is supported as a Docker Desktop host using Linux containers; a native Windows or shared-hosting app runtime is not supported. The web app is authored in TypeScript with Express, Nunjucks, HTMX, MySQL/MariaDB and Sharp; the interface uses typed React/shadcn-style components built with Vite and Tailwind CSS.

Before making changes, read [AGENTS.md](AGENTS.md), the [persistent development continuity protocol](docs/DEVELOPMENT-CONTINUITY.md), and the [current development checkpoint](docs/DEVELOPMENT-CHECKPOINT.md); then consult the [Folio master roadmap](docs/roadmap/MASTER-ROADMAP.md) for phase status and dependencies, [PRODUCT.md](PRODUCT.md) for product constraints, and [DESIGN.md](DESIGN.md) for interface and notification rules.
## What Folio includes

- A responsive masonry image gallery with Roomy, Balanced, and Compact density controls as its only layout choices. Density is saved independently in the browser and preserves the gallery's natural image proportions. Browse through global search and category chips, or use one grouped Filters panel for orientation, aspect ratio, dimensions, file type, format, size, date, source and palette-based colour matching. Sort by the available image fields. Gallery cards also offer Add to project and Open original shortcuts. Applying any filter panel preserves the other active filter groups; changing one group replaces only that group's selection. Applied filters carry between categories during the current visit, never appear in browser URLs or persist across a full page reload. The More filters panel stays collapsed on load unless validation errors need attention.
- A grayscale preview toggle that remembers its state in the current browser, with a temporary quick preview while holding **G**.
- An image inspector that preserves gallery position and includes a compact zoom toolbar, Fit, panning, previous/next navigation, file details (including modification date), open-original, and add-to-project actions. A thumbnail that fails after opening is replaced with an inline unavailable message while file details and open-original remain available.
- Projects in the sidebar, with descriptions, preset and custom hue-wheel colors, matching colors in the sidebar, project headings and inspector picker, a picker that opens below Add beyond the inspector border, pin/archive/remove actions, image suggestions, and drag-to-reorder moodboards. The Folio wordmark stays at the top of the sidebar beside the desktop collapse/expand control; collapsing switches it to the compact symbol while preserving the fixed left-aligned navigation icons. The top-bar menu opens the mobile drawer, which keeps its separate close control and restores focus to the menu trigger. Navigation rows remain 40px tall and the Projects heading remains 28px tall. The collapsed sidebar is 86px wide for fine pointers and 92px for coarse pointers so its 44px collapse control fits. Gallery category, sort and density controls are 36px on desktop; Filters is 40px and shares the density control's neutral background and border and touch targets are at least 44px. The mobile drawer keeps the full brand and labels, makes the workspace inert while open, and returns focus to its menu trigger when closed. Global search is available via `/`, `Ctrl+K`, or `Cmd+K` outside editable controls. Inspector membership changes are shown by the updated action icon; success messages are omitted and errors remain visible.
- A single Libraries Settings page for managing image folders mounted under `/library`, plus one notification system with separate countdown toasts and persistent history.

The product is named **Local Design Library**; **Folio** is its logo and visual brand. Original images stay in their configured folders and are never modified by the app.


## Repository layout

The repository root contains the Docker application entrypoint (`server.ts`), `Dockerfile`, `compose.yaml`, `.env.example`, and TypeScript/package configuration. Docker Compose runs the web app, MariaDB, the indexing worker and opt-in maintenance commands.

- `src/catalog/` — image discovery, formats/decoding, scan progress, search, gallery filters and visual analysis.
- `src/database/` — database connection configuration and MariaDB access.
- `src/projects/` — project routes and presentation helpers.
- `src/security/` — session and CSRF helpers.
- `scripts/` — indexing worker, Docker database-maintenance and repository/build tooling.
- `client/`, `ui/`, and `views/` — browser controllers, React components and Nunjucks templates. `static/js/` and `static/ui/` are generated output (except the vendored HTMX file).
- `types/` — shared TypeScript contracts; `docs/` — contributor, deployment, design and historical planning records.
- `.agents/`, `.codex/`, `.development/`, and `.impeccable/` — installed skills, agent configuration, skill registry and shared design resources. Preserve their internal layouts because installers and project instructions refer to those paths.


## Run with Docker Compose

Docker Compose is the only supported way to run or deploy Folio. It works on Linux with Docker Engine or on Windows with Docker Desktop using Linux containers. The app, MariaDB and indexing worker run in containers; the image library is mounted read-only and the database and generated app data persist in named volumes.

See [Docker deployment](docs/deployment/docker.md) for setup, configuration, backup/restore and operations.

1. Copy `.env.example` to `.env`.

2. Set `FOLIO_LIBRARY_PATH` to the absolute path of your existing image folder and replace every example password/secret with a unique value.
3. Validate the configuration and start the stack:

   ```sh
   docker compose config --quiet
   docker compose up -d --build
   ```

4. Open [http://127.0.0.1:5057](http://127.0.0.1:5057) and sign in with `AUTH_PASSWORD`.

Stop the containers with `docker compose down`. This preserves the named data volumes; do not add `-v` unless you intentionally want to delete the database and app data.

## Explicit Docker development stack

The production Compose file remains the default. To start the opt-in source-watch stack, copy .env.example to .env.development, set its secrets and point FOLIO_LIBRARY_PATH at the image folder you want to browse. The image-library mount remains read-only.

On PowerShell:

```powershell
Copy-Item .env.example .env.development
# Edit .env.development and set FOLIO_PORT=5058 plus the required secrets.
docker compose --project-name folio-development --env-file .env.development -f compose.yaml -f compose.development.yaml up --build
```

Open http://127.0.0.1:5058. This is a separate project: its database, app data and generated static assets use project-scoped Docker volumes and do not share production volumes. Only the app is published, on loopback; MariaDB, the worker and build watchers have no host ports. The source bind mounts are individually allowlisted and read-only; the checkout root, .env file, Docker socket and original image files are not mounted writable.

The app restarts when imported TypeScript changes; Nunjucks runs with its development no-cache setting. Dedicated builders watch client TypeScript and the React/Vite UI and write generated output to the named static volume, not the host static directory. Dependency changes require rebuilding the image with the same command. The build services run without network access after image creation.

Stop the stack with the same project and file arguments:

```powershell
docker compose --project-name folio-development --env-file .env.development -f compose.yaml -f compose.development.yaml down
```

Use down --volumes only when intentionally deleting the development database and generated output. Do not omit the project name or the two explicit files. The development overlay is not loaded by ordinary docker compose up.

## GitHub development workflow

Use `main` as the stable branch. Make changes on a separate feature, fix, or refactor branch and open a pull request to `main`.

GitHub Actions provides four required repository workflows plus an advisory Biome TypeScript lint pilot. None starts or deploys a native Windows or shared-hosting app runtime:

- **CI** runs for pull requests targeting `main`. It installs the exact lockfile dependencies with `npm ci` and runs `npm run check:full` (the compatibility alias `npm run check` remains available). This is the authoritative full gate: strict (`noImplicitAny` and `strictNullChecks`) checks, regression tests, browser-controller compilation, the React/Vite build, and the shipped-asset performance comparison. Review the result in the pull request's **Checks** tab.
- **Runtime smoke tests** runs for pull requests targeting `main`. Its Linux MariaDB job creates a disposable database and temporary image folder, starts the actual Express server, verifies indexing, palette generation and image delivery, and runs the Chromium browser matrix. Its Linux Docker job builds and starts the Compose stack, verifies the authenticated health boundary, and checks non-root execution, read-only storage, database network isolation and database backup/restore. There is no Windows launcher/Explorer runtime job; those checks were removed in PR #150 after the Docker migration. This integration gate remains separate from `npm run check`.
- **Build and sync generated frontend assets** runs on branch pushes that change browser controllers, React UI sources, shared frontend types, their build configuration or package manifests. It runs `npm ci`, builds only the generated `static/js/` and `static/ui/` outputs, and commits those outputs when changed. It intentionally does not rerun the full test suite; the PR CI workflow performs full verification on the resulting PR head. Superseded same-branch asset builds are cancelled to prevent stale generated commits.
- **Full-history secret scan** runs on pull requests to `main`, on pushes to `main` that change its workflow file, weekly on Mondays at 04:17 UTC, and on manual dispatch. It uses pinned Gitleaks 8.30.1 to scan the current files and every commit reachable from repository refs, with findings redacted.
- **Biome TypeScript lint pilot** runs as an advisory path-filtered PR workflow and can be dispatched manually. It uses the exact Biome 2.6.10 CLI against first-party TypeScript only. Formatting is disabled; Nunjucks templates, stylesheets, generated assets and build output remain outside this pilot. It is not a required branch-protection check.

Use `npm run check:fast` for strict TypeScript checks plus the full Node regression suite; the local pre-push hook uses this path. Use `npm run check:full` for the complete typecheck, generated browser-client build, Node tests and React/Vite UI build; pull-request CI uses this path. The older `npm run check:update` and `npm run check` names remain compatibility aliases. `npm run lint:pilot` runs the optional, pinned Biome TypeScript-only lint experiment.

For ChatGPT Web-assisted development, use GitHub branches and pull requests as the source of truth. ChatGPT Web does not automatically run commands in your Windows checkout or use its local Git configuration. Use `.github/pull_request_template.md` and `docs/development/repository-quality-gates.md` as the shared delivery protocol, and use `docs/development/recurring-errors.md` for evidence-backed prevention notes. Keep the PR in draft until the latest-head application CI, MariaDB smoke, Docker Compose smoke and full-history secret scan all pass; record exact run links and human-only check statuses. Let the generated-assets workflow commit frontend build output, and read failing job logs to fix the root cause before rerunning checks.

The generated-assets workflow requires GitHub Actions to be allowed to write repository contents. Its workflow-level permission is limited to `contents: write`; the CI and runtime smoke workflows use `contents: read`. None of these workflows deploys the application.

The MariaDB and Docker smoke jobs use only disposable CI databases, generated test images and an isolated fixture folder; they do not access your configured image library or production data. Automated Chromium coverage does not replace human review against the local Docker deployment, physical touch-device testing, or screen-reader testing. Record any such manual review as `Run`, `Not run`, or `Not applicable` in the PR template. After merging a pull request, use GitHub Desktop to **Fetch origin** and **Pull origin**, then test the application locally with its configured database and image folders.


## Local development quality gates

Local Git hooks are available for contributors using a local checkout, including GitHub Desktop. They are opt-in because Git hooks are configured per clone and are not transferred by GitHub.

From PowerShell inside the repository, install them with:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-git-hooks.ps1
```

The installer sets `core.hooksPath=.githooks` in this clone's local Git configuration only. It does not change global Git settings. If you use GitHub Desktop on Windows, update to version 3.6.5 or newer before relying on the pre-push hook; that release fixed a Windows stdin issue affecting pre-push hooks.

- **Pre-commit:** checks staged changes with `git diff --cached --check` and blocks whitespace errors.
- **Node.js baseline:** use the exact version in `.nvmrc` (currently 26.14.0 LTS) for host-side development tools. CI and generated-asset builds read the same file; Docker pins the same Node release.
- **Pre-push:** requires the Node.js version pinned in `.nvmrc`, installed dependencies, and a passing `npm run check:update` (strict type checks plus the regression suite). It does not rebuild generated assets.
- **Formatting and line endings:** `.editorconfig` defines editor defaults; `.gitattributes` normalizes repository text to LF while retaining CRLF for `.bat` and `.cmd` files. Pull-request CI independently runs `git diff --check`.

To uninstall the hooks for this clone, run `git config --local --unset core.hooksPath` only when its value is `.githooks`.

**ChatGPT Web limitation:** commits made through the GitHub API or ChatGPT's GitHub integration do not execute this clone's local hooks. Do not report local hooks as having run for web-created commits. For those changes, use the existing `workflow_dispatch` option on the topic branch for CI and Runtime smoke tests before opening a PR when practical. If that is not available, use a draft PR as the verification surface and keep it draft until required checks pass.

The workflow matrix and rationale are documented in [Repository quality gates](docs/development/repository-quality-gates.md).

## Image source and catalog

The app reads source images in place and never renames, moves, deletes or writes to them. The MariaDB catalog stores paths and metadata; WebP previews are generated in the persistent app-data volume. The Compose indexing worker discovers mounted images, updates the catalog and builds representative OKLab palette colours. Keep original image folders mounted read-only at `/library`; catalog paths use the stable in-container `/library` mount, while `FOLIO_LIBRARY_PATH` selects its host-side root. Supported formats are JPG, JPEG, PNG, WebP, GIF, BMP, and AVIF.

## Agent development capabilities

Repository development prompts are routed through the ten-skill preferred library before supplemental capabilities. Compatible agents must read `.agents/skills/preferred-development-router/SKILL.md` and `.development/skills/registry.json`; ChatGPT Web users should copy `.development/chatgpt/PROJECT-INSTRUCTIONS.md` into the relevant ChatGPT Project instructions. The registry selects skills by task rather than loading every skill. The existing Impeccable skill remains at `.agents/skills/impeccable/` and is not duplicated.

Install the curated Addy Osmani, ECC, Modern Web Guidance and Playwright CLI capabilities in the Windows checkout with:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\install-agent-capabilities.ps1
```

The installer copies selected skills into `.agents/skills/` and installs the Playwright CLI globally. Review and commit the resulting skill files and `skills-lock.json` if they should be shared with contributors. Ruflo remains an opt-in MCP runtime because its full initializer can add hooks, daemons and host configuration; see [Agent capabilities](docs/development/agent-capabilities.md) before enabling it.

**ChatGPT Web limitation:** repository files do not globally intercept ChatGPT prompts or install local tools. The Project instruction adapter applies inside the ChatGPT Project where it is installed. ChatGPT Web cannot execute local PowerShell, control a localhost browser or invoke a local Ruflo MCP server unless separately connected. See `.development/chatgpt/PROJECT-INSTRUCTIONS.md`.
