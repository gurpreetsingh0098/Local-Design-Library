# Docker-only production readiness

**Status:** Phases 0–2 implementation merged; Phase 1 local Docker-host restore acceptance and real user catalog cutover remain manual, not run. Phase 3 network/secrets design is proposed in [ADR-001](../decisions/ADR-001-docker-ingress-and-file-secrets.md); implementation has not started.
**Decision:** Docker Compose is the only supported way to deploy and run the Folio application. Windows remains a supported *Docker host* through Docker Desktop; a native Windows application runtime, host-installed MariaDB deployment, or host-run Node.js production deployment is not supported.

## Objective

Make the application, database, background processing, maintenance and production delivery operate through a coherent container architecture. Remove alternate deployment modes rather than maintaining parallel Windows, shared-hosting and Docker behavior.

The existing Docker migration workstream (PRs #137–#150) delivered a secure local Compose stack, persistence, backup/restore tooling, legacy catalog export/remapping and automated Docker smoke tests. This readiness track closes gaps that the migration did not cover.

## Current architecture audit

| Area | Finding | Priority | Action |
|---|---|---:|---|
| Production indexing | The production web process deliberately does not run its local index loop. Compose has no worker service, so pending folder scans and visual palette analysis can remain queued indefinitely. | P0 | Add a dedicated long-running worker and a Docker smoke test that verifies a real fixture is indexed and analysed. |
| Native Windows deployment | `Start.bat` and `Start-MariaDB.ps1` still start the website and database on the host. | P0 | Remove both launchers and all deployment instructions that depend on them. |
| Native Windows manager | `tools/FolioManager/` is a Win32 tray manager with a legacy host-runtime mode and a separate Windows build path. Its build workflow is absent from the current workflow tree, while the README and project rules still describe it. | P0 | Remove the native manager, its tests, binaries and stale workflow/documentation references. |
| Server platform coupling | `server.ts` still contains PowerShell folder picking, manager control endpoints, supervised process restart and automatic Windows browser launch. | P0 | Remove these code paths and their client-side handlers. |
| Settings UX | Settings contains a server/restart section and a conditional “Browse this PC” flow. Both exist only to support host-managed deployment. | P1 | Keep Libraries as the only settings destination; enter container paths below `/library`. |
| Shared hosting | README and product docs still describe Hostinger, Node hosting and scheduled one-shot indexing. | P1 | Retire shared-hosting deployment and its cron-specific indexing path. |
| Runtime operations | Compose currently contains app, MariaDB and opt-in maintenance tools. No production indexing worker exists yet. | P0 | Run and supervise the worker as a default Compose service. |
| Network boundary | The current Compose file binds to host loopback and explicitly uses HTTP without a trusted reverse proxy. | P1 | Keep the safe local default. Define and test a separate TLS/reverse-proxy deployment profile before allowing LAN or public exposure. |
| Secrets | Compose injects secrets as environment variables; this is workable for a local deployment but exposes them to Docker administrators and container inspection. | P1 | Add file-backed secret support and a documented rotation procedure before public production use. |
| Backups | Logical MariaDB backup/restore exists and is tested, but backup scheduling and retention are manual. Image folders and environment secrets are outside the database backup. | P1 | Add a backup schedule, retention, off-host copy and restore drill. Treat originals and `docker.env` as separate recovery assets. |
| Image delivery | Compose builds a local `folio:local` image. There is no current signed/tagged production image release workflow. | P1 | Add a reproducible image build/release pipeline with immutable version tags, provenance and vulnerability review. |
| Runtime visibility | App and database logs are available; worker liveness and durable scan-failure alerting need an operational contract. | P2 | Add worker health/readiness signals, structured logs and an actionable operations runbook. |
| Development workflow | Deployment, code checks and one-time migration commands are mixed across host scripts and Docker commands. | P2 | Keep tests/build checks distinct from application deployment; make Docker the shared local integration environment. |

## Scope rules

- Production and supported local application runtime: Docker Compose only.
- Supported hosts: Docker Engine with Compose on Linux, or Docker Desktop using Linux containers on Windows.
- The application container, worker and MariaDB must not depend on host-installed Node.js, MariaDB, PowerShell or a native launcher.
- Keep developer-only tools such as Git hook and agent-skill installers when they do not start or deploy the application.
- Keep the existing Windows catalog export and source-path mapping utilities temporarily as **one-time data migration tools only**. They are not a Windows deployment mode. Remove them only after the user's real catalog has been exported, restored, remapped and verified in Docker.
- Keep the SQLite importer as a one-time data import capability; do not treat it as another runtime or deployment option.
- Original image folders remain read-only. Docker volumes hold the MariaDB catalog and regenerable app data.

## Phased implementation

### Phase 0 — Audit and deployment decision

**Complete**

- Confirm the supported deployment boundary: Docker Compose only; Windows Docker Desktop remains a host option.
- Inventory legacy launchers, server platform branches, settings UI, native manager, CI workflows, cron scripts and documentation.
- Identify and prioritize the missing production indexing-worker gap before removing old execution paths.

### Phase 1 — Complete the Docker runtime

**Implementation merged in PR #174 and PR #176; local Docker-host restore acceptance remains Not run**

- Add a dedicated always-on `worker` service using the same application image and database credentials as the app.
- Run image discovery/indexing and visual palette analysis from that worker in production.
- Mount the image library read-only; run as the unprivileged `node` user with a read-only root filesystem, dropped capabilities and a bounded temporary filesystem.
- Use the MariaDB advisory locks already present in the indexing and visual-analysis modules to prevent concurrent workers from processing the same queue at once.
- Handle SIGTERM/SIGINT by stopping directory traversal and between-file processing, preserve an incomplete queue as resumable (`queue_built = 0`), close the database pool, and let Compose restart the worker after unexpected exit.
- Stop both app and worker during database restoration; keep both stopped until the restore and validation finish.
- Extend Docker smoke coverage with a real SVG fixture. The test must observe its image row, completed visual-analysis row and palette colors before it passes, and the restore test must verify no writer service remains active during import.
- Extend MariaDB runtime coverage to interrupt a scan queue build, verify the checkpoint remains resumable, restart the scan, and confirm all fixture images are eventually indexed.
- Verify the worker runs as non-root with a read-only root filesystem and a read-only `/library` mount.

**Acceptance:** a fresh Docker Compose deployment indexes a mounted image and stores its palette without a host cron job, host-installed Node.js runtime or user action in the Settings page; database restore runs only while both writer services are stopped; worker shutdown during directory traversal leaves the scan safely resumable and a subsequent run completes it.

### Phase 2 — Retire native Windows and shared-hosting deployment

**Implementation merged in PR #177 on 2026-12-02**

Remove:

- Root `Start.bat`, `Start-MariaDB.ps1` and host-runtime `.env.example`.
- `tools/FolioManager/`, its Win32 build/test path and stale references to its missing workflow.
- The host-runtime branches in `server.ts`: PowerShell folder picker, tray-manager endpoints/token, supervised restart endpoint and browser auto-launch.
- The Settings Server destination, restart UI/client handler, and Windows Browse-this-PC UI/route.
- The direct-host `npm start` deployment command and Hostinger/cron `index:batch` path once the Docker worker is proven.
- Hostinger and Start.bat deployment instructions in README, PRODUCT, DESIGN, AGENTS and current-status planning records.
- Docker ignore entries for deleted launcher files.

Keep:

- `export:windows-catalog`, `remap-source-paths` and `source-path-mapping` until the one-time user catalog cutover is verified. Document them as legacy migration, not supported runtime.
- PowerShell contributor utilities for installing local Git hooks and development skills; they are not application deployment.
- Windows host paths in Docker examples because Docker Desktop on Windows remains supported.

**Acceptance:** the repository has one application runtime and one deployment guide. No launcher, Settings action, server route, package command or CI workflow can start Folio directly on a Windows host or deploy it to shared hosting. Tests explicitly guard removed routes and UI.

### Phase 3 — Production network and secret boundary

**Design documented; implementation not started.** See [ADR-001: Docker ingress and file-backed runtime secrets](../decisions/ADR-001-docker-ingress-and-file-secrets.md) and the [Phase 3 implementation plan](../superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md).

The proposal preserves the loopback-only Compose default. An opt-in Caddy profile provides TLS termination; the app trusts only the configured Caddy container address on a dedicated ingress network. Database and worker services stay on a separate backend network. Sensitive values are mounted from host files through Compose service-scoped secrets and read by the app/maintenance tools from `/run/secrets`; the host files are not encrypted by Compose and still require restrictive host permissions.

The plan includes the public DNS/firewall prerequisites for ACME certificates, local Caddy CA trust, secure cookie and proxy configuration, file-secret setup and rotation, database-volume initialization caveats, and CI coverage. No public domain or host binding is selected in this proposal.

- Preserve loopback-only binding as the default local deployment.
- Design an opt-in production Compose profile for a trusted reverse proxy and HTTPS. Require explicit trusted-proxy configuration; use secure session cookies on TLS deployments.
- Add file-backed Docker secrets (or an equivalent protected secret-file contract) for database and application credentials. Do not commit secrets or print them in logs.
- Document firewall scope, authentication password rotation, session-secret rotation, least-privilege database account, image-library mount policy and recovery from lost credentials.
- Verify no database host port is published and only the HTTP/TLS entry point is reachable.

**Acceptance:** public/LAN access cannot be enabled by merely changing a port binding; the documented TLS/reverse-proxy path has automated security-boundary tests and an explicit operator checklist.

### Phase 4 — Data durability and recovery

**Planned**

- Define backup cadence, archive retention, off-host storage and restore-point objectives.
- Back up MariaDB, original image folders and private environment/secrets independently.
- Add scheduled backup execution using a containerized maintenance service, without mounting the Docker socket or granting the backup job Docker daemon control.
- Add restore verification and a recurring disposable restore drill. Keep the existing checksum, metadata, pre-restore safety backup and rollback behavior.
- Document version upgrades, schema migration and rollback boundaries.

**Acceptance:** a documented recovery exercise restores the database and reconnects the read-only image library on a clean Docker host without relying on the original host runtime.

### Phase 5 — Reproducible image build and release

**Planned**

- Publish versioned images to a registry; keep `folio:local` for developer builds only.
- Pin base images to reviewed patch versions/digests and automate dependency/base-image update proposals.
- Generate and retain SBOM/provenance for releases, scan the final runtime image and define vulnerability response thresholds.
- Use immutable release tags and test the exact image digest that is promoted.
- Keep application source CI, container build CI and deployment/release workflows separate.

**Acceptance:** a release can be deployed from a tagged image without cloning the source repository or compiling on the production host, and the image digest and build provenance are traceable to the source revision.

### Phase 6 — Operations and development workflow

**Planned**

- Provide a concise operator runbook for start/stop, update, worker health, logs, backups, restore, data migration and failure recovery.
- Add worker health and queue/scan failure visibility; distinguish liveness from readiness and database connectivity.
- Keep CI authoritative: type checks, unit/regression tests, MariaDB runtime, Docker Compose runtime/indexing/backup smoke and secret-history scan.
- Make Docker the common local integration environment. Host Node.js may remain a development prerequisite for fast typecheck/unit-test commands, but it must not be a supported application deployment route.
- Add a Docker development/test target only if it removes real host setup friction; avoid maintaining parallel host and container app runtimes.
- Reduce duplicate setup documentation and remove orphan scripts, stale configs and references only after their callers and tests are migrated.

**Acceptance:** a new contributor can run the application and its dependencies through Docker Compose, execute the documented quality gates, and diagnose a failed worker or database without Folio-specific Windows launchers.

## Production readiness exit criteria

Do not label Folio production-ready for network/public deployment until all of the following are true:

- Phases 1–5 have passed their automated gates; Phase 6 operations/runbook checks are signed off.
- Fresh deployment and upgrade paths have been exercised from a clean Docker host.
- Background indexing and palette analysis are verified against real fixture content.
- TLS, trusted proxy, secure cookies, secret-file handling and network boundaries are verified.
- Backup/restore has a successful clean-host recovery drill, including independent recovery of the source image folders.
- The release image is immutable, scanned and traceable to source and build provenance.
- Manual acceptance covers the user's real library migration and recovery; CI fixture success is not a substitute.

The existing Compose default remains a private, loopback-only installation. It is suitable for that scope, but it is not by itself a public-internet deployment configuration.
