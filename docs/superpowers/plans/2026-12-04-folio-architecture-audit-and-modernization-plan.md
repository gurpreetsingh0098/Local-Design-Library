# Folio architecture audit and streamlined development plan

- **Status:** SOURCE / CONFIGURATION AUDIT COMPLETE — RECOMMENDED ARCHITECTURE RECORDED — IMPLEMENTATION NOT STARTED
- **Requested:** 2026-12-04
- **Audited baseline:** \`main\` at \`fa3b08de675c82451f272fcfdb9711fd66ea4f03\`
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
- The database module currently creates tables and performs conditional column additions during application startup. It has no ordered migration ledger or migration executable.
- App and worker currently use the same database credentials. Startup schema changes mean the runtime identity also needs schema-changing privileges.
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
| P0 security | Authenticated thumbnail responses currently use \`Cache-Control: public\` for immutable previews. | A future shared proxy/CDN cache could serve private library previews without consulting the origin's cookie gate. This is a hardening issue, not evidence of a current leak; the app is currently loopback-only. | Use private browser caching for authenticated library previews; never mark private originals/previews public. Add an HTTP-header regression test. |
| P1 database/security | Schema DDL runs during app startup; app and worker share DB credentials. | The runtime identity has more authority than request handling and background processing need. It also makes future schema changes harder to review and sequence. | Add a versioned MariaDB migration runner and a one-shot migration service; give app and worker separate least-privilege accounts. |
| P1 runtime consistency | Docker builds on Node 26, while CI and the package engine floor still allow Node 24. | Different majors in CI and production can hide runtime/API differences. Node 26 entered Active LTS on 2026-10-28; Node 24 is now Maintenance LTS. | Set Node 26 as the single project runtime, use one version file, align CI and engines, and pin/update the Docker base image deliberately. |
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

- Move schema changes out of normal app startup and into a versioned, ordered migration command.
- The first migration set must baseline the **existing live schema** without destructive conversion. Fresh installs and upgraded databases must converge on the same version.
- Track applied migration IDs/checksums; prevent concurrent migration execution with a MariaDB advisory lock; fail startup clearly if required migrations have not completed.
- Run migrations as a one-shot Compose service before app/worker startup. Keep a dedicated migration identity for schema DDL.
- Give the app and worker separate database accounts. Grant only the table operations each service needs; do not use database root from either service. Keep credentials service-scoped and preserve current backup/restore procedures.
- Keep worker queues in MariaDB. Measure idle query rate, batch duration, queue age, memory and CPU before changing the current polling interval or introducing a broker.
- Keep original images read-only and generated thumbnails/catalog state in application-owned storage.

## 6. Security decisions and release gates

### Current security posture

The existing code already has useful protections: restrictive CSP, autoescaped Nunjucks, bounded URL-encoded body size, timing-safe password comparison, CSRF validation, login rate limiting, HttpOnly/SameSite cookies, path realpath checks and a Docker isolation baseline. The source review did not establish a confirmed path-traversal or SQL-injection vulnerability in the inspected flows.

The following changes are recommended before any public exposure:

1. **Private cache semantics:** replace public caching for authenticated thumbnails with private browser caching. Add regression coverage for thumbnail, original-media and error responses. Keep cache headers consistent with the future proxy's cache policy.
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

1. **One Node version:** add one repository version file (for example \`.node-version\`), align package engines, GitHub Actions and Docker to Node 26 LTS, and document a single update procedure. Node 26 is Active LTS as of the audited date; Node 24 is Maintenance LTS.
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

1. [ ] **A1: align Node versions.** Add the canonical version file, update package engine bounds and CI to Node 26, pin/update Docker's Node 26 base image, and adjust README/AGENTS/check scripts. Prove Node native type stripping, Sharp, mysql2, React build and the worker on the same runtime.
2. [ ] **A2: fix thumbnail cache privacy.** Add a failing HTTP regression test proving authenticated preview responses are not publicly cacheable; change only those cache directives to private semantics; preserve immutable validation/cache performance for the owner browser.
3. [ ] **A3: record a current asset/runtime baseline.** Refresh the asset report and add deterministic Playwright/MariaDB fixture measurements. Record hardware/runtime/browser/fixture conditions and avoid comparing incomparable environments.
4. [ ] **A4: pilot fast contributor checks.** Establish Biome applicability, strict lint scope and the smallest fast/full check split. Keep Nunjucks templates outside unsupported formatter paths. Add a development Compose overlay design and smoke test before enabling it.

### Workstream B — safe persistence boundary

5. [ ] **B1: specify current schema and migration bootstrap.** Extract the existing database schema/conditional upgrades into a documented baseline and ordered forward migrations. Ensure an existing database is baselined without data conversion or destructive DDL.
6. [ ] **B2: implement migration ledger and lock.** Add version/checksum tracking, a MariaDB advisory lock, ordered execution, clear logs and startup failure on pending migrations. Test fresh-install, upgrade, checksum drift, duplicate runner, interruption and rerun behavior.
7. [ ] **B3: split database identities.** Introduce migrator/app/worker credentials with narrow grants; make the one-shot migration service complete before app and worker. Test denial of DDL from runtime identities and verify all real read/write flows still pass.
8. [ ] **B4: preserve recoverability.** Run the existing backup/restore procedure against disposable pre/post-migration databases. No migration is complete until rollback/recovery behavior and a clean backup are verified. Do not rerun the retired legacy catalog import/export/remap.

### Workstream C — architecture seams

9. [ ] **C1: modularize server routes.** Extract route groups into focused Express routers; move only shared HTTP middleware/request parsing to HTTP modules. Keep handlers thin and data/business code in the owning domain modules.
10. [ ] **C2: modularize the browser coordinator.** Split feature lifecycle controllers from the main IIFE; add explicit init/cleanup and HTMX swap/history tests. Keep the single entrypoint as an orchestrator and do not add a client router.
11. [ ] **C3: separate project HTTP/service responsibilities.** Refactor the project module only where route/service/query responsibilities currently overlap; retain transactions, sorting, membership and reorder contracts.
12. [ ] **C4: expand strict TypeScript coverage.** Bring remaining server modules into explicit strict projects; remove transitional relaxed compiler settings when no longer needed. Avoid a mass rewrite of unrelated source.
13. [ ] **C5: split runtime-smoke test suites.** Extract named fixtures/helpers and feature suites without weakening the full MariaDB/Chromium/Docker integration journey.

### Workstream D — shared UI and interaction

14. [ ] **D1: complete the existing component-system POC.** Follow \`2026-12-04-folio-animate-ui-motion-audit.md\` and the unified component roadmap. Evaluate Web Awesome first for Nunjucks + React + HTMX; test theme, forms, keyboard, reduced motion, payload, build and licensing. Use the React-first Base UI/shadcn fallback only if a material requirement fails.
15. [ ] **D2: record the component ADR.** Select exactly one production component runtime/API. Do not mix Web Awesome and shadcn/Base UI as competing implementations. Maintain both renderers, shared tokens and one keyboard/accessibility/motion contract.
16. [ ] **D3: migrate component-by-component.** Start with shared controls and overlays, then gallery/project/settings surfaces. Keep custom, purpose-built masonry and image presentation where generic UI libraries add no value.

### Workstream E — hardening, performance and public deployment

17. [ ] **E1: enable static analysis and release checks.** Add CodeQL for TS/JS and Actions or enable supported default setup; retain Dependabot/history scan; add production dependency/container image scanning and SBOM/provenance at release.
18. [ ] **E2: measured image/search/worker optimization.** Tune font, JS, SQL indexes, thumbnail processing and queue polling only against recorded benchmark bottlenecks.
19. [ ] **E3: run service resource acceptance.** Set worker/app CPU and memory budgets, file/Sharp processing bounds, request timeouts and route-specific limits based on fixture load and malformed-file tests.
20. [ ] **E4: complete visual/manual acceptance.** Finish the existing master redesign Phase 5 owner run sheet before its Phase 6 work. Architecture improvements do not replace physical touch, screen-reader or visual acceptance.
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

The following checks were **not** performed in this environment: running Folio, installing dependencies, executing tests/builds, browser interaction, Lighthouse, DB EXPLAIN/load testing, image fuzzing, dynamic security scanning, a full pen test or owner-device acceptance. The code-execution sandbox required by the security-audit workflow was unavailable. All items depending on runtime evidence remain planned/not run until their exact tests run in the repository's isolated GitHub Actions environment or the owner's authorized device.

The audit is complete when the recommended architecture and decision rationale are clear. Implementation tasks are complete only when their own tests and required exact-head PR gates pass. Public production readiness remains governed by the Docker readiness and owner acceptance plans, not this document.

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

