# ADR-003: Isolate authenticated backup verification in a one-shot maintenance service

## Status

Accepted — operator-invoked, one-shot verification is approved for format-2 **Database only** packages. Automatic host-scheduled polling for eligible scheduled Database-only packages is separately accepted by ADR-004; Windows Task Scheduler owner-host acceptance remains open. Full recovery-set component verification remains a separate gate.

## Date

2026-12-11

## Context

Folio's Settings Backup Manager currently creates a format-2 encrypted **Database only** recovery package and stores its durable job/index state outside MariaDB. The package's integrity remains `unchecked`. That is the correct state: the manager can inspect the manifest and package metadata, but it does not possess the offline age decryption identity.

The existing maintenance paths establish several constraints:

- `scripts/docker-db-maintenance.sh verify` validates the database package checksum, decrypts the age ciphertext, checks gzip and SQL database identity, but the script's startup requires the MariaDB root secret and prepares a database client. It is therefore not a least-privilege verifier to expose to the web manager.
- `scripts/docker-component-maintenance.sh` validates encrypted component metadata and checks decrypted tar members without extracting them, but its current operation model is backup/restore and expects component-specific paths.
- `scripts/docker-recovery-set.sh` packages a manifest and encrypted components, recording `integrityState: unchecked`. The package includes the manifest, manifest checksum and component ciphertexts; its external evidence record is not cryptographic verification.
- `scripts/backup-manager-server.ts` deliberately removes `AGE_IDENTITY_FILE` and `FOLIO_AGE_IDENTITY_FILE` from the environment used for backup creation. The long-lived manager also owns durable metadata and must remain separate from offline key custody.

The approved Settings specification requires integrity to mean all of: strict manifest structure, complete component inventory, exact ciphertext sizes and checksums, authenticated age decryption and payload/metadata consistency. It treats source provenance and a disposable restore test as separate assurance signals. A matching hash stored inside the same package is not proof of origin.

## Decision

Introduce a **dedicated, one-shot backup verifier**. The initial implementation is deliberately limited to operator-invoked verification of the format-2 **Database only** packages created by the Settings manager. An operator runs the verifier explicitly with a canonical backup-set UUID; the command does not accept a path or filename. The automatic post-backup trigger is not part of this accepted slice, and scheduled packages must continue to display `unchecked` until an operator invokes the verifier. Full recovery-set verification remains disabled until each component's complete validation contract is integrated. Do not add the offline decryption identity to the app, worker, scheduler, long-lived Backup Manager or existing database restore service.

The proposed verifier contract is:

1. It is started as an explicitly invoked, disposable Compose service. It accepts only a canonical backup-set UUID; it never accepts a host path, arbitrary filename, recipient path or shell fragment.
2. It receives the recovery-package directory as read-only, the operator-owned age identity as a read-only secret available only to that one invocation, trusted public recipients as read-only configuration, and a bounded temporary filesystem for transient metadata. It does not receive the MariaDB root password, any database credential, a Docker socket, host namespaces, the original image library or writable access to final package files.
3. It has no database network access and does not connect to MariaDB. Verification is read-only: decrypt streams are piped directly into bounded gzip/SQL-identity or tar-member validators. No SQL is imported, no live database is queried or changed, and no plaintext archive is persisted to the backup volume.
4. It validates the outer package before reading members: package size and SHA-256, safe package identity, manifest size/schema, manifest digest, exact expected member inventory, duplicate names, entry types, traversal/absolute paths and bounded component counts/sizes. It then compares every component's actual ciphertext size and SHA-256 with the manifest.
5. It verifies each component against the trusted local recovery policy. Database ciphertext must authenticate under age, decompress as gzip and contain the expected database identity and supported payload metadata. Component ciphertext must authenticate under age and pass the existing component-specific tar-member allowlists, type, path, ownership, count and expanded-size checks without extracting members.
6. It publishes a bounded evidence result to the manager over a dedicated internal-only verification network. The verifier receives a separate narrow report token; it cannot call backup, download, schedule, retention, delete or restore operations. The report contains the immutable backup-set ID, exact package and canonical manifest digests, component digests/results, verifier version, timestamp and sanitized failure code—never paths, key material, decrypted content or raw subprocess output.
7. The manager re-reads the current package record and recomputes the package digest before accepting a report. It accepts evidence only when the ID and digests still match the existing immutable record, writes the verification journal atomically outside MariaDB, and never trusts an `integrityState` or success claim embedded in the package.
8. The report changes **integrity only**. It must not set source provenance to `signature-verified` or change restore-test state. Signed-import provenance requires a separate detached-signature verification against an operator-trusted key. `Restore test passed` still requires a disposable restore of that exact backup-set ID.

The one-shot container should be attached only to a dedicated Compose network marked `internal: true`; the manager may join that network in addition to its existing private application network. The verifier must not join the database network or any ingress/public network. The exclusive global maintenance-operation lock must serialize verification with package creation and other maintenance operations; verification must not mutate package bytes.

### Verification outcome semantics

- **Verified:** every required package, manifest, component, authenticated-decryption and payload-consistency check passed for the exact package digest.
- **Failed:** a check positively establishes corrupt, tampered, malformed, incompatible or unauthentic package content.
- **Inconclusive / unavailable:** no trusted key is available, the verifier cannot start, or the report channel is unavailable. These conditions must leave `integrityState=unchecked`; they must not falsely mark a sound package failed or verified. Persist a sanitized attempt code separately if needed.

### Automatic host trigger — separately accepted by ADR-004

ADR-004 subsequently accepts a 15-minute host-scheduled polling trigger for eligible scheduled format-2 Database-only packages. A Linux systemd timer or Windows Task Scheduler invokes the disposable verifier's bounded `--pending` mode through the fixed Compose wrapper; the manager queue is limited to 20 oldest-first scheduled `local-job` Database-only IDs. The offline age identity is mounted only into each disposable verifier invocation. The app and manager receive neither Docker control nor the private identity. Linux Docker runtime now verifies a real scheduled package receipt and the fail-closed outage/lock-contention retry path on PR #412; Windows Docker Desktop + Task Scheduler acceptance remains an owner-run gate. This later trigger decision does not expand verification beyond Database-only packages or enable full recovery-set verification.

## Alternatives considered

### Put the private age identity in the long-lived Backup Manager

Rejected. The manager is always running, reachable by the app over an authenticated internal API and owns package/index operations. Giving it the offline identity would collapse the intended key-custody boundary and make compromise of the manager a persistent decryption capability.

### Reuse the existing `db-restore-tools` service

Rejected for verification. That service receives the MariaDB root credential, the age identity and database-network access for live restore. Read-only verification does not need those privileges. Reusing it would turn a read-only assurance task into a database-administration operation.

### Trust package checksums or manifest claims without decrypting

Rejected. A SHA-256 checksum detects accidental or deliberate byte changes only when compared with a trusted expected digest. A checksum stored beside the ciphertext or a manifest's own integrity field does not prove that age authentication succeeds, that the plaintext is valid, or that the manifest author is trusted.

### Keep a long-running verifier service with the identity mounted

Rejected. It avoids the trigger problem but makes the offline identity continuously available to a network-reachable service. That is not equivalent to an explicitly invoked one-shot helper.

### Use a one-shot verifier with a narrowly scoped evidence receipt

Recommended for the verification execution boundary. It preserves the manager's durable evidence ownership while confining the decryption identity to a disposable process. ADR-004 subsequently accepts a separate native host-scheduler trigger that invokes this same one-shot execution boundary.

## Consequences

- The manager and web app remain unable to decrypt packages; no age identity is mounted into either service.
- Package integrity can become verified only after independent authenticated decryption and consistency checks have succeeded.
- A verifier outage, missing identity or rejected report leaves the package unverified and protected.
- Retention/deletion, upload restore eligibility and any Restore action stay disabled until the relevant complete-inventory, locking and orchestration contracts also pass.
- The proposed network and callback add a narrowly scoped trust relationship; it must be authenticated, internal-only, idempotent and bound to the exact package digests.
- Automatic verification is implemented for scheduled Database-only packages through the separately accepted ADR-004 host trigger. Linux runtime acceptance is verified; Windows Docker Desktop + Task Scheduler owner-host acceptance remains open.
- Source provenance, restore-test evidence, original-image operator backups, key custody, off-host copies and clean-host recovery drills remain independent work.

## Implementation and acceptance sequence

1. Implement the accepted operator-invoked database-only verifier using the existing pinned maintenance image or a separately least-privilege verifier target. It must not require MariaDB credentials or a live DB connection.
2. Keep this ADR's operator-invoked verifier command limited to a canonical backup-set UUID. The later automatic host-scheduled trigger is a separate accepted extension documented in ADR-004.
3. Add strict outer-package validation and stream-only authenticated decryption. Reject duplicate/unsafe tar members, links, special files, oversized entries and decompression expansion before any extraction or live-data access.
4. Add the one-shot Compose service, internal-only report network and separate report token. Assert that the app, worker, scheduler and long-lived manager do not receive the age identity.
5. Add a typed, idempotent manager evidence-receipt contract. Bind every receipt to the exact backup-set ID, package digest, manifest digest and component digest set; reject stale, malformed, duplicate-conflicting or unauthorized receipts.
6. Add tests for valid packages, tampered ciphertext, checksum/manifest mismatch, malformed/duplicate/unsafe bundle members, missing or wrong identity, AEAD failure, corrupt gzip/tar, wrong database identity, component inventory mismatch, stale digest, invalid report token, interrupted verification and concurrent maintenance.
7. Run disposable Compose verification with synthetic test identities and encrypted fixtures, then application CI, TypeScript checks, Docker Compose runtime, migration/recovery, secret scan, CodeQL and code review on the exact branch head.
8. Keep the package `unchecked` until this evidence is produced. Never infer a restore test or signed source provenance from integrity verification.

## Non-goals

- No live database restore, SQL import, app/worker shutdown or restart orchestration.
- No Docker socket, privileged helper, host namespace or arbitrary host command path in Folio containers.
- No browser-supplied path, filename, recipient or key selection.
- No automatic promotion of a package's source provenance or restore-test state.
- No enablement of retention pruning, deletion or upload restore in this ADR.
