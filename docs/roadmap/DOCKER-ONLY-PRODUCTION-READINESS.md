# Docker-only production readiness

**Status:** Phases 0–2 and Phase 3 implementation are merged; the owner-reported local catalog and original-image-folder backup/restore remains separate from Phase 4 clean-host/off-host acceptance. ADR-001 was accepted on 2026-12-06. Phase 3 Tasks 1–3 are MERGED — VERIFIED in PRs #299 and #301. Phase 4 Tasks 1–5 are MERGED — VERIFIED in PRs #363, #365, #366, #367 and #369. Task 6 automated assurance coverage is MERGED — VERIFIED: manifest/encryption unit tests; MariaDB wrong/missing key, ciphertext tamper, payload database identity and SQL rollback proof; component-volume and injected Caddy restore rollback; scheduler cadence/restart/lock; and Compose isolation/security boundaries. All five exact-head application, runtime, migration recovery, full-history secret scan and Biome workflows passed on the PR #371 head. The remaining implementation is whole-recovery-set packaging/provenance, opt-in retention, Settings management and the separate website restore-orchestration gate. Linux/Windows clean-host, off-host and owner host ACL acceptance remain operator-owned. Keep public/LAN ingress disabled.
**Decision:** Docker Compose is the only supported way to deploy and run the Folio application. Windows remains a supported *Docker host* through Docker Desktop; a native Windows application runtime, host-installed MariaDB deployment, or host-run Node.js production deployment is not supported.

## Objective

Make the application, database, background processing, maintenance and production delivery operate through a coherent container architecture. Remove alternate deployment modes rather than maintaining parallel Windows, shared-hosting and Docker behavior.

The existing Docker migration workstream (PRs #137–#150) delivered a secure local Compose stack, persistence, backup/restore tooling, legacy catalog export/remapping and automated Docker smoke tests. This readiness track closes gaps that the migration did not cover.

## Initial architecture audit (Phase 0 baseline)

| Area | Phase 0 baseline finding | Priority at audit | Current disposition |
| Production indexing | The production web process did not run its local index loop, and the original Compose stack had no dedicated worker. | P0 — resolved | **Complete in PRs #174 and #176:** dedicated worker, resumable scan behavior and Docker/runtime regression coverage. The owner reports successful local backup/restore of the catalog and original image folders on 2026-12-03; Phase 4 clean-host and encrypted off-host recovery remain open. |
| Native Windows deployment | `Start.bat` and `Start-MariaDB.ps1` started the website and database on the host. | P0 — resolved | **Complete in PR #177:** both launchers and the host deployment entrypoint were removed. |
| Native Windows manager | `tools/FolioManager/` was a Win32 tray manager with a legacy host-runtime mode and separate Windows build path. | P0 — resolved | **Complete in PR #177:** manager source/assets/tests and stale build/setup references were removed. |
| Server platform coupling | `server.ts` contained PowerShell folder picking, manager control endpoints, supervised restart and Windows browser auto-launch. | P0 — resolved | **Complete in PR #177:** host-only endpoints and process/browser controls were removed. |
| Settings UX | Settings contained a server/restart section and a conditional “Browse this PC” flow. | P1 — resolved | **Complete in PR #177:** Settings now exposes the mounted Libraries surface; paths are container paths under `/library`. |
| Shared hosting | README and product docs described Hostinger, Node hosting and scheduled one-shot indexing. | P1 — resolved | **Complete in PR #177:** shared-hosting deployment and host cron indexing paths/docs were retired. |
| Runtime operations | The initial Compose stack had app, MariaDB and opt-in maintenance tools but no production indexing worker. | P0 — resolved | **Complete in PR #174:** a dedicated worker runs by default and is exercised by the Compose fixture smoke test. |
| Network boundary | The current Compose file binds to host loopback and explicitly uses HTTP without a trusted reverse proxy. | P1 | Keep the safe local default. Define and test a separate TLS/reverse-proxy deployment profile before allowing LAN or public exposure. |
| Secrets | Compose injects secrets as environment variables; this is workable for a local deployment but exposes them to Docker administrators and container inspection. | P1 | Add file-backed secret support and a documented rotation procedure before public production use. |
| Backups | Logical MariaDB backup/restore exists and is tested, but backup scheduling and retention are manual. Image folders and environment secrets are outside the database backup. | P1 | Add a backup schedule, retention, off-host copy and restore drill. Treat originals and `.env` as separate recovery assets. |
| Image delivery | Compose builds a local `folio:local` image. There is no current signed/tagged production image release workflow. | P1 | Add a reproducible image build/release pipeline with immutable version tags, provenance and vulnerability review. |
| Runtime visibility | App and database logs are available; worker liveness and durable scan-failure alerting need an operational contract. | P2 | Add worker health/readiness signals, structured logs and an actionable operations runbook. |
| Development workflow | Deployment, code checks and one-time migration commands are mixed across host scripts and Docker commands. | P2 | Keep tests/build checks distinct from application deployment; make Docker the shared local integration environment. |

## Scope rules

- Production and supported local application runtime: Docker Compose only.
- Supported hosts: Docker Engine with Compose on Linux, or Docker Desktop using Linux containers on Windows.
- The application container, worker and MariaDB must not depend on host-installed Node.js, MariaDB, PowerShell or a native launcher.
- Keep developer-only tools such as Git hook and agent-skill installers when they do not start or deploy the application.
- The Windows catalog exporter, SQLite importer and source-path remapper were one-time migration utilities, not Windows runtime functionality. The owner confirmed the cutover complete on 2026-12-04; [PR #236](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/236) retired them.
- Original image folders remain read-only. Docker volumes hold the MariaDB catalog and regenerable app data.

## Phased implementation

### Phase 0 — Audit and deployment decision

**Complete**

- Confirm the supported deployment boundary: Docker Compose only; Windows Docker Desktop remains a host option.
- Inventory legacy launchers, server platform branches, settings UI, native manager, CI workflows, cron scripts and documentation.
- Identify and prioritize the missing production indexing-worker gap before removing old execution paths.

### Phase 1 — Complete the Docker runtime

**Implementation merged in PR #174 and PR #176; owner-reported local Docker-host catalog/image backup and restore completed 2026-12-03**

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

**Implementation merged in PR #177 on 2026-12-02.** The PR retired the parallel host application runtime. At that time, one-time migration utilities remained pending the real catalog cutover; after the owner confirmed that cutover complete on 2026-12-04, those utilities were retired in PR #236. Windows Docker Desktop remains a supported host option.

**Merged changes:**
- Removed root `Start.bat` and `Start-MariaDB.ps1` and the old host-runtime start script. The new root `.env.example` is the Docker Compose template.
- Removed `tools/FolioManager/`, its Win32 build/test artifacts and stale workflow/documentation references.
- Removed PowerShell folder picker, tray-manager endpoints/token, supervised restart endpoint and Windows browser auto-launch from `server.ts`.
- Removed Settings Server/restart controls, Windows “Browse this PC” UI and `/sources/browse` route. Settings now focuses on Libraries and container paths under `/library`.
- Removed direct-host `npm start`, cron-driven `index:batch`, Hostinger/shared-hosting setup and related runtime tests/docs.
- Updated ignore entries, CSS/JS, test contracts and product/design/engineering/roadmap docs.

**Preserved intentionally:**
- `export:windows-catalog`, `remap-source-paths`, `source-path-mapping` and `import:sqlite` were retired after the owner-confirmed catalog cutover in the 2026-12-04 cleanup.
- PowerShell contributor utilities for local Git hooks and development skills remain; they do not start or deploy Folio.
- Docker Desktop on Windows and Windows host paths in Docker examples remain supported.

**Implementation verification:** latest-head application CI, MariaDB/Chromium runtime, Docker Compose deployment smoke and full-history secret scan passed on PR #177's final head. **Owner-reported local restore:** the owner confirmed successful catalog and image-folder backup/restore on 2026-12-03; this closes the local Docker-host drill on owner report. The owner confirmed the legacy catalog cutover complete on 2026-12-04; no catalog migration utility remains active.

### Phase 3 — Production network and secret boundary

**Task 1 — file-backed credentials: MERGED — VERIFIED by Linux CI; owner Windows Docker Desktop service-scope verifier RUN/PASS on 2026-12-06; NTFS ACL policy review remains owner-side.** See merged [PR #299](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/299), [ADR-001](../decisions/ADR-001-docker-ingress-and-file-secrets.md), and the [Phase 3 implementation plan](../superpowers/plans/2026-12-02-folio-phase-3-network-and-secrets.md). The owner-run script confirmed assigned/unassigned secret mounts, read-only flags and actual file readability inside app, worker, MariaDB and maintenance containers. It does not inspect host NTFS ACL entries, so that separate host permission review is not claimed complete.

**Task 2 — isolated Caddy ingress, strict IPv4 IPAM, exact proxy trust and Secure-cookie pairing: MERGED — VERIFIED** in [PR #301](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/301), squash commit `67627cddfe467dd2a13e70ecae3613a5a479f7e7` from exact tested head `7601f70f33f6ab5ea1d8d83c806db66ba6b801c6`. The opt-in profile uses separate static Caddy/app addresses, an explicit gateway, an ingress-only Caddy service and backend-only database/worker services. Runtime checks cover header sanitization, Secure-cookie policy, direct and backend-only peer spoofing, unknown hosts, local-CA persistence, loopback host bindings and container hardening/network isolation. Public DNS, firewall and public ACME reachability remain operator prerequisites, not CI claims.

**Task 3 — operator setup, rotation and recovery: MERGED — VERIFIED** with PR #301; `docs/deployment/docker.md` and `tests/docker-operator-docs.test.ts` passed the exact-head application CI gate. The runbook covers Windows/Linux secret file permissions and their limits, safe rotation and rollback, static ingress configuration, local CA trust, public ACME prerequisites and encrypted Caddy state recovery.

The accepted architecture preserves the loopback-only Compose default. An opt-in Caddy profile provides TLS termination; the app trusts only the exact configured Caddy IPv4 address on a dedicated ingress network. Caddy and app have separate static addresses (`FOLIO_PROXY_IP` and `FOLIO_APP_PROXY_IP`) in the explicit gateway/subnet tuple. Database and worker services stay on a separate backend network. Caddy's default reverse-proxy behavior replaces client-supplied values for the sensitive `X-Forwarded-*` headers: [Caddy reverse_proxy headers](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy). Sensitive values are mounted from host files through Compose service-scoped secrets and read by the app/maintenance tools from `/run/secrets`; the host files are not encrypted by Compose and still require restrictive host permissions. The ADR includes a STRIDE pass for forwarded-header spoofing, secret/config tampering, auditability, credential disclosure, service abuse and privilege boundaries.

The owner-stated future target (2026-12-03) is to deploy Folio on a server and access it over the public internet through a domain name. This makes the accepted ingress/secrets work directly relevant, but no host provider, domain, DNS records or public bind address has been selected. The plan includes public DNS/firewall prerequisites for ACME certificates, a documented local Caddy CA export and host/browser trust procedure, secure-cookie and exact proxy configuration, file-secret setup and rotation, existing database-volume initialization caveats, and CI coverage. The container skips trust-store installation; the operator exports only `root.crt`, verifies its fingerprint and installs it on each required client. Never export `root.key`. Do not expose public ingress until Phases 3–6 and the production-readiness exit criteria are complete. The default stays private and loopback-only.

- Preserve loopback-only binding as the default local deployment.
- [x] Implement and merge the opt-in Caddy profile with exact trusted-proxy configuration and fail-closed Secure-cookie pairing (PR #301; merge `67627cddfe467dd2a13e70ecae3613a5a479f7e7`; exact-head CI and Runtime passed).
- [x] Add file-backed Docker secrets for database and application credentials, with production plaintext-env rejection, service-scoped mounts and host ACL guidance (PR #299). Do not commit secrets or print them in logs.
- [x] Implement and merge the opt-in Caddy ingress profile, exact proxy trust and fail-closed cookie pairing (PR #301; merge `67627cddfe467dd2a13e70ecae3613a5a479f7e7`; exact-head Runtime smoke passed).
- [x] Document firewall/ACME prerequisites, authentication password rotation, session-secret rotation, database password rotation, image-library mount policy and recovery from lost credentials (`docs/deployment/docker.md`).
- [x] Verify no database host port is published and only the loopback-bound HTTP/TLS entry point is reachable in the Docker deployment smoke.

**Acceptance:** public/LAN access cannot be enabled by merely changing a port binding; the documented TLS/reverse-proxy path has automated security-boundary tests and an explicit operator checklist.

### Phase 4 — Data durability and recovery

**Status:** Tasks 1–6 are MERGED — VERIFIED. Phase 4 remains in progress for complete recovery-set packaging/provenance, retention, the Settings management surface, the separate live-restore orchestration gate, and clean-host/off-host/operator acceptance.

**Phase 4 implementation plan:** [Data durability and recovery](../superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md). Tasks 1–5 are merged and verified: PR #363 recovery-manifest validator; PR #365 Sigsum-verified age v1.4.0 maintenance image; PR #366 PQ-only format-2 database archive and safe restore; PR #367 opt-in encrypted database scheduler; PR #369 encrypted runtime secrets/config and Caddy volume recovery. Task 6 broader automated assurance is MERGED — VERIFIED across the manifest, MariaDB, component-volume, scheduler and Compose security/failure-injection suites, with all five exact-head gates passing on PR #371 head `054255ab4c7d60371ef02469a198c60e433e23d6` (CI [#48190550985](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190550985), runtime [#48190551137](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190551137), migration recovery [#48190551130](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190551130), secret scan [#48190550978](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190550978), Biome [#48190550983](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190550983)). PR #371 merged as `7901d94b4d6e5bcc803d2a49e231d571a77ade74`. The `.meta` sidecars remain component metadata, not the canonical complete recovery-set manifest/evidence index. Automatic retention remains disabled. Public/LAN ingress remains disabled.

- Define any owner-specific RPO/RTO, host backup destination and retention values explicitly; do not invent cadence, storage or retention defaults.
- Back up MariaDB, original image folders and private environment/secrets independently. Back up Caddy's persistent `/data` and `/config` volumes separately from the SQL archive; `/data` contains managed certificate private keys and the local CA root key, so encrypt the archive at rest and restrict access as tightly as the runtime secret files.
- Scheduled encrypted database backup execution is implemented by PR #367, and service-scoped secrets/config plus Caddy volume recovery are implemented by PR #369. Preserve the no-Docker-socket/no-host-namespace maintenance boundary.
- Continue automated restore verification and disposable restore drills. Preserve checksum, metadata, pre-restore safety backup and rollback behavior. Restore Caddy `/data` and `/config` before enabling ingress on a replacement host; verify the original local CA and managed certificates are present. Document the client re-trust procedure if the local CA root key cannot be recovered.
- Deliver the authenticated Settings Backup & Restore surface for explicit scheduling, manual backup, recent recovery-point history, details, portable downloads, staged upload/validation, confirmed deletion and durable job progress.
- Keep schedule/job state and backup manifests outside MariaDB. The web app must not receive the DB root secret, offline decryption identity, final archive write access or Docker socket. Use the shared notification and confirmation systems.
- Keep automatic pruning disabled until the owner explicitly configures retention. Once implemented, retention must protect the last complete integrity-verified recovery set and any package in use; never invent cadence, RPO/RTO or storage defaults.
- Keep browser-triggered live restore gated on a separately accepted orchestration design that proves app/worker shutdown for the full database replacement without Docker daemon access from a container. Until then, the supported restore remains the documented operator Compose procedure.
- Document version upgrades, schema migration, encryption-key custody, off-host copies and rollback boundaries.

**Acceptance:** a documented clean-host recovery exercise restores the database, reconnects the read-only image library and restores Caddy certificate/CA state before ingress is enabled, without relying on the original host runtime. The sensitive Caddy storage backup is encrypted and access-restricted; loss of the local CA has an explicit client re-trust procedure. Linux Docker Engine and Windows Docker Desktop checks remain operator-owned; CI cannot mark these passed.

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
