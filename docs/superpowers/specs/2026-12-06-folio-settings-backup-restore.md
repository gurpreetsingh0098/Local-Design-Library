# Folio Settings — Backup & Restore Design Specification

**Status (2026-12-09):** Product/technical specification is refined; implementation remains gated. Docker readiness Phase 4 is authorized. Tasks 1–4 are merged and verified: manifest validation PR #363; pinned age v1.4.0 maintenance image PR #365; encrypted format-2 database archive/safe restore PR #366; opt-in encrypted database scheduler PR #367 (`4892392c20f33378a530b01e815bba337ade2692`). Task 4 passed exact-head application, MariaDB/Chromium + Docker Compose scheduler runtime, migration recovery, full-history secret scan and Biome on `1192d7bb1aef49dcd063f8ce682a5c61cd1376c7`. Retention execution, full recovery-set packaging, service-secret/Caddy-volume recovery, Settings management UI and browser-triggered live restore are not complete. Next is Task 5: service-scoped secret/config and Caddy volume export/restore. Website management operations remain gated on the remaining Phase 4 implementation and separate restore-orchestration decision.
**Date:** 2026-12-06
**Roadmap owner:** Docker-only production-readiness Phase 4 — Data durability and recovery.
**Parent plan:** [Docker readiness Phase 4 — data durability and recovery](../plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md)
**Implementation plan:** [Folio Settings Backup & Restore implementation plan](../plans/2026-12-06-folio-settings-backup-restore.md)

## 1. Goal

Add a Backup & Restore section to Folio Settings so the owner can configure automatic backups, run a backup immediately, inspect recent recovery points, download a portable backup package, upload and validate a package, and start a confirmed restore through the approved maintenance workflow.

The interface must make it clear what is and is not protected. A MariaDB backup is not a copy of the original image library, the .env file, secrets, or every Docker volume.

## 2. Current state and established boundaries

- Folio runs only through Docker Compose. The Express/Nunjucks/HTMX application, MariaDB, indexing worker and maintenance utilities run in Linux containers.
- The existing Settings page is a single-column Libraries surface. It lets the owner configure folders under the read-only /library mount.
- The manual database utility now writes format-2 `.sql.gz.age` ciphertext plus SHA-256 and component metadata sidecars into the host directory mapped to `/backups` by `FOLIO_BACKUP_PATH`; existing format-1 `.sql.gz` archives remain restore-compatible. The full recovery-set manifest/evidence index and website management layer remain separate work.
- The backup directory is currently mounted into the opt-in db-tools maintenance service, not the web application. db-tools has the database-administration credential; the app and worker do not.
- Existing format-1 backups must remain restorable.
- ADR-001 was accepted on 2026-12-06, and Docker readiness Phase 3 Tasks 1–3 are merged and verified (PR #299 and PR #301). Phase 4 is underway: recovery-manifest validation Task 1 merged in PR #363; pinned Sigsum-verified age maintenance image Task 2 merged in PR #365; encrypted database archive and safe restore Task 3 merged in PR #366; the opt-in scheduler and single-flight contract Task 4 is in draft PR #367. Retention, full recovery-set packaging, service-secret/Caddy volume recovery, Settings management and clean-host acceptance remain incomplete.
- The existing restore procedure requires the app and worker to remain stopped while MariaDB is replaced. The db-tools container has no Docker daemon access and must not gain it.
- Original image folders remain mounted read-only at /library. Folio must never copy, overwrite, rename, move or delete those originals as part of database or application restore.
- Generated thumbnails are derived cache data and may be regenerated. They are not a substitute for source-image backups.

## 3. Product surface

Add a distinct **Backup & Restore** section to the existing Settings page, visually separated from Libraries. Keep the current focused single-column Settings presentation; do not add unrelated Server controls or host process controls.

The section has four areas:

1. Automatic backups
2. Recent backups
3. Upload and validate a backup
4. Restore status and recovery guidance

The section must remain useful when no backup exists, when the backup destination is unavailable, when a job is running, or when the maintenance service is offline. A failure in backup-management discovery must not prevent the owner from using Libraries settings.

### 3.1 Automatic backups

Provide an explicit enable/disable control and the following configuration:

- Schedule mode: fixed interval.
- Interval: owner-selected whole-hour interval from 1 to 720 hours (1 hour through 30 days). Validate the integer range on the server; the value is a limit, not a default.
- Timezone: store an IANA timezone identifier; store execution timestamps in UTC and display them in the selected/local timezone with the timezone identified.
- Backup scope: database backup or the recovery-set scope supported by the completed Phase 4 implementation.
- Retention: separately enabled policy with at least one explicit limit: maximum backup count (1–365), maximum age (1–3650 days) and/or maximum storage usage (positive whole bytes, bounded by the available host filesystem capacity). No pruning occurs until the owner enables and configures it.
- Verification: mandatory integrity verification after each backup; this is not an optional preference.
- Notifications: report start, completion and failure through the existing notification centre.

No schedule, interval, retention count, storage ceiling or RPO/RTO is silently selected by this specification. Automatic scheduling remains disabled until the owner explicitly enables it and supplies valid settings. Retention pruning remains disabled until a policy is explicitly configured.

The interval is measured from the last successful backup, not from browser activity. A missed run after downtime is coalesced into one due backup; the scheduler must not launch a burst of backups to catch up. Only one backup/restore maintenance operation may run at a time.

### 3.2 Recent backups

Show newest recovery points first. Each entry exposes:

- Creation time in the selected display timezone and UTC in details.
- Backup name / immutable backup-set ID.
- Type and included components.
- Origin: manual, scheduled, pre-update, or imported.
- Folio revision/version and database/schema compatibility metadata.
- Total package size.
- Status: queued, running, verifying, verified, failed, incomplete, or incompatible.
- Integrity state and last verification result.

Available actions:

- **Create backup now:** queues a manual backup without changing the schedule.
- **Download:** downloads one portable package containing its manifest, component archives and integrity metadata.
- **Details:** shows the manifest summary, component inventory, checksum/verification state, versions and any restore compatibility warnings.
- **Restore:** begins preflight validation and then requires explicit confirmation before any live data is replaced.
- **Delete:** removes a recovery point only after confirmation and only when retention/in-use protections permit it.

Do not expose archive filesystem paths, host environment values, credentials, secret contents or private decryption identities in the browser.

### 3.3 Upload and validate

The owner can select or drop one portable Folio backup package. Upload is a staging action, not an implicit restore.

After upload, Folio must:

1. Enforce an upload-size limit and stream the request to private staging storage; never buffer a whole recovery package in web-process memory.
2. Validate the package container, manifest schema/version, allowed filenames, component inventory, declared sizes and checksums.
3. Reject path traversal, absolute paths, symlinks, hard links, device nodes, duplicate entries, unsupported archive members, truncated streams, unreasonable expansion and resource-limit violations.
4. Validate encryption metadata and ensure a suitable recovery identity is available before making a package eligible for restore.
5. Check database identity, MariaDB compatibility, schema compatibility and Folio version compatibility.
6. Mark the package as validated, rejected or requiring an explicitly documented migration path. Never infer validity from the filename or extension alone.

The review state must show the backup date, source version, type, size, components, integrity result and any compatibility warning. The owner must choose Restore separately and pass through the same confirmation flow as an existing backup.

The normal upload control accepts the single portable bundle. Importing a legacy format-1 backup must use a documented compatibility package that contains its SQL archive, checksum sidecar and metadata sidecar together. A lone SQL file without its required sidecars is not considered verified.

### 3.4 Restore confirmation and progress

#### Restore-test evidence is separate from integrity

Show two independent states on every recovery point and staged upload:

- **Integrity:** unchecked, verified or failed. `Verified` means manifest structure, component inventory, ciphertext checksums, authenticated decryption and payload/metadata consistency were validated. It does not mean the database was restored or that the manifest creator is authenticated.
- **Restore test:** not tested, passed or failed, with the last disposable restore-test date and a sanitized result code. Only a successful restore of the same backup-set ID in an isolated test environment may be labelled `Passed`.

Never collapse these into one green `Verified` badge or imply that a cryptographically intact archive has been proven recoverable. A failed restore test remains visible even when the archive's integrity still passes.

#### Manifest provenance is separate from component integrity

A SHA-256 value stored inside the same editable manifest can detect a component mismatch against that manifest, but it cannot authenticate the manifest's origin or author. Treat uploaded manifest claims about origin, scope, source and versions as untrusted until checked against the decrypted payload and trusted operator configuration. Before cross-host/off-host restore is enabled, Phase 4 must decide and implement a detached manifest signature or equivalent tamper-evident provenance mechanism. Show source provenance separately in Details; an imported unsigned package must be labelled **Source not authenticated**, even when component integrity passes.


Restore is destructive. Before the final confirmation, show:

- The exact selected recovery point and creation time.
- The backup type and all components that will be restored.
- The currently installed Folio, MariaDB and schema versions.
- Whether compatibility and all integrity checks passed.
- A clear statement that live catalog/project changes made after the backup may be lost.
- A summary of data that is not part of this restore, especially original image folders and host secrets/configuration when they are separate components.

After confirmation, show a durable job state and progress through preflight, maintenance handoff, safety backup, restore, post-restore checks and recovery/rollback if required. A browser refresh or closed tab must not cancel or duplicate a running job. The safety backup must remain available until post-restore acceptance is recorded.

A failed preflight must not change live data. If the requested restore fails, the maintenance workflow must attempt recovery from the pre-restore safety backup and report the resulting state accurately.

## 4. Backup-set model

The recovery manifest is the immutable declaration of a backup set's non-secret contents. Store it independently of the database. A separate durable backup index holds scheduler/job state and mutable integrity, provenance, compatibility and restore-test evidence so database restore cannot erase those records.

A manifest contains only non-secret metadata:

- Unique backup-set ID and UTC creation timestamp.
- Trigger/origin and backup scope.
- Folio source revision and deployed image digest when available.
- MariaDB version, database identity, schema/migration version and format version.
- For each component: safe relative filename, component type, byte size, SHA-256 checksum and encryption state.
- Public native age recipient IDs only; never private identities or secret key material. Support post-quantum X-Wing (**age1pq1…**) for new format-2 encryption and classic X25519 (**age1…**) only for restoration compatibility. A component must not mix those recipient types.
- Reference to the host image-library snapshot/backup when supplied by the operator; never the image contents or arbitrary secret-bearing host paths.
- Optional component flags for app-data cache and Caddy state.
- Declared component inventory only. Integrity verification, source provenance, restore-test outcome, compatibility assessment and job completion are separate durable evidence records, keyed by backup-set ID and the exact canonical manifest digest; never trust status claims inside an uploaded manifest. Integrity validation must not be presented as proof that a restore has been tested.

Manifests must never contain passwords, session secrets, raw environment dumps, private keys, age identities or secret-file contents. New format-2 writes use only native post-quantum recipients from trusted operator configuration; classic X25519 recipient IDs are accepted for legacy restore validation only. The scheduled backup service gets a read-only public-recipient file and no decryption identity; only the explicitly invoked restore helper may receive the private identity as a read-only mount. See the [age format's native recipient contract](https://github.com/C2SP/C2SP/blob/main/age.md#native-recipient-types) and [age post-quantum guidance](https://github.com/FiloSottile/age/blob/main/doc/age.1.ronn#post-quantum-security).

The website downloads and uploads one portable package. The package must contain the manifest and every required component/sidecar. Existing format-1 three-file backups remain compatible through a package wrapper; format-2 encrypted components follow the parent Phase 4 format contract.

## 5. Component coverage and responsibility

| Component | Website behavior | Recovery boundary |
|---|---|---|
| MariaDB catalog | Show, create, download, verify and restore | Logical SQL archive through the maintenance service |
| Projects, memberships, source configuration and indexed metadata | Included with MariaDB | Restored with the database |
| Original image folders | Show that they are separate; optionally display an operator-supplied snapshot reference | Host/operator backup system; always read-only to Folio |
| Runtime secrets | Show whether a required encrypted secret component/reference exists; never reveal values | Separate encrypted secret recovery, using the Phase 3 service-scoped secret design |
| Non-secret Compose/runtime configuration | Include versioned metadata/reference in a recovery manifest | Host/operator and recovery runbook |
| Caddy /data and /config | Show component status when ingress is implemented | Separate encrypted volume archives; restore before enabling ingress |
| Folio app-data thumbnails | May report as optional cache component | Regenerable; excluded from the minimum recovery set by default |

A database-only backup must be labelled **Database only**, not **Full backup**. A recovery set is labelled **Folio recovery set** and is complete only when every required component for its declared scope is present and integrity-verified. An image-library reference is not proof that the files themselves are backed up; always state that original image files are backed up separately by the host/operator. Integrity verification and a successful restore test are separate assurance claims.

The backup destination is the host-owned directory configured by FOLIO_BACKUP_PATH and mounted at /backups for the maintenance workflow. Settings may report whether that destination is reachable, writable to the maintenance service and how much space is available, but must not offer a misleading browser path picker. Changing the host path remains a Docker/host configuration operation.

## 6. Runtime and security architecture

- The web application is an authenticated presentation/request layer. It must not receive the MariaDB root credential, the offline encryption identity, unrestricted backup-directory write access or Docker daemon access.
- Backup creation, verification, retention, package extraction and restore execute through the dedicated unprivileged maintenance/scheduler service and its narrowly scoped job interface.
- The application may submit only allowlisted, typed operations after its existing authentication and CSRF checks. Browser requests must never become shell commands, arbitrary filenames, arbitrary host paths or raw Compose arguments.
- The manager owns backup files and the canonical manifest/job state. Scheduler configuration and job history must survive database replacement and therefore must not exist only inside the database being restored.
- Uploaded files remain in private staging until all validations pass. The maintenance workflow consumes only a validated staged package and uses safe relative component names.
- Internal service communication must remain on the private backend network, be authenticated and narrowly authorized. The manager must not publish a browser-facing port.
- No container may mount the Docker socket, use host PID/network namespaces or receive Docker daemon privileges.
- The app and worker must remain stopped for the full live database replacement under the existing Phase 4 restore contract.

### 6.1 Website-triggered restore orchestration — mandatory architecture gate

The current maintenance container cannot stop or start the app and worker, and it must not gain Docker daemon access. The web application cannot be granted the Docker socket to make a Restore button work.

Before enabling browser-triggered live restore, a separately reviewed architecture decision must define how a confirmed website request safely hands off to a maintenance operation while guaranteeing that both database writers are stopped for the entire replacement and that the website can report the durable result afterward. The decision must cover Docker Desktop on Windows and Docker Engine on Linux, interrupted browser/process/host restarts, duplicate requests, job ownership, service restart, health verification, rollback and privilege boundaries.

Until that decision is accepted and its failure-injection/runtime tests pass:
- Upload and validation may be implemented as a staged capability after the parent Phase 4 gates.
- The UI must not claim that a validated package can be restored with one click.
- The live Restore action must remain unavailable or explicitly marked as awaiting the approved orchestration capability.
- Manual operator restore using the documented Compose procedure remains the supported fallback.

This gate is not permission to add a Docker socket, privileged container, broad host command executor or undocumented host service.

## 7. Scheduling, concurrency and retention

- A dedicated maintenance scheduler executes independently of browser sessions and the web process.
- Persist schedule configuration outside MariaDB. Persist UTC run timestamps and display the selected IANA timezone.
- Validate interval bounds, timezone identifiers and the full retention configuration at save time.
- Disabling the schedule prevents future scheduled runs but does not cancel an active backup.
- Enforce one global maintenance-operation lock across manual backup, scheduled backup, package verification, deletion and restore.
- A scheduled backup due while another operation is running is deferred/coalesced, not run concurrently.
- Retention is an independent opt-in policy. No automatic pruning occurs without an explicitly saved policy.
- Pruning considers only complete, verified backup sets; rejects symlinks/unsafe names; retains the configured minimum count and age window; never deletes a recovery point currently in use; and never removes the only known-good recovery point.
- A retention run is logged as a separate job and reports each deletion result. A partial retention failure must not be represented as full success.
- Provide a read-only retention preview before the owner saves a policy: eligible count, protected count, estimated reclaimed bytes and the reason each protected recovery point is retained. The preview does not reserve or delete files.
- Immediately before pruning, recompute eligibility under the same global maintenance-operation lock. Never prune an in-use/downloaded/restoring package or the last complete integrity-verified recovery point. If the only remaining set has not passed a restore test, retain it and state that restoreability is unproven rather than deleting the last recovery candidate.

## 8. Notifications, errors and accessibility

- Use the shared notification centre for backup progress, completion and failure. Update one notification for a running job rather than creating a toast per progress update.
- Keep field validation beside the corresponding schedule/upload field.
- Use the existing shared confirmation dialog for restore and deletion; do not use window.confirm.
- Provide accessible names, visible focus, keyboard-operable controls and status text that does not rely on colour alone.
- Make progress state available to assistive technology. Preserve job visibility after refresh.
- Respect reduced motion and the existing light/dark theme.
- Keep controls at least 44px on coarse-pointer devices.
- Do not invent numeric progress. Show a percentage only when the maintenance service supplies reliable completed/total units; otherwise show the current phase with an indeterminate progress treatment.
- The web app and worker are stopped during live database replacement, so the Settings page cannot truthfully poll and narrate each restore step while offline. Store the job journal outside MariaDB; explain the temporary service interruption, then rehydrate the durable final result after Folio restarts. Keep the pre-restore safety backup protected until post-restore checks and owner acceptance.
- Use a single-column information hierarchy with calm section separation, compact recovery-point rows and progressive disclosure for retention/details. Status must include text/icon semantics, not color alone. The native file picker is primary; drop is secondary. Keep form errors beside their fields and use the existing shared confirmation and notification systems.

## 9. Non-goals

- Folio does not write to or manage original image folders.
- The web application does not control Docker, restart host services, run arbitrary host commands or expose container lifecycle controls.
- No cloud-provider-specific destination, hosted backup subscription or external control plane is introduced in this feature.
- No backup is called complete without a verified manifest and all required components.
- No default backup interval, retention policy, RPO/RTO, storage quota or encryption-key custodian is invented.
- No secrets or private decryption identity are included in a downloadable plaintext package.
- No live restore is enabled before the orchestration gate in section 6.1 is accepted.

## 10. Acceptance criteria

1. The owner can enable/disable automatic backups only after explicitly selecting a valid interval, scope and timezone.
2. Scheduler configuration survives database restore; a browser session is not needed to run scheduled jobs.
3. The UI lists current recovery points from the canonical manifest/job index with accurate type, origin, size, timestamp, status and verification state.
4. Create-now, download, details and delete actions are authenticated and auditable; deletion requires confirmation and respects retention safeguards.
5. A download is a single portable package containing its manifest, required components and checksums.
6. A valid upload is staged and validated before it becomes eligible for restore; malformed, oversized, unsafe, corrupt, unsupported or incompatible uploads are rejected without live data changes.
7. A database-only package is never labelled as a full recovery set.
8. Restore confirmation names the selected recovery point, warns about data loss and identifies excluded components. Integrity, source provenance and restore-test evidence are visibly separate; the UI never implies source authentication without a verified signature.
9. Live restore remains disabled until the approved no-Docker-socket orchestration contract proves the app/worker stop boundary and passes cross-platform failure-injection tests.
10. When live restore is enabled, tests prove pre-restore safety backup, no concurrent writer, successful restoration, failed-import rollback, service restart, health checks, idempotent requests and durable job status rehydrated after the app returns.
11. Settings remains usable when the maintenance manager is unavailable; the interface displays a recoverable status rather than failing the entire Settings page. A database-restore interruption is explained honestly; the UI does not claim continuous progress while the app is stopped.
12. Automated UI checks cover desktop, tablet and mobile, both themes, keyboard, reduced motion, upload validation and all job states. Owner-run Windows Docker Desktop and Linux clean-host recovery drills remain separately recorded operator acceptance.
