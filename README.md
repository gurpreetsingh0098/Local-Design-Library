# Local Design Library

A personal image browser for design references. The web server is authored in TypeScript and runs directly on Node.js 24.15+ using native type stripping, with Express, Nunjucks, HTMX, MySQL/MariaDB, and Sharp. The interface uses typed React/shadcn-style components built with Vite and Tailwind CSS, while keeping the existing gallery routes and image catalog.

Before making changes, read [AGENTS.md](AGENTS.md) for verification and project workflow, the [Folio master roadmap](docs/roadmap/MASTER-ROADMAP.md) for current phase status and dependencies, [PRODUCT.md](PRODUCT.md) for product constraints, and [DESIGN.md](DESIGN.md) for interface and notification rules.
## What Folio includes

- A responsive masonry image library with global search, category filtering, one grouped Filters panel for orientation, aspect ratio, dimensions, file type, format, size, date, source and palette-based colour matching, sorting, and saved Roomy, Balanced, and Compact density choices. Applying any filter panel preserves the other active filter groups; changing one group replaces only that group's selection. Applied filters carry between categories during the current visit, never appear in browser URLs or persist across a full page reload. The More filters panel stays collapsed on load unless validation errors need attention.
- A grayscale preview toggle that remembers its state in the current browser, with a temporary quick preview while holding **G**.
- An image inspector that preserves gallery position and includes a compact zoom toolbar, Fit, panning, previous/next navigation, file details (including modification date), open-original, and add-to-project actions. A thumbnail that fails after opening is replaced with an inline unavailable message while file details and open-original remain available.
- Projects in the sidebar, with descriptions, preset and custom hue-wheel colors, matching colors in the sidebar, project headings and inspector picker, a picker that opens below Add beyond the inspector border, pin/archive/remove actions, image suggestions, and drag-to-reorder moodboards. The Folio wordmark stays at the top of the sidebar; collapsing the desktop sidebar switches it to the compact symbol and hides navigation labels without moving or resizing the fixed left-aligned navigation icons. Navigation rows remain 40px tall and the Projects heading remains 28px tall. The mobile drawer keeps the full brand and labels, makes the workspace inert while open, and returns focus to its menu trigger when closed. Global search is available via `/`, `Ctrl+K`, or `Cmd+K` outside editable controls. Inspector membership changes are shown by the updated action icon; success messages are omitted and errors remain visible.
- A Settings section for managing read-only image folders and local server restart, plus one notification system with separate countdown toasts and persistent history.

The product is named **Local Design Library**; **Folio** is its logo and visual brand. Original images stay in their configured folders and are never modified by the app.


## Repository layout

Keep runtime entrypoints and operational configuration easy to discover at the root: `server.ts`, `Start.bat`, `Start-MariaDB.ps1`, `Dockerfile`, `compose.yaml`, environment examples, and package/TypeScript configuration stay there. Reusable Node server modules live under `src/`:

- `src/catalog/` — image discovery, image formats and decoding, scan progress, search, gallery filters, and visual analysis.
- `src/database/` — database connection configuration and MariaDB access.
- `src/projects/` — project routes and project presentation helpers.
- `src/security/` — session and CSRF helpers.
- `src/platform/` — operating-system integrations such as Windows Explorer.
- `scripts/` — executable maintenance, migration, build, and repository tooling; `tests/` remains flat because the Node test command targets `tests/*.test.ts`.
- `client/`, `ui/`, and `views/` — browser controllers, React components, and Nunjucks templates. `static/js/` and `static/ui/` are generated output (except the vendored HTMX file).
- `types/` — shared TypeScript data contracts; `tools/` — standalone utilities such as Folio Manager; `docs/` — contributor, deployment, design, and historical planning records.
- `.agents/`, `.codex/`, `.development/`, and `.impeccable/` — installed skills, agent configuration, skill registry, and shared design resources. Preserve their internal layouts because installers and project instructions refer to those paths.

When moving a module, update its ESM imports, tests, strict TypeScript project includes, and documentation together. Keep `server.ts` at the repository root because Windows and Docker launchers execute it directly.

## Run on this PC

Node.js 24.15 or newer and a local MySQL-compatible database are required. `Start.bat` checks the Node major/minor version before starting the native TypeScript server. The server and maintenance scripts run directly from TypeScript; TypeScript and frontend build tools are development dependencies.

1. Install or start MySQL/MariaDB (XAMPP includes MariaDB). In phpMyAdmin or the database console, run `scripts/create-database.sql`.
2. Copy `.env.example` to `.env` and set `DB_HOST`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` for that database. The default image source is `D:\D Drive`.
3. For a fresh migration, you can import an existing SQLite catalog by running `npm install`, then `npm run import:sqlite -- "data/library.sqlite"` **before the first app start**. The importer reads SQLite without modifying it and imports into an empty MySQL catalog. This PC's catalog has already been imported into MariaDB. If you skip import, the app builds a fresh catalog by scanning the configured image folders.
4. Double-click `Start.bat`. It installs Node packages when required packages are missing, builds the TypeScript browser controllers and shadcn interface, starts MariaDB in a hidden, loopback-only background process if needed, and opens `http://127.0.0.1:5057`. MariaDB can remain running until Windows shuts down; the next launch checks for it before starting another copy.

Start.bat keeps the local server available for Settings → Server → Restart server. The restart briefly pauses the web app and leaves MariaDB running. Launching `node server.ts` directly does not enable the in-app restart.





## Run with Docker Compose

Folio can also run as a local-only Docker Compose application on Windows (Docker Desktop) or Linux. The app and MariaDB run in separate containers; your image library is mounted read-only and the database and thumbnail data persist in named volumes.

See [Docker deployment](docs/deployment/docker.md) for setup, configuration, operations, and migration guidance.

To move the existing Windows MariaDB catalog, keep the Windows database running and the app stopped, then run `npm run export:windows-catalog` before following the **Existing Windows catalog migration** steps in the Docker guide. The Docker database name must match the Windows `DB_NAME`; the original Windows catalog remains untouched.

1. Copy `docker.env.example` to `docker.env`.
2. Set `FOLIO_LIBRARY_PATH` to the absolute path of your existing image folder and replace every example password/secret with a unique value.
3. Validate the configuration and start the stack:

   ```sh
   docker compose --env-file docker.env config --quiet
   docker compose --env-file docker.env up -d --build
   ```

4. Open [http://127.0.0.1:5057](http://127.0.0.1:5057) and sign in with `AUTH_PASSWORD`.

Stop the containers with `docker compose --env-file docker.env down`. This preserves the named data volumes; do not add `-v` unless you intentionally want to delete the database and app data.

## GitHub development workflow

Use `main` as the stable branch. Make changes on a separate feature, fix, or refactor branch and open a pull request to `main`.

GitHub Actions provides five repository workflows. The Folio Manager build is scoped to native-manager and Windows-launcher changes; the full-history secret scan is also scheduled weekly:

- **CI** runs for pull requests targeting `main`. It installs the exact lockfile dependencies with `npm ci` and runs `npm run check`. This is the authoritative full gate: strict (`noImplicitAny` and `strictNullChecks`) checks, regression tests, browser-controller compilation, the React/Vite build, and the shipped-asset performance comparison. Review the result in the pull request's **Checks** tab.
- **Runtime smoke tests** runs for pull requests targeting `main`. Its Linux MariaDB job creates disposable databases and a temporary image folder, starts the actual Express server, verifies indexing, palette generation and image delivery, exercises successful SQLite import and transaction rollback, and runs the Chromium browser matrix. Its Linux Docker job builds and starts the Compose stack, verifies the authenticated health boundary, and checks non-root execution, read-only storage, database network isolation, backup/restore and catalog path mapping. There is no Windows launcher/Explorer runtime job; those checks were removed in PR #150 after the Docker migration. This integration gate remains separate from `npm run check`.
- **Build and sync generated frontend assets** runs on branch pushes that change browser controllers, React UI sources, shared frontend types, their build configuration or package manifests. It runs `npm ci`, builds only the generated `static/js/` and `static/ui/` outputs, and commits those outputs when changed. It intentionally does not rerun the full test suite; the PR CI workflow performs full verification on the resulting PR head. Superseded same-branch asset builds are cancelled to prevent stale generated commits.
- **Folio Manager Build** runs for pull requests and pushes to `main` when the native manager, `server.ts`, Windows launchers, or this workflow change, plus manual dispatch. It compiles the native x64 Win32/C++ tray manager with MSVC on Windows, runs its Compose-status regression tests, verifies the executable icon, and uploads the `FolioManager-native-win-x64` artifact for 30 days. It does not build or deploy the web application.
- **Full-history secret scan** runs on pull requests to `main`, on pushes to `main` that change its workflow file, weekly on Mondays at 04:17 UTC, and on manual dispatch. It uses pinned Gitleaks 8.30.1 to scan the current files and every commit reachable from repository refs, with findings redacted.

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
- **Pre-push:** requires Node.js 24.15+, installed dependencies, and a passing `npm run check:update` (strict type checks plus the regression suite). It does not rebuild generated assets.
- **Formatting and line endings:** `.editorconfig` defines editor defaults; `.gitattributes` normalizes repository text to LF while retaining CRLF for `.bat` and `.cmd` files. Pull-request CI independently runs `git diff --check`.

To uninstall the hooks for this clone, run `git config --local --unset core.hooksPath` only when its value is `.githooks`.

**ChatGPT Web limitation:** commits made through the GitHub API or ChatGPT's GitHub integration do not execute this clone's local hooks. Do not report local hooks as having run for web-created commits. For those changes, use the existing `workflow_dispatch` option on the topic branch for CI and Runtime smoke tests before opening a PR when practical. If that is not available, use a draft PR as the verification surface and keep it draft until required checks pass.

The workflow matrix and rationale are documented in [Repository quality gates](docs/development/repository-quality-gates.md).

## Optional Windows tray manager

Folio Manager is a native Win32/C++ Windows system-tray companion. It can control either the existing Windows Start.bat installation or a Docker Compose deployment; it does not replace the Node.js web server or MariaDB.

### Build and download

The repository workflow .github/workflows/folio-manager-build.yml builds a native Windows x64 executable with MSVC and Windows system APIs. It does not bundle the .NET runtime, Electron, or another application runtime. After the workflow succeeds on main, download the FolioManager-native-win-x64 artifact from that GitHub Actions run. Git for Windows is needed for tray-based updates. Windows Start.bat mode also requires Node.js 24.15+ and a local MariaDB instance; Docker Compose mode requires Docker Desktop with Compose and does not require host-installed Node.js or MariaDB.

### First launch

1. Make sure the local GitHub Desktop checkout is on the latest main branch and that Start.bat, server.ts, and the .git folder are present.
2. If both compose.yaml and your local, untracked docker.env exist, a new manager installation defaults to Docker Compose mode; otherwise it defaults to Windows Start.bat mode. Existing runtime preferences are saved in settings.json.
3. Run FolioManager.exe. On first launch it copies itself to %LOCALAPPDATA%\Programs\Folio Manager and asks you to select the local repository checkout. A newer executable replaces the installed copy when launched. If the older manager is running, exit it from its tray menu before starting the new EXE.
4. By default, the manager registers itself to start at the current Windows user's sign-in and starts Folio automatically. Both preferences can be changed from the tray menu.
5. Right-click the Folio icon in the Windows notification area to Open, Start, Stop, Restart, Update from GitHub, view logs, change the checkout folder, switch Manage Docker Compose, create a database backup in Docker mode, or change startup preferences. In Docker mode, Stop and Exit affect only the app service; MariaDB and both named data volumes remain available.

The installed executable, settings.json, and logs are kept together under %LOCALAPPDATA%\Programs\Folio Manager\. Settings from earlier releases under %LOCALAPPDATA%\FolioManager\ are migrated on first launch. The manager's random local-control token remains local and is used only by Windows Start.bat mode; it is never sent to GitHub.

### Update and recovery behavior

Update from GitHub uses the local Git checkout and the user's existing Git for Windows/Git Credential Manager sign-in. It only updates a clean main branch whose origin points to this repository. It refuses uncommitted/untracked files, local-only commits, a different branch, or a different remote. It fetches and fast-forwards from origin/main. In Windows mode it reinstalls locked dependencies and runs npm run check:update; in Docker mode it rebuilds the app image with Compose. The manager waits for the app's Docker health check before reporting success. If validation or startup fails, it restores the previous commit and runtime. CI remains the authoritative full source and image-build verification gate.

In Windows mode, stopping or exiting Folio Manager requests graceful website shutdown and can terminate only the verified node.exe process reported by its private local endpoint; it does not recursively kill the process tree. In Docker mode it runs docker compose stop app only. It never stops MariaDB, deletes Docker volumes, or runs docker compose down -v. Original image folders, the MariaDB catalog, and thumbnail data are not part of the Git update.

To update the tray manager executable itself, exit the current tray instance, download the latest FolioManager.exe artifact, and launch it from Downloads. It copies itself into the per-user install folder, verifies the copy, and starts the updated executable. The tray manager's own build does not deploy the website.

## Image source and catalog

The app reads the source images in place. It does not rename, move, delete, or write to them. The MySQL catalog stores paths and metadata. WebP previews are cached under `data/thumbnails`; set `APP_DATA_DIR` to a persistent private folder when deploying.

The local app scans visible folders in bounded batches when it starts and when a folder is added, edited, or shown. The shared scan notification shows indeterminate progress while discovering files, then a measured processed/total bar for the current folder. It ignores symbolic links and keeps existing index rows if a scan encounters unreadable files. A separate bounded worker builds up to five representative OKLab palette colours per indexed image; the original source files remain read-only. Supported formats are JPG, JPEG, PNG, WebP, GIF, BMP, and AVIF.

## Deploy to Hostinger shared hosting

Hostinger Unlimited currently supports Node.js web apps and Express. Choose Node.js 24 in the app settings, create a MySQL database in hPanel, deploy the project, then set these environment variables in the app settings:

- `NODE_ENV=production`
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` — use a dedicated database account with only the privileges Folio needs; production startup rejects `root` and blank passwords
- `IMAGE_ROOT` — absolute path to the private server folder where you upload image files
- `APP_DATA_DIR` — persistent storage outside the deployment-managed `hbuilds` and `public_html` folders
- `AUTH_PASSWORD` — private library password (at least 16 characters)
- `SESSION_SECRET` — random secret with at least 32 characters

The images on `D:\D Drive` do not travel with the website. Upload a separate private copy to the server and add folders inside `IMAGE_ROOT` through **Libraries**. The hosted app rejects folder paths outside that root. Keep database credentials and image files out of public web folders and deployment archives.

Before uploading, run `npm run build` and include generated `static/js/` and `static/ui/` output. Browser controllers are emitted from `client/` TypeScript and React output from `ui/src/`; the host does not need TypeScript, Vite or Tailwind build tools at runtime. Do not upload `node_modules`, `.env`, or the local data directory in a ZIP; let Hostinger install server packages from `package-lock.json`. Hostinger stops an individual web request after 120 seconds and does not keep background workers running. Set up a scheduled Node.js cron job to run `scripts/index-batch.ts` once per minute, with the environment file loaded, for example:

```text
node --env-file=/path/to/private/app.env /path/to/deployed/app/scripts/index-batch.ts
```

Each run indexes up to 250 images, then performs up to five bounded colour analyses, and exits. Continue the job until indexing and visual analysis are both up to date. The analysis worker stores derived OKLab palette metadata in MariaDB, retries transient failures after 24 hours, and never writes to source images. A scan enumerates the selected folders, so use an image root sized for the storage and processing limits of your hosting plan.

Before sharing the site, enable HTTPS in Hostinger and keep `AUTH_PASSWORD` set. The production app refuses to start without the private image root, password, and session secret.

## Database import notes

The SQLite importer only works when the destination MySQL catalog has no sources or images. It refuses to replace a non-empty catalog. On Hostinger, imported Windows source paths will not exist; upload images to the server, then edit each folder path to its corresponding server path. The importer never changes the original SQLite file.

## Agent development capabilities

Repository development prompts are routed through the ten-skill preferred library before supplemental capabilities. Compatible agents must read `.agents/skills/preferred-development-router/SKILL.md` and `.development/skills/registry.json`; ChatGPT Web users should copy `.development/chatgpt/PROJECT-INSTRUCTIONS.md` into the relevant ChatGPT Project instructions. The registry selects skills by task rather than loading every skill. The existing Impeccable skill remains at `.agents/skills/impeccable/` and is not duplicated.

Install the curated Addy Osmani, ECC, Modern Web Guidance and Playwright CLI capabilities in the Windows checkout with:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\install-agent-capabilities.ps1
```

The installer copies selected skills into `.agents/skills/` and installs the Playwright CLI globally. Review and commit the resulting skill files and `skills-lock.json` if they should be shared with contributors. Ruflo remains an opt-in MCP runtime because its full initializer can add hooks, daemons and host configuration; see [Agent capabilities](docs/development/agent-capabilities.md) before enabling it.

**ChatGPT Web limitation:** repository files do not globally intercept ChatGPT prompts or install local tools. The Project instruction adapter applies inside the ChatGPT Project where it is installed. ChatGPT Web cannot execute local PowerShell, control a localhost browser or invoke a local Ruflo MCP server unless separately connected. See `.development/chatgpt/PROJECT-INSTRUCTIONS.md`.
