# Folio architecture audit and streamlined development plan

- **Status:** SOURCE / CONFIGURATION AUDIT COMPLETE — A1/A2/A3 COMPLETE (10K BASELINE) — A4 IN PROGRESS (PR #277 OWNER WINDOWS WATCHER ACCEPTANCE) — B1/B2/B3/B4 MERGED — PP1 10K BASELINE COMPLETE — PP2 BOUNDED INSPECTOR NEIGHBOR LOOKUPS COMPLETE (PR #387)
- **Requested:** 2026-12-04
- **Audited baseline:** main at 0bcf927c1d8e90a1dfb490d43f284d0ba0805294 (PR #270; A1/A2 completion reconciled 2026-12-05)
- **Scope:** Whole-application architecture, runtime/framework choices, browser/server boundaries, persistence, security, performance, deployment and contributor workflow.
- **Authority:** \`AGENTS.md\`, \`docs/DEVELOPMENT-CONTINUITY.md\`, \`docs/DEVELOPMENT-CHECKPOINT.md\`, \`docs/roadmap/MASTER-ROADMAP.md\`, \`PRODUCT.md\`, \`DESIGN.md\`, Docker readiness ADR-001, the component-system/motion plan and the existing TypeScript/test-quality plans.

## 1. Executive decision

**Keep Folio's current architecture. Improve its boundaries and operational discipline; do not rewrite the application around another framework.**

Folio is a private, filesystem-backed visual-reference application. Its defining requirements are local image-library access, large collections, a fast browsing interface, server-side authority, an independent indexing/analysis worker and straightforward self-hosted Docker deployment. It is not an SEO-led marketing website, a public multi-tenant SaaS, a distributed service platform or a browser-only application.

The current stack is a good match:

| Layer | Keep | Decision |
|---|---|---|
| Runtime | Node.js 26 LTS | Align the Docker, CI and contributor runtime on one supported major/minimum version. |
| Language | TypeScript | Keep native Node type stripping; extend strict checking rather than adding a runtime compiler. |
| HTTP server | Express 5 | Keep; modularize routers and middleware before considering a server replacement. |
| Main website | Nunjucks + HTMX + semantic HTML | Keep server-rendered HTML and hypermedia as the default application model. |
| Interactive UI | React 19 islands | Keep for genuinely stateful/complex client interactions; avoid expanding React to every simple control. |
| Shared components | One cross-renderer component contract | Continue the existing Web Components proof-of-concept plan; do not install a production library before it passes. |
| Build | Vite + Tailwind CSS 4 + TypeScript | Keep Vite for the React UI and current generated-asset flow. |
| Database | MariaDB + mysql2 + parameterized SQL | Keep raw SQL and its query control; add versioned schema migrations and least-privilege runtime users. |
| Background work | Separate Node worker + MariaDB-backed queues | Keep; do not add Redis/BullMQ or split into microservices without measured need. |
| Deployment | Docker Compose | Keep as the supported install, development integration and production deployment boundary. |
| Tests | Node test runner + real MariaDB/Chromium + Compose smoke | Keep; extend the high-value seams and real workload measurements. |

The key distinction is: **unify Folio's component language and engineering rules, not its rendering frameworks.** Nunjucks/HTMX and React have distinct jobs; both should consume the same design tokens, accessibility contract and shared primitives where the component proof of concept demonstrates a real benefit.

This plan is an architecture decision proposal and implementation register. It does not authorize public ingress, DNS/firewall changes, a data migration, or a broad application rewrite. No runtime dependencies or application source were changed by this audit.

## 2. Current architecture inspected

### Application and runtime

- The main process is an Express 5 application in \`server.ts\`. It serves Nunjucks pages and partials, receives HTMX requests, authenticates requests, performs catalogue queries and serves thumbnails/original media.
- Nunjucks templates are in \`views/\`; the main application shell loads the HTMX runtime, small first-paint scripts, TypeScript-generated browser controllers and the Vite-generated React island bundle.
- The React entrypoint mounts three widgets by data attribute and cleans up disconnected roots after HTMX swaps. These are small islands, not a second application router.
- The browser interaction coordinator in \`client/app.ts\` currently owns several feature lifecycles. Other functionality is already separated into focused client modules.
- Catalog, image processing, search, database and project code live under \`src/\`; the dedicated \`scripts/index-worker.ts\` process handles indexing and palette analysis.
- The application, worker and MariaDB run as separate Compose services. The worker waits for app health/schema initialization before processing. Original images are mounted read-only; generated application data lives in a named volume.
- Compose publishes the app only on host loopback. MariaDB has no published host port. Containers run non-root with read-only root filesystems, dropped capabilities and no-new-privileges.

### Persistence and background processing

- MariaDB access uses mysql2 connection pools and parameterized queries. Dynamic sort expressions are selected from a fixed allowlist rather than accepted directly from user input.
- Draft PR #317 implements a versioned current-schema SQL baseline, checksum ledger, MariaDB advisory lock and one-shot Compose migration service. `server.ts` no longer executes schema DDL during normal startup; after the migration service completes it only seeds the configured source and missing scan state.
- Empty databases receive the baseline. A fully current schema without a ledger is adopted by recording a marker only. Known legacy Folio schema variants are upgraded through an explicit additive allowlist that preserves the former preview-metadata rescan and project-image order backfill. Partial or unrelated schemas fail closed. The owner’s actual database volume has not been directly inspected.
- Exact draft PR #317 head `3ee64da981ff738ccf318a8f725cb16e620a825a` passed application CI, MariaDB/Chromium, Docker Compose smoke, full-history secret scan and advisory TypeScript lint; merge remains pending.
- The migrator, app and worker still use the existing shared application DB credential in this first B1/B2 slice. Separate least-privilege migrator/app/worker identities and grants remain B3; do not describe the database role boundary as complete yet.
- Folder scans and visual-analysis work are persisted in MariaDB and processed by the separate worker. This is an appropriate amount of infrastructure for the current product.

### Build, tests and deployment

- One root npm manifest and package lock manage the project; a monorepo/workspace split is not justified.
- Node's native TypeScript execution is used for server-side source; TypeScript checks and Vite/tsc build browser assets.
- Client and React UI output is generated into \`static/js/\` and \`static/ui/\`. Source remains in \`client/\` and \`ui/src/\`; generated files are not hand-edited.
- The check pipeline runs type checks, browser-client compilation, Node tests and the UI build. CI also compares asset-size proxies, validates Compose, starts MariaDB/Chromium and exercises Docker Compose.
- Dependabot already checks npm packages, GitHub Actions and Docker images weekly. A full-history secret scan and a private vulnerability-reporting policy are present.
- The normal Compose deployment is loopback-only. The Caddy ingress proposal in ADR-001 remains Proposed and is a separate acceptance gate.

## 3. Main findings

### Things Folio is already doing well

1. **Appropriate rendering split.** Nunjucks/HTMX keeps server routes, forms, authorization and HTML responses authoritative. React is limited to a small number of islands. This reduces client bundle/state complexity without preventing richer UI.
2. **Good filesystem trust boundary.** Production source paths are confined below the mounted image root; image paths are resolved and checked against the real source root; original files are read-only; there are no general-purpose image uploads.
3. **Sound basic HTTP hardening.** Express disables the identifying header, Helmet supplies a restrictive CSP and referrer policy, body size is bounded, login has a rate limiter, mutating forms use CSRF tokens, cookies are HttpOnly/SameSite and production validates required secrets.
4. **Strong container baseline.** Non-root services, read-only root filesystems, no-new-privileges, capability drops, private DB network, loopback-only published port and a read-only original-image mount are all appropriate.
5. **Separation of expensive work.** Indexing and visual analysis are moved out of the HTTP process into a separate worker.
6. **Reproducible dependency installation and CI.** npm lockfile, npm ci, pinned GitHub Actions references, browser/runtime integration checks and Dependabot are already in place.
7. **No evidence justifies microservices or a distributed queue.** The current app/worker/database split is enough; extra brokers and service boundaries would add operational cost.

### Highest-value improvement opportunities

| Priority | Finding | Why it matters | Planned response |
|---|---|---|---|
| P0 security | Authenticated thumbnail responses previously used public cache directives on warm and newly generated WebP previews. | A future shared proxy/CDN could store private previews; deployment remains loopback-only. | Complete in PR #270: both branches use private, max-age=31536000, immutable. MariaDB/Chromium proves anonymous redirect, login, fresh/warm hit, stable ETag and conditional 304; original-media revalidation and unavailable-preview no-store remain unchanged. |
| P1 database/security | Schema DDL runs during app startup; app and worker share DB credentials. | The runtime identity has more authority than request handling and background processing need. It also makes future schema changes harder to review and sequence. | Add a versioned MariaDB migration runner and a one-shot migration service; give app and worker separate least-privilege accounts. |
| P1 runtime consistency | Before PR #266, Docker used floating Node 26 tags while CI, package engines and local hooks still accepted Node 24. | Different majors can hide runtime/API compatibility differences. | Complete in PR #266: root .nvmrc pins Node.js 26.14.0; package engines/types, CI, generated-asset/POC workflows, both Docker stages and local pre-push checks use the same runtime. Exact-head CI, MariaDB/Chromium + Docker, secret scan, POC and generated-asset checks passed. |
| P1 maintainability | \`server.ts\` is approximately 1,113 lines; \`client/app.ts\` approximately 2,208 lines; \`src/projects/projects.ts\` approximately 777 lines. | Large mixed-responsibility files make changes harder to isolate, review and delegate to coding agents. | Extract feature-owned Express routers/services and browser controllers incrementally, without changing route or HTMX contracts. |
| P1 performance evidence | The performance baseline is dated 2026-11-24 and explicitly has no measured LCP, INP, CLS, TTFB, query or image timings. | Asset compression estimates are useful, but they do not reveal actual first-view transfer, large-library query costs or user-perceived latency. | Add a repeatable disposable large-catalog browser/server benchmark before tuning. |
| P1 frontend payload | Current tracked raw assets include a 4,001,808-byte Material Symbols font and a 345,419-byte React UI bundle. | These are obvious measurement candidates, but raw bytes alone do not prove transfer cost or route impact. | Record Brotli/gzip and actual network waterfall; then subset icons or split/reduce UI payload only if a measurable gain exists. |
| P1 developer experience | There is no dedicated development Compose overlay/hot-reload workflow. | Editing source and rebuilding the production image can create unnecessary iteration friction. | Add an opt-in Docker development profile with source mounts and watched server/client/UI builds, keeping the default production Compose path unchanged. |
| P2 TypeScript | Some legacy catch-all compiler settings remain less strict, while focused strict projects already exist. | Inconsistent strictness weakens autocomplete and lets unsafe boundaries survive in files outside strict slices. | Expand strict compiler coverage by module; do not perform a broad annotation-only rewrite. |
| P2 UI governance | \`ui/components.json\` is shadcn-compatible, but the app has native HTML controls, Nunjucks macros and React wrappers. | Without an explicit component contract, the same control can drift in markup, styling, keyboard behavior and animation. | Continue the existing shared Web Component POC and select one system only after cross-renderer evidence. |
| P2 tests | The main runtime smoke suite is very large and some source modules own multiple concerns. | It is slower to navigate and debug when a test failure spans unrelated flows. | Split fixtures/helpers and logical suites while retaining the real end-to-end journeys and coverage. |
| P2 static delivery | Assets use stable filenames with manually versioned query strings. | Manual cache-key updates are easy to miss and complicate long-lived immutable caching. | Consider content-hashed filenames or generated manifest/versioning after measuring cache behavior. |

File-size values above are exact tracked raw bytes at the audited commit. They are not gzip/Brotli wire sizes or browser timing measurements.

## 4. Framework and technology options considered

The choice is based on Folio's requirements, not download rankings alone. Popularity is useful for ecosystem health; it is not a sufficient reason to introduce a rewrite.

### Server and full-stack frameworks

| Option | Strength | Fit for Folio | Decision |
|---|---|---|---|
| Express 5 | Small, familiar Node HTTP layer; existing middleware and route contracts already work. | Excellent fit for the existing Nunjucks/HTMX application and filesystem/database integration. | **Keep.** Modularize the existing app. |
| Fastify 5 | High-throughput routing, JSON Schema validation and response serialization. | Strong alternative for a JSON API-heavy service. Folio is primarily server-rendered HTML and already has explicit validation/query code; no measured HTTP bottleneck justifies porting routes/plugins. | Do not migrate now. Reconsider only if load tests show Express is a material bottleneck. |
| Hono | Small web-standard framework with adapters for several runtimes. | Attractive for edge/serverless APIs, but Folio depends on Node filesystem access, Sharp, MariaDB and a long-running worker. | Do not adopt. |
| NestJS | Modules, dependency injection, guards and convention-heavy enterprise structure. | More framework ceremony than this compact self-hosted application needs. | Do not adopt. |
| Next.js App Router | React Server Components, client components, streaming, routing and full-stack conventions. | Would move most Nunjucks routes and HTMX interactions into a new React application model. It does not remove the need for the worker or filesystem security boundaries. | No rewrite. |
| TanStack Start | Stable full-stack React framework, type-safe routing, SSR, streaming and server functions. | Good React-first alternative for a greenfield application; migration cost is not justified while Nunjucks/HTMX already meets the use case. | No rewrite. |
| SvelteKit | Productive SSR framework and Node adapter. | Viable for a new Svelte product, but would introduce another UI framework and rewrite the existing UI. | No rewrite. |
| Astro | Excellent content-first site framework. | Folio is an application/workspace, not a content/marketing site. | Not a fit. |

### Browser rendering and component systems

| Option | Strength | Fit for Folio | Decision |
|---|---|---|---|
| Nunjucks + HTMX + semantic HTML | Server owns state and HTML; progressive enhancement and partial responses. | Excellent for routes, forms, settings, navigation and server-authoritative CRUD. | **Keep as the primary page model.** |
| React 19 | Rich local state and composable client interactions. | Useful for gallery/inspector experiences where client-side coordination genuinely earns its cost. Three current widgets are small islands. | **Keep as the interactive layer, not as the page default.** |
| Web Components / Web Awesome | Same custom-element API can be used from regular HTML/Nunjucks and React; supports shared tags across rendering boundaries. | Best first candidate for the existing one-component-system objective. Shadow DOM styling, form association, theme tokens, accessibility, bundle and maintenance are still POC acceptance criteria. | **POC only; not selected for production yet.** Follow the component-system plan. |
| shadcn/ui + Base UI | Strong React-first component composition, accessible primitives and agent-oriented registry/skill workflow. | A serious alternative if Folio deliberately becomes React-first, but components cannot be consumed directly as the same implementation in Nunjucks. | Keep as the comparison/fallback, not a second production system. |
| Radix UI / React Aria | High-quality React primitives, accessibility behavior and composable APIs. | Valuable inside React but does not solve the shared Nunjucks/React contract on its own. | Do not add alongside another primitive library. |
| MUI / Ant Design / Mantine / Chakra | Broad React component catalogues and mature ecosystems. | More opinionated visual systems and React-only implementation; replacing Folio's bespoke neutral design would create extensive theme and markup work. | Not selected. |

**Component selection gate:** the existing component plan owns the Web Awesome proof of concept. It must demonstrate Nunjucks HTML, React 19, HTMX swaps, form submit/CSRF behavior, Shadow DOM theming, keyboard/focus, reduced motion, touch sizing, license/premium boundaries, package payload and agent guidance. Do not mix Web Awesome and shadcn/Base UI in production. If Web Awesome fails a material requirement, compare a deliberately React-first model rather than introducing two libraries.

### Database and data-access choices

| Option | Strength | Fit for Folio | Decision |
|---|---|---|---|
| MariaDB + mysql2 + parameterized SQL | Direct control of queries and indexes, mature pool, minimal abstraction. | Good fit for large catalogue filters, joins, file metadata, palette search and durable worker queues. | **Keep.** |
| Kysely | Type-safe SQL query builder; uses mysql2 for MySQL dialect. | Worth reconsidering if typed query composition becomes a recurring maintenance problem. It would not remove the need to understand SQL or index query plans. | No immediate dependency. |
| Drizzle ORM | TypeScript schema definitions and generated/applied SQL migrations; supports mysql2. | Could combine typed table access and migration tooling, but it introduces an ORM and a second representation of schema/query intent. | Do not add just to solve startup DDL; first implement a small explicit migration runner. Re-evaluate if the schema becomes substantially more complex. |
| Prisma | Generated client and model-based developer experience. | More abstraction and client tooling than the current SQL-first catalogue needs; potential portability/generation overhead without a demonstrated return. | Not selected. |
| MariaDB Node.js Connector | First-party database connector with pooling and promise API. | Plausible alternative, but replacing a working mysql2 integration would be churn without an established compatibility or benchmark advantage. | Keep mysql2. |

**No new broker or ORM is required.** Keep the relational catalogue and DB-backed worker queues. Do not add Redis, BullMQ, GraphQL, an event bus or a repository abstraction for every query. Introduce a narrow data-access boundary when it helps a real test or module separation.

### Build, validation and test tooling

- Keep npm and the committed package lock; one application does not need npm workspaces.
- Keep TypeScript, native Node type stripping and Vite. Node's runtime type stripping is not a type checker; the CI type-check remains mandatory.
- Pilot Biome only for supported JS/TS/TSX/JSON/CSS surfaces. Do not let an experimental HTML formatter rewrite Nunjucks templates; template formatting must preserve Nunjucks control syntax.
- Keep Node's built-in test runner for fast domain/server tests and the existing Playwright Chromium coverage for real browser behavior. Do not add Vitest/Jest solely because they are popular.
- Keep the existing MariaDB + Docker Compose runtime workflow. A future migration runner, auth hardening and component system must be proven against disposable MariaDB/Chromium fixtures.
- Dependabot already covers npm, Actions and Docker updates. Add CodeQL (JavaScript/TypeScript and GitHub Actions) or enable GitHub's supported default setup; avoid duplicating multiple overlapping scanners without an identified gap.

## 5. Recommended target boundaries

The existing runtime should remain recognizable. Improve responsibility boundaries in place:

### Server

- Keep a small composition root that configures Express, middleware, routers, static assets, health and shutdown.
- Put HTTP concerns under a clear \`src/http/\` boundary: route modules, request parsing/validation, auth/CSRF/rate-limit middleware and error handling.
- Keep catalogue, image-processing, project and database business logic in their owning \`src/\` modules. Route handlers should orchestrate these functions, not contain all business rules.
- Split project HTTP routes from project service/data operations when the existing module is next changed; do not split a file solely to hit a line-count target.
- Keep route names, HTML/HTMX response shapes, session behavior, CSRF tokens, redirects and focus/notification contracts stable during structural refactors.

### Browser

- Keep one application entrypoint but make it a thin feature coordinator.
- Extract feature-owned controllers for the shell/sidebar, gallery, inspector, project workspace, source manager and dialogs as they are worked on. Notifications and other already focused modules remain separate.
- Each feature owns its initialization, event handlers and cleanup. HTMX swaps/history restoration must never double-bind listeners or leave disconnected UI roots alive.
- Reuse pure state/geometry/navigation helpers. Do not introduce a client router or global state library for behavior already owned by the server.
- React islands remain mounted only where they add value; the shared component system must not create duplicate state owners for the same control.

### Persistence and background processing

- Move schema changes out of normal app startup and into a versioned, ordered migration command. **Implemented in draft PR #317:** the app only seeds data after Compose's one-shot migrator completes.
- The current SQL baseline preserves the existing live schema definitions without destructive conversion. Empty databases receive the baseline; fully current existing databases are adopted without rewriting tables or catalog rows; partial/unknown schemas fail closed.
- Track applied migration IDs/checksums; prevent concurrent migration execution with a MariaDB advisory lock; fail startup clearly if migrations do not complete. **Implemented in draft PR #317**, including duplicate-run, adoption, checksum-drift, interrupted-rerun and partial-schema MariaDB coverage.
- Run migrations as a one-shot Compose service before app/worker startup. **The migrator still uses the existing shared DB account in B1/B2; the separate migration identity remains B3.**
- Give the app and worker separate database accounts. Grant only the table operations each service needs; do not use database root from either service. Keep credentials service-scoped and preserve current backup/restore procedures. **Not yet implemented — B3.**
- Keep worker queues in MariaDB. Measure idle query rate, batch duration, queue age, memory and CPU before changing the current polling interval or introducing a broker.
- Keep original images read-only and generated thumbnails/catalog state in application-owned storage.

## 6. Security decisions and release gates

### Current security posture

The existing code already has useful protections: restrictive CSP, autoescaped Nunjucks, bounded URL-encoded body size, timing-safe password comparison, CSRF validation, login rate limiting, HttpOnly/SameSite cookies, path realpath checks and a Docker isolation baseline. The source review did not establish a confirmed path-traversal or SQL-injection vulnerability in the inspected flows.

The following changes are recommended before any public exposure:

1. **Private cache semantics — COMPLETE (PR #270):** both authenticated WebP thumbnail response branches use private, max-age=31536000, immutable. The original-media revalidation and unavailable-preview no-store policies remain distinct. MariaDB/Chromium covers anonymous redirect, authenticated login, fresh/warm preview, ETag stability and conditional 304. Configure any future shared proxy to bypass authenticated HTML, HTMX, thumbnails and originals.
2. **Database privilege separation:** remove app-startup DDL and separate migrator, app and worker database identities. Test the app and worker with their actual restricted grants.
3. **TLS and proxy boundary:** keep public ingress disabled until ADR-001 is explicitly accepted and fully implemented. Under TLS, set Secure cookies; trust only the exact approved proxy address; reject untrusted forwarded headers/Host values; do not use trust-proxy true for every hop.
4. **Remote identity:** the shared single-password gate is suitable for the current single-owner loopback deployment, but it is not a preferred long-term internet-facing identity system. Before public availability, add an approved identity layer with MFA (for example, a maintained OIDC/Access gateway) or another explicitly accepted control. Keep authorization at the app boundary too.
5. **Request and compute limits:** keep login throttling and add measured limits for expensive search, image preview and media work at the ingress/application boundary. Bound thumbnail/Sharp resource use, worker concurrency and container memory/CPU after benchmarking large and malformed image fixtures.
6. **Supply chain:** retain Dependabot and the full-history secret scan; add CodeQL for JavaScript/TypeScript and Actions, plus a release-time production-dependency/container image vulnerability check. Pin base image digests and update them through reviewed automation. Produce an SBOM/provenance record before publishing release images.
7. **Recovery:** no public rollout before database, original-library, secrets and proxy certificate/CA recovery steps have been rehearsed on a clean host. Keep the original library read-only.

This was a source/configuration review, not a penetration test. The security-audit skill requires target-controlled tests/builds to run in a restrictive OS sandbox; that execution environment was not available here. Consequently no exploit probe, local app process, dependency installation, browser test or image-fuzz run was performed. The items above are recommendations and validation requirements, not claims that tests passed.

## 7. Performance measurement and decisions

Do not optimize by guessing. The existing 2026-11-24 asset baseline is useful but does not include real LCP/INP/CLS, TTFB, query timing, image decode timing or a large real catalogue benchmark.

### Baseline to capture

Use a disposable, deterministic library fixture with a documented number of folders/images and representative JPEG, PNG, WebP, SVG and large supported files. Never run load, fuzz or benchmark work against the owner's original library or production database.

Capture:

- Desktop, tablet and mobile first navigation, warm navigation and the initial gallery viewport.
- Actual request waterfall and transfer size for fonts, CSS, controller JS and React UI JS; raw, gzip and Brotli values remain supplementary.
- LCP, INP and CLS under the same browser, viewport, theme and fixture.
- Gallery server TTFB, search/filter latency, SQL query duration/count and page-size behavior.
- First visible thumbnail, scroll-loaded thumbnails, inspector open/next/previous, project add/remove and notification updates.
- Worker queue age, idle database polling rate, batch throughput, memory and CPU while indexing and analyzing a large fixture.

Use the performance targets already recorded in the project as goals, not claims: LCP ≤ 2.5s, INP ≤ 200ms and CLS ≤ 0.1.

### Optimization order after measurement

1. Inspect the current 4,001,808-byte Material Symbols font. Determine actual browser transfer, used glyph set and cache reuse. If material, generate a local subset or use a compact local SVG symbol set; do not introduce an external icon/font request.
2. Inspect the 345,419-byte React UI bundle and 110,031-byte main browser controller output. Measure compressed size and route usage. Use code splitting or reduce runtime duplication only where the first-view waterfall shows a benefit.
3. Inspect gallery SQL plans and indexes with the fixture at increasing catalogue sizes. Fix demonstrated scans/sorts/N+1 behavior before adding caches.
4. Measure lazy thumbnail decode latency and worker pressure. If request-time thumbnail generation hurts interaction latency, move it to a bounded worker queue without changing image IDs or cache semantics.
5. Tune worker polling/batch/concurrency and add container memory/CPU caps based on sustained fixture tests, not arbitrary guessed limits.
6. Add content-hashed asset names or a generated asset manifest if it simplifies cache busting and supports long-lived immutable static caching safely.

Do not introduce Redis, a CDN dependency, edge rendering, service workers, image object storage or a new rendering framework as a speculative performance fix.

## 8. Streamlined contributor workflow

The development environment should be as easy to reproduce as production, without making the production Compose file unsafe or adding a Windows-native runtime.

1. **One Node version — COMPLETE (PR #266):** .nvmrc pins Node.js 26.14.0; package engines are >=26.14.0 <27, @types/node is on 26.x, Node workflows read .nvmrc, both Docker stages use node:26.14.0-bookworm-slim, and the local pre-push check reads the same file. Exact-head CI, MariaDB/Chromium + Docker, secret scan, Web Awesome POC and generated-asset verification passed.
2. **One install command:** keep \`npm ci\` as the reproducible dependency installation and avoid multiple lockfiles/package managers.
3. **Fast source loop:** create \`compose.dev.yaml\` or an equivalent opt-in Compose development profile. It should use a development image with dev dependencies, mount only source/config files, run the server in watch mode and rebuild client/UI assets on changes. Do not mount the original library writable, publish MariaDB, or weaken the default Compose profile.
4. **Keep production-like integration:** use the same MariaDB major and worker process in development as the CI/runtime fixture. Keep app auth/test settings explicit and local-only in the dev profile.
5. **Clear check tiers:** expose a fast type/lint/unit check and a full check that includes client/UI builds, Node tests, Chromium/MariaDB and Docker smoke. PR CI remains authoritative; generated assets are built from source and never hand-edited.
6. **Formatting/lint pilot:** test Biome on representative TypeScript/TSX/JSON/CSS modules and assess lint value/false positives. Do not mass-format the repository or apply its experimental HTML formatting to Nunjucks templates. Make it required only after a clean, low-noise baseline.
7. **Agent-ready module boundaries:** keep project router/skill/roadmap files authoritative; provide small feature-level entrypoints and stable contracts. Do not create an AGENTS/CONTEXT file in every folder.
8. **Readable integration tests:** split the large runtime-smoke file into feature-oriented suites and shared fixtures while preserving the same disposable MariaDB/Chromium and Docker acceptance coverage.

## 9. Ordered implementation plan

The following tasks are deliberately incremental. Every code task must be test-first, preserve the existing public behavior, run the relevant strict typecheck and the complete required GitHub checks on its exact PR head, and update checkpoint/roadmap only when evidence supports a status change.

### Workstream A — immediate, low-risk foundations

1. [x] **A1: align Node versions — COMPLETE (PR #266).** Exact Node.js 26.14.0 is pinned through .nvmrc; package engines/types, CI, generated-asset workflow, Web Awesome POC, Docker image and local pre-push check are aligned. CI #47479008118, MariaDB/Chromium + Docker #47479008148, secret scan #47479008190, POC #47479008297 and generated assets #47478776561 passed.
2. [x] **A2: private thumbnail cache — COMPLETE (PR #270).** Both WebP response branches use private, max-age=31536000, immutable. The test-only MariaDB/Chromium run #47479696797 proved the failing-before public header after anonymous redirect and login; final exact-head CI #47479904589, MariaDB/Chromium + Docker #47479904614 and secret scan #47479904678 passed. ETag/304 and the one-year private browser cache are retained.
3. [x] **A3: record a current asset/runtime baseline — 10K BASELINE COMPLETE (2026-12-05).** Successful disposable run [#47498777686](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47498777686), implementation head `512c5083b2b5489054828941ac42c82f8cbe08f1`, artifact [#15924051870](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47498777686/artifacts/15924051870). The inspected report records all 13 MariaDB query plans and p50/p95 cases, six Chromium viewport/theme profiles, preview timings, a completed 24/24 real worker fixture, environment metadata and shipped-asset comparison. No owner data was used. The 100k/500k tiers remain opt-in stress runs and were not run; this completes the default 10k baseline, not large-scale capacity validation.
4. [ ] **A4: pilot fast contributor checks — IN PROGRESS (PR #276).** The existing strict TypeScript and Node-test path is named `check:fast` and remains aliased as `check:update`; the complete typecheck/client build/test/UI build path is named `check:full` and remains aliased as `check`. The local pre-push hook and PR CI use the explicit names. A pinned Biome 2.6.10 lint-only pilot is scoped to first-party TypeScript; formatting and assists are disabled, Nunjucks templates and generated assets are excluded, and its workflow is advisory rather than a required check. The explicit development Compose overlay contract and smoke gate are documented in [compose-development-overlay-design.md](../../development/compose-development-overlay-design.md); no overlay file is enabled. Keep A4 in progress until exact-head checks pass and the Biome diagnostics are reviewed; do not enable a Compose overlay until its required smoke tests are executable and green.

### Workstream B — safe persistence boundary

5. [x] **B1: specify current schema and migration bootstrap — MERGED — VERIFIED (PR #317, main commit `21fd6b95df5f915cb84c953cb0429fc5434a6989`).** The SQL baseline captures all eight existing application tables. Empty databases receive it; a fully current existing schema is adopted without rewriting tables or catalog rows; known prior Folio schema variants receive the same additive column/table upgrades as the former initializer; unrelated/partial schemas fail closed.
6. [x] **B2: implement migration ledger and lock — MERGED — VERIFIED (PR #317, main commit `21fd6b95df5f915cb84c953cb0429fc5434a6989`).** A SHA-256 ledger, MariaDB `GET_LOCK`/`RELEASE_LOCK`, one-shot Compose service, DDL-free normal app startup, interrupted-run recovery and explicit startup dependency are covered by disposable MariaDB and Docker runtime checks. Exact PR head `3ee64da981ff738ccf318a8f725cb16e620a825a` passed all five verification gates, and GitHub confirmed the squash merge to main as `21fd6b95df5f915cb84c953cb0429fc5434a6989`.
7. [x] **B3: split database identities — MERGED — VERIFIED (PR #318, main commit `a4bb9da1947763642ce9192ca67678ec2257d521`).** Three role-specific credentials and least-privilege table grants are reconciled before runtime startup. Exact-head application CI, MariaDB/Chromium, Docker Compose smoke, full-history secret scan and advisory Biome passed on `479a877b7a75cb81c88fc827eef009cbd1266fa7`.
8. [x] **B4: preserve recoverability — MERGED — VERIFIED in PR #319, squash commit `1f8c36921d841d699fcfa559c3476a6eede65679` from exact head `a03f4fa8624bd9a368f577b25cc1321b0d8e0077`.** The dedicated [migration recovery workflow](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47750293096) used a unique disposable Compose project to back up a recognized legacy schema, migrate and verify catalog preservation/scan reset/project ordering, restore the legacy backup, re-migrate, then create and restore a post-migration backup after deliberate mutation. Both safety backups, SHA-256, metadata format, restrictive file modes and unconditional cleanup passed. Exact-head application CI #47750293017, MariaDB/Chromium + Docker Compose runtime #47750293061, full-history secret scan #47750293189 and advisory Biome #47750293043 also passed. Do not rerun retired legacy catalog import/export/remap or use owner data.

### Workstream C — architecture seams

9. [ ] **C1: further server-route modularization — DEFERRED by product priority.** The login/logout route and shared session/flash/CSRF middleware slice is MERGED — VERIFIED in [PR #321](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/321), squash commit `c5e2623b2c56d3a45322970488d0b1da6e7495f6`. Preserve that implementation. Do not continue extracting routes until the user reprioritizes modularization; current focus is UI/UX and animation work.
10. [ ] **C2: modularize the browser coordinator — DEFERRED.** Retain the current controller architecture until UI/UX priorities are complete or the user reprioritizes this work.
11. [ ] **C3: separate project HTTP/service responsibilities — DEFERRED.** Preserve existing transaction, sorting, membership and reorder contracts; defer module-boundary refactoring.
12. [ ] **C4: expand strict TypeScript coverage — DEFERRED behind UI/UX work.** Do not broaden backend modularization or strict-project coverage until the user reprioritizes the architecture workstream.
13. [ ] **C5: split runtime-smoke test suites.** Extract named fixtures/helpers and feature suites without weakening the full MariaDB/Chromium/Docker integration journey.

### Workstream D — shared UI and interaction

14. [ ] **D1: complete the existing component-system POC.** Follow \`2026-12-04-folio-animate-ui-motion-audit.md\` and the unified component roadmap. Evaluate Web Awesome first for Nunjucks + React + HTMX; test theme, forms, keyboard, reduced motion, payload, build and licensing. Use the React-first Base UI/shadcn fallback only if a material requirement fails.
15. [ ] **D2: record the component ADR.** Select exactly one production component runtime/API. Do not mix Web Awesome and shadcn/Base UI as competing implementations. Maintain both renderers, shared tokens and one keyboard/accessibility/motion contract.
16. [ ] **D3: migrate component-by-component.** Start with shared controls and overlays, then gallery/project/settings surfaces. Keep custom, purpose-built masonry and image presentation where generic UI libraries add no value.

### Workstream E — hardening, performance and public deployment

17. [ ] **E1: enable static analysis and release checks.** Add CodeQL for TS/JS and Actions or enable supported default setup; retain Dependabot/history scan; add production dependency/container image scanning and SBOM/provenance at release.
18. [ ] **E2: measured image/search/worker optimization.** Tune font, JS, SQL indexes, thumbnail processing and queue polling only against recorded benchmark bottlenecks.
19. [ ] **E3: run service resource acceptance.** Set worker/app CPU and memory budgets, file/Sharp processing bounds, request timeouts and route-specific limits based on fixture load and malformed-file tests.
20. [x] **E4: replace owner sign-off with AI-led automated acceptance — POLICY RECONCILED (2026-12-07).** The master redesign Phase 5 uses automated Node/Chromium, responsive, keyboard/focus, touch-target contract and exact-head CI coverage. Physical-device and live screen-reader behavior remain not automatically verified and are non-blocking; no routine owner sign-off is required.
21. [ ] **E5: review ADR-001.** Explicitly accept or revise the ingress and secrets proposal for the actual public-domain target. No host ports, DNS or public ingress are enabled merely because this plan exists.
22. [ ] **E6: finish Docker readiness Phases 3–6.** Complete ingress/TLS/identity, encrypted durability/recovery, immutable release images and operational runbooks. Pass a clean-host restore and public-readiness review before exposing the app.

## 10. Explicit non-goals

- No full migration to Next.js, TanStack Start, SvelteKit, Astro, NestJS, Fastify or Hono.
- No replacing Nunjucks/HTMX with React, and no removing React from the project.
- No second production component framework, no blanket Animate UI conversion and no animation dependency without a measured use case.
- No ORM, Redis, BullMQ, Kafka, GraphQL, microservice decomposition or Kubernetes adoption without a demonstrated requirement.
- No changes to original image files or write access to the original image mount.
- No one-time legacy catalog migration tooling; the owner confirmed the legacy catalog cutover complete.
- No public ingress, DNS, host firewall, TLS or secrets deployment until ADR-001 and all readiness gates are accepted.
- No claim of real-device, browser-performance or penetration-test verification from a source-only review.

## 11. Review, validation and exit criteria

This audit inspected the live recursive GitHub tree (632 tracked entries), repository guidance, roadmap/checkpoint, framework/dependency manifests and lockfile, Compose/Docker/workflows, server and worker entrypoints, security/session/path handling, schema initialization, key client/UI entrypoints, templates, static asset sizes and current test structure. It also compared official documentation for Node release support, Express, Fastify, HTMX, Next.js, TanStack Start, SvelteKit, Biome, database query tooling and GitHub CodeQL.

The following checks were **not** performed in the original source-audit environment: running Folio, installing dependencies, executing tests/builds, browser interaction, Lighthouse, DB EXPLAIN/load testing, image fuzzing, dynamic security scanning or a full pen test. Treat those as unverified until the relevant isolated GitHub Actions workflow or authorized test environment provides evidence. Owner-device acceptance is optional, not a delivery gate.

The audit is complete when the recommended architecture and decision rationale are clear. Implementation tasks are complete only when their own tests and required exact-head PR gates pass. Public production readiness remains governed by the Docker readiness security, host-network and data-safety gates; this AI-led development policy does not bypass those objective requirements.

## 12. Official references reviewed

These sources informed the technology comparison. They are reference material, not a mandate to adopt every product.

### Runtime and server

- [Node.js release schedule](https://github.com/nodejs/Release) and [Node.js v26.13.0 release](https://nodejs.org/en/blog/release/v26.13.0) — supported-major/LTS planning.
- [Express production performance best practices](https://expressjs.com/en/advanced/best-practice-performance/) and [security best practices](https://expressjs.com/en/advanced/best-practice-security/) — keep the existing server hardened rather than assume a framework swap solves production concerns.
- [Fastify validation and serialization](https://fastify.dev/docs/latest/Reference/Validation-and-Serialization/) — strongest reason to consider Fastify if Folio becomes a schema-driven JSON API.

### Rendering frameworks and UI

- [HTMX hypermedia-driven applications](https://htmx.org/essays/hypermedia-driven-applications/) — the existing server-driven HTML architecture.
- [Next.js App Router](https://nextjs.org/docs/app) — React-first server/client component alternative considered.
- [TanStack Start](https://tanstack.com/start/latest/docs/framework/react/overview) — full-stack React alternative considered.
- [SvelteKit](https://svelte.dev/docs/kit/introduction) and [adapter-node](https://svelte.dev/docs/kit/adapter-node) — server-rendered alternative considered.
- [Web Awesome framework support](https://webawesome.com/docs/) and [Web Awesome Agent Skills](https://webawesome.com/docs/resources/agent-skills) — current component-system POC candidate; compatibility and Shadow DOM theming still require direct proof.
- [shadcn/ui Base UI](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default) and [Base UI](https://base-ui.com/react/overview/about) — React-first component alternative.
- [Biome supported languages](https://biomejs.dev/internals/language-support/) — formatter/linter pilot boundary; do not apply unsupported HTML formatting to Nunjucks.

### Database, build and supply chain

- [Kysely](https://kysely.dev/) and its [MySQL dialect](https://github.com/kysely-org/kysely/tree/master/src/dialect/mysql) — typed SQL query-builder option.
- [Drizzle ORM migrations](https://orm.drizzle.team/docs/migrations) and [MySQL driver](https://orm.drizzle.team/docs/get-started/mysql-new) — schema/query abstraction option considered, not selected for the initial migration-runner work.
- [GitHub CodeQL supported languages](https://codeql.github.com/docs/codeql-overview/supported-languages-and-frameworks/) and [default setup](https://docs.github.com/en/code-security/code-scanning/enabling-code-scanning/configuring-default-setup-for-code-scanning) — focused static-analysis option for JavaScript/TypeScript and GitHub Actions.

## 13. Focused security and performance audit — source evidence and acceptance plan

> Focused follow-up review and roadmap expansion: 2026-12-05.

This section deepens the security/performance recommendations against the actual implementation at the audited baseline. It supersedes generic advice where it gives a more precise Folio-specific acceptance test. Findings below distinguish a current source/configuration condition from a confirmed exploit or measured bottleneck.

### 13.1 Security: current controls worth preserving

The current application already has a solid starting baseline:

- Express disables \`x-powered-by\`; Helmet applies a same-origin CSP, \`object-src 'none'\`, \`base-uri 'self'\`, \`frame-ancestors 'none'\` and \`no-referrer\`.
- Nunjucks autoescape is enabled. URL-encoded request bodies are limited to 8 KiB. Query filters are capped at 160 characters and route image IDs are checked as safe positive integers.
- Mutating application routes use a timing-safe CSRF token check. The session cookie is HttpOnly and SameSite=Lax; password comparison uses \`timingSafeEqual\`.
- The login route has a 10-attempt/15-minute Express rate limiter. Production requires a non-root database identity, an authentication password of at least 16 characters and a session secret of at least 32 characters.
- The default proxy trust is false; \`src/security/trusted-proxy.ts\` refuses every non-false value until the ingress design is accepted.
- Source folders are mounted read-only. Scanner traversal skips symlinks; stored relative paths are validated, canonicalized with \`realpath\`, checked to remain within the source root, and verified as regular files before serving.
- SVG previews reject active elements, event attributes, DTD/entities and non-local external references. SVGZ expansion is bounded. Raster decoding has a 50-million-pixel ceiling; vector source/expanded bytes, BMP bytes and Illustrator/PDF preview input have explicit ceilings. Sharp is given a pixel limit and multipage formats are restricted to their first page.
- Docker app and worker run as non-root with read-only root filesystems, dropped capabilities, no-new-privileges, bounded PID counts and a read-only \`/library\` mount. MariaDB has no published host port; the app binds only to host loopback.

Do not weaken these controls while improving performance. In particular, never make original source files writable, never let a browser select arbitrary host paths, never return the original library directory as a static root, and never let a proxy-supplied identity header become trusted without authenticating the proxy peer.

### 13.2 Security: prioritized source findings

| Priority | Current source/configuration evidence | Risk and decision | Required change and acceptance |
|---|---|---|---|
| **P0 — before any shared/public cache — RESOLVED IN PR #270** | server.ts previously emitted public, max-age=31536000, immutable on both cache-hit and freshly generated WebP thumbnails. | Public explicitly permits shared caches to store private previews; the app is loopback-only today, so this was a hardening finding rather than evidence of current public exposure. | Both branches now emit private, max-age=31536000, immutable. The final MariaDB/Chromium regression covers anonymous redirect, authenticated login, cold generation, warm hit, ETag stability and 304. Keep future proxy rules from shared-caching originals, authenticated HTML or HTMX responses. |
| **P0 — before public exposure** | \`server.ts\` uses one shared \`AUTH_PASSWORD\`, a 12-hour signed \`cookie-session\`, and an in-memory 10-per-15-minute login limiter. \`compose.yaml\` explicitly sets \`SESSION_COOKIE_SECURE: "false"\` for the current local HTTP deployment. | Suitable for a single-owner loopback installation, but insufficient as the only internet-facing identity boundary. A signed client-side cookie is replayable until expiry/secret rotation; the in-memory limiter resets on restart and is not shared across replicas. | Require a maintained MFA-capable identity provider or access gateway (evaluate OIDC/forward-auth choices only after deployment-host constraints are known). Keep app authorization active; do not equate an unverified forwarded username header with authentication. Review stateful/revocable server-side sessions, idle and absolute expiry, session revocation and secret rotation. In the ingress profile require HTTPS and Secure cookies; reject the explicit insecure-cookie setting when ingress is enabled. Require login and expensive-preview rate controls at both ingress and app boundaries. |
| **P0 — database privilege boundary (B3 remains)** | Draft PR #317 moves `CREATE TABLE`/`ALTER TABLE` out of `server.ts` startup into a checksummed one-shot migrator and adds non-destructive current-schema adoption. The `migrate`, `app` and `worker` services still share the current application DB user in this B1/B2 slice. | The app and worker still retain the same DB authority, including DDL privileges inherited from the existing MariaDB app account; a compromise of either process can still act with that shared identity. | Complete B3 after PR #317: give the migrator, HTTP app and worker separate users; grant schema DDL only to the migrator and the narrow table operations each runtime needs. Add `SHOW GRANTS` snapshots, negative DDL/unauthorized-table tests and full real-flow runtime coverage. Do not claim least-privilege DB identities until B3 passes. |
| **P0 — before public ingress** | The current Compose file uses one ordinary bridge network for app, worker, DB and maintenance. The existing ADR-001 proposes separate ingress/backend networks, with the app dual-homed and worker/DB/maintenance on backend only. | A compromised image parser/worker should not also have arbitrary internet egress or reach the proxy/host. The database should not be a member of the ingress network. | Implement the already-proposed network separation. Make the backend network internal where compatible; app, DB, worker and maintenance remain reachable only over required service paths. Keep worker and DB off the ingress network; do not give the worker outbound internet. Test peer connectivity and prohibited egress from disposable containers. Keep Caddy as the only public-facing service. |
| **P1 — image parser hardening** | \`src/catalog/image-formats.ts\` bounds several formats and sanitizes SVG, but most Sharp decoder paths currently set \`failOn: 'none'\`. The worker processes owner-provided files and currently has no explicit Compose CPU/memory quota. | The original image library is local, but file contents are still untrusted parser input. Permissive decoder warning behavior and unbounded concurrent native work deserve an explicit security/availability policy. | Compare Sharp's safer warning behavior against a representative existing-file corpus before changing it; prefer the strictest decode mode that preserves supported real files. Add malformed/truncated/crafted raster, TIFF, PDF-preview, SVG and SVGZ fixtures. Enforce format-specific compressed-byte and decoded-pixel limits, bounded worker concurrency, process/container memory/CPU budgets and time limits based on tests. Fuzz only disposable fixtures in an isolated sandbox, never the owner's originals. |
| **P1 — ingress and request boundary** | The app currently has no public ingress; \`TRUST_PROXY\` is deliberately locked to false. Helmet CSP, same-origin defaults and CSRF are already present. | The future Caddy integration is security-sensitive: trusting the wrong peer or forwarded headers can spoof client IP/scheme/host and break rate limits or secure cookies. | Review/accept ADR-001 first. Trust only Caddy's stable, exact ingress IP; validate the expected Host; reject spoofed \`Forwarded\` / \`X-Forwarded-*\` from direct clients; set secure cookies only after the TLS path is verified. Add request header/body/read timeouts and route-specific concurrency/rate limits only after testing large legitimate image streams. Do not add CORS unless a separate cross-origin client is deliberately introduced. |
| **P1 — security testing and visibility** | The current CI has a full-history secret scan and Dependabot; there is no dedicated CodeQL workflow in the reviewed tree. Existing smoke tests use broad DB credentials for disposable CI app startup. | Current automated checks do not prove least-privilege grants, decoder hardening, ingress trust or public identity. | Add CodeQL for TypeScript/JavaScript and GitHub Actions (or supported default setup), production dependency and container-image scans, SBOM/provenance for releases, and focused negative security tests. Add structured, redacted security events for failed logins, rate limiting, authorization failures and worker/parser failures. Never log passwords, cookies, CSRF tokens, secret file contents or full private source paths. |
| **P2 — long-term operations** | Compose already runs app/worker non-root and read-only, but host-backed Compose secret files are not encrypted by Compose itself. | Container hardening cannot protect secrets from a host/Docker administrator; backup archives can leak the authentication/session/DB credentials or Caddy CA private key. | Keep host ACL/permissions and encrypted off-host backup requirements explicit. Keep secret files out of images, Git, logs and normal app/worker env. Record ownership/mode and recovery tests. Compose file-backed secrets are a mount mechanism, not an encrypted secret manager. |

**Additional security acceptance suite (required before ADR-001 is marked Accepted):**

1. A logged-out client cannot retrieve page, HTMX fragment, thumbnail, original media, project palette data or mutation result. \`/health\` is the only intentionally unauthenticated app endpoint and returns no library metadata.
2. Every state-changing route rejects a missing, malformed, stale or cross-session CSRF token. Login, logout and authentication transitions rotate/clear the session correctly.
3. Spoofed forwarded headers do not change \`req.ip\`, protocol or host unless the exact Caddy peer is the connection source. A direct backend peer cannot impersonate Caddy.
4. Secure cookies are required when ingress/TLS is enabled; no insecure cookie override can be combined with public ingress.
5. Runtime DB identities cannot create/alter/drop tables and cannot write outside their service-owned tables. The migration user can apply only the planned schema changes. Root credentials do not appear in app/worker environment or mounts.
6. Symlink, parent traversal, disappearing source, changed-file race, non-regular file, SVG script/event/foreignObject/external-reference, SVGZ expansion bomb, oversized raster, malformed TIFF/PDF preview and invalid BMP fixtures fail safely without escaping the library root or exhausting the worker.
7. Worker container cannot publish ports, access the ingress network, write to the original library or make outbound connections. Resource-limit tests show one hostile file cannot exhaust the whole app/DB host.
8. Private thumbnail cache tests cover both existing-file and newly-generated branches. Shared proxy/cache configuration never stores authenticated HTML, HTMX responses, thumbnails or originals.

### 13.3 Performance: source-backed hotspots

These are candidates to profile, not yet measured production bottlenecks:

| Area | Current implementation evidence | Likely scaling cost | Investigation and safe optimization options |
|---|---|---|---|
| Gallery request SQL | \`server.ts::pageData\` calculates category aggregates, a total-count query and a page query. Search in \`src/catalog/search.ts\` uses leading-wildcard \`LIKE '%…%'\` against file/path fields and repeated \`REPLACE()\` expressions for normalized matching. | The count, aggregate and page may repeatedly scan a growing catalogue; leading-wildcard and expression search generally cannot use the existing ordinary B-tree indexes for a selective seek. | Benchmark the exact queries and use MariaDB \`EXPLAIN ANALYZE\` at increasing fixture sizes. Compare persisted normalized search columns with indexes, carefully selected FULLTEXT/substring strategies, deferred/cached category counts and count-on-demand. Preserve current exact/substring matching and ranking semantics. Do not add every possible composite index: measure read gains and scan/write/storage cost. |
| Deep gallery pages | The page query uses \`LIMIT ? OFFSET ?\`. | Large offsets require the database to walk and discard prior rows; sorting can become increasingly expensive. | Measure first, middle and deep pages across sort modes. Prototype deterministic keyset/cursor pagination using the selected sort key plus unique ID as a tie-breaker. Preserve back/forward navigation, filters, sort and stable URLs; retain offset for shallow/compatibility flows if the measured cost is negligible. |
| Inspector previous/next | \`server.ts::imageNavigation\` selects every matching image ID, converts the entire result into a JavaScript array and uses \`indexOf\` to find the current image. | A single inspector open can transfer and allocate O(N) IDs for a large filtered library even though only the adjacent IDs are needed. | Replace with bounded predecessor/successor queries or a proven window/rank strategy using the exact same filter and ordering rules. Add tests for every sort order, search relevance ties, filters, first/last item and deleted/hidden current images. Target O(log N) indexed lookups or bounded page work rather than a full match list. |
| Cold thumbnail requests | \`/thumbnails/:imageId\` performs source resolution and Sharp conversion synchronously when the preview cache misses; concurrent requests can independently render the same missing key before the atomic rename winner is known. | Native decode/encode time is on the browser request path; simultaneous gallery loads can duplicate CPU and memory work. | Record cold/warm p50/p95 and same-image concurrent behavior. Add per-key single-flight/deduplication and a global bounded conversion semaphore. If cold generation remains material, add a durable preview job to the existing worker and prioritize visible demand; return the established placeholder while work completes. Do not create unbounded promises or another broker. |
| Image/visual analysis worker | The worker runs one scan batch then one visual-analysis batch in sequence, with 200ms active and 2s idle polling. Sharp/libvips performs native work; the configured analysis batch is capped at 12. | Large libraries may accumulate backlog; CPU/memory contention can compete with interactive requests. Raising concurrency blindly can worsen latency and memory. | Measure queue age, images/minute, per-format duration, idle DB queries, memory, CPU and app p95 while scanning. Tune batch sizes, poll backoff, Sharp concurrency and container quotas from available CPU/memory. Keep MariaDB queues and existing lock discipline until data demonstrates a need for another queue. |
| First-view icon/font payload | The tracked Material Symbols WOFF2 is 4,001,808 raw bytes; the React island bundle is 345,419 raw bytes; the main generated browser controller is 110,031 raw bytes at the audited tree. | The font is the largest raw asset, while the combined React runtime and islands are loaded as one generated entry. Raw size does not prove route transfer or impact. | Capture actual cache-disabled and warm browser waterfalls, gzip/Brotli or ingress compression sizes and glyph use. Locally subset the icon font or use a compact local SVG symbol set if measured first-view transfer justifies it. Split React islands/dynamic imports only if routes regularly download code they do not use and extra requests do not cost more. Keep icons local; do not call external font CDNs. |
| Static caching and compression | Static files use Express \`maxAge: 7d\` plus ETags; asset filenames are stable and manually versioned. The current production app response path has no explicit response-compression middleware; the planned Caddy ingress can own compression. | Revalidation and manual cache-key changes create avoidable transfer/development overhead; HTML/CSS/JS may be larger on the wire when no upstream compression is configured. | Introduce generated content-hashed filenames/manifest before immutable long-lived public asset caching. Enable and verify gzip/zstd at the reverse proxy if it wins on actual wire time/CPU. Keep authenticated documents/media private and never apply shared cache rules to them. |
| Gallery image delivery | The shared image-card macro already emits intrinsic width/height when known, lazy loading and async decoding for below-fold images, with eager/high priority for selected eager images. Thumbnails are WebP at up to 1280px. | Existing loading semantics are good; too many eager/high-priority images or oversized preview variants could still compete with LCP or waste bandwidth. | Preserve dimensions, lazy loading and asynchronous decode. Verify exactly which first-viewport images are eager/high priority. Test 320/640/1280 variants and \`srcset\` only if actual device/network data shows lower bytes and faster visible pixels without excessive storage churn. |
| App/DB query visibility | Fast CI asset accounting exists, but the stored runtime baseline has no current LCP/INP/CLS, server TTFB, SQL plan/timing, or worker-throughput figures. | Without timings, adding cache layers, indexes, Redis or a new framework can increase complexity without improving the real bottleneck. | Add bounded, sampled diagnostics for route duration, DB query duration/count, preview cold/warm time and worker queue age. Keep metrics local by default and redact search text, file paths and identifiers from routine logs. |

### 13.4 Performance benchmark contract

Create a disposable, deterministic benchmark fixture that is separate from the normal quick test suite:

- Catalogue cardinalities: 10,000, 100,000 and a stress tier of 500,000 synthetic metadata rows. Keep physical fixture files separate and limited to a representative safe corpus; never copy or hash the owner's original library.
- Query cases: category aggregation/count, initial page, deep page, exact filename, prefix search, substring/normalized search, each sort mode, active filter combinations, project collection page and inspector predecessor/successor.
- Image cases: warm thumbnail, cold thumbnail, same-key concurrent cold request, large JPEG/PNG/WebP, TIFF first page, allowed SVG/SVGZ and rejected oversized/malformed fixtures.
- Worker cases: idle DB query rate, queue backlog age, scan and analysis throughput, representative format distribution, sustained CPU/memory and behavior while a user browses.
- Browser cases: 1440×900, 768×1024 and 390×844 in light/dark; first navigation with cache disabled, warm navigation, first visible gallery row, first thumbnail, search/filter, inspector open/next/previous and project picker.
- Record browser/Node/MariaDB/Sharp versions, OS/container CPU and memory limits, row/file counts, warm/cold state, query plan, p50/p95 and actual wire bytes. Save non-secret benchmark output as a CI artifact.

Targets and guardrails:

- Core Web Vitals remain LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1 at the 75th percentile for mobile and desktop where field data exists. Local lab results are diagnostic and must not be described as real-user field data.
- Establish Folio-specific p50/p95 budgets from the first reproducible baseline. A targeted optimization must materially improve its owning p95 path (initial proposal: at least 20% at the affected fixture scale) without regressing other key journeys, browser memory, DB write throughput or worker backlog.
- Keep performance CI deterministic and short. Run the larger 100k/500k stress suite on a separate opt-in/scheduled job, not every fast PR.
- Do not turn on production telemetry or third-party analytics by default. A self-hosted owner can opt into local metrics.

### 13.5 Explicit security/performance implementation sequence

The following extends Workstreams A, B and E above; it does not replace the component-system plan or redesign/Docker-readiness phase gates.

1. [x] **SP1 — private media caching and regression coverage (P0) — COMPLETE (PR #270).** Both WebP thumbnail response branches now use private, max-age=31536000, immutable; original-media revalidation and unavailable-preview no-store remain distinct. MariaDB/Chromium verifies anonymous redirect, login, fresh/warm thumbnail, ETag stability and conditional 304.
2. [x] **SP2 — database privilege matrix and migration service — COMPLETE (B1/B2 PR #317, B3 PR #318).** The checksummed one-shot migrator, known legacy upgrades, separate app/worker/migrator identities, two-phase root-only provisioner, least-privilege table grants and positive/negative runtime tests are merged and exact-head verified. B4 recovery proof is tracked separately under Workstream B.
3. [ ] **SP3 — public identity/session decision (P0 before ingress).** Compare maintained OIDC/MFA/access-gateway choices against the intended Docker host and recovery model. Decide who authenticates, the trusted identity channel, whether app sessions become server-side/revocable, cookie expiry/rotation and account recovery. Keep public ingress disabled until the decision, tests and owner acceptance exist.
4. [ ] **SP4 — exact-proxy and network boundary (P0 before ingress).** Implement ADR-001 only after explicit acceptance; test exact Caddy peer trust, Host/forwarded-header spoofing, Secure cookies, TLS/HSTS and the worker/DB internal backend boundary with disposable containers.
5. [ ] **SP5 — hostile-file and resource envelope (P1).** Review Sharp \`failOn: 'none'\`, byte/pixel limits, SVG parsing, native work concurrency and shutdown handling. Test malformed files in an isolated environment; add worker CPU/memory and operation limits based on measured peak behavior.
6. [ ] **SP6 — security supply chain and observability (P1).** Add CodeQL or supported default scanning, release dependency/container scan, SBOM/provenance and redacted structured security/worker logs. Keep npm, Actions and Docker updates pinned/reviewed.
7. [x] **PP1 — capture benchmark baseline (P0 for optimization decisions) — COMPLETE: DEFAULT 10K RUN INSPECTED (2026-12-05).** Successful workflow [#47498777686](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47498777686), artifact [#15924051870](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/47498777686/artifacts/15924051870), measured implementation head `512c5083b2b5489054828941ac42c82f8cbe08f1`. The report records all 13 query plans and p50/p95 results, six responsive browser profiles, cold/warm/concurrent preview measurements and completed 24/24 worker analysis. The 100k/500k tiers remain explicit opt-in stress workloads and are not claimed complete. Continue PP2–PP6 only from the inspected plans and focused red-capable measurements; do not optimize from the single 10k run alone.
8. [x] **PP2 — bounded inspector neighbor lookups (P1) — COMPLETE (PR #387).** Replaced O(N) full-result ID materialization with parameterized keyset queries that return at most one previous/next image. Preserves the loaded-page fast path, four gallery sort modes, fuzzy-search relevance rank and ties, active filters, project manual ordering, and page-boundary fallback. No schema/index change. Exact head `6a2fabba4e1ed2f0635c58d50865d1cc1296d692` passed application CI [#48227024413](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48227024413), MariaDB/Chromium + Docker Compose [#48227024533](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48227024533), migration recovery [#48227024467](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48227024467), CodeQL [#48227024452](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48227024452), full-history secret scan [#48227024506](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48227024506), and Biome [#48227024530](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48227024530). Squash-merged to main as `633b6cb92c39db785141ff19de052b80073cac5c`.
9. [ ] **PP3 — improve gallery search/pagination only from plans (P1 candidate).** Benchmark leading-wildcard/normalized search and deep OFFSET; then choose indexed normalized fields, full-text/substr strategy or keyset pagination based on compatibility and actual query plans.
10. [ ] **PP4 — optimize preview generation and worker (P1 candidate).** Prevent duplicate same-key work; move cold preview rendering to bounded worker processing only when user-visible latency data warrants it; tune Sharp and container resources from observed data.
11. [ ] **PP5 — optimize first-view assets and cache (P1 candidate).** Subset local icons, split UI islands, content-hash public static filenames and enable reverse-proxy compression only when real transfer and first-view timing show gains.
12. [ ] **PP6 — performance regression guardrails (P2).** Preserve short asset CI; add a scheduled/opt-in scale benchmark and compare p50/p95, query plans, wire bytes and memory against the pinned environment.

No new framework, ORM, Redis/BullMQ, distributed cache, external image CDN, third-party analytics or Kubernetes is justified by these findings. The preferred path is to make the existing application safer and more predictable first, then optimize the database, native image pipeline and first-view payload at the measured bottlenecks.

### 13.6 Additional official security/performance references

- [OWASP Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) — cookie/session lifecycle, expiry and session protections.
- [OWASP Content Security Policy Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html) and [HTTP Headers Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) — CSP and response-header hardening.
- [Docker Engine security](https://docs.docker.com/engine/security/) and [Rootless mode](https://docs.docker.com/engine/security/rootless/) — container and host boundary considerations.
- [MariaDB CREATE USER](https://mariadb.com/docs/server/reference/sql-statements/account-management-sql-statements/create-user) and [GET_LOCK](https://mariadb.com/docs/server/reference/sql-functions/secondary-functions/miscellaneous-functions/get_lock) — narrow identities and migration serialization.
- [MariaDB query optimization skill](https://github.com/MariaDB/skills/blob/main/skills/mariadb-query-optimization/SKILL.md) and [slow query log](https://mariadb.com/docs/server/server-management/server-monitoring-logs/slow-query-log/slow-query-log-overview) — index and real-query-plan workflow.
- [Sharp security](https://sharp.pixelplumbing.com/security/) and [Sharp performance](https://sharp.pixelplumbing.com/performance/) — decoder validation, pixel limits and native concurrency.
- [web.dev Fetch Priority](https://web.dev/articles/fetch-priority) and [Core Web Vitals](https://web.dev/articles/vitals) — first-visible-image priority and user-centered performance goals.
