# ADR-004: Trigger scheduled backup verification from the host scheduler

## Status

Accepted — host-scheduled polling is the supported automatic trigger for format-2 Database only packages. Linux Docker Engine and Windows Docker Desktop use their native host schedulers. The trigger implementation is in progress; Linux Compose runtime acceptance and owner-run Windows Task Scheduler acceptance are separate verification gates.

## Date

2026-12-12

## Context

ADR-003 accepts a least-privilege, disposable verifier for operator-invoked format-2 Database only packages. It intentionally does not give Folio services Docker control or keep the offline age identity in a long-running service. The remaining requirement is to start that verifier automatically after Settings-managed scheduled backups, on both Linux Docker Engine and Windows Docker Desktop.

The manager already creates durable scheduled backup records outside MariaDB. It runs its own schedule loop, but the manager is deliberately unable to start containers. The one-shot verifier receives the private identity only for an individual invocation, joins a dedicated internal verification network and reports through a distinct token. The host operator already controls the Compose deployment and has a Docker client authorized to operate the Docker daemon.

Docker Engine's newer daemon-scheduled Compose Jobs feature is not an appropriate default for this deployment: it is experimental, needs an opt-in daemon extension and has a separate gRPC API exposure whose requests are not covered by Docker's HTTP API authorization plugins. The project does not require a daemon-level scheduler to run an ordinary one-shot Compose service.

## Decision

Use a small, fixed **host-scheduled polling trigger**. A native host scheduler periodically runs the existing one-shot backup-verifier Compose service in pending mode. The recommended cadence is every 15 minutes.

1. The scripts/verify-pending-backups.sh and scripts/verify-pending-backups.ps1 wrappers run one fixed command from the repository root:
   docker compose --file compose.yaml --file compose.backup-management.yaml --file compose.recovery.yaml --profile backup-management --profile backup-verification run --rm backup-verifier --pending.
   The command invokes the service's entrypoint, removes the container after completion, and does not publish ports. It does not mount or expose the Docker socket inside any container.
2. On Linux Docker Engine, a systemd oneshot service runs the shell wrapper as the existing deployment account. A systemd calendar timer triggers it every 15 minutes and uses Persistent=true so an elapsed run can be caught up after host downtime.
3. On Windows Docker Desktop, Windows Task Scheduler runs the PowerShell wrapper as the same interactive deployment account that operates Docker Desktop. Do not run the task as SYSTEM; Docker Desktop must be available in that user's session. A Windows Server deployment may use a non-SYSTEM deployment account that already has explicit Docker daemon access.
4. The one-shot verifier waits for the manager healthcheck, then authenticates to GET /v1/verification-pending using the existing verifier-report token. The endpoint returns only up to 20 canonical backup-set UUIDs. It never returns paths, filenames, manifests, package details or credentials.
5. The manager selects only oldest-first records created by the Settings scheduler where scope is database, archive format is 2, status is unverified, integrity is unchecked and no verification receipt exists. Manual backups, failed/verified packages, imported packages and recovery-set packages are excluded.
6. The verifier processes the bounded UUID list sequentially through the same strict single-package verification code used by the explicit operator command. Each accepted receipt remains bound to the package, manifest and component digests. If there are more than 20 candidates, later timer invocations continue with the remainder.
7. The existing global maintenance lock remains authoritative. Host schedulers must avoid parallel instances (systemd oneshot semantics; Task Scheduler's IgnoreNew policy). A lock conflict or service/report outage leaves the record unchecked; a later poll retries it. A confirmed content failure is recorded as failed and is not automatically retried as if it were a transient outage.
8. The task runs only where the host Docker daemon and required operator-managed secret files are available. The scheduled host account must already be trusted to operate the Compose deployment and read the configured host-side Compose secrets. Protect the repository, Compose files, wrapper scripts and secret directory from writes by the Folio application/container accounts.

## Trust boundaries

- App, worker, scheduler and Backup Manager still receive no Docker socket, Docker API credentials, host namespace or ability to create containers.
- The host task invokes one named, reviewed Compose service. It does not accept arbitrary service names, host paths, shell text, package paths or user-controlled arguments.
- The verifier remains non-root, read-only, network-isolated except for the private verifier network, and without database credentials, DB network, library mount or Docker control.
- The age identity and verifier-report token remain read-only Compose secrets mounted only into the disposable verifier invocation. No private identity is loaded into the host scheduler process, its command line or a long-lived Folio container.
- The report token can list only pending scheduled package IDs and submit digest-bound receipts. It cannot list the backup index, download packages, schedule or create backups, delete files, manage retention or restore.
- The poll is asynchronous rather than an inline callback. With an available host scheduler/daemon, a newly completed scheduled backup is normally considered within 15 minutes. If the host trigger or verifier is temporarily unavailable, it remains unchecked and is considered on a later poll. Automatic scheduling is not a promise that an offline host has verified data.

## Alternatives

### Enable daemon-scheduled Compose Jobs

Rejected as the baseline. Docker currently marks this feature experimental; it requires Docker Engine 29.10+ and Compose 5.8+, is disabled unless a daemon extension is explicitly enabled, and its gRPC Jobs API is exposed on daemon listen addresses outside the HTTP API authorization-plugin enforcement path. This introduces a new daemon-wide trust/configuration requirement when a fixed host scheduler and ordinary compose run already satisfy the use case.

### Add a Docker socket sidecar or Docker API client to the manager

Rejected. It would give a network-reachable long-running service container control over the host daemon and expand the compromise boundary of the web backup-management feature.

### Keep a long-lived verifier with the age identity mounted

Rejected. It would leave the offline decryption identity continuously available and would not preserve ADR-003's one-invocation key-custody boundary.

### Have the manager call back into a host agent

Rejected. It requires a persistent privileged host process or a new manager-to-host control channel. Periodic host polling keeps the trigger one-shot, stateless between runs and easy to audit.

## Consequences

- Scheduled Database-only format-2 packages are automatically selected and verified by the next host poll, rather than waiting for an operator to identify a UUID.
- The maximum batch is bounded at 20; later polls drain the remaining queue.
- A manager outage, identity-unavailable condition, lock contention or failed receipt delivery leaves the package unchecked. A later poll retries. A cryptographically or structurally invalid package can receive a durable failed receipt.
- Only integrity state changes. Source provenance remains local-job, and restore-test remains not-tested.
- This decision does not enable automatic verification of full recovery sets, uploads, retention/pruning, deletion, live restore or off-host backup copies.
- Docker daemon access remains an explicit host-operator privilege. On Linux, grant the selected deployment account only the host privileges already accepted for running this Compose deployment; do not give the privilege to a Folio container.
- Linux host timer acceptance can be exercised in the CI Docker Engine runtime. A clean Windows Docker Desktop + Task Scheduler run remains an owner-host acceptance requirement; CI cannot substitute for that host test.

## Implementation and acceptance sequence

1. Add a manager query that returns a bounded, oldest-first list containing only unchecked scheduled Database-only format-2 backup IDs.
2. Expose that query through a verifier-token-only endpoint; assert the normal manager token cannot use it and the verifier token cannot access general management routes.
3. Add pending mode to the one-shot verifier. Validate the manager response as a bounded array of unique canonical IDs; invoke the existing UUID-only verification path sequentially; preserve the sanitized failure and receipt semantics.
4. Add Linux and Windows host wrappers using the explicit Compose overlays and profiles. The verifier service must wait for a healthy manager and remain a disposable non-privileged container.
5. Update the operator guide with native systemd and Task Scheduler configuration, cadence, task identity, manual trigger and retry behavior.
6. Test selection filtering, endpoint authentication and response limits; test a real scheduled manager backup that is automatically verified via the pending-mode runtime path; test a repeat invocation as a no-op.
7. Re-run all exact-head application, MariaDB/Chromium + Docker runtime, migration recovery, CodeQL, full-history secret scan and Biome workflows. Keep Windows Task Scheduler/Windows Docker Desktop acceptance visibly open until an owner runs it.

## Non-goals

- No automatic verification of manual backups or imported archives.
- No recovery-set payload verifier or restore test.
- No persistent Docker client/daemon control in Folio containers.
- No private key or bearer token in a scheduled host command, command-line argument or environment variable.
- No new host-wide daemon extension, experimental Jobs API, privileged sidecar or arbitrary command runner.
