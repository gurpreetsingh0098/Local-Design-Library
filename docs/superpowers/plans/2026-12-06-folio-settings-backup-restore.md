# Folio Settings Backup & Restore Implementation Plan

> **For agentic workers:** Use the project's Superpowers planning and verification workflow. Execute tasks in order, use checkbox syntax for tracking, and do not bypass the Phase 4 dependency or restore-orchestration gates.

**Goal:** Deliver an authenticated Backup & Restore management surface in Folio Settings for backup scheduling, recent recovery points, downloads, staged uploads and safely confirmed restoration.

**Architecture:** Keep the browser-facing Express/Nunjucks/HTMX application as a presentation and request layer. Route all backup operations through a narrow, authenticated management port to the dedicated maintenance/scheduler service; keep backup files, manifests, schedules and job state outside MariaDB. Live restore remains gated until a separate approved orchestration design can stop both app and worker without Docker daemon access from a container.

**Tech Stack:** Node.js 26.14.0, TypeScript, Express, Nunjucks, HTMX, MariaDB, Docker Compose and existing shared notification/dialog patterns.

**Spec:** [Folio Settings Backup & Restore Design Specification](../specs/2026-12-06-folio-settings-backup-restore.md)

## Global Constraints

**Current Phase 4 dependency status (2026-12-09):** Tasks 1–5 are MERGED — VERIFIED in PRs #363, #365, #366, #367 and #369. Task 6 automated assurance is MERGED — VERIFIED across the manifest, MariaDB, component-volume, scheduler and Compose test suites; all five required exact-head workflows passed on `054255ab4c7d60371ef02469a198c60e433e23d6` in PR #371. Next dependencies for Settings management are the canonical whole-recovery-set package/evidence index, explicit retention implementation and an approved narrow maintenance-manager request/status contract. The website-triggered live restore remains separately blocked until a no-Docker-socket design proves app/worker writer shutdown and restart recovery.

- Do not begin runtime implementation until ADR-001 is accepted and Docker readiness Phase 3 is merged with its required security/runtime checks passing.
- Complete or explicitly depend on the core Phase 4 archive, encryption, maintenance image, scheduler and recovery-manifest tasks before exposing website management operations.
- Keep original image folders read-only at /library; the app and maintenance services never copy, move, rename, overwrite or delete original images.
- The app must not receive the MariaDB root credential, offline decryption identity, Docker socket, host namespaces, arbitrary host command execution or writable access to the final backup directory.
- Only the dedicated maintenance service may write final archives/manifests and execute database restore operations.
- Preserve format-1 restore compatibility and implement the parent Phase 4 format-2 encrypted archive/manifest contract.
- New format-2 backup creation is post-quantum-only: use native age X-Wing (**age1pq1…**) public recipients and set **AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT**. Validate classic X25519 (**age1…**) IDs only for legacy restore compatibility; never mix classic and PQ recipients in one component.
- Read public recipients from trusted, operator-owned read-only configuration. Never accept recipient/key paths from the browser or manifest. Never mount a private age identity into app, worker or scheduler; supply it only to the explicitly invoked one-shot restore helper as a read-only mount.
- Keep backup index, scheduler configuration and job state outside the database being restored.
- Keep the normal Compose deployment unchanged unless a reviewed Phase 4 change explicitly adds the opt-in maintenance/scheduler components.
- Use Express, TypeScript, Nunjucks and HTMX patterns already in Folio. Do not introduce a React rewrite or a new production UI framework for this page.
- Keep authored styling in CSS source files. Do not edit generated static/js/ or static/ui/ outputs by hand.
- All browser mutation routes require existing authentication and CSRF protection. File upload handling must be streaming and bounded.
- Follow the repository PR, required CI, runtime smoke, secret-scan and direct-merge rules. A draft PR stays draft until its exact head passes all required gates.

## Review Focus

## Design and operability review — 2026-12-08

- Keep Settings a single, quiet column. Use section headings and whitespace/dividers, not a dashboard grid of statistic cards. The recovery-point list is the primary working surface; use compact rows with backup name, scope, local time, size and two distinct assurance labels.
- Use precise scope labels: **Database only** and **Folio recovery set**. Never use **Full backup**. A recovery-set row must state that original image files remain outside Folio and are protected only by the host/operator backup reference.
- Separate **Integrity** from **Restore test** everywhere. `Integrity verified` means manifest, checksum and authenticated-decryption validation passed; `Restore test passed` requires a successful disposable restore drill. Show `Not tested` plainly; do not use a success color or claim for an untested restore.
- Show **Source provenance** as a third independent signal. A locally created record is tied to the trusted durable job index; a signed import is trusted only after its detached signature is verified against an operator-trusted key; otherwise display **Source not authenticated**. A matching in-manifest hash alone does not authenticate origin or author.
- Keep schedule configuration explicit and disabled until interval, timezone and scope are saved. Show last successful run and next due time in the selected timezone; explain that intervals are measured from the last success and missed runs are coalesced.
- Retention is an opt-in advanced disclosure. Offer a read-only impact preview before saving; explain which known-good sets are protected. The maintenance service must recalculate eligibility under the operation lock before deletion, and refuse to remove an in-use package or the last complete integrity-verified recovery point.
- Upload is a staging action. Label the result **Staged — not restored**; show package scope, component inventory, compatibility, integrity and restore-test state before offering any later action.
- Restore confirmation must identify exactly what is replaced and what is excluded. While the app and worker are stopped, this same web UI cannot continuously report live status. Persist job state outside MariaDB; explain the temporary unavailability and rehydrate the authoritative final state after Folio restarts. Never fabricate a percentage or claim a job completed while the control surface is offline.
- Prevent duplicate maintenance jobs with a durable idempotency key and a single global operation lock. Browser refresh, double-submit and retry must resolve to the same job rather than enqueue a second backup/restore.
- Preserve Folio's neutral surfaces, semantic status colors, existing form/error/confirmation/notification patterns, visible keyboard focus, reduced-motion behavior, light/dark themes and 44px coarse-pointer targets. Use the native file picker as the primary upload affordance; drag-and-drop is a secondary convenience.

- Malicious uploaded archives containing traversal paths, absolute paths, links, device nodes, duplicate entries or unreasonable expansion must be rejected before extraction or database access.
- Corrupt/missing sidecars, tampered checksums, wrong encryption identity, unsupported formats or incompatible database/schema versions must fail preflight without changing live data.
- Concurrent manual/scheduled backup, upload verification, deletion and restore requests must be serialized by one durable maintenance-operation lock.
- Retention must never prune the only known-good recovery point or any package currently being downloaded/restored.
- Process/container restart or browser disconnection during restore must not duplicate a restore, lose job state or resume database writers before recovery validation completes.

---

## Dependency gate — no implementation before prerequisites

- [x] Verify ADR-001 is explicitly Accepted (2026-12-06; see [ADR-001](../../decisions/ADR-001-docker-ingress-and-file-secrets.md)).
- [x] Verify Docker readiness Phase 3 is implemented and merged: PR #299 file-backed credentials; PR #301 isolated Caddy ingress, exact proxy/cookie trust and operator runbook. PR #301 exact-head application CI [#47664836379](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47664836379), runtime [#47664836438](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47664836438), secret scan [#47664836413](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47664836413), and advisory Biome [#47664836363](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/47664836363) passed. The owner-run Windows service-scope verifier passed; NTFS ACL and host/VPN route checks remain separate ingress prerequisites.
- [x] Verify the parent Phase 4 plan's archive manifest schema/validator, format compatibility, encrypted database/component backup and restore, pinned maintenance image and opt-in scheduler contracts are implemented and tested (Tasks 1–6; exact-head evidence recorded in the parent plan).
- [ ] Resolve the website-triggered restore orchestration decision described in the specification. The accepted design must preserve the requirement that the app and worker are stopped throughout database replacement, without granting Docker daemon access to the app or maintenance container.
- [ ] Record the approved management-service interface and failure/restart behavior in the parent Phase 4 plan before implementing the website routes.

If any gate is unmet, documentation and non-mutating design work may proceed, but runtime implementation must remain blocked.

## Task 1: Define the backup-management contract

**Files:**
- Create: src/backups/backup-contracts.ts
- Create: src/backups/backup-management.ts
- Test: tests/backup-management.test.ts

**Interfaces:**

The app consumes a narrow BackupManagementPort; the implementation adapts the approved internal maintenance-service interface and never shells out to Docker.

The request/response types are defined in this module:

- `BackupScheduleInput` contains `enabled: boolean`, `intervalHours: number` (integer 1–720), `timeZone: string` (valid IANA identifier used for display), `scope: 'database' | 'recovery-set'`, and `retention: RetentionPolicy`.
- `CreateBackupInput` carries an opaque idempotency key. Duplicate submit/retry with the same key returns the same durable job ID rather than queueing a second operation. Apply the same contract to restore requests after their orchestration gate is accepted.
- `RetentionPolicy` contains `enabled: boolean` and optional `maxBackupSets` (integer 1–365), `maxAgeDays` (integer 1–3650), and `maxBytes` (positive safe integer). When enabled, at least one limit is required. When disabled, no pruning is permitted.
- `BackupSummary` includes `id`, `createdAtUtc`, `type`, `origin`, `sourceProvenance`, `formatVersion`, `folioVersion`, `databaseVersion`, `schemaVersion`, `sizeBytes`, `status`, `integrityState`, `restoreTest`, compatibility and `components`. `sourceProvenance` distinguishes `local-job`, `signature-verified` and `unverified-import`; never promote unsigned manifest claims to trusted origin. `integrityState` is `unchecked`, `verified` or `failed` and covers manifest structure, ciphertext checksums, authenticated decryption and payload/metadata consistency only. `restoreTest` is independent (`not-tested`, `passed`, `failed`) with last test time and sanitized failure code; integrity verification must never imply a restore test or source authentication passed.
- `BackupJob` includes `id`, `operation`, `state`, `createdAtUtc`, optional `startedAtUtc`/`finishedAtUtc`, `phase`, truthful progress and a sanitized `message`/`failureCode`. Show a determinate percentage only when the maintenance service supplies trustworthy completed/total units; otherwise show an indeterminate phase and never guess a percentage.

The contract exposes these operations:

- listBackups(): Promise<BackupSummary[]>
- getSchedule(): Promise<BackupSchedule>
- updateSchedule(input: BackupScheduleInput): Promise<BackupSchedule>
- createBackup(input: CreateBackupInput): Promise<BackupJob>
- getJob(jobId: string): Promise<BackupJob | null>
- getBackupDetails(backupId: string): Promise<BackupDetails | null>
- stageUpload(input: StagedBackupUpload): Promise<StagedBackup>
- getStagedUpload(uploadId: string): Promise<StagedBackup | null>
- deleteBackup(backupId: string): Promise<void>
- getDownload(backupId: string): Promise<BackupDownload>
- previewRetention(policy: RetentionPolicy): Promise<RetentionPreview> — read-only preview of eligible removals, protected recovery points and estimated reclaimed bytes. The preview is advisory; the maintenance service must recompute eligibility under the same global operation lock immediately before pruning.

The BackupSummary includes immutable ID, UTC creation time, type, origin, source provenance, version/schema metadata, byte size, component summary and compatibility. `integrityState=verified` means the manifest structure, ciphertext component checksums, authenticated decryption and payload metadata consistency passed; it does not authenticate the manifest creator or mean a restore test passed. BackupJob includes an immutable ID, operation, durable state, created/started/finished timestamps, current phase, truthful progress and a safe user-facing result. BackupSchedule includes enabled state, interval, IANA timezone, backup scope, explicit retention settings, `lastSuccessAtUtc` and `nextDueAtUtc`.

Do not add a live restoreBackup method until the orchestration ADR is accepted. After acceptance, extend the port with a typed restore request that references only a validated backup or staged-upload ID, never an arbitrary path.

- [ ] Write contract tests for valid/invalid schedule input, safe backup IDs, state transitions, unknown jobs, manager unavailability, idempotency and serialization of maintenance operations; test retention preview protection and concurrent revalidation.
- [ ] Run node --test tests/backup-management.test.ts and confirm the new tests fail for the absent contract.
- [ ] Implement only the typed contracts and adapter needed by the accepted maintenance-service API. Reject unknown operations and malformed IDs; never pass raw browser input to a shell.
- [ ] Run node --test tests/backup-management.test.ts and verify the contract tests pass.

## Task 2: Add the Backup & Restore Settings surface

**Files:**
- Modify: server.ts
- Modify: views/settings-panel.html
- Create: views/backup-settings.html
- Create: views/backup-history.html
- Test: tests/backup-ui.test.ts
- Modify: static/css/app.css

**Interfaces:**

- Keep the existing /settings route and single-column Settings layout.
- Render Libraries and Backup & Restore as separate, clearly headed sections.
- Use the shared BackupManagementPort for schedule, backup history and manager status.
- A maintenance-service outage must render a safe unavailable/retry state without breaking Libraries settings.
- Preserve Nunjucks/HTMX rendering and the existing notification, dialog and focus conventions.

- [ ] Add view/route contract tests for both sections, manager-unavailable fallback, semantic headings, accessible action names and CSRF tokens on every mutation form.
- [ ] Run node --test tests/backup-ui.test.ts and verify the new assertions fail.
- [ ] Add the Backup & Restore panel and history partial; do not alter the existing source-folder behavior or add host-path editing.
- [ ] Add focused responsive/theme CSS to static/css/app.css; keep all authored styles in CSS.
- [ ] Run node --test tests/backup-ui.test.ts tests/settings-presentation.test.ts tests/settings-workspace.test.ts and verify they pass.

## Task 3: Add schedule and manual-backup controls

**Files:**
- Modify: server.ts
- Modify: views/backup-settings.html
- Modify: views/backup-history.html
- Test: tests/backup-management.test.ts
- Test: tests/backup-ui.test.ts

**Routes:**

- POST /settings/backups/schedule
- POST /settings/backups/manual
- GET /settings/backups/jobs/:jobId

All mutation routes use requireCsrf. Validate interval bounds, timezone, scope and retention fields server-side; do not rely on HTML constraints.

- [ ] Add failing route tests for unauthenticated requests, missing/invalid CSRF tokens, invalid interval/timezone/scope, retention disabled, retention explicitly configured and maintenance manager unavailable.
- [ ] Run the focused tests and verify they fail.
- [ ] Implement the settings update and manual-backup request using only the management port. Persist schedule configuration in the maintenance/control store, not only in MariaDB.
- [ ] Render queued/running/verifying/completed/failed status and update the existing shared notification entry for the job. A page reload must recover the same durable job state. Use determinate progress only when real totals are available; otherwise announce the current phase without inventing a percentage.
- [ ] Verify the scheduler is independent of browser sessions and does not burst-run missed intervals after downtime.
- [ ] Run the focused test suites and verify they pass.

## Task 4: Add backup details, download and deletion

**Files:**
- Modify: server.ts
- Modify: views/backup-history.html
- Create: views/backup-details.html
- Test: tests/backup-ui.test.ts
- Test: tests/backup-management.test.ts

**Routes:**

- GET /settings/backups/:backupId/download
- GET /settings/backups/:backupId/details
- POST /settings/backups/:backupId/delete

- [ ] Add tests for unknown IDs, path traversal attempts, missing components, incomplete/failed packages, download authorization, content-disposition filename safety, deletion of a verified backup and refusal to delete a package in use or the last complete integrity-verified recovery point. Treat restore-test status as a separate signal.
- [ ] Implement downloads as a single portable bundle with manifest and all required components/sidecars. Never expose internal file paths.
- [ ] Implement deletion through the maintenance manager only and require the shared confirmation dialog. The browser must not unlink files directly.
- [ ] Run focused tests and verify successful downloads are byte-identical to the verified package and deletion respects retention safeguards.

## Task 5: Add upload staging and package validation

**Files:**
- Modify: server.ts
- Create: views/backup-upload.html
- Create or extend: src/backups/backup-upload.ts
- Test: tests/backup-upload.test.ts
- Modify: compose.yaml only when the approved Phase 4 staging-volume contract requires it.

**Interfaces:**

- POST /settings/backups/upload accepts one portable recovery bundle.
- stageUpload returns an immutable staged-upload ID plus a validation summary; it does not restore.
- The upload limit is explicit and configurable. Requests are streamed to a private staging volume; the app does not write into the final backup directory.
- Format-1 imports use a compatibility bundle containing the SQL archive, checksum and metadata sidecars together. Format-2 bundles use the parent encrypted manifest/component contract.

- [ ] Add failing tests for oversized requests, interrupted uploads, malformed archive containers, absolute/traversal paths, symlinks, hard links, device nodes, duplicate entries, decompression bombs, invalid manifests, checksum mismatch, wrong/missing key, unsupported versions and incompatible database/schema versions.
- [ ] Run the focused tests and confirm failure before implementation.
- [ ] Implement streaming upload into isolated staging storage and delegate all package inspection to the trusted maintenance workflow.
- [ ] Ensure rejected uploads are quarantined or removed safely and never become visible as verified recovery points. A validated upload remains **Staged — not restored**; preserve its integrity and restore-test labels independently.
- [ ] Run node --test tests/backup-upload.test.ts and the relevant maintenance/archive suites; verify no live database mutation occurs on any rejection case.

## Task 6: Add confirmed restore workflow after orchestration approval

**Files:**
- Modify: server.ts
- Modify: src/backups/backup-contracts.ts
- Modify: src/backups/backup-management.ts
- Create: views/backup-restore-confirmation.html
- Create: views/backup-restore-status.html
- Test: tests/backup-restore.test.ts
- Modify: compose.yaml only as defined by the accepted architecture decision and parent Phase 4 plan.

**Routes:**

- POST /settings/backups/:backupId/restore
- POST /settings/backups/staged/:uploadId/restore

This task is blocked until the restore-orchestration architecture decision is accepted and its cross-platform runtime design is implemented. The browser route may reference only a previously verified backup ID or validated staged-upload ID.

- [ ] Add tests proving failed preflight produces no live changes, no unverified upload can restore, no duplicate job is created by repeated submission, and all restore requests require authentication, CSRF and explicit confirmation.
- [ ] Add failure-injection coverage for interrupted handoff, app/worker writer-stop acknowledgement, safety-backup failure, restore failure, automatic rollback, process restart and post-restore health-check failure.
- [ ] Implement the accepted control-plane handoff without Docker socket, privileged container, arbitrary host command execution or database-root access in the web app.
- [ ] Preserve the pre-restore safety backup until post-restore checks and owner acceptance. Persist progress and the exact rollback/recovery result outside MariaDB; because the web app is stopped during database replacement, show a truthful reconnect/recovery state and rehydrate the final job after restart rather than promising uninterrupted in-browser progress.
- [ ] Run disposable MariaDB and Docker Compose runtime restore tests; verify the app and worker remain stopped for the full live database replacement and no original image folder is modified.

## Task 7: Browser coverage, documentation and operator acceptance

**Files:**
- Modify: tests/runtime-smoke.test.ts
- Modify: tests/settings-workspace.test.ts
- Modify: docs/deployment/docker.md
- Modify: docs/roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md
- Modify: README.md only when the operator-facing setup/update flow changes.

- [ ] Add Chromium coverage for desktop/tablet/mobile, light/dark appearance, schedule save/disable, manual backup, recent history, manager outage, upload validation, restore confirmation, integrity vs restore-test labels, retention preview, idempotent repeated submit, job progress and post-restart recovery.
- [ ] Verify keyboard/focus behavior, reduced motion, 44px coarse-pointer targets, shared dialogs and notifications.
- [ ] Run the full application CI, MariaDB/Chromium runtime, Docker Compose deployment smoke and full-history secret scan against the exact PR head.
- [ ] Verify Compose security assertions: the web app has no DB root secret, no Docker socket, no writable final backup directory and no unrestricted maintenance command path.
- [ ] Update the operator guide to distinguish UI-managed database/recovery bundles from independently managed original image folders, secrets and host configuration.
- [ ] Record Linux Docker Engine and Windows Docker Desktop restore drills as operator checks. Do not mark them complete from CI.
- [ ] Complete diff review, resolve review threads and follow the repository's direct-merge rules only after all exact-head gates pass.

## Task 8: Add isolated authenticated integrity verification

**Architecture status:** [ADR-003](../../decisions/ADR-003-one-shot-backup-integrity-verifier.md) and [ADR-004](../../decisions/ADR-004-host-scheduled-backup-verification.md) are **ACCEPTED**. ADR-004 chooses a 15-minute native host-scheduler poll for automatic verification of scheduled format-2 Database only packages on Linux Docker Engine and Windows Docker Desktop. The Linux Docker runtime path is exact-head verified on `4b87ea005fbcce54f169401a18a3c8c7edfb124d` with all six required workflows green. Owner-run Windows Docker Desktop acceptance remains open. Full recovery-set component verification remains out of scope.

**Goal:** Prove the integrity of an exact immutable database-only package without putting the offline age identity in the app, worker, scheduler or long-lived Backup Manager, and without importing SQL or extracting plaintext into live paths.

**Files:**
- Create: `scripts/backup-verifier.ts`
- Modify: `Dockerfile`, `compose.recovery.yaml`, `compose.backup-management.yaml`
- Create: `src/backups/verification-evidence.ts`
- Modify: `src/backups/backup-manager.ts`, `src/backups/backup-manager-http.ts`, `scripts/backup-manager-server.ts`
- Modify: `tests/backup-manager.test.ts`, `tests/backup-manager-http.test.ts`
- Create: `tests/backup-verification.test.ts`, `tests/backup-verifier.test.ts`
- Modify: `tests/compose-validation.test.ts`, `docs/deployment/docker.md` and the operator instructions in README when needed.
- Create: `scripts/verify-pending-backups.sh`, `scripts/verify-pending-backups.ps1`, `docs/decisions/ADR-004-host-scheduled-backup-verification.md`.

**Accepted interfaces and boundaries:**
- The one-shot verifier accepts one canonical backup-set UUID for explicit verification or the fixed `--pending` mode for scheduled polling. Pending mode obtains a bounded list of canonical IDs from the manager using the verifier-only token, then invokes the same UUID-only verification path. It never accepts a path, filename, recipient or shell fragment.
- The verifier receives the selected package directory read-only, the operator-owned age identity and trusted public recipients read-only, the exclusive global maintenance-operation lock, bounded tmpfs and a separate verifier-report token. It receives no database credential, DB network, Docker socket, host namespace, image-library mount or write access to package bytes.
- The Settings Backup Manager currently creates format-2 Database only packages. The explicit UUID verifier also supports complete recovery-set packages for the currently supported component kinds (database, runtime-config, runtime-secrets and paired Caddy data/config when ingress is enabled); optional app-data is rejected. The ADR-004 host-scheduled `--pending` queue remains restricted to scheduled Database-only packages.
- The verifier publishes a typed receipt containing backup-set ID, package digest, manifest digest (nullable only for a failed preflight), component digest/results, verifier version, UTC timestamp and stable result/failure code.
- A dedicated verifier-only HTTP token authenticates the receipt. It is not mounted into the app and is not accepted on normal manager operations. The manager re-reads the current record, re-hashes the package, compares the recorded manifest/component digests, and persists the receipt atomically outside MariaDB.
- An identical receipt is idempotent; a conflicting second receipt is rejected. Old records without the new digests remain unverified and cannot be promoted by a receipt that cannot be bound to a trusted package record.
- A successful receipt changes **integrity only**. It must not change source provenance or restore-test state. A failed/invalid/missing-key/unavailable attempt must never be represented as verified. Inconclusive attempts leave integrity unchecked.

**Phase A — architecture approval:**
- [x] Inspect existing age, database, component and recovery-set validation boundaries.
- [x] Accept ADR-003 for a disposable, operator-invoked database-only verifier with a separate narrow report token.
- [x] Accept ADR-004: poll the durable manager index from a host scheduler every 15 minutes using disposable Compose runs; do not give Folio containers Docker control or keep the age identity mounted.
- [ ] Confirm operator provisioning, rotation and recovery of the age identity and separate verifier-report token. Reuse the existing operator-managed age identity; do not invent key custody.

**Phase B — operator-invoked database verifier:**
- [x] Add receipt-validator tests for malformed IDs/digests/timestamps, duplicate/missing component results, oversized metadata, unknown fields, and invalid success/failure state combinations (`tests/backup-verification.test.ts`).
- [x] Add manager tests proving the package digest is recomputed, manifest/component digests match the stored record, identical receipts are idempotent, conflicting/stale receipts are rejected, and the manager preserves source provenance and restore-test status (`tests/backup-manager.test.ts`).
- [x] Add HTTP tests proving the verifier-only token can submit only a verification receipt; the app's manager token cannot submit receipts; the verifier token cannot list, download, schedule, delete or create backups (`tests/backup-manager-http.test.ts`).
- [x] Add structural hostile-container fixtures for malformed TAR, duplicate/unexpected regular members, symbolic/hard links, absolute paths and parent traversal; retain CLI UUID/path-argument and package-root/directory/file symlink refusal coverage (`tests/backup-verifier.test.ts`). Exact-head CI and Docker runtime passed on `14dfc0c78508fdd0aab0059a3a615f2b1433c898`.
- [x] Exercise the production age → gzip → SQL stream validator with real ephemeral age identities: valid payload acceptance, wrong-identity/authentication rejection, post-encryption ciphertext tampering rejected with the matching identity, corrupt-gzip rejection and SQL database-identity mismatch rejection (`tests/backup-verifier-payload.test.ts`). All 5 tests passed, 0 failed, 0 skipped inside the isolated `backup-verifier-test` Docker image on `6a4e933d9b1f8b452bffe80564f4ea6b208a1b5f`; the production verifier image does not include `age-keygen`.
- [x] Add full-package verifier fixtures for external package-sidecar mismatch, internal manifest-sidecar mismatch, component-digest mismatch, complete Database-only inventory preflight and unsupported recovery-set scope; verify that a failed exact-digest receipt persists `integrityState=failed` without changing provenance or restore-test state (`tests/backup-verifier.test.ts`, `tests/backup-manager.test.ts`). All new cases passed on exact branch head `dd982074c5266f1165076b5a6d1419b0cf980c52`.
- [x] Add CLI fail-closed tests for missing/extra arguments, path-like input, and invocation without the one-shot identity; the exact-head Docker smoke below exercises a valid encrypted package end to end (`tests/backup-verifier.test.ts`).
- [x] Implement a one-shot read-only verifier that does not require `MARIADB_ROOT_PASSWORD_FILE`, database credentials or DB network. Stream age plaintext through gzip and SQL-identity validation; never persist plaintext or import SQL (`scripts/backup-verifier.ts`).
- [x] Add the opt-in Compose verifier profile on a dedicated internal-only network. Compose and security regression tests assert that the app, worker, scheduler and manager do not receive the offline identity and the verifier receives no DB credential/network or Docker access.
- [x] Provide an explicit operator command accepting only the backup-set UUID. Explain that this manual action does not satisfy automatic scheduled verification (`docs/deployment/docker.md`).
- [x] Keep packages unchecked until every required check passes. Keep retention/deletion, uploads, recovery-set scope and website-triggered live restore disabled behind their independent gates.
- [x] Run focused Node tests, strict TypeScript, CLI/receipt tests, the isolated five-case age/gzip/SQL payload suite and Compose security validation. All six exact-head gates passed on `6a4e933d9b1f8b452bffe80564f4ea6b208a1b5f`: CI (593 total, 587 pass, 0 fail, 6 runner-only skips), Biome, MariaDB/Chromium + Docker runtime, migration/recovery, CodeQL and full-history secret scan. All five crypto-tool integration tests passed inside the Docker test image; ARM64 maintenance, isolated manager/verifier, encrypted component backup/restore and the Settings-managed backup → verifier → digest-bound receipt round-trip also passed.

**Phase C — host-scheduled automatic verification (Linux runtime verified; Windows owner acceptance open):**
- [x] Accept ADR-004 for Linux systemd and Windows Task Scheduler polling, using a 15-minute interval and the host's existing deployment identity.
- [x] Add the manager's oldest-first, 20-item pending-ID query, filtered to unchecked scheduled Database-only format-2 packages; add a verifier-token-only GET endpoint that returns IDs only.
- [x] Extend the one-shot CLI with `--pending`; validate unique canonical IDs and process them sequentially through the existing verifier and digest-bound receipt path.
- [x] Add fixed Linux Bash and Windows PowerShell wrappers and make the verifier Compose service wait for a healthy manager.
- [x] Pass exact-head Linux Docker runtime: created a real scheduled backup through the manager, discovered it through the verifier-only queue, verified it with `--pending`, asserted integrity-only state changes and verified a second pending run was a no-op. Runtime [#48940447988](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48940447988) passed on exact head `4b87ea005fbcce54f169401a18a3c8c7edfb124d`.
- [ ] Complete owner-run Windows Docker Desktop + Task Scheduler acceptance. Keep this gate open until tested on a real Windows host; do not infer Windows Docker Desktop behavior from Linux CI.
- [x] Exercise transient manager/receipt outage and lock-contention retry behavior; verify packages remain unchecked until a valid receipt is accepted. Verified in Docker runtime on code head `f0fb09b6f5dc10997a01eabaa7ddb7b1926a5d39`, with all six exact-head gates passing (CI #49015305226, Runtime #49015305233, Migration #49015305235, CodeQL #49015305267, secret scan #49015305229, Biome #49015305236).
- [x] Pass all six exact-head gates on `4b87ea005fbcce54f169401a18a3c8c7edfb124d`: CI [#48940447977](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48940447977), Docker/Chromium runtime [#48940447988](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48940447988), migration recovery [#48940448031](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48940448031), CodeQL [#48940447956](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48940447956), full-history secret scan [#48940447959](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48940447959) and Biome [#48940448037](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48940448037). CI: 596 tests, 590 passed, 0 failed, 6 runner-only skips.

**Acceptance for Phase B:** a database-only package becomes verified only when the one-shot verifier has checked the exact package digest, manifest schema/digest, database component size/digest, age authentication, gzip stream and database identity, and the manager has accepted the digest-bound receipt. A package failure may be recorded as failed; a missing key, failed report delivery or verifier outage remains unchecked. No live database, original image file or plaintext package content is changed.

## Explicit non-goals

- No native Windows runtime or host-installed scheduler.
- No app-owned image library backup or write access to /library.
- No browser access to the Docker daemon or unrestricted host filesystem.
- No cloud destination integration in this delivery.
- No silent default schedule, retention policy, RPO/RTO or storage ceiling.
- No one-click live restore before the dedicated orchestration decision is accepted and verified.


## Implementation checkpoint — 2026-12-11

**Current delivery branch:** draft [PR #412](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/412), `feat/phase4-backup-management-20261210`, latest verified code/test head `a21e584ba2052fc72398e9fbbcc920e91f40da93`. The Settings/recovery foundations were first integrated into `main` by [PR #411](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/411), main commit `32c200355c9171132257fd6f1f8e1952d43b5c34`.

**Implemented and verified in PR #412:** durable backup-manager state and schedule outside MariaDB; authenticated manager HTTP/client boundary; idempotent manual and scheduled **Database only** jobs; Settings schedule/manual controls, history/details/download; retry deadlines shared by Settings and scheduler; HTMX history refresh during active jobs and briefly after recently completed/failed/cancelled jobs; stable shared-notification sources keyed by durable job ID; safe fixed maintenance failure messages; and package/restore-test/provenance labels kept independent. The Docker runtime exercised the Settings-managed encrypted database backup end-to-end, isolated manager deployment and encrypted non-database component backup/restore. This does not mean the browser manager now backs up the whole recovery set.

**Exact-head acceptance — all passed on `4ab43684b7f7e8363247418ceade0f39fbcac771`:**
- Application CI [run #48691071611](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48691071611): 561 tests, 560 passed, zero failed, one skipped; type-check/build, shipped-asset comparison and Compose validation passed.
- Biome TypeScript lint [run #48691071618](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48691071618).
- Migration backup/restore recovery proof [run #48691071615](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48691071615).
- MariaDB/Chromium and Docker Compose runtime [run #48691071651](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48691071651), including ARM64 maintenance-image execution, isolated manager, component recovery and Settings-managed database backup.
- Full-history secret scan [run #48691071582](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48691071582).
- CodeQL [run #48691071573](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48691071573).

**Still blocked or incomplete — do not infer completion from the green workflows:**
- Management UI currently enables database-only backup scope. Whole-recovery-set scope/inventory/provenance evidence is not yet integrated into the manager.
- Packages are created as `integrityState=unchecked` / **unverified**. Format-2 Database only packages can become verified after either an explicit UUID-based one-shot verification or an accepted host-scheduled poll drains the pending scheduled-ID queue. A transient verifier/manager outage leaves a package unchecked for a later attempt. Whole-recovery-set component payload verification remains unsupported. The long-lived manager and host scheduler do not hold the offline decryption identity; it is supplied only to the disposable verifier.
- Retention preview protects unverified packages; pruning and deletion remain disabled until complete verified inventory, in-use protection and operation-lock revalidation are implemented.
- Upload staging remains disabled. The bounded streaming upload path, private staging-volume contract, hostile archive validation and authenticated verification are not integrated; do not buffer untrusted large archives in the web process.
- No website-triggered live-restore route or manager method exists. The separate no-Docker-socket app/worker writer-stop, one-shot restore, rollback and restart-recovery architecture decision remains unaccepted.
- Original image-library files remain outside Folio's managed database/recovery backup and read-only at `/library`; host/operator backup reference, key custody, off-host copies, Linux/Windows clean-host drills and owner-side acceptance remain separate.

PR #412 remains **open and draft**. Keep these gates visible; do not mark the complete Settings Backup & Restore feature finished or expose live restore, upload or pruning until their designs and exact-head evidence are accepted.

## Task 8 implementation checkpoint — 2026-12-12

**Verified payload-hardening head:** `a21e584ba2052fc72398e9fbbcc920e91f40da93` on [draft PR #412](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/412). ADR-003 is accepted for operator-invoked, format-2 Database only verification.

**Latest test-only follow-up:** `dd982074c5266f1165076b5a6d1419b0cf980c52` adds rejection fixtures for external package checksum mismatch, internal manifest checksum mismatch, component digest mismatch and unsupported recovery-set scope; it also exercises the complete Database-only inventory preflight and persisted failed-receipt semantics. All six exact-head workflows passed: CI [#48839138112](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48839138112), Biome [#48839138161](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48839138161), Docker/Chromium runtime [#48839138123](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48839138123), migration recovery [#48839138492](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48839138492), CodeQL [#48839138214](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48839138214) and full-history secret scan [#48839138223](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48839138223). CI log confirmed each added negative-case test; the runtime log confirmed the real encrypted backup → verifier → manager receipt path. No production implementation changed in this follow-up.

**Latest encrypted-payload regression head:** `6a4e933d9b1f8b452bffe80564f4ea6b208a1b5f` adds a fifth real age/gzip/SQL stream test that mutates ciphertext after encryption and confirms authenticated decryption rejects it with the correct private identity. All five payload tests passed in the isolated Docker image. All six exact-head workflows passed: CI [#48938197190](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48938197190) (593 total, 587 passed, 0 failed; six runner-only skips), Runtime [#48938197189](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48938197189), Migration recovery [#48938197243](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48938197243), CodeQL [#48938197200](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48938197200), full-history secret scan [#48938197198](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48938197198) and Biome [#48938197237](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48938197237). Runtime log confirms the tamper case, encrypted component backup/restore, and Settings-managed database backup → one-shot verifier → digest-bound receipt; source provenance stayed `local-job` and restore-test stayed `not-tested`. No production implementation changed.

**Implemented:** one-shot `backup-verifier` image/profile with read-only package and one-invocation age-identity inputs; exclusive maintenance-operation lock; no DB credential/network, Docker socket, or `/library` mount; stream-only age → gzip → SQL database-identity validation; separate verifier-report token; manager-side re-hashing and package/manifest/component digest binding; atomic durable receipt persistence; strict stored-state validation rejecting unsupported `verified` claims; and independent integrity/provenance/restore-test state. A Docker runtime test creates a real encrypted Settings-managed database package, invokes the verifier, and confirms the accepted receipt changes only integrity.

**Exact-head acceptance — all six passed on `99b1c0e4cb25610026f3307fb0d4943163fd7c58`:**
- Application CI [#48713553078](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48713553078): 575 tests, 574 passed, 0 failed, 1 skipped; strict TypeScript, maintenance TypeScript, production build, asset comparison and Compose validation passed.
- Biome [#48713553106](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48713553106): passed.
- MariaDB/Chromium + Docker runtime [#48713553020](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48713553020): passed. The verifier image was built/inspected; isolated component backup/restore passed; the Settings-managed database package was created, verified using the one-shot helper, and the manager accepted the receipt while source provenance remained `local-job` and restore-test remained `not-tested`.
- Migration recovery [#48713552940](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48713552940): passed.
- CodeQL [#48713552980](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48713552980): passed.
- Full-history secret scan [#48713552953](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48713552953): passed.


**Additive age-recipient rollover — automated test and runbook verified on exact head `f5f62549ca87f437ce486779444682c5e16dd85f`:** The operator guide documents a bounded overlap procedure using the existing pinned maintenance image, an eight-recipient maximum, paired old/new identities, challenge encryption in tmpfs, rollback and a hard no-retirement rule while old-only archives may exist. The dedicated `backup-verifier-test` image uses `age -R` with `AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT`; the same encrypted SQL package is authenticated, decompressed and identity-checked using both generated PQ identities. Runtime step “Verify encrypted payload rejection with pinned maintenance tools” passed. All six exact-head workflows passed: CI [#49017186370](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49017186370) (599 total, 592 passed, 0 failed, seven runner-only skips), Docker/Chromium runtime [#49017186394](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49017186394), migration recovery [#49017186386](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49017186386), CodeQL [#49017186415](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49017186415), full-history secret scan [#49017186417](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49017186417) and Biome [#49017186382](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49017186382). This is synthetic automated acceptance only: no real private identity, production archive, host ACL or operator key-recovery drill was exercised.

**Transient outage / lock-contention acceptance — verified on code head `f0fb09b6f5dc10997a01eabaa7ddb7b1926a5d39`:** The Docker Compose runtime stopped the manager and asserted both bounded pending-queue retrieval and receipt submission fail closed. It confirmed that the scheduled package remained `unchecked` / `unverified`, with `local-job` provenance and `not-tested` restore state. It then restored the manager, held the shared maintenance lock with a separate constrained container, asserted the concurrent pending verifier exited unsuccessfully, released the lock, and observed the next pending poll verify the same package. A final poll returned an empty queue. Exact-head CI [#49015305226](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49015305226), Docker runtime [#49015305233](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49015305233), migration recovery [#49015305235](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49015305235), CodeQL [#49015305267](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49015305267), full-history secret scan [#49015305229](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49015305229) and Biome [#49015305236](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49015305236) all passed. This is Linux Docker acceptance only; Windows Docker Desktop + Task Scheduler remains open.

**Still open:** owner-run Windows Docker Desktop + Task Scheduler acceptance; actual operator age-identity/recipient custody, old-only archive recovery and clean-host rotation drill (the additive overlap procedure and dual-identity automated payload test are implemented, but this is not host key-custody acceptance); app-data component verification (the current verifier rejects that optional component type); bounded upload staging; retention/pruning; website-triggered live restore; off-host copies and clean-host operator drills. Linux host-scheduled verification is exact-head verified on `4b87ea0`.


## Task 8D implementation checkpoint — 2026-12-13

**Verified implementation:** [draft PR #412](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/412), exact head `34be6874ecb91ca3a5ea7de77297096f5332d2a8`. The explicit UUID one-shot verifier supports format-2 **Database only** and **Folio recovery set** packages with the full currently supported component inventory: database, runtime-config, runtime-secrets, and both Caddy volumes when ingress is enabled. The optional app-data component remains intentionally unsupported and is rejected.

**Security and evidence behavior:** The verifier hashes the immutable outer package, validates the canonical manifest and exact member inventory, rechecks each ciphertext size/SHA-256, authenticates with the trusted age identity and streams component plaintext into bounded component-specific tar validators. It does not extract component archives or persist plaintext. The manager independently discovers the packager-created recovery set and validates the exact package/manifest/component digests and inventory before accepting the verifier receipt. A verified receipt changes integrity only; source provenance remains `local-job` and restore-test remains `not-tested`. The package bytes remained identical across verification.

**Runtime acceptance:** The Docker/Compose smoke created an ingress-enabled five-component recovery set from the real synthetic stack and verified all five payloads through the one-shot verifier and manager receipt. The preceding Caddy tamper test removes its deliberately corrupted archive and sidecars after the expected rejection, so the packager cannot select the bad fixture. All six exact-head gates passed: CI [#49065941561](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49065941561), MariaDB/Chromium + Docker [#49065941575](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49065941575), migration recovery [#49065941574](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49065941574), CodeQL [#49065941589](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49065941589), full-history secret scan [#49065941621](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49065941621) and Biome [#49065941623](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/49065941623).

**Scope limits preserved:** Settings creation and the ADR-004 host-scheduled `--pending` queue remain Database only. Recovery-set verification is explicit UUID only. Windows Docker Desktop + Task Scheduler, actual operator identity/key custody and old-only archive recovery remain owner-run. Upload staging, retention/pruning, live restore, off-host copies and clean-host drills are not implemented.
