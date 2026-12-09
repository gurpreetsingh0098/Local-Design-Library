# Docker readiness Phase 4 — data durability and recovery

**Status (2026-12-09):** Phase 3 dependency is satisfied; Phase 4 remains in progress. Tasks 1–5 are MERGED — VERIFIED (PRs #363, #365, #366, #367 and #369). Task 6 automated assurance coverage is also MERGED — VERIFIED: manifest/encryption unit tests, MariaDB tamper/wrong-key/database-identity/rollback proof, Caddy component-volume restore and injected rollback, scheduler restart/lock tests, and Compose least-privilege boundaries. Exact-head application CI [#48190550985](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190550985), MariaDB/Chromium + Compose runtime [#48190551137](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190551137), migration recovery [#48190551130](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190551130), full-history secret scan [#48190550978](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190550978) and Biome [#48190550983](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190550983) passed on exact head `054255ab4c7d60371ef02469a198c60e433e23d6` in PR #371. Task 7 Settings management, complete recovery-set packaging/provenance, retention, separate website restore orchestration and clean-host/off-host/operator acceptance remain open. Public/LAN ingress remains disabled.
**Owner of phase numbering:** Docker-only production-readiness workstream. This is not a new Folio redesign phase.
**Prerequisites:** [Master roadmap](../../roadmap/MASTER-ROADMAP.md), [Docker-only readiness audit](../../roadmap/DOCKER-ONLY-PRODUCTION-READINESS.md), [ADR-001](../../decisions/ADR-001-docker-ingress-and-file-secrets.md), [Phase 3 network and secrets plan](./2026-12-02-folio-phase-3-network-and-secrets.md), [Docker operator guide](../../deployment/docker.md).

## Goal

Provide a tested, portable recovery process for the database, original image library, runtime secrets/configuration, and (after Phase 3) Caddy certificate and local-CA state. A recovery bundle must be verifiable before it is restored, sensitive archives must be encrypted and access-restricted, and the app/worker must not be allowed to mutate MariaDB while it is replaced.

The phase must build on the existing logical MariaDB backup/restore command and preserve its checksum, metadata, pre-restore safety backup and recovery-on-failure behavior. It adds independent recovery assets rather than pretending that a database dump contains the complete application. The owner-facing Settings workflow is specified in [Folio Settings Backup & Restore](../specs/2026-12-06-folio-settings-backup-restore.md) and decomposed in its [implementation plan](2026-12-06-folio-settings-backup-restore.md); these are child deliverables of this Phase 4 plan, not a separate recovery architecture.

## Dependency and safety gates

- ADR-001 acceptance and Phase 3 implementation/verification are satisfied as recorded above. Continue using the Phase 3 service-scoped file-secret contract and isolated backend network; this does not authorize public/LAN ingress or relax the remaining owner-side host ACL and route checks.
- Use the service-scoped file-secret contract created by Phase 3. The scheduled backup service may receive only the MariaDB root credential needed by the approved maintenance workflow; it must not receive the app sign-in password or session signing secret. The app and worker must not receive the database root credential.
- The Docker daemon remains operator-controlled. No scheduled or one-shot backup container may mount the Docker socket, use host PID/network namespaces, or receive Docker daemon privileges.
- Never write to the original image library. It remains mounted read-only at /library. Backing up original image folders is a separate host-storage responsibility, not a database or application-container copy operation.
- No default backup cadence, RPO, RTO, retention period, off-host destination or encryption-key custodian is invented by this plan. The operator must configure those values before enabling scheduled backup. Scheduling is opt-in; automatic pruning is disabled unless an explicit retention policy is supplied.
- Keep the Phase 1 local restore drill and the real user catalog cutover as separate acceptance records. Fixture-backed CI does not prove the integrity of the user's private library.

## Recovery inventory and ownership

| Asset | Recovery treatment | Canonical owner / boundary |
|---|---|---|
| MariaDB catalog volume (folio-db-data) | Versioned logical dump, encrypted at rest, checksum and metadata validated; retain pre-restore safety backup | Existing db-tools utility, extended in this phase |
| Source image library (original image folders mounted at /library) | Back up independently with the operator's host storage backup system; restore the same directory structure and verify the read-only mount | Host/operator; Folio never writes or copies originals |
| Host secrets directory created by Phase 3 | Export separately as an encrypted archive; restore with restrictive host ACLs before starting services | Host/operator and Phase 3 Compose file-secret contract |
| .env and Compose/runtime configuration | Preserve a versioned non-secret configuration snapshot and recovery manifest; restrict paths and host-specific values | Operator; .env must be non-secret after Phase 3 |
| Caddy /data and /config named volumes (created by Phase 3) | Separate encrypted volume archives with ownership, mode, ACL and extended-attribute preservation; verify before enabling ingress | Volume-maintenance helper; /data is sensitive key storage |
| Folio app-data volume (generated thumbnails) | Not part of the minimum recovery set; treat as derived cache and regenerate by default. A warm-cache archive may be optional | App; thumbnails are regenerable |

Caddy /data contains managed certificate private keys and the local CA root private key (root.key). It is not a disposable cache. Never put its decrypted contents in a normal SQL backup, CI artifact, logs, or an unencrypted off-host copy. Restore /data and /config before enabling ingress on a replacement host. If the local CA root key cannot be recovered, explicitly retire the old client trust and distribute a newly fingerprint-verified root.crt; never try to reconstruct or export root.key.

## Backup format and encryption design

### Evidence labels are deliberately separate

A valid checksum and authenticated age decryption prove **component integrity**, not that the backup has ever restored successfully or who created the manifest. Keep immutable manifest metadata separate from mutable assurance evidence: store `integrityState`, source-provenance and `restoreTest` records in the durable backup index/attestation store outside MariaDB, keyed by the backup-set ID and SHA-256 of the exact canonical manifest bytes. A backup with intact components but no successful disposable restore drill must be described as **Integrity verified · Restore not tested**. A failed restore test remains visible with its timestamp and sanitized failure code, and does not invalidate the archive's cryptographic integrity. A checksum stored beside its component in the same unsigned manifest does not authenticate the manifest creator or its source claims. Treat uploaded metadata as untrusted, cross-check its database identity/version/schema against the decrypted payload and trusted operator configuration, and resolve a detached signature or equivalent tamper-evident provenance mechanism before cross-host/off-host restore is enabled.

### Recovery manifest

Manifest validation is a structural preflight only; it does not validate archive bytes, decrypt components, authenticate the manifest author or prove restorability. Keep these checks separate in code and in operator-facing status.

Create one machine-readable manifest per recovery point. It records only non-secret metadata:

- unique backup-set ID and UTC creation time;
- Folio source revision and deployed image digest when available;
- MariaDB server version, database name, schema/migration version and backup format;
- each component archive filename, exact encrypted byte size, SHA-256 checksum over the exact encrypted bytes and encryption status;
- verify the ciphertext checksum before age decryption; after authenticated decryption, validate compression and independently inspect the payload's database identity, server version and schema version;
- public age recipient IDs only; never private identities or secret key material;
- opaque source-library mount identity and operator-supplied host backup/snapshot reference; never raw host paths or image contents;
- the declared component inventory, including optional app-data/Caddy components; mutable integrity/provenance/restore-test results belong in the external evidence store.

The manifest must not contain passwords, session secrets, private keys, raw secret-file contents, or sensitive host environment dumps. A recovery set is incomplete if a required component is absent or its checksum/metadata does not validate. A component checksum stored in the same unsigned manifest does not authenticate the manifest origin or author; source, origin, scope and version claims from an uploaded manifest remain untrusted until checked against the decrypted payload and trusted local configuration.

### Encryption and key custody

Use age encryption in recipient-based mode for sensitive recovery archives. age supports streaming input/output, public recipients and offline private identities; see the [age command documentation](https://github.com/FiloSottile/age/blob/main/doc/age.1.ronn) and [age project](https://github.com/FiloSottile/age).

- Encrypt SQL dumps, secret/config archives and Caddy volume archives before they are published to the host backup directory or copied off-host. Use the recipient public key(s) for encryption; the corresponding private identity is kept separately from the backups and outside the Docker volumes being backed up.
- Permit multiple recipients so the operator can configure an independent recovery identity/custodian when desired. Require at least one trusted, operator-configured recipient before enabling encrypted backup; record only public age recipient IDs as descriptive metadata, never as a command or key selector.
- Pin the age tool version and verify its published checksum during image build. Do not download or install a moving latest version when a backup job starts.
- Stream archive data directly into encryption where possible. Do not leave decrypted SQL, secrets, root.key, or Caddy volume contents as persistent plaintext files. If a bounded temporary file is unavoidable, create it with restrictive permissions in the existing size-limited tmpfs and remove it on every exit path.
- For restore, mount the private age identity read-only only into the explicitly invoked restore helper. Do not mount it into app, worker, db or the scheduled backup service. A missing identity, wrong identity, failed authentication or corrupt ciphertext must abort before modifying the destination.
- Keep the private identity out of Git, .env, backup archives and the backup destination. Document its separate offline recovery and rotation procedure; losing all identities makes the encrypted recovery archives unusable.

### Native age recipient and identity policy

The format-2 validator supports the native classic X25519 recipient form (**age1…**, Bech32 HRP **age**, 32-byte public payload) for restoration compatibility, and the post-quantum MLKEM768-X25519/X-Wing form (**age1pq1…**, HRP **age1pq**, 1,216-byte public payload). Apply canonical Bech32 checksum and zero-padding rules to both; the age format explicitly has no 90-character Bech32 data-part limit. Reject mixed-case encodings, case-insensitive duplicate recipients, and any component whose recipient set mixes classic and post-quantum key types. See the [C2SP age format specification](https://github.com/C2SP/C2SP/blob/main/age.md#native-recipient-types).

For every **new format-2 backup**, encryption is post-quantum-only: generate an X-Wing identity using the pinned age release (currently age v1.4.0, released 2026-12-01) and configure only its corresponding public **age1pq1…** recipient. Set **AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT** on new encryption invocations so a legacy recipient cannot silently produce a non-PQ backup; this setting still permits decryption of existing classic archives. Classic **age1…** recipient IDs remain accepted by the manifest validator only so older format-2 material can be restored. They must never be used for new backup creation. A single component must not combine classic and post-quantum recipients. See the [age v1.4.0 release](https://github.com/FiloSottile/age/releases/tag/v1.4.0) and [post-quantum security guidance](https://github.com/FiloSottile/age/blob/main/doc/age.1.ronn#post-quantum-security).

The backup service reads public recipients only from an operator-owned, read-only recipients file; neither the browser nor an uploaded manifest can choose recipients or key paths. Keep that file separate from the private identity. The scheduled backup service receives no decryption identity. Supply the private identity only as an explicit, read-only mount to the one-shot restore helper; never mount it into the app, worker, database or scheduled backup service. The manifest stores public recipient IDs only and never selects a private identity.

### Versioned database archive

The existing db-tools backup currently writes a SQL gzip archive, SHA-256 sidecar and format=1 metadata. Preserve read compatibility for existing format=1 backups. New encrypted backups use a versioned format=2 metadata contract with an encrypted .age archive and checksum over the published ciphertext. Metadata records the compression/encryption format, database, UTC timestamp, MariaDB version, schema version, exact ciphertext archive size and public age recipient IDs.

Keep checksum validation, gzip validation after decryption, filename validation, database identity validation and pre-restore safety backup. Restore should stream authenticated decryption/decompression into the MariaDB client without persisting a plaintext SQL dump. A failed decrypt/checksum/metadata validation must not open the database for replacement. A failed SQL import must continue to trigger recovery from the pre-restore safety backup.

## Runtime architecture

### Scheduled logical database backup

Add an opt-in Compose backup profile with a dedicated unprivileged maintenance service using the pinned maintenance image. It connects only to the backend database network, has no published ports, does not mount /library or app-data, and has no Docker socket/daemon access. It receives only the database-administration secret required by the reviewed backup command and writes only to the configured backup destination.

The service runs its own bounded schedule loop in the container; it must not call Docker from inside itself. The normal Compose app/worker runtime remains unchanged when the backup profile is disabled. Require an explicit UTC interval/schedule to enable the service. Record the last success, last failure and backup-set ID without logging credential values. A transient failure must not create a manifest that marks an incomplete set as recoverable.

Retention is a separate opt-in policy. Automatic retention pruning is disabled by default, and no archive is deleted merely because a new backup succeeded. When configured, pruning must reject symlinks/unsafe paths, verify candidate metadata and checksums before removal, retain the configured minimum number and age window of known-good sets, and never prune the only valid recovery set. Off-host replication remains the operator's existing storage responsibility; do not invent or couple Folio to a cloud provider.

### Named-volume archive helper

Use a dedicated one-shot maintenance helper for Phase 3 Caddy volumes. The export path mounts the source volume read-only and the host backup directory for output. The restore path is explicitly invoked, validates and decrypts the archive before extraction, creates a safety archive of the current target, and mounts only the destination volume read-write. Preserve numeric UID/GID, file mode, timestamps, ACLs and extended attributes where the supported Docker volume filesystem provides them.

The helper must not mount the Docker socket, host network, host PID namespace, the database volume, /library, app-data, or unrelated secrets. Use bounded /tmp, read-only root filesystem, dropped capabilities, no-new-privileges and non-root operation. The Compose definition must bind the helper to only the exact Caddy data/config volumes being backed up or restored. Restore Caddy /data and /config before starting the ingress profile.

### Original images, secrets and off-host copies

- The host image library is backed up independently by the user's file/storage backup system. The operator's recovery manifest references the host backup/snapshot ID and expected source root(s). Folio's maintenance containers never copy, rename, modify or delete originals.
- Back up Phase 3 secret files independently from database and Caddy archives. Encrypt before copying off-host. Restore host ACLs and verify the service-scoped secret mounts before starting app/worker; never include secret values in manifest or test logs.
- Keep the post-Phase-3 .env and relevant Compose/configuration revision with the recovery set, but keep credentials in their own secret archive. Do not copy the pre-Phase-3 secret-bearing .env into a shared recovery location without encryption and access restrictions.
- Treat Caddy /data and secrets as separate security domains even if an operator stores their encrypted archives in the same off-host repository. They require separate restore access and audit trail.

### Website management interface and operation flow

The Settings interface is a child deliverable of Phase 4. Follow the [product/technical specification](../specs/2026-12-06-folio-settings-backup-restore.md) and [website implementation plan](2026-12-06-folio-settings-backup-restore.md). The interface must provide explicit schedule configuration, a recent backup-set list, Create backup now, details, portable-package download, staged upload/validation, confirmed deletion and a confirmed restore flow when the orchestration gate has been accepted.

- Keep the Settings page single-column with Libraries and Backup & Restore as separate sections.
- Keep schedule and job state outside MariaDB so database replacement cannot erase the schedule or the status of the restore job.
- The app may submit only authenticated, CSRF-protected, typed maintenance requests. It must not receive the database root secret, encryption identity, writable access to final archives, a Docker socket or arbitrary host-command capability.
- Uploads are staged privately and validated before they can become recovery points or restore candidates. Downloads are one portable package with manifest and integrity metadata; preserve the existing format-1 import/restore compatibility.
- Use the shared notification centre for job progress/results and the shared confirmation dialog for restore/delete. A browser refresh must not cancel or duplicate a durable job.
- The live Restore button is blocked until a separate accepted orchestration design proves that the app and worker remain stopped for the full database replacement without granting Docker daemon access to a container. Until then, only upload/staging/validation may be exposed; manual Compose restore remains the supported fallback.

## Restore sequence

1. Prepare a clean Docker host with a compatible Docker Engine/Compose or Docker Desktop Linux-container runtime. Retrieve the encrypted recovery set, its manifest, the separately held decryption identity, non-secret configuration and host image-library backup.
2. Validate the manifest and every encrypted archive checksum/size before restoring any destination. Decrypt only inside the approved restore workflow; reject unknown formats and wrong identities without changing live data.
3. Restore the host image folders with the operator's storage tool. Verify the expected directory tree and configure FOLIO_LIBRARY_PATH to the same mounted root. Start Folio with /library read-only.
4. Restore the Phase 3 secret files and host ACLs. Verify the required secret files and mount grants without printing their contents. Restore non-secret Compose configuration separately.
5. Start MariaDB only. Keep app and worker stopped for the entire database restore. Restore the logical database using the existing explicit --replace-database flow; retain the pre-restore safety backup until post-restore checks pass.
6. Restore Caddy /data and /config volumes from their encrypted archives. Verify volume ownership/modes and that the local CA root certificate fingerprint is unchanged when root.key was recovered. Do not enable ingress yet.
7. Start app and worker, verify authenticated app health, project/catalog counts, sources, scan queue and palette metadata, and ensure the mounted image library is still read-only. Let missing derived thumbnails regenerate or restore the optional warm cache.
8. Only after the app/database/library restore has passed should the operator enable ingress. Verify certificate availability, local-CA client trust, public ACME renewal path (if configured), and exact proxy trust. Keep the default loopback-only profile when ingress acceptance has not been completed.
9. Preserve the recovery set and safety backup until the operator records acceptance. A failed validation returns to the previous clean state; no source image folder or original database is deleted by the recovery process.

## Test and acceptance strategy

### Automated tests

- Unit tests for manifest schema/versioning, safe filenames, checksum/metadata validation, encrypted archive format, recipient handling, wrong/missing identity, ciphertext tampering and backward restore compatibility for format=1.
- Disposable MariaDB integration tests create format=2 encrypted backups, restore them into a fresh database, compare representative catalog/project/source/scan/palette rows, and verify that failed validation leaves the database unchanged.
- Failure-injection tests cover interrupted dump/encryption, truncated archive, missing sidecar, invalid manifest, failed SQL import and automatic recovery from the pre-restore safety backup.
- Volume helper tests use disposable fixture volumes with nested folders, non-default UID/GID, restrictive file modes, ACL/xattr fixtures where supported, symlinks and corrupt archives. Verify export is read-only, restore preserves allowed metadata, and failed validation does not replace the volume.
- Compose regression checks assert the backup service is opt-in, backend-only, non-root, read-only-root, bounded tmpfs, no published ports, no Docker socket, no /library mount, no access to app sign-in/session secrets, and only required backup destination/secret mounts.
- Scheduler tests verify UTC interval behavior, single-flight execution (no overlapping dumps), failure reporting, restart recovery, and that automatic pruning is disabled unless an explicit retention configuration is provided.
- The existing Linux/MariaDB and Docker Compose runtime workflows exercise the disposable backup/restore implementation. No test may access the user's real host library or production volumes.

### Operator acceptance (not satisfiable by CI alone)

- Configure the required RPO/RTO, backup cadence, retention and off-host destination; record the values in the operator's private runbook rather than inventing defaults in source.
- Generate and securely store the age identity separately from all backup destinations; perform a decryption rehearsal from the recovery copy.
- Complete a clean-host restore drill on Linux Docker Engine and on Docker Desktop using Linux containers on Windows. Windows host ACL/file-sharing behavior must be inspected separately; Linux CI cannot prove it.
- Restore the actual original image-library backup separately and verify known paths, projects, image counts, ordering, archived/pinned state, previews and palette searches.
- When Caddy is deployed, restore /data and /config, verify the original CA fingerprint and managed certificates, and confirm client trust. If the CA was lost, record the re-trust procedure and fingerprint of the replacement.
- Record pass/fail/not-run evidence, software versions, backup-set ID, target host type, and recovery steps. Keep original data and previous recovery sets untouched until the restore is accepted.

## Ordered Phase 4 implementation tasks

1. [x] Lock the recovery-set manifest, format=2 metadata and age recipient/identity configuration; preserve format=1 restore compatibility. **MERGED — VERIFIED** in PR #363 as `43de1876b392278ba67f57d070a815657fe0dab0`; bounded 128 KiB validation, classic/PQ native age recipient parsing and external integrity/provenance/restore-test evidence model.
2. [x] Build a pinned maintenance image containing the MariaDB client, archive tools and checksum-verified age binary; do not install tools at runtime. **MERGED — VERIFIED** in [PR #365](https://github.com/gurpreetsing0098/Local-Design-Library/pull/365), squash commit `017fc3d016a4f1bd419b0b6683f2d9e0da6889ec`. The pinned MariaDB 11.4.14 maintenance target carries age v1.4.0 amd64/arm64 verified with official Sigsum proofs and pinned SHA-256. Exact-head application, MariaDB/Chromium + Compose runtime, migration recovery, secret scan and Biome passed; ARM64 image was built and executed under QEMU.
3. [x] Extend db-tools to stream encrypted database backups and restore while retaining pre-restore safety backup and rollback behavior. **MERGED — VERIFIED** in [PR #366](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/366), merge commit `4e5d14ac3423f75f327f802b6bdf461ef9688399`, exact tested head `58e0c1654e62c8c39c51f3decb95b411d296f202`. Format-2 `.sql.gz.age` creation streams `mariadb-dump | gzip | age` with PQ-only recipients and `AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT`; ciphertext size/SHA and bounded metadata are written before the archive is published. The explicit restore-only helper receives the private identity read-only; format-1 `.sql.gz` remains restorable. Full authenticated decrypt/gzip and SQL database-identity preflight happen before the encrypted safety backup and SQL replacement; an import failure triggers rollback from that encrypted safety backup. Exact-head application CI, encrypted migration recovery, MariaDB/Chromium + Docker Compose runtime smoke, full-history secret scan and advisory Biome all passed.
4. [x] Add the opt-in scheduled db-backup service with explicit UTC schedule, single-flight execution, status reporting and retention disabled by default. **MERGED — VERIFIED** in [PR #367](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/367), squash merge `4892392c20f33378a530b01e815bba337ade2692`, exact tested head `1192d7bb1aef49dcd063f8ce682a5c61cd1376c7`. The dedicated Compose `backup` profile is off by default and requires an explicit operator-selected 1–720-hour interval. The first backup runs immediately if there is no last-success marker; later runs are scheduled from the most recent successful encrypted database backup, including manual and pre-restore safety backups. Missed intervals coalesce after downtime; failures are retried no sooner than one full interval later. Scheduler state and non-secret UTC status persist outside MariaDB. Scheduled/manual backup, verification and restore share one exclusive lock; busy one-shot operations return 75. The scheduler receives the database maintenance credential and public age recipients only—never the private age identity, original image library, app-data volume or Docker socket. Retention is disabled and no archive is pruned. Exact-head application CI [#48148482132](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48148482132), MariaDB/indexing/SQLite import and Docker Compose scheduler runtime [#48148482129](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48148482129), migration recovery [#48148482170](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48148482170), full-history secret scan [#48148482144](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48148482144), and Biome [#48148482163](https://github.com/gurpreetsing0098/Local-Design-Library/actions/runs/48148482163) all passed on the same exact head.
5. [x] Add service-scoped secret/config recovery and Caddy `/data` + `/config` volume export/restore without Docker socket or broad volume access. **MERGED — VERIFIED** in [PR #369](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/369), squash commit `a271ef6b1c1c5da02611dc43291424a441595aed`, exact tested head `e19f1f85fa89b4248fa6e5928508e2baed6ffb91`. The implementation provides encrypted component archives for six runtime secrets, non-secret configuration, and each Caddy volume. Eight isolated one-shot services are opt-in, networkless and non-root. Secret/config restores use protected staging and read-only archive inputs. Caddy restore preserves Docker-managed volume roots, restores only validated descendants as the Caddy service identity, and retains an encrypted pre-restore safety archive. Failure-injected partial extraction rollback, CA private-key mode rejection, Caddy ingress and staged restore passed Docker runtime. All five exact-head gates passed: application CI [#48175567474](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48175567474), MariaDB/Chromium + Docker Compose [#48175567459](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48175567459), migration recovery [#48175567720](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48175567720), full-history secret scan [#48175567555](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48175567555) and Biome [#48175567714](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48175567714).
6. [x] Add unit, MariaDB, volume, scheduler and Compose security tests, including tamper/wrong-key/failure injection. **MERGED — VERIFIED.** Task 6's assurance coverage is verified across the existing merged implementation: bounded manifest and encryption metadata unit tests (`tests/recovery-manifest.test.ts`, `tests/docker-db-maintenance-encrypted.test.ts`); MariaDB migration/restore proof for missing and wrong identities, ciphertext tampering, database-identity mismatch and import rollback (`scripts/migration-recovery-smoke.ts`); component-volume/Compose security contracts and runtime Caddy rollback after injected partial extraction failure (`tests/docker-component-maintenance.test.ts`, `.github/workflows/runtime-smoke.yml`); and scheduler contract/restart/lock/no-pruning checks (`tests/docker-db-scheduler.test.ts`, `.github/workflows/runtime-smoke.yml`). Exact-head verification on `054255ab4c7d60371ef02469a198c60e433e23d6` in [PR #371](https://github.com/gurpreetsingh0098/Local-Design-Library/pull/371): application CI [#48190550985](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190550985), MariaDB/Chromium + Compose runtime [#48190551137](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190551137), migration recovery [#48190551130](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190551130), full-history secret scan [#48190550978](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190550978) and Biome [#48190550983](https://github.com/gurpreetsingh0098/Local-Design-Library/actions/runs/48190550983) all passed.
7. [ ] Deliver the authenticated Settings Backup & Restore surface by following the linked child specification and plan. Include scheduling, recent history, manual backup, details, portable download, staged upload, validation, confirmed deletion and durable job status. Enable live website restore only after its no-Docker-socket orchestration decision is accepted and tested.
8. [ ] Complete the Docker operator guide with retention policy, encryption key custody, off-host copy, website job states, complete restore order and failure recovery. The opt-in scheduler enable/disable commands, UTC cadence, status file, retry behavior, shared lock and no-pruning boundary were added in PR #367. Keep clean-host and actual-library acceptance as Not run until performed by the operator.

## Explicit non-goals

- Do not deploy or enable Phase 4 runtime services until their own implementation, security boundaries and recovery tests are verified; the ADR-001 and Phase 3 prerequisites are now satisfied.
- No direct copy of MariaDB's raw data directory as a substitute for tested logical backup/restore.
- No app-owned copy or modification of original image folders.
- No cloud-provider integration, managed backup subscription, hosted secrets manager or remote control plane.
- No Docker socket mount, privileged container, host namespace, or container ability to orchestrate the Docker daemon.
- No automatic backup pruning or assumed RPO/RTO/retention defaults.
- No website-triggered live restore before the separately accepted orchestration design proves the app/worker stop boundary without Docker daemon access.
- No public ingress activation, public domain configuration or claim of production readiness.
- No deletion or mutation of original user data. One-time catalog migration tooling was retired after the owner-confirmed cutover (2026-12-04).

## Review and exit criteria

- The plan is complete only when the dependencies and acceptance criteria above are explicit; it does not mark Phase 4 implementation complete.
- Phase 4 implementation starts only after Phase 3 has an Accepted ADR and the Phase 3 runtime/security checks are merged and green.
- Do not mark Phase 4 complete until a documented clean-host recovery restores the database, independently backed-up original image library, service secrets/configuration and Caddy certificate/CA state (when ingress is deployed), and the encrypted recovery archives are verified.
- The local Docker-host restore drill, legacy catalog cutover, real image-library recovery and human visual acceptance remain separate operator-owned acceptance items.
