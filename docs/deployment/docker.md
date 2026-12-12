# Docker deployment

Folio's supported Node.js baseline is pinned in the repository-root `.nvmrc`; the app and worker Docker stages use the matching exact Node image tag. Docker Compose is the only supported way to run or deploy Folio. It supports Docker Desktop using Linux containers on Windows and Docker Engine with the Compose plugin on Linux. The app and its background indexing worker run on Node.js 26.14.0 in Linux containers. The app is published on host loopback only; this default deployment does not configure LAN access, a reverse proxy, or public HTTPS.

## Architecture

```text
Browser (this computer)
        |
127.0.0.1:<FOLIO_PORT>
        |
Folio app container (Node.js 26.14.0)
        |
        +-------------------------+
        |                         |
MariaDB container       Indexing worker container
        |                         |
Persistent named volume           +--- read-only bind mount --- Host image library
                                  |                              /library
                                  |
                                  +--- database queue access

MariaDB health
        |
        v
One-shot schema migrator (Node.js 26.14.0)
        |
        +--- successful completion gates app startup

Folio app data (thumbnail cache)
        |
Persistent named volume

Host backup folder
        |
Maintenance-only MariaDB client container
```

- The first `provision-db-users` one-shot waits for MariaDB health, reconciles the app/worker/migrator accounts, creates the migration ledger, and grants the migrator only DDL plus ledger and known legacy-backfill access. The `migrate` one-shot then runs as the migrator and applies the versioned schema baseline. Finally, `grant-db-users` verifies migration 0001 is applied, resets the role grants and installs the final table-level permissions. The app is not allowed to start until this finalizer succeeds. The app seeds the configured image source and initial scan state only after migrations complete.
- The web app, indexing worker, role provisioner, migrator and MariaDB are separate services on a private Compose network. Migration ordering is explicit: the migrator must complete before the app and worker services start. The worker starts after the app is healthy; no host cron job or host-installed Node.js runtime is required.
- MariaDB has no published host port.
- The app and indexing worker run as the unprivileged `node` user with read-only container filesystems, dropped Linux capabilities and `no-new-privileges`. The app's `/app/data` is a writable named volume; `/tmp` is a size-limited temporary filesystem.
- The host image folder is mounted at `/library` read-only. Folio does not modify original images.
- MariaDB data and Folio thumbnail data live in named volumes and survive container recreation and ordinary `docker compose down`.
- Database maintenance uses a separate, opt-in Compose profile. It is not started during normal app operation.

## Environment file

Folio uses the standard root `.env` file for non-secret Docker Compose settings. Copy the tracked `.env.example` template to `.env`. Compose automatically reads it from the repository root; it holds host paths, ports and non-secret application settings only.

Credentials are stored as six separate host files under `FOLIO_SECRETS_PATH` (default `./secrets`): `db_password`, `db_root_password`, `db_worker_password`, `db_migrator_password`, `auth_password` and `session_secret`. Compose mounts each file only into the services that need it at `/run/secrets/`. The root credential is available only to MariaDB, maintenance and the two short-lived role-provisioning services; the app, worker and schema migrator never receive it. These local Compose secrets are read-only bind mounts, not encrypted storage; protect the host directory with restrictive permissions/ACLs and back it up separately using an encrypted, access-controlled destination. Each file is a plain UTF-8, single-line value with no file extension. The loader tolerates one final LF or CRLF but rejects empty files, embedded line breaks, malformed UTF-8 and multiple trailing lines. A Compose file secret is a read-only host-file bind mount, not an encrypted vault; host and Docker administrators remain trusted.

The `.env` file is ignored by Git and excluded from the Docker build context. The `secrets/` directory is also ignored and excluded. The tracked `.env.example` contains no credential values. Never commit the host secret files or include them in shared/public backups.

## Existing checkout previously using `docker.env`

If this checkout already has a private `docker.env`, back up both `.env` and `docker.env` privately before changing anything. Do not overwrite the existing `.env` blindly: it may contain settings for a retired host-side database. Copy the **non-secret Docker settings** (`DB_NAME`, `DB_USER`, `FOLIO_LIBRARY_PATH`, port, backup path and any other non-secret options) into the new root `.env`. Move the existing credential values into their matching files under `FOLIO_SECRETS_PATH`: `DB_PASSWORD` to `db_password`, `MARIADB_ROOT_PASSWORD` to `db_root_password`, `AUTH_PASSWORD` to `auth_password`, and `SESSION_SECRET` to `session_secret`. Create new random values for `db_worker_password` and `db_migrator_password`; these credentials provision the new service accounts and must remain stable across restarts. Preserve the existing database and root passwords when reusing an initialized named MariaDB volume; changing a file alone does not rotate an already-initialized MariaDB account.

Then validate with `docker compose config --quiet` from the repository root. Normal commands no longer need `--env-file`. Once the stack configuration is confirmed, remove old secret-bearing values from `.env` and retire the old private `docker.env`. The repository continues to ignore `docker.env*` defensively.

## Existing checkout with secret values in `.env`

When updating an existing checkout, do not assume replacing `.env.example` changes your ignored local `.env`. Before starting the updated stack, migrate the four existing values from the current private `.env` into the matching files under `FOLIO_SECRETS_PATH`, then create new random worker and migrator passwords:

- `DB_PASSWORD` → `secrets/db_password`
- `MARIADB_ROOT_PASSWORD` → `secrets/db_root_password`
- `AUTH_PASSWORD` → `secrets/auth_password`
- `SESSION_SECRET` → `secrets/session_secret`

Use the values already in your current `.env`; do not generate a new database or root password when reusing an initialized MariaDB volume. Changing `db_password` alone does not rotate the password stored inside MariaDB. After securely writing and permissioning all six files, remove the four old secret assignments from `.env`, keep the other non-secret settings, and run the Compose validation and secret-access checks below. Do not echo secret contents into a terminal transcript or use them as command-line arguments. Keep a private recovery copy of all six files.

## First installation

1. Install Docker Desktop on Windows and ensure it is using Linux containers, or install Docker Engine and the Compose plugin on Linux.
2. From the repository root, copy `.env.example` to `.env`.
3. Edit `.env`. Set:
   - `FOLIO_LIBRARY_PATH`: absolute path to the image folder on the Docker host. For Windows, use a forward-slash path such as `D:/D Drive`; for Linux, use a path such as `/mnt/storage/design-library`.
   - `FOLIO_SECRETS_PATH`: host directory containing the six secret files; defaults to `./secrets`.
   - `DB_NAME` and `DB_USER`: database name and dedicated application account. Keep existing values when reusing a database volume.
   - `FOLIO_BACKUP_PATH`: optional host folder for database backups; defaults to `./backups`.
   - `FOLIO_COMPONENT_BACKUP_PATH`: separate encrypted secrets/config/Caddy archive folder; defaults to `./backups/components`.
   - `FOLIO_RECOVERY_STAGING_PATH`: private host folder for staged plaintext restores; defaults to `./recovery-staging`.
   - `FOLIO_PORT`: optional host port; defaults to `5057`.
4. Create the six private secret files. With Node.js installed on the host, run this from the repository root (it refuses to overwrite existing files):

   ```sh
   node -e "const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const dir='./secrets';fs.mkdirSync(dir,{recursive:true,mode:0o700});const values={db_password:crypto.randomBytes(32).toString('hex'),db_root_password:crypto.randomBytes(32).toString('hex'),db_worker_password:crypto.randomBytes(32).toString('hex'),db_migrator_password:crypto.randomBytes(32).toString('hex'),auth_password:crypto.randomBytes(24).toString('base64url'),session_secret:crypto.randomBytes(32).toString('hex')};for(const [name,value] of Object.entries(values))fs.writeFileSync(path.join(dir,name),value,{flag:'wx',mode:0o600});console.log('Created six secret files under '+dir+'.');"
   ```

   The sign-in password is stored in `secrets/auth_password`; read it locally with `cat ./secrets/auth_password` on Linux/macOS or `Get-Content .\secrets\auth_password` in PowerShell, then save it in a password manager. Do not paste secret values into shared logs, issues or chat.

   On Linux, `node` in the runtime image runs as an unprivileged user. After building the image, grant that user's group read access to the app secrets and the root secret needed by the non-root one-shot provisioners. The root credential remains unmounted from the app, worker and schema migrator:
   ```sh
   docker compose build app
   node_gid="$(docker run --rm --entrypoint id folio:local -g node)"
   chgrp "$node_gid" ./secrets
   chmod 750 ./secrets
   chgrp "$node_gid" ./secrets/db_password ./secrets/db_root_password ./secrets/db_worker_password ./secrets/db_migrator_password ./secrets/auth_password ./secrets/session_secret
   chmod 640 ./secrets/db_password ./secrets/db_root_password ./secrets/db_worker_password ./secrets/db_migrator_password ./secrets/auth_password ./secrets/session_secret
   ```
   Set `FOLIO_BACKUP_UID` and `FOLIO_BACKUP_GID` in `.env` to the host user's `id -u` and `id -g` so the opt-in maintenance service can read the root secret and write backups. If you use a different host account, set an equivalent explicit ACL rather than making the secret directory world-readable.

   On Windows Docker Desktop, restrict the folder and six files using NTFS ACLs. Grant read access only to the Windows account and Docker Desktop file-sharing context that must supply the files; do not grant broad `Everyone` access. Compose's local file-backed secrets are bind mounts. The owner-run Windows Docker Desktop verifier passed its pre-B3 service-scope checks on 2026-12-06. The updated B3 verifier also checks the bootstrap provisioner, migrator and final grant reconciler, but it has **not yet been rerun after those service additions**. **That script does not inspect NTFS ACL entries** and is not proof that the Windows ACL grants themselves are correct. Review the folder and each file's Security tab or `Get-Acl` output separately; do not assume Linux UID/GID values or container `stat` output prove Windows ACL enforcement.
5. Create the backup folder on the host before using backup commands. Windows PowerShell: `New-Item -ItemType Directory -Force .\backups | Out-Null`. Linux: `mkdir -p ./backups`.
6. Validate the Compose file and start Folio:

   ```sh
   docker compose config --quiet
   docker compose up -d --build
   ```

7. Open `http://127.0.0.1:5057` (or the configured `FOLIO_PORT`) and sign in with `AUTH_PASSWORD`.

On startup, the bootstrap provisioner first reconciles the three database identities and grants the migrator only the temporary schema and legacy-backfill permissions it needs. The one-shot migration service, implemented by the one-shot schema migrator, then creates the current schema in an empty database. When it finds an already complete current Folio schema with no migration ledger, it records an adoption marker only; it does not re-run DDL or modify catalog rows. The migration also recognises the known additive legacy schema variants previously upgraded during app startup: it adds the existing preview/project/scan columns, restores project-image ordering, creates the later scan/analysis tables, and preserves the prior visible-source re-scan behavior when preview metadata is introduced. Unknown or unrelated schema differences are rejected with an actionable error, and the app and worker remain stopped. After migration, the final grant reconciler verifies the migration ledger and installs the app/worker table-level permissions while removing temporary backfill access. The app starts only after this finalizer succeeds; it registers `/library` as the initial source only when the sources table is empty and seeds missing scan state. Once the app is healthy, the worker begins indexing the library and generating image palettes. It continuously checks for queued scans and visual-analysis work, including folders added later in Settings.

## Secret rotation

Keep a protected recovery copy of all six files before changing any credential. Never paste secret values into command arguments, environment variables, chat, issue comments or CI logs.

### MariaDB application account password

Changing `secrets/db_password` by itself does **not** change the password already stored in an initialized MariaDB data volume. Coordinate the database and file updates as one operation:

1. Back up the database and preserve the current `db_password` and `db_root_password` files in an encrypted, access-restricted recovery location.
2. Stop the app and worker with `docker compose stop app worker` so they cannot reconnect while the database credential is changing.
3. Use a restricted MariaDB administrative session to update the existing Folio database account with `ALTER USER`. Supply the new value from protected input or a short-lived permission-restricted option file; never put it in the client command line, shell history, `MYSQL_PWD`, or logs. The Compose `*_FILE` initialization variables do not perform this update.
4. Replace `secrets/db_password` with the same new value, keeping the single-line format and existing host ACLs. Recreate the dependents with `docker compose up -d --force-recreate app worker`, then verify that the app is healthy and the worker reconnects.
5. Keep the previous database password and file pair protected until the new stack is verified. If authentication fails, stop the dependents, restore the previous SQL account password and matching secret file as a pair, then recreate `app` and `worker`. Do not delete or reinitialize the database volume as a rollback method.

The MariaDB root password is separate. Changing `db_root_password` does not rotate the root account in an initialized volume; update that account explicitly through a restricted administrative session before replacing its file and recreating the services that use it.

### Worker and migrator database passwords

The `db_worker_password` and `db_migrator_password` files must stay aligned with the matching database accounts. The one-shot bootstrap provisioner reconciles both accounts from these files on each deployment start; do not rotate either file by itself while the app or worker is using the database.

1. Keep a protected recovery copy of the current six secret files and create new random, single-line values for the role password(s) being rotated.
2. Stop the app and worker so no runtime process continues using the old account password:
   ```sh
   docker compose stop worker app
   ```
3. Replace only the relevant file(s): `secrets/db_worker_password` and/or `secrets/db_migrator_password`. Keep the other database, root, sign-in and session values unchanged.
4. Recreate the one-shot startup chain and runtime services without recreating MariaDB or its named data volume:
   ```sh
   docker compose up -d --force-recreate provision-db-users migrate grant-db-users app worker
   ```
   Bootstrap updates the account passwords, migration rechecks the schema ledger, the finalizer restores the least-privilege grants, and the app/worker restart only after the chain succeeds.
5. Verify `docker compose ps`, the app health endpoint and the worker logs before retiring the protected old role-password copy. If a role cannot authenticate, restore its previous secret file and rerun the same service chain. Never remove or reinitialize the MariaDB volume as a credential rollback method.

### Sign-in password

Replace `secrets/auth_password` with the new sign-in password and recreate the app:

```sh
docker compose up -d --force-recreate app
```

Verify a fresh sign-in before retiring the protected previous file. This changes the password for new sign-ins; it does not, by itself, rotate the session-signing key.

### Session-signing secret

Replace `secrets/session_secret` with a newly generated high-entropy value and recreate the app with the same command. Rotating this secret invalidates all existing signed sessions, so users must sign in again. Keep the previous value in the encrypted recovery copy until the new app is healthy and sign-in has been checked. To roll back, restore the previous session file and recreate the app again.


## Database backup and restore

The maintenance commands create logical MariaDB backups without placing database credentials in command-line arguments. The pinned, opt-in maintenance image is separate from the Folio app/worker image and includes the MariaDB 11.4.14 client, archive tools and age v1.4.0. The amd64 and arm64 age assets are pinned by SHA-256 and verified using the official Sigsum release proofs and pinned trust keys. The app and worker images do not contain age tooling.

Build the maintenance image:

```sh
docker compose --profile maintenance build db-tools
```

### Configure encryption keys once

New database backups use format 2: a gzip-compressed logical SQL stream encrypted directly with age using native post-quantum X-Wing recipients (`age1pq1…`). New writes require `AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT`. Keep the private identity separate from the backup directory and protect an offline copy: loss of every matching identity makes encrypted backups unrecoverable.

Create the host `secrets` folder and `backups` folder, then use the pinned maintenance image to generate a keypair. On Windows PowerShell:

```powershell
New-Item -ItemType Directory -Force .\secrets, .\backups | Out-Null
$Secrets = (Resolve-Path .\secrets).Path
$BackupUid = "1000" # Match FOLIO_BACKUP_UID in .env.
$BackupGid = "1000" # Match FOLIO_BACKUP_GID in .env.
docker run --rm --user "$($BackupUid):$($BackupGid)" --mount "type=bind,src=$Secrets,dst=/age-keys" --entrypoint /bin/bash folio-maintenance:local -ec 'umask 077; age-keygen -o /age-keys/age-identity.txt >/dev/null 2>&1; age-keygen -y /age-keys/age-identity.txt > /age-keys/age-recipients.txt; chmod 640 /age-keys/age-identity.txt /age-keys/age-recipients.txt'
$Recipient = (Get-Content .\secrets\age-recipients.txt -Raw).Trim()
if ($Recipient -notmatch '^age1pq1[023456789acdefghjklmnpqrstuvwxyz]+$') { throw 'The pinned age tool did not produce a post-quantum recipient.' }
```

Set these paths in the private root `.env` (the tracked `.env.example` includes the same non-secret path examples):

```dotenv
FOLIO_AGE_RECIPIENTS_PATH=./secrets/age-recipients.txt
FOLIO_AGE_IDENTITY_PATH=./secrets/age-identity.txt
```

The public recipient file is mounted read-only into the opt-in backup service. The private age identity is mounted read-only only into the one-shot restore and verifier helpers. The application, worker, database, backup writer and long-lived manager never receive the private identity. Keep every private identity outside `backups/`, out of Git and out of any archive it encrypts. Multiple trusted PQ recipients may be configured as separate lines (up to eight); never mix classic X25519 and PQ recipients in a new format-2 component. Each identity must remain paired with its public recipient for as long as any backup encrypted only to that recipient must remain recoverable.

### Additive age-recipient rollover

The supported rollover is **additive**, not an in-place key replacement. New archives can be encrypted to an overlap list containing the existing and replacement PQ recipients, so either retained identity can decrypt archives created during the overlap. This procedure does not re-encrypt old archives, rotate the Backup Manager bearer tokens, or authorize retiring an identity. Keep the previous identity and its original recipient file in protected offline custody; with pruning and re-encryption disabled, old-only archives may need that key indefinitely.

1. Pause the native host verification timer/task and the Compose database scheduler, then wait for in-flight backup, restore and verifier operations to finish. On Linux, stop `folio-backup-verification.timer`; on Windows, use `Disable-ScheduledTask` with the exact task name recorded during installation. Do not use SYSTEM for a Docker Desktop task:
   ```powershell
   docker compose --file compose.yaml --file compose.recovery.yaml --profile backup stop db-backup-scheduler
   ```
   With both triggers paused, drain the scheduled verifier queue using the configured `verify-pending-backups` wrapper until it reports no pending work. Explicitly verify any other unchecked Database-only package with its canonical backup-set UUID before switching identities.
2. Make a protected offline recovery copy of the current `age-identity.txt` and `age-recipients.txt`. Record their version together; do not place the private identity in the backup folder, Git, a runtime-config archive or the package it encrypts. Do not overwrite either active file.
3. Generate a new versioned keypair with the pinned maintenance image. In PowerShell, choose filenames that do not already exist:
   ```powershell
   $Secrets = (Resolve-Path .\secrets).Path
   $BackupUid = "1000" # Match FOLIO_BACKUP_UID in .env.
   $BackupGid = "1000" # Match FOLIO_BACKUP_GID in .env.
   docker run --rm --user "$($BackupUid):$($BackupGid)" --mount "type=bind,src=$Secrets,dst=/age-keys" --entrypoint /bin/bash folio-maintenance:local -ec 'umask 077; test ! -e /age-keys/age-identity-next.txt; test ! -e /age-keys/age-recipient-next.txt; age-keygen -o /age-keys/age-identity-next.txt >/dev/null 2>&1; age-keygen -y /age-keys/age-identity-next.txt > /age-keys/age-recipient-next.txt; chmod 640 /age-keys/age-identity-next.txt /age-keys/age-recipient-next.txt'
   $NewRecipient = (Get-Content .\secrets\age-recipient-next.txt -Raw).Trim()
   if ($NewRecipient -notmatch '^age1pq1[023456789acdefghjklmnpqrstuvwxyz]+

### Create and verify a backup

The recovery overlay is intentionally opt-in; normal application startup does not require age key files:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile maintenance run --rm db-tools backup
```

A format-2 database component contains three files in the host backup folder: `.sql.gz.age` ciphertext, a SHA-256 checksum over the encrypted bytes (`.sha256`), and bounded component metadata (`.meta`). The dump is streamed from MariaDB through gzip directly into age; plaintext SQL is not written as a persistent archive or temporary file. The archive is published last after its metadata and checksum are complete. Keep the three files together and protect the folder like the database itself.

Verify the complete encrypted payload before planning a restore:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile restore run --rm --no-deps db-restore-tools verify folio-db-<timestamp>.sql.gz.age
```

Verification checks the ciphertext size and SHA-256, bounded metadata, and the full age decryption plus gzip validation. Age provides confidentiality and detects changes to an encrypted stream, but it does not prove who created the archive: anyone holding the public recipient can create a valid encrypted file. The SHA-256 sidecar is not a digital signature, and neither it nor the `.meta` sidecar authenticates the archive publisher. Restore only from an operator-controlled backup directory; do not restore files supplied by an untrusted source, even when `verify` succeeds. Before adding uploads, remote imports or web-triggered restore, bind the archive digest to a trusted provenance record and verify that record before decrypting or importing. The `.meta` sidecar is not the canonical Phase 4 recovery-set manifest/evidence index, and component verification is not a clean-host restore test.

### Restore a backup

Restore is an explicit operator operation. Stop both database writers first and keep them stopped until the restore has completed and the database has been checked:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml stop db-backup-scheduler
docker compose stop worker app

# Replace the database using the one-shot helper that alone receives the private identity.
docker compose --file compose.yaml --file compose.recovery.yaml --profile restore run --rm --no-deps db-restore-tools restore folio-db-<timestamp>.sql.gz.age --replace-database

docker compose up -d app worker
# Re-enable scheduled backups only after the restored database is checked:
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup up -d db-backup-scheduler
```

The helper verifies that the private identity matches the configured public recipients, checks the requested archive (including complete authenticated decryption and gzip validation) before writing a safety copy or replacing the database, then creates a new encrypted format-2 safety backup. Existing format-1 `.sql.gz` backups remain restorable; their restore still requires the configured PQ identity/recipient pair because the pre-restore safety copy and rollback path are encrypted format 2. If the SQL import fails, the helper attempts to recover from the encrypted safety backup and reports its location. If automatic recovery also fails, preserve that safety archive and perform operator-led recovery. Never restart app/worker until database health and the restored catalog have been checked.

These are database-only components. They do not include original image files, generated thumbnails, `.env`, application secrets or Caddy `/data` and `/config` volumes. Back up the complete original image-library root independently; Folio keeps `/library` read-only. Protect `secrets/` and the private age identity separately with encrypted, access-controlled off-host copies. The scheduler below covers only the encrypted database component; it does not package the complete recovery set, recover Caddy state, or expose backup/restore controls in Settings.

### Caddy component backup and restore, service secrets and runtime configuration

A database dump is not a complete Folio recovery set. Keep each recovery component in its own encrypted archive family:

- runtime-secrets contains exactly the six service credential files. The exporter can read those six files and the public age recipients. The restore helper receives the private identity only when explicitly invoked and writes into a protected staging folder; it never replaces the live secrets directory.
- runtime-config contains the private host .env settings and the deployment files compose.yaml, compose.recovery.yaml, caddy/Caddyfile and caddy/entrypoint.sh. It refuses to archive an .env file that contains recognized raw password, token or secret assignments. Restores go to staging for review, not over the running checkout.
- caddy-data and caddy-config are separate encrypted snapshots of the two Caddy named volumes. Caddy /data contains managed certificate private keys and the local CA root.key. Treat the data archive as highly sensitive.

Caddy component archives contain only descendants beneath the existing `/data/caddy` or `/config/caddy` state directory. The Docker-managed volume mountpoint (`root:root`, mode `0755`) and Caddy storage root (`root:root`, sticky mode `1777`) are preserved in place and are never archived, cleared or extracted over. Every archived descendant is validated as owned by the Caddy service identity; restore extracts as that non-root identity (`--no-same-owner`) inside the preserved sticky directory, so no Docker socket, root helper or `chown` capability is needed. Empty Caddy state directories are represented by valid empty archives.

The eight component services are opt-in one-shot maintenance jobs. They have no network, Docker socket, host PID namespace, published ports, library mount, database mount or app-data mount. Exporters mount their source read-only and receive only public recipients. Restore helpers mount only the exact Caddy destination volume they replace (or a protected staging directory for secrets/config) and receive the read-only private identity. All component jobs use the same exclusive maintenance lock as database backup, verification, restore and scheduling. Verification and secret/config staging restore mount their component archive folder read-only; the separate shared lock file remains writable. Only component backup and Caddy restore need a writable component archive folder, because Caddy restore publishes its encrypted pre-restore safety archive there.

Create four component archive subfolders (caddy-data, caddy-config, runtime-secrets and runtime-config) and the staging folder on the host. Each helper mounts only its matching component subfolder, separate from the SQL backup folder and the other component folders. A runtime-secrets restore helper therefore cannot list or read Caddy ciphertext, and a Caddy helper cannot list database or runtime-secret archives. On Linux, the group ID configured by FOLIO_BACKUP_GID must be the dedicated backup group that can access the component subfolders and the private age identity/recipient files. Give each component subfolder mode 2770 and the key files mode 0640 with that group; the Caddy helper runs as UID/GID 10001:10001 with the backup group as a supplementary group. The shared database maintenance lock is mounted as a single file, not as the whole .folio-state directory. After the first database maintenance backup creates the lock, its mode is set to 0660. On Windows Docker Desktop, configure equivalent restrictive NTFS ACLs for the component folder, the lock file, and the key files; Linux UID/GID mode bits inside a container do not prove that the host ACLs are correct.

~~~sh
mkdir -p ./backups/components/caddy-data ./backups/components/caddy-config ./backups/components/runtime-secrets ./backups/components/runtime-config ./recovery-staging

set -Eeuo pipefail

# Read the exact group ID configured for FOLIO_BACKUP_GID in .env.
BACKUP_GID="$(awk -F= '$1 == "FOLIO_BACKUP_GID" { print $2 }' .env)"
case "$BACKUP_GID" in
  ''|*[!0-9]*) echo "Set a numeric FOLIO_BACKUP_GID in .env first." >&2; exit 1 ;;
esac

# On Linux, apply that dedicated group to each component archive folder.
for component_dir in ./backups/components/caddy-data ./backups/components/caddy-config ./backups/components/runtime-secrets ./backups/components/runtime-config; do
  chgrp "$BACKUP_GID" "$component_dir"
  chmod 2770 "$component_dir"
done

# Initialize the common lock by completing one database backup first.
docker compose --file compose.yaml --file compose.recovery.yaml --profile maintenance run --rm --no-deps db-tools backup

# Preserve the user's opt-in state: do not start an inactive ingress service.
caddy_was_running="$(docker compose --profile ingress ps --status running -q caddy)"
restore_caddy_state() {
  if [ -n "$caddy_was_running" ]; then
    docker compose --profile ingress start caddy
  fi
}
trap restore_caddy_state EXIT

# Snapshot Caddy's mutable volumes only when ingress was already enabled.
if [ -n "$caddy_was_running" ]; then
  docker compose --profile ingress stop caddy
  docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps caddy-data-backup backup
  docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps caddy-config-backup backup
fi

# Service secrets and runtime configuration are always separate encrypted archives.
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps runtime-secrets-backup backup
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps runtime-config-backup backup

restore_caddy_state
trap - EXIT
~~~

When ingress is disabled, skip the two Caddy volume commands. The recovery manifest rules do not permit Caddy components in a recovery set whose ingress setting is disabled. If ingress is enabled, both caddy-data and caddy-config must be backed up and restored together.

Validate encrypted archives before planning a restore. A verification service has the private age identity because decryption is required; the export service never receives it:

~~~sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps caddy-data-restore verify folio-caddy-data-manual-<timestamp>.tar.age
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps runtime-secrets-restore verify folio-runtime-secrets-manual-<timestamp>.tar.age
~~~

Secrets and runtime configuration restores are staging operations. They do not overwrite the live files:

~~~sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps runtime-secrets-restore restore folio-runtime-secrets-manual-<timestamp>.tar.age
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps runtime-config-restore restore folio-runtime-config-manual-<timestamp>.tar.age
~~~

The helper prints the generated staging subfolder beneath FOLIO_RECOVERY_STAGING_PATH. Secret files are staged with mode 0600 in a mode 0700 directory. Apply the target host's owner and ACL policy before copying them into FOLIO_SECRETS_PATH, then run the Docker secret-access verifier before starting app, worker or database. Review staged runtime configuration against the trusted Git revision and the target host's library/backup paths before applying it. Do not make the staging folder world-readable or copy it into shared/public storage.

For a Caddy restore, first stop Caddy and keep public/LAN ingress disabled. The Caddy restore command requires the explicit --replace-component flag, validates the encrypted archive and all tar members before mutation, creates and validates an encrypted pre-restore safety archive, then replaces only its matching named volume. The `caddy-data` validator rejects ACL-bearing entries and group/other write permissions; every `.key` file must be a regular file, owner-readable and non-executable, with no group/other permissions. An interrupted extraction triggers rollback from the encrypted pre-restore archive; the operator command exits non-zero after a successful rollback so the failed restore is not reported as success. Restore both caddy-data and caddy-config before restarting Caddy. Review the Caddy certificate state and configuration before enabling ingress. Never export or distribute /data/caddy/pki/authorities/local/root.key in plaintext. If that key cannot be recovered, retire the old local CA trust and distribute a newly fingerprint-verified public root certificate; do not recreate the old private key.

On a replacement host where the Caddy named volumes do not exist yet, first let Docker initialize their directory skeleton from the pinned Caddy image without starting ingress. Creating the container mounts and seeds the empty named volumes but leaves Caddy stopped; verify it is not running before restoration:

```sh
docker compose --profile ingress create --no-deps caddy
test -z "$(docker compose --profile ingress ps --status running -q caddy)"
```

For an explicit Caddy recovery, record whether ingress was running, stop it, restore both matching volumes, verify the restored certificate/configuration state, and restart ingress only if it was running beforehand:

```sh
caddy_was_running="$(docker compose --profile ingress ps --status running -q caddy)"
if [ -n "$caddy_was_running" ]; then
  docker compose --profile ingress stop caddy
fi

docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps caddy-data-restore restore folio-caddy-data-manual-<timestamp>.tar.age --replace-component
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps caddy-config-restore restore folio-caddy-config-manual-<timestamp>.tar.age --replace-component

# Review recovered state before enabling ingress.
if [ -n "$caddy_was_running" ]; then
  docker compose --profile ingress start caddy
fi
```

Component restore rejects ciphertext archives larger than 4 GiB, expanded payloads larger than 8 GiB, and archives containing more than 20,000 members. Caddy source snapshots are checked against the same expanded-size and member-count bounds before encryption; an oversized component is rejected instead of producing an archive that the restore path cannot safely accept.

Component archive sidecars provide ciphertext size, SHA-256 and component metadata. They do not yet constitute the canonical whole-recovery-set manifest, trusted archive provenance, or a restore-test evidence record. A component verify operation checks the encrypted payload and archive structure; it does not prove the archive publisher or a successful clean-host recovery. Whole-set packaging, provenance evidence, retention, Settings management and clean-host/off-host acceptance remain later Phase 4 work.

### Opt in to scheduled database backups

Automatic scheduling is separate from the normal Folio stack and is **off unless explicitly enabled**. Enable it only after the normal Folio deployment has completed database provisioning and application migrations; the backup profile waits for MariaDB health but does not replace the normal app setup/migration flow. Choose a whole-hour interval from 1 to 720 in the private root `.env`; there is deliberately no built-in cadence. For example, set `FOLIO_BACKUP_INTERVAL_HOURS=24` only when a daily interval is the schedule you have chosen.

Start the scheduler with the recovery overlay and its dedicated profile:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup up -d db-backup-scheduler
```

When no successful encrypted database backup is recorded, the first run starts immediately. Thereafter, the interval is measured from the last successful backup: completion of the latest successful format-2 database backup, including a manual or pre-restore safety backup. The schedule uses UTC. After host or container downtime, missed intervals are coalesced into one backup; missed runs are never replayed as a burst. A failed attempt is recorded and retried no sooner than one interval after the failure.

The scheduler and one-shot maintenance commands share an exclusive lock in `backups/.folio-state/`. A scheduled backup, manual backup, verification or restore cannot overlap another maintenance operation. A one-shot command that finds the lock busy exits with status 75 and can be retried after the current operation completes.

Inspect durable, non-secret scheduler status and logs:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup exec -T db-backup-scheduler cat /backups/.folio-state/scheduler-status.json
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup logs --tail=50 db-backup-scheduler
```

The scheduler receives only the database maintenance credential and public age recipients. It never receives the private age identity (the restore identity), the original `/library` mount, app data or the Docker socket. The schedule state, last-success marker and JSON status live outside MariaDB under `backups/.folio-state/`; keep this folder with the backup directory. **Automatic retention is disabled; pruning is not implemented and no archive is deleted automatically.** This legacy `db-backup-scheduler` is separate from the Settings-managed manager described below; use one schedule source at a time.

Stop and remove the scheduler container to disable future scheduled runs without deleting backups or state:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml stop db-backup-scheduler
docker compose --file compose.yaml --file compose.recovery.yaml rm -sf db-backup-scheduler
```

Before an operator restore, stop the scheduler so the maintenance window is explicit. The shared lock still prevents overlapping operations if a one-shot command is started concurrently.

### Settings-managed database backup controls (separate opt-in profile)

Folio can expose authenticated **Backup & Restore** controls in Settings through a dedicated internal manager service. This is an opt-in database-only management surface; it does not replace the documented operator recovery helpers or the separately managed image-library backup. It is independent from the legacy `db-backup-scheduler` profile above. When using Settings-managed scheduling, leave `FOLIO_BACKUP_INTERVAL_HOURS` empty and do not start `db-backup-scheduler`; otherwise two separate schedulers may create duplicate recovery points (the shared maintenance lock prevents overlap, not duplicate schedules).

The service requires the same file-backed MariaDB root credential and post-quantum public recipient file used by the existing maintenance path, plus two separate internal bearer tokens: the manager token shared with the app and the verifier-report token shared only with the manager and one-shot verifier. It does **not** receive the private age identity, Docker socket, host PID namespace, Caddy volumes or original `/library` mount. The web app receives only the bearer token and internal manager URL; it has no backup-directory mount or database-root credential. The manager publishes no host port and is reachable only over Folio's private Compose network.

Before enabling the profile:

1. Create the backup directory and check its host permissions. The configured `FOLIO_BACKUP_UID`/`FOLIO_BACKUP_GID` account must be able to create the lock, manager state and encrypted packages beneath `FOLIO_BACKUP_PATH`.
2. Create two independent high-entropy token files under `FOLIO_SECRETS_PATH`: `backup_manager_token` and `backup_verifier_token`. Do not reuse one token for both roles. Windows PowerShell:
   ```powershell
   New-Item -ItemType Directory -Force .\secrets, .\backups | Out-Null
   foreach ($name in @("backup_manager_token", "backup_verifier_token")) {
     $bytes = New-Object byte[] 32
     $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
     $rng.GetBytes($bytes)
     $rng.Dispose()
     [IO.File]::WriteAllText((Join-Path ".\secrets" $name), [Convert]::ToHexString($bytes).ToLowerInvariant())
   }
   ```
   Linux:
   ```sh
   mkdir -p ./secrets ./backups
   umask 077
   for name in backup_manager_token backup_verifier_token; do
     openssl rand -hex 32 > "./secrets/$name"
     chmod 600 "./secrets/$name"
   done
   ```
   The app receives only `backup_manager_token`. The manager and one-shot verifier receive `backup_verifier_token` to authenticate digest-bound verification receipts; the verifier token is not a decryption key. Never put either token in `.env`, command arguments, issue comments or source control. Restrict both Windows file ACLs to the deployment account and administrators.
3. Set `FOLIO_SOURCE_REVISION` to the exact 40-character Git revision of the source used to build the deployed Folio image. For a source checkout built from its current commit, `git rev-parse HEAD` identifies that value. Record a stable, operator-chosen opaque `FOLIO_LIBRARY_MOUNT_ID` (the example `primary-library` is only a label, not a path). Set `FOLIO_INGRESS_ENABLED=false` when the Caddy ingress profile is off and `true` when it is enabled. These values are provenance metadata, not credentials.
4. Confirm `FOLIO_AGE_RECIPIENTS_PATH` points to the public post-quantum recipient file configured for new format-2 backups. The manager's backup workflow validates the public recipient policy before publishing a package.


### Rotate Backup Manager bearer tokens

Rotate the two manager tokens as a coordinated service operation. This procedure does **not** rotate the age identity or change encrypted-backup recipients. Keep the current pair in a protected, encrypted operator recovery copy before beginning; never print either token or place it in a command argument, environment variable, issue or log.

1. Disable the 15-minute host verification trigger so it cannot start another verifier during the change:
   - Linux: `sudo systemctl stop folio-backup-verification.timer`.
   - Windows PowerShell: `Disable-ScheduledTask -TaskName "Folio Backup Verification"`.
   Wait for any already-running verifier invocation to finish. Disable the Settings-managed backup schedule and wait until the Backup & Restore history shows no queued or running job. Do not kill a verifier or backup while it holds the shared maintenance lock.
2. Generate two independent 32-byte tokens in temporary files under the protected `secrets` directory. Linux:
   ```sh
   umask 077
   openssl rand -hex 32 > ./secrets/backup_manager_token.next
   openssl rand -hex 32 > ./secrets/backup_verifier_token.next
   chmod 600 ./secrets/backup_manager_token.next ./secrets/backup_verifier_token.next
   ```
   Windows PowerShell:
   ```powershell
   $Secrets = ".\secrets"
   foreach ($name in @("backup_manager_token", "backup_verifier_token")) {
     $bytes = New-Object byte[] 32
     $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
     $rng.GetBytes($bytes)
     $rng.Dispose()
     $next = Join-Path $Secrets ($name + ".next")
     [IO.File]::WriteAllText($next, [Convert]::ToHexString($bytes).ToLowerInvariant())
     Set-Acl -Path $next -AclObject (Get-Acl -Path (Join-Path $Secrets $name))
   }
   ```
3. Stop the two long-lived consumers using the same Compose overlays used to start the manager:
   ```sh
   docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management stop app backup-manager
   ```
   While both are stopped, replace the files by renaming the prepared files:
   ```sh
   mv ./secrets/backup_manager_token.next ./secrets/backup_manager_token
   mv ./secrets/backup_verifier_token.next ./secrets/backup_verifier_token
   ```
   On Windows PowerShell:
   ```powershell
   Move-Item -Force .\secrets\backup_manager_token.next .\secrets\backup_manager_token
   Move-Item -Force .\secrets\backup_verifier_token.next .\secrets\backup_verifier_token
   ```
   Preserve the restricted ACLs on both resulting files.
4. Recreate both services so the app and manager read the new file-backed secrets and reload them in process:
   ```sh
   docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management up -d --force-recreate app backup-manager
   docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management ps app backup-manager
   ```
   Confirm the app and manager are healthy, Settings can load backup history, and a new authenticated manager operation succeeds. Run the pending verifier once after a scheduled package is available to confirm the manager/verifier token pair can still exchange a digest-bound receipt.
5. Re-enable the Settings-managed backup schedule and the host trigger:
   - Linux: `sudo systemctl start folio-backup-verification.timer`.
   - Windows PowerShell: `Enable-ScheduledTask -TaskName "Folio Backup Verification"`.
   Retain the old token pair in the encrypted recovery copy until the new services and verifier receipt path have been verified. Then retire the old pair from that recovery location according to the operator's secret-destruction policy.

**Rollback:** stop the host trigger again, stop `app` and `backup-manager`, restore both previous token files as a pair from the protected recovery copy, recreate both services with the same `up -d --force-recreate` command, verify health and Settings authentication, then re-enable the Settings schedule and host trigger. Never restore only one half of a token pair if the app/manager or manager/verifier are left configured with different values.

Do not independently replace a token file while its consumer container is running: Compose file-backed secrets are read-only host-file mounts, and the process may have already loaded the previous value. Recreating both consumers while stopped avoids a mixed-token window and ensures fresh mounts. Keep the manager token separate from the verifier token; neither is an encryption key. Age recipient/identity rotation remains a separate recovery migration: retain every old key pairing needed by existing archives, and do not remove an old recipient until those archives have been re-encrypted or retired under an explicitly tested policy.

Enable the internal manager with the main Compose file and its overlay:

```sh
docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management up -d --build
```

Use the same two Compose files on subsequent `ps`, `logs`, `stop` and `down` commands so the app keeps its manager URL/token configuration. With ingress enabled, add `--profile ingress` and set the provenance flag to `true`. The manager has no published host port; check it through the app's Settings page rather than exposing port 5058.

The Settings surface currently supports an explicit manual encrypted **Database only** backup and an optional persisted schedule (1–720 whole hours and a valid IANA timezone). No schedule is enabled by default. The current manager does not yet create a complete Folio recovery set: the recovery-set scope remains disabled because runtime secrets/config and Caddy capture are not wired into this path. The service writes its job journal and backup index under `backups/.folio-state/manager/`, outside MariaDB, and packages under `backups/recovery-sets/`.

### Automatic scheduled database package integrity verification

[ADR-004](../decisions/ADR-004-host-scheduled-backup-verification.md) accepts a cross-platform host-scheduler trigger. Every 15 minutes, the host runs the disposable verifier in pending mode. It selects up to 20 oldest unchecked format-2 **Database only** packages created by the Settings scheduler. Manual backups and whole recovery-set packages are not selected. If more than 20 packages are waiting, later polls drain the remainder.

The trigger uses the existing Docker CLI and Compose service. No Folio container receives the Docker socket, Docker API credentials or host control. Compose starts the manager only when required and waits for its healthcheck. The one-shot verifier receives the age identity and verifier-report token only as read-only secrets during that invocation. The verifier-report token can list pending backup IDs and submit digest-bound receipts; it cannot list the backup index or manage backups. A successful receipt changes **Integrity** only. **Source provenance** remains **Local job**, and **Restore test** remains **Not tested**.

The host scheduler account must already be trusted to operate the Folio Compose deployment and read the configured host-side secret files. Protect the repository checkout, Compose files, trigger scripts and secret directory from writes by Folio application/container accounts. On Linux, use the existing deployment account with Docker daemon access; membership in the Docker group is a powerful host privilege. On Windows Docker Desktop, run the task as the same interactive deployment account that starts Docker Desktop. Do not run it as SYSTEM.

The manager must already be configured for the backup-management profile, and both the age identity and separate backup_verifier_token must be provisioned in the existing Compose secret locations. Do not run the legacy db-backup-scheduler and Settings-managed schedule together.

**Linux Docker Engine — systemd timer**

Replace the example deployment account and checkout directory with the actual operator-owned installation path. Create /etc/systemd/system/folio-backup-verification.service:

\`\`\`ini
[Unit]
Description=Verify pending Folio scheduled database backups
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
User=folio-deploy
WorkingDirectory=/opt/folio
ExecStart=/usr/bin/bash /opt/folio/scripts/verify-pending-backups.sh
\`\`\`

Create /etc/systemd/system/folio-backup-verification.timer:

\`\`\`ini
[Unit]
Description=Poll for pending Folio scheduled backup verification

[Timer]
OnCalendar=*-*-* *:0/15:00
Persistent=true
Unit=folio-backup-verification.service

[Install]
WantedBy=timers.target
\`\`\`

Enable the timer and inspect its next activation and logs:

\`\`\`sh
sudo systemctl daemon-reload
sudo systemctl enable --now folio-backup-verification.timer
systemctl list-timers folio-backup-verification.timer
journalctl -u folio-backup-verification.service
\`\`\`

The service must run as the deployment account already authorized to access the Docker daemon; do not run the host script as root merely to gain Docker access. Keep the unit files and checkout writable only by trusted host administrators/deployment operators.

**Windows Docker Desktop — Task Scheduler**

Run this in the deployment account's PowerShell session, replacing C:\\Folio with the real checkout directory:

\`\`\`powershell
schtasks.exe /Create /SC MINUTE /MO 15 /TN "Folio Backup Verification" /TR 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\\Folio\\scripts\\verify-pending-backups.ps1"' /IT /RL LIMITED /F
\`\`\`

The task runs as the account that registers it, only while that account is logged on (/IT). This matches Docker Desktop's user session. In Task Scheduler, keep **If the task is already running** set to **Do not start a new instance**. Do not select **Run with highest privileges** or change the task to SYSTEM. Check the task's history and last result after a run. To remove it, run schtasks.exe /Delete /TN "Folio Backup Verification" /F.

**Manual trigger and retry behavior**

Run bash scripts/verify-pending-backups.sh on Linux or powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\verify-pending-backups.ps1 on Windows to trigger the same pending queue immediately. A poll with no pending scheduled packages exits successfully without changing state. If the manager, Docker daemon, identity, lock or receipt channel is temporarily unavailable, the package remains **Unchecked** and the next poll retries it. A positively detected corrupt/tampered package can receive a durable **Failed** integrity receipt and is not automatically treated as a transient retry. The polling trigger normally considers each successful scheduled backup within 15 minutes while the host and manager are available; it is not an inline completion callback.

The initial verifier supports only format-2 **Database only** packages; it rejects whole recovery-set packages until all component-specific payload validators are integrated.

The manager must already be running with the `backup-management` profile, the separate `backup_verifier_token` file must exist, and the selected package must be present beneath `FOLIO_BACKUP_PATH/recovery-sets`. The verifier receives the offline age identity as a read-only Compose secret only for this invocation. It has a read-only recovery-package mount, no database credential, no database network, no Docker socket and no original image-library mount. It holds the exclusive global maintenance-operation lock while it hashes and verifies the package. Decrypted SQL is streamed through gzip and database-identity validation; it is never written to disk or imported.

Run the following from the repository root, replacing the placeholder with the exact backup-set UUID shown in Settings:

```sh
docker compose --file compose.yaml --file compose.backup-management.yaml --file compose.recovery.yaml --profile backup-management --profile backup-verification run --rm --no-deps backup-verifier BACKUP_SET_UUID
```

A successful receipt updates the package's **Integrity** state only. **Source provenance** remains `Local job`, and **Restore test** remains `Not tested`; integrity verification does not perform a disposable restore. A confirmed ciphertext/decryption/gzip/SQL validation failure can be recorded as **Failed**. A malformed package, unavailable key, failed verifier startup or unavailable manager/report channel leaves the record **Unchecked** and protected.

Keep public recipients needed by retained packages in the trusted recipient file. Do not remove a recipient during key rotation while packages encrypted to it still need verification or recovery. Keep the identity and both bearer tokens in the protected host secret directory with restrictive ACLs, and include them in the separately encrypted operator recovery copy.


Newly created packages are displayed as **Created — not verified** with integrity **Not yet verified**, source provenance **Local job**, and restore test **Not tested**. The manager has only the public encryption recipients; it cannot perform authenticated decryption, so neither the UI nor this job state claims that integrity verification has passed. The retention preview/deletion controls are not enabled, unverified packages are protected, upload staging is not enabled, and the live Restore action is absent. Continue to use the documented offline verification and operator restore procedure above. This profile is not an upload or browser-triggered restore service.

Stop the manager profile to disable future Settings-managed scheduling without removing the recorded packages/state:

```sh
docker compose --file compose.yaml --file compose.backup-management.yaml stop backup-manager
```

Keep `backup_manager_token`, `db_root_password`, the public recipient file, the private age identity and the host `.env` protected as separate materials. The manager never receives the private identity; keep its key custody/off-host backup procedure independent.

## Original image-library backup and restore

The MariaDB archive contains the catalog and metadata, not the image files themselves. Back up the **entire host folder configured by `FOLIO_LIBRARY_PATH`**, including every source subfolder, to a separate disk or off-host backup destination. Preserve the directory tree: Folio mounts this host root at `/library`, and catalog records refer to paths beneath that mount. Never use Folio or a container to write to the original image library.

### Windows host — PowerShell / Robocopy

Replace the example paths with your actual `FOLIO_LIBRARY_PATH` and a separate backup drive. This copies the contents of the source root and does not delete extra files already at the destination:

```powershell
$Source = 'D:\D Drive'
$Backup = 'E:\Folio-Backups\image-library'
$Log = 'E:\Folio-Backups\image-library-backup.log'

New-Item -ItemType Directory -Force -Path $Backup | Out-Null
robocopy $Source $Backup /E /COPY:DAT /DCOPY:DAT /R:2 /W:5 /XJ /FFT /MT:8 /TEE /LOG:$Log
if ($LASTEXITCODE -ge 8) {
    throw "Robocopy failed with exit code $LASTEXITCODE. Review $Log."
}
```

Restore into a **new, empty host folder** first. Do not restore over or delete the original library:

```powershell
$Backup = 'E:\Folio-Backups\image-library'
$Restore = 'D:\Folio-Library-Restored'
$Log = 'E:\Folio-Backups\image-library-restore.log'

if (Test-Path -LiteralPath $Restore) {
    throw 'Choose a new restore destination that does not already exist.'
}
New-Item -ItemType Directory -Force -Path $Restore | Out-Null
robocopy $Backup $Restore /E /COPY:DAT /DCOPY:DAT /R:2 /W:5 /XJ /FFT /MT:8 /TEE /LOG:$Log
if ($LASTEXITCODE -ge 8) {
    throw "Robocopy failed with exit code $LASTEXITCODE. Review $Log."
}
```

Robocopy exit codes from 0 through 7 are non-failure outcomes; 8 or higher indicates a copy failure. Check the log, compare source and restored file counts and total byte sizes, and compare SHA-256 hashes for representative files (or a full manifest for a high-assurance restore).

### Linux host — rsync

Replace the paths with the source root and a separate backup destination:

```sh
SOURCE='/mnt/storage/design-library'
BACKUP='/mnt/backup/Folio/image-library'

mkdir -p "$BACKUP"
rsync -a --human-readable --info=progress2 -- "$SOURCE/" "$BACKUP/"
```

Restore into a new, empty directory so the original source remains untouched:

```sh
BACKUP='/mnt/backup/Folio/image-library'
RESTORE='/mnt/storage/design-library-restored'

test ! -e "$RESTORE" || {
  echo "Choose a new restore destination that does not already exist." >&2
  exit 1
}
mkdir -p "$RESTORE"
rsync -a --human-readable --info=progress2 -- "$BACKUP/" "$RESTORE/"
```

Do not add `--delete` to these commands. Verify file counts, total sizes and representative SHA-256 hashes before using the restored tree.

### Reconnect a restored image library to Folio

1. Restore the MariaDB catalog using the database procedure above. Keep both `app` and `worker` stopped throughout the database restore.
2. Restore the complete image-library tree independently, preserving every relative folder name.
3. Set `FOLIO_LIBRARY_PATH` in the private `.env` to the restored host root. The in-container mount remains `/library`; keeping the same relative tree means the catalog's existing `/library/...` paths remain valid.
4. Validate and restart the stack:

   ```sh
   docker compose config --quiet
   docker compose up -d
   ```

5. Check the expected source folders, project/image counts, image previews and a sample of known files. Keep the original library and backup copy until this comparison is satisfactory.

The app-data volume contains generated thumbnails and can be rebuilt; it is not a substitute for backing up original image files. For full server recovery, protect `.env` host configuration and the `secrets/` credential directory separately; encrypt the credential backup and restrict access. When the opt-in ingress profile is used, back up Caddy's `/data` and `/config` named volumes separately from SQL. `/data` contains managed certificate private keys and the local CA root key, so its backup must be encrypted and access-restricted. Restore both Caddy volumes before starting ingress on a replacement host; if the local CA key cannot be recovered, remove the old client trust and repeat the documented root-certificate installation. Phase 4's [data durability and recovery plan](../superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md) defines the broader encrypted clean-host recovery requirements.

## Routine operations

Run commands from the repository directory; Compose loads `.env` automatically:

```sh
# View service status
docker compose ps

# Follow app, indexing worker and database logs
docker compose logs -f app worker db

# Stop containers without deleting persistent data
docker compose down

# Start again
docker compose up -d

# Rebuild the app after updating the checkout
docker compose pull db
docker compose build --pull app
docker compose up -d
```

Do not use `docker compose down -v` for routine stops or upgrades. The `-v` option deletes the named database and app-data volumes.

## Storage and folder settings

- Keep the host image library outside the repository and back it up independently.
- The `/library` mount is read-only. Folio can index and preview images but cannot write, rename, or delete originals.
- The app data volume stores generated thumbnails. Thumbnails are derived data and can be regenerated from the source images.
- The MariaDB volume contains the catalog, projects, project membership, scan state, and palette metadata. Use the maintenance backup command before upgrades or migrations.
- The host backup folder stores logical SQL archives and their checksum/metadata sidecars. Keep it outside the repository or in an ignored `backups` folder.
- Any additional image source must be mounted into the container at a path beneath `/library`. When adding a folder through Settings, enter its container path (for example, `/library/Brand References`), not its Windows or Linux host path. This initial Compose file mounts one host root; mount a common parent directory if you have several source folders.

## Optional Caddy ingress and TLS

The normal deployment remains private and loopback-only. A plain `docker compose up -d` does not start Caddy: the app continues to bind to `127.0.0.1`, MariaDB has no published host port, and the web app and worker are not directly exposed to other devices. Caddy is opt-in:

```sh
docker compose --profile ingress config --quiet
docker compose --profile ingress up -d
```

Before enabling the profile, perform a route preflight on the Docker host. Check the proposed subnet against host routes, VPN routes and existing Docker networks. The sample values below are not guaranteed to be conflict-free; if any overlap exists, choose a replacement subnet/gateway/Caddy/app tuple together.

```dotenv
FOLIO_DOMAIN=localhost
FOLIO_INGRESS_BIND=127.0.0.1
FOLIO_PROXY_SUBNET=10.255.240.0/24
FOLIO_PROXY_GATEWAY=10.255.240.1
FOLIO_PROXY_IP=10.255.240.2
FOLIO_APP_PROXY_IP=10.255.240.3
TRUST_PROXY=10.255.240.2
SESSION_COOKIE_SECURE=true
```

The supported subnet is canonical IPv4 CIDR with at least a `/29` prefix. The gateway, Caddy address and app address must be distinct usable host addresses inside the subnet; none may be the network or broadcast address. Compose assigns both service addresses statically. `FOLIO_PROXY_SUBNET` is only for Docker IPAM: Express does not trust the subnet. It trusts only the exact Caddy peer `FOLIO_PROXY_IP`. `TRUST_PROXY` must exactly match that address, and `SESSION_COOKIE_SECURE=true` must be enabled with it. The default `false/false` pair remains the direct loopback HTTP configuration. Invalid, missing or colliding address values and mismatched proxy/cookie settings fail closed.

By default, Caddy's host ports 80 and 443 bind to `127.0.0.1`; keep `FOLIO_INGRESS_BIND=127.0.0.1` for local HTTPS. The Caddy container is non-root, has a read-only root filesystem, drops capabilities other than the bind capability it needs, disables its admin API, and persists its certificate and configuration state in `/data` and `/config`. Its Caddyfile uses `skip_install_trust`, so it does not install a local root certificate inside the container or on the host.

### Trusting a local/internal Caddy certificate

For `FOLIO_DOMAIN=localhost` or an internal-only hostname, Caddy issues a certificate from its local CA. Browsers and clients do not automatically trust that CA. Export **only** the public root certificate:

```sh
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./folio-caddy-root.crt
```

Verify the SHA-256 fingerprint before installing it. On Windows:

```powershell
certutil -hashfile .\folio-caddy-root.crt SHA256
```

On Linux:

```sh
sha256sum ./folio-caddy-root.crt
```

Install the verified certificate in the required client trust stores. On Windows, use an elevated terminal:

```powershell
certutil -addstore -f ROOT .\folio-caddy-root.crt
```

On Linux:

```sh
sudo install -m 0644 ./folio-caddy-root.crt /usr/local/share/ca-certificates/folio-caddy-root.crt
sudo update-ca-certificates
```

Some browsers maintain a separate trust store; add the certificate there when required. Remove an old root before installing a replacement if the local CA is rotated. **Never copy, export or distribute** `/data/caddy/pki/authorities/local/root.key`; it remains private in the Caddy data volume. Public ACME certificates do not require local-root installation.

### Future public-domain prerequisites — not enabled by this runbook

Public ACME issuance requires a real domain with correct public DNS, inbound reachability for ports 80/443 to the Docker host, router/firewall rules permitting those connections, and outbound DNS/HTTPS access from Caddy to the ACME service. The operator would also have to deliberately change `FOLIO_INGRESS_BIND` to an externally reachable interface. These prerequisites are not proven by the localhost Caddy smoke test. No real domain, public bind address, DNS change or firewall change is configured by this repository work. Keep public/LAN exposure disabled until the remaining Docker readiness phases and production-readiness gates are complete.


## Security and access boundaries

- By default, the app is bound to `127.0.0.1` on the host. Other devices cannot connect through the published port.
- The database is not published to the host network.
- Production authentication is enabled; the health endpoint exposes only a plain `ok` response and no database or configuration details.
- Session cookies remain `HttpOnly` and `SameSite=Lax`. Direct loopback HTTP uses the safe `SESSION_COOKIE_SECURE=false` default. The opt-in Caddy TLS profile requires `SESSION_COOKIE_SECURE=true` paired with the exact configured Caddy address in `TRUST_PROXY`; a partial or mismatched pair fails closed. Do not expose direct HTTP outside the host.
- The app and indexing worker run non-root, drop Linux capabilities, enable `no-new-privileges`, and use read-only root filesystems. Both mount `/library` read-only; the worker has no published port.
- The maintenance profile is opt-in and runs the official MariaDB client image with a read-only script mount, a non-root host-mapped user, and write access only to the configured backup folder. It receives only the file-backed MariaDB root credential when explicitly invoked; the script creates and removes a private temporary client option file in tmpfs.
- `TRUST_PROXY=false` is the mandatory default for direct loopback HTTP. With the opt-in Caddy profile only, Express trusts the exact static Caddy peer configured by `FOLIO_PROXY_IP`; it does not trust a subnet, private address range or hop count. Caddy replaces the client-supplied forwarded headers. A request from a backend-only peer cannot make the app treat its HTTP connection as HTTPS by spoofing `X-Forwarded-Proto`.
- Keep `.env` private because it contains host paths and deployment settings. Keep `secrets/` more tightly restricted: it contains credentials and must never be committed or included in shared/public backups.

This Compose configuration is intentionally local-only. Do not expose the port to your LAN or the internet by changing the host binding until a separate network-access and HTTPS design has been reviewed.


### Database account separation

The `provision-db-users` and `grant-db-users` one-shot services receive the MariaDB root credential plus the three role password files. They reconcile `folio_app`, `folio_worker` and `folio_migrator` (configurable through `.env`) in two stages around the migration. The existing `db_password` remains the app account password file. The worker and migrator receive only their own role secrets; the app receives only its existing app/auth/session files. Do not delete the legacy app user or rotate these role files without coordinating the Compose environment and database user passwords. The app and worker have separate table-level grants; neither receives DDL, and only the migrator receives schema migration privileges. The bootstrap migrator temporarily receives read/update access to `scan_state` and `project_images` only when those legacy tables exist, and read-only `sources` access for the existing rescan backfill; the finalizer removes those backfill privileges.
) { throw 'The replacement key is not a post-quantum recipient.' }
   ```
4. Build a new overlap recipient file from the active public recipients plus the new recipient. Do not silently drop old entries; the production maintenance scripts reject duplicate recipients and more than eight:
   ```powershell
   $Recipients = @((Get-Content .\secrets\age-recipients.txt) + $NewRecipient)
   if ($Recipients.Count -gt 8) { throw 'The eight-recipient limit would be exceeded; stop and design a separate archive-retirement migration.' }
   if (($Recipients | Sort-Object -Unique).Count -ne $Recipients.Count) { throw 'The overlap list contains duplicate recipients.' }
   foreach ($Recipient in $Recipients) {
     if ($Recipient -notmatch '^age1pq1[023456789acdefghjklmnpqrstuvwxyz]+

### Create and verify a backup

The recovery overlay is intentionally opt-in; normal application startup does not require age key files:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile maintenance run --rm db-tools backup
```

A format-2 database component contains three files in the host backup folder: `.sql.gz.age` ciphertext, a SHA-256 checksum over the encrypted bytes (`.sha256`), and bounded component metadata (`.meta`). The dump is streamed from MariaDB through gzip directly into age; plaintext SQL is not written as a persistent archive or temporary file. The archive is published last after its metadata and checksum are complete. Keep the three files together and protect the folder like the database itself.

Verify the complete encrypted payload before planning a restore:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile restore run --rm --no-deps db-restore-tools verify folio-db-<timestamp>.sql.gz.age
```

Verification checks the ciphertext size and SHA-256, bounded metadata, and the full age decryption plus gzip validation. Age provides confidentiality and detects changes to an encrypted stream, but it does not prove who created the archive: anyone holding the public recipient can create a valid encrypted file. The SHA-256 sidecar is not a digital signature, and neither it nor the `.meta` sidecar authenticates the archive publisher. Restore only from an operator-controlled backup directory; do not restore files supplied by an untrusted source, even when `verify` succeeds. Before adding uploads, remote imports or web-triggered restore, bind the archive digest to a trusted provenance record and verify that record before decrypting or importing. The `.meta` sidecar is not the canonical Phase 4 recovery-set manifest/evidence index, and component verification is not a clean-host restore test.

### Restore a backup

Restore is an explicit operator operation. Stop both database writers first and keep them stopped until the restore has completed and the database has been checked:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml stop db-backup-scheduler
docker compose stop worker app

# Replace the database using the one-shot helper that alone receives the private identity.
docker compose --file compose.yaml --file compose.recovery.yaml --profile restore run --rm --no-deps db-restore-tools restore folio-db-<timestamp>.sql.gz.age --replace-database

docker compose up -d app worker
# Re-enable scheduled backups only after the restored database is checked:
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup up -d db-backup-scheduler
```

The helper verifies that the private identity matches the configured public recipients, checks the requested archive (including complete authenticated decryption and gzip validation) before writing a safety copy or replacing the database, then creates a new encrypted format-2 safety backup. Existing format-1 `.sql.gz` backups remain restorable; their restore still requires the configured PQ identity/recipient pair because the pre-restore safety copy and rollback path are encrypted format 2. If the SQL import fails, the helper attempts to recover from the encrypted safety backup and reports its location. If automatic recovery also fails, preserve that safety archive and perform operator-led recovery. Never restart app/worker until database health and the restored catalog have been checked.

These are database-only components. They do not include original image files, generated thumbnails, `.env`, application secrets or Caddy `/data` and `/config` volumes. Back up the complete original image-library root independently; Folio keeps `/library` read-only. Protect `secrets/` and the private age identity separately with encrypted, access-controlled off-host copies. The scheduler below covers only the encrypted database component; it does not package the complete recovery set, recover Caddy state, or expose backup/restore controls in Settings.

### Caddy component backup and restore, service secrets and runtime configuration

A database dump is not a complete Folio recovery set. Keep each recovery component in its own encrypted archive family:

- runtime-secrets contains exactly the six service credential files. The exporter can read those six files and the public age recipients. The restore helper receives the private identity only when explicitly invoked and writes into a protected staging folder; it never replaces the live secrets directory.
- runtime-config contains the private host .env settings and the deployment files compose.yaml, compose.recovery.yaml, caddy/Caddyfile and caddy/entrypoint.sh. It refuses to archive an .env file that contains recognized raw password, token or secret assignments. Restores go to staging for review, not over the running checkout.
- caddy-data and caddy-config are separate encrypted snapshots of the two Caddy named volumes. Caddy /data contains managed certificate private keys and the local CA root.key. Treat the data archive as highly sensitive.

Caddy component archives contain only descendants beneath the existing `/data/caddy` or `/config/caddy` state directory. The Docker-managed volume mountpoint (`root:root`, mode `0755`) and Caddy storage root (`root:root`, sticky mode `1777`) are preserved in place and are never archived, cleared or extracted over. Every archived descendant is validated as owned by the Caddy service identity; restore extracts as that non-root identity (`--no-same-owner`) inside the preserved sticky directory, so no Docker socket, root helper or `chown` capability is needed. Empty Caddy state directories are represented by valid empty archives.

The eight component services are opt-in one-shot maintenance jobs. They have no network, Docker socket, host PID namespace, published ports, library mount, database mount or app-data mount. Exporters mount their source read-only and receive only public recipients. Restore helpers mount only the exact Caddy destination volume they replace (or a protected staging directory for secrets/config) and receive the read-only private identity. All component jobs use the same exclusive maintenance lock as database backup, verification, restore and scheduling. Verification and secret/config staging restore mount their component archive folder read-only; the separate shared lock file remains writable. Only component backup and Caddy restore need a writable component archive folder, because Caddy restore publishes its encrypted pre-restore safety archive there.

Create four component archive subfolders (caddy-data, caddy-config, runtime-secrets and runtime-config) and the staging folder on the host. Each helper mounts only its matching component subfolder, separate from the SQL backup folder and the other component folders. A runtime-secrets restore helper therefore cannot list or read Caddy ciphertext, and a Caddy helper cannot list database or runtime-secret archives. On Linux, the group ID configured by FOLIO_BACKUP_GID must be the dedicated backup group that can access the component subfolders and the private age identity/recipient files. Give each component subfolder mode 2770 and the key files mode 0640 with that group; the Caddy helper runs as UID/GID 10001:10001 with the backup group as a supplementary group. The shared database maintenance lock is mounted as a single file, not as the whole .folio-state directory. After the first database maintenance backup creates the lock, its mode is set to 0660. On Windows Docker Desktop, configure equivalent restrictive NTFS ACLs for the component folder, the lock file, and the key files; Linux UID/GID mode bits inside a container do not prove that the host ACLs are correct.

~~~sh
mkdir -p ./backups/components/caddy-data ./backups/components/caddy-config ./backups/components/runtime-secrets ./backups/components/runtime-config ./recovery-staging

set -Eeuo pipefail

# Read the exact group ID configured for FOLIO_BACKUP_GID in .env.
BACKUP_GID="$(awk -F= '$1 == "FOLIO_BACKUP_GID" { print $2 }' .env)"
case "$BACKUP_GID" in
  ''|*[!0-9]*) echo "Set a numeric FOLIO_BACKUP_GID in .env first." >&2; exit 1 ;;
esac

# On Linux, apply that dedicated group to each component archive folder.
for component_dir in ./backups/components/caddy-data ./backups/components/caddy-config ./backups/components/runtime-secrets ./backups/components/runtime-config; do
  chgrp "$BACKUP_GID" "$component_dir"
  chmod 2770 "$component_dir"
done

# Initialize the common lock by completing one database backup first.
docker compose --file compose.yaml --file compose.recovery.yaml --profile maintenance run --rm --no-deps db-tools backup

# Preserve the user's opt-in state: do not start an inactive ingress service.
caddy_was_running="$(docker compose --profile ingress ps --status running -q caddy)"
restore_caddy_state() {
  if [ -n "$caddy_was_running" ]; then
    docker compose --profile ingress start caddy
  fi
}
trap restore_caddy_state EXIT

# Snapshot Caddy's mutable volumes only when ingress was already enabled.
if [ -n "$caddy_was_running" ]; then
  docker compose --profile ingress stop caddy
  docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps caddy-data-backup backup
  docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps caddy-config-backup backup
fi

# Service secrets and runtime configuration are always separate encrypted archives.
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps runtime-secrets-backup backup
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps runtime-config-backup backup

restore_caddy_state
trap - EXIT
~~~

When ingress is disabled, skip the two Caddy volume commands. The recovery manifest rules do not permit Caddy components in a recovery set whose ingress setting is disabled. If ingress is enabled, both caddy-data and caddy-config must be backed up and restored together.

Validate encrypted archives before planning a restore. A verification service has the private age identity because decryption is required; the export service never receives it:

~~~sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps caddy-data-restore verify folio-caddy-data-manual-<timestamp>.tar.age
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps runtime-secrets-restore verify folio-runtime-secrets-manual-<timestamp>.tar.age
~~~

Secrets and runtime configuration restores are staging operations. They do not overwrite the live files:

~~~sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps runtime-secrets-restore restore folio-runtime-secrets-manual-<timestamp>.tar.age
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps runtime-config-restore restore folio-runtime-config-manual-<timestamp>.tar.age
~~~

The helper prints the generated staging subfolder beneath FOLIO_RECOVERY_STAGING_PATH. Secret files are staged with mode 0600 in a mode 0700 directory. Apply the target host's owner and ACL policy before copying them into FOLIO_SECRETS_PATH, then run the Docker secret-access verifier before starting app, worker or database. Review staged runtime configuration against the trusted Git revision and the target host's library/backup paths before applying it. Do not make the staging folder world-readable or copy it into shared/public storage.

For a Caddy restore, first stop Caddy and keep public/LAN ingress disabled. The Caddy restore command requires the explicit --replace-component flag, validates the encrypted archive and all tar members before mutation, creates and validates an encrypted pre-restore safety archive, then replaces only its matching named volume. The `caddy-data` validator rejects ACL-bearing entries and group/other write permissions; every `.key` file must be a regular file, owner-readable and non-executable, with no group/other permissions. An interrupted extraction triggers rollback from the encrypted pre-restore archive; the operator command exits non-zero after a successful rollback so the failed restore is not reported as success. Restore both caddy-data and caddy-config before restarting Caddy. Review the Caddy certificate state and configuration before enabling ingress. Never export or distribute /data/caddy/pki/authorities/local/root.key in plaintext. If that key cannot be recovered, retire the old local CA trust and distribute a newly fingerprint-verified public root certificate; do not recreate the old private key.

On a replacement host where the Caddy named volumes do not exist yet, first let Docker initialize their directory skeleton from the pinned Caddy image without starting ingress. Creating the container mounts and seeds the empty named volumes but leaves Caddy stopped; verify it is not running before restoration:

```sh
docker compose --profile ingress create --no-deps caddy
test -z "$(docker compose --profile ingress ps --status running -q caddy)"
```

For an explicit Caddy recovery, record whether ingress was running, stop it, restore both matching volumes, verify the restored certificate/configuration state, and restart ingress only if it was running beforehand:

```sh
caddy_was_running="$(docker compose --profile ingress ps --status running -q caddy)"
if [ -n "$caddy_was_running" ]; then
  docker compose --profile ingress stop caddy
fi

docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps caddy-data-restore restore folio-caddy-data-manual-<timestamp>.tar.age --replace-component
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps caddy-config-restore restore folio-caddy-config-manual-<timestamp>.tar.age --replace-component

# Review recovered state before enabling ingress.
if [ -n "$caddy_was_running" ]; then
  docker compose --profile ingress start caddy
fi
```

Component restore rejects ciphertext archives larger than 4 GiB, expanded payloads larger than 8 GiB, and archives containing more than 20,000 members. Caddy source snapshots are checked against the same expanded-size and member-count bounds before encryption; an oversized component is rejected instead of producing an archive that the restore path cannot safely accept.

Component archive sidecars provide ciphertext size, SHA-256 and component metadata. They do not yet constitute the canonical whole-recovery-set manifest, trusted archive provenance, or a restore-test evidence record. A component verify operation checks the encrypted payload and archive structure; it does not prove the archive publisher or a successful clean-host recovery. Whole-set packaging, provenance evidence, retention, Settings management and clean-host/off-host acceptance remain later Phase 4 work.

### Opt in to scheduled database backups

Automatic scheduling is separate from the normal Folio stack and is **off unless explicitly enabled**. Enable it only after the normal Folio deployment has completed database provisioning and application migrations; the backup profile waits for MariaDB health but does not replace the normal app setup/migration flow. Choose a whole-hour interval from 1 to 720 in the private root `.env`; there is deliberately no built-in cadence. For example, set `FOLIO_BACKUP_INTERVAL_HOURS=24` only when a daily interval is the schedule you have chosen.

Start the scheduler with the recovery overlay and its dedicated profile:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup up -d db-backup-scheduler
```

When no successful encrypted database backup is recorded, the first run starts immediately. Thereafter, the interval is measured from the last successful backup: completion of the latest successful format-2 database backup, including a manual or pre-restore safety backup. The schedule uses UTC. After host or container downtime, missed intervals are coalesced into one backup; missed runs are never replayed as a burst. A failed attempt is recorded and retried no sooner than one interval after the failure.

The scheduler and one-shot maintenance commands share an exclusive lock in `backups/.folio-state/`. A scheduled backup, manual backup, verification or restore cannot overlap another maintenance operation. A one-shot command that finds the lock busy exits with status 75 and can be retried after the current operation completes.

Inspect durable, non-secret scheduler status and logs:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup exec -T db-backup-scheduler cat /backups/.folio-state/scheduler-status.json
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup logs --tail=50 db-backup-scheduler
```

The scheduler receives only the database maintenance credential and public age recipients. It never receives the private age identity (the restore identity), the original `/library` mount, app data or the Docker socket. The schedule state, last-success marker and JSON status live outside MariaDB under `backups/.folio-state/`; keep this folder with the backup directory. **Automatic retention is disabled; pruning is not implemented and no archive is deleted automatically.** This legacy `db-backup-scheduler` is separate from the Settings-managed manager described below; use one schedule source at a time.

Stop and remove the scheduler container to disable future scheduled runs without deleting backups or state:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml stop db-backup-scheduler
docker compose --file compose.yaml --file compose.recovery.yaml rm -sf db-backup-scheduler
```

Before an operator restore, stop the scheduler so the maintenance window is explicit. The shared lock still prevents overlapping operations if a one-shot command is started concurrently.

### Settings-managed database backup controls (separate opt-in profile)

Folio can expose authenticated **Backup & Restore** controls in Settings through a dedicated internal manager service. This is an opt-in database-only management surface; it does not replace the documented operator recovery helpers or the separately managed image-library backup. It is independent from the legacy `db-backup-scheduler` profile above. When using Settings-managed scheduling, leave `FOLIO_BACKUP_INTERVAL_HOURS` empty and do not start `db-backup-scheduler`; otherwise two separate schedulers may create duplicate recovery points (the shared maintenance lock prevents overlap, not duplicate schedules).

The service requires the same file-backed MariaDB root credential and post-quantum public recipient file used by the existing maintenance path, plus two separate internal bearer tokens: the manager token shared with the app and the verifier-report token shared only with the manager and one-shot verifier. It does **not** receive the private age identity, Docker socket, host PID namespace, Caddy volumes or original `/library` mount. The web app receives only the bearer token and internal manager URL; it has no backup-directory mount or database-root credential. The manager publishes no host port and is reachable only over Folio's private Compose network.

Before enabling the profile:

1. Create the backup directory and check its host permissions. The configured `FOLIO_BACKUP_UID`/`FOLIO_BACKUP_GID` account must be able to create the lock, manager state and encrypted packages beneath `FOLIO_BACKUP_PATH`.
2. Create two independent high-entropy token files under `FOLIO_SECRETS_PATH`: `backup_manager_token` and `backup_verifier_token`. Do not reuse one token for both roles. Windows PowerShell:
   ```powershell
   New-Item -ItemType Directory -Force .\secrets, .\backups | Out-Null
   foreach ($name in @("backup_manager_token", "backup_verifier_token")) {
     $bytes = New-Object byte[] 32
     $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
     $rng.GetBytes($bytes)
     $rng.Dispose()
     [IO.File]::WriteAllText((Join-Path ".\secrets" $name), [Convert]::ToHexString($bytes).ToLowerInvariant())
   }
   ```
   Linux:
   ```sh
   mkdir -p ./secrets ./backups
   umask 077
   for name in backup_manager_token backup_verifier_token; do
     openssl rand -hex 32 > "./secrets/$name"
     chmod 600 "./secrets/$name"
   done
   ```
   The app receives only `backup_manager_token`. The manager and one-shot verifier receive `backup_verifier_token` to authenticate digest-bound verification receipts; the verifier token is not a decryption key. Never put either token in `.env`, command arguments, issue comments or source control. Restrict both Windows file ACLs to the deployment account and administrators.
3. Set `FOLIO_SOURCE_REVISION` to the exact 40-character Git revision of the source used to build the deployed Folio image. For a source checkout built from its current commit, `git rev-parse HEAD` identifies that value. Record a stable, operator-chosen opaque `FOLIO_LIBRARY_MOUNT_ID` (the example `primary-library` is only a label, not a path). Set `FOLIO_INGRESS_ENABLED=false` when the Caddy ingress profile is off and `true` when it is enabled. These values are provenance metadata, not credentials.
4. Confirm `FOLIO_AGE_RECIPIENTS_PATH` points to the public post-quantum recipient file configured for new format-2 backups. The manager's backup workflow validates the public recipient policy before publishing a package.


### Rotate Backup Manager bearer tokens

Rotate the two manager tokens as a coordinated service operation. This procedure does **not** rotate the age identity or change encrypted-backup recipients. Keep the current pair in a protected, encrypted operator recovery copy before beginning; never print either token or place it in a command argument, environment variable, issue or log.

1. Disable the 15-minute host verification trigger so it cannot start another verifier during the change:
   - Linux: `sudo systemctl stop folio-backup-verification.timer`.
   - Windows PowerShell: `Disable-ScheduledTask -TaskName "Folio Backup Verification"`.
   Wait for any already-running verifier invocation to finish. Disable the Settings-managed backup schedule and wait until the Backup & Restore history shows no queued or running job. Do not kill a verifier or backup while it holds the shared maintenance lock.
2. Generate two independent 32-byte tokens in temporary files under the protected `secrets` directory. Linux:
   ```sh
   umask 077
   openssl rand -hex 32 > ./secrets/backup_manager_token.next
   openssl rand -hex 32 > ./secrets/backup_verifier_token.next
   chmod 600 ./secrets/backup_manager_token.next ./secrets/backup_verifier_token.next
   ```
   Windows PowerShell:
   ```powershell
   $Secrets = ".\secrets"
   foreach ($name in @("backup_manager_token", "backup_verifier_token")) {
     $bytes = New-Object byte[] 32
     $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
     $rng.GetBytes($bytes)
     $rng.Dispose()
     $next = Join-Path $Secrets ($name + ".next")
     [IO.File]::WriteAllText($next, [Convert]::ToHexString($bytes).ToLowerInvariant())
     Set-Acl -Path $next -AclObject (Get-Acl -Path (Join-Path $Secrets $name))
   }
   ```
3. Stop the two long-lived consumers using the same Compose overlays used to start the manager:
   ```sh
   docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management stop app backup-manager
   ```
   While both are stopped, replace the files by renaming the prepared files:
   ```sh
   mv ./secrets/backup_manager_token.next ./secrets/backup_manager_token
   mv ./secrets/backup_verifier_token.next ./secrets/backup_verifier_token
   ```
   On Windows PowerShell:
   ```powershell
   Move-Item -Force .\secrets\backup_manager_token.next .\secrets\backup_manager_token
   Move-Item -Force .\secrets\backup_verifier_token.next .\secrets\backup_verifier_token
   ```
   Preserve the restricted ACLs on both resulting files.
4. Recreate both services so the app and manager read the new file-backed secrets and reload them in process:
   ```sh
   docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management up -d --force-recreate app backup-manager
   docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management ps app backup-manager
   ```
   Confirm the app and manager are healthy, Settings can load backup history, and a new authenticated manager operation succeeds. Run the pending verifier once after a scheduled package is available to confirm the manager/verifier token pair can still exchange a digest-bound receipt.
5. Re-enable the Settings-managed backup schedule and the host trigger:
   - Linux: `sudo systemctl start folio-backup-verification.timer`.
   - Windows PowerShell: `Enable-ScheduledTask -TaskName "Folio Backup Verification"`.
   Retain the old token pair in the encrypted recovery copy until the new services and verifier receipt path have been verified. Then retire the old pair from that recovery location according to the operator's secret-destruction policy.

**Rollback:** stop the host trigger again, stop `app` and `backup-manager`, restore both previous token files as a pair from the protected recovery copy, recreate both services with the same `up -d --force-recreate` command, verify health and Settings authentication, then re-enable the Settings schedule and host trigger. Never restore only one half of a token pair if the app/manager or manager/verifier are left configured with different values.

Do not independently replace a token file while its consumer container is running: Compose file-backed secrets are read-only host-file mounts, and the process may have already loaded the previous value. Recreating both consumers while stopped avoids a mixed-token window and ensures fresh mounts. Keep the manager token separate from the verifier token; neither is an encryption key. Age recipient/identity rotation remains a separate recovery migration: retain every old key pairing needed by existing archives, and do not remove an old recipient until those archives have been re-encrypted or retired under an explicitly tested policy.

Enable the internal manager with the main Compose file and its overlay:

```sh
docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management up -d --build
```

Use the same two Compose files on subsequent `ps`, `logs`, `stop` and `down` commands so the app keeps its manager URL/token configuration. With ingress enabled, add `--profile ingress` and set the provenance flag to `true`. The manager has no published host port; check it through the app's Settings page rather than exposing port 5058.

The Settings surface currently supports an explicit manual encrypted **Database only** backup and an optional persisted schedule (1–720 whole hours and a valid IANA timezone). No schedule is enabled by default. The current manager does not yet create a complete Folio recovery set: the recovery-set scope remains disabled because runtime secrets/config and Caddy capture are not wired into this path. The service writes its job journal and backup index under `backups/.folio-state/manager/`, outside MariaDB, and packages under `backups/recovery-sets/`.

### Automatic scheduled database package integrity verification

[ADR-004](../decisions/ADR-004-host-scheduled-backup-verification.md) accepts a cross-platform host-scheduler trigger. Every 15 minutes, the host runs the disposable verifier in pending mode. It selects up to 20 oldest unchecked format-2 **Database only** packages created by the Settings scheduler. Manual backups and whole recovery-set packages are not selected. If more than 20 packages are waiting, later polls drain the remainder.

The trigger uses the existing Docker CLI and Compose service. No Folio container receives the Docker socket, Docker API credentials or host control. Compose starts the manager only when required and waits for its healthcheck. The one-shot verifier receives the age identity and verifier-report token only as read-only secrets during that invocation. The verifier-report token can list pending backup IDs and submit digest-bound receipts; it cannot list the backup index or manage backups. A successful receipt changes **Integrity** only. **Source provenance** remains **Local job**, and **Restore test** remains **Not tested**.

The host scheduler account must already be trusted to operate the Folio Compose deployment and read the configured host-side secret files. Protect the repository checkout, Compose files, trigger scripts and secret directory from writes by Folio application/container accounts. On Linux, use the existing deployment account with Docker daemon access; membership in the Docker group is a powerful host privilege. On Windows Docker Desktop, run the task as the same interactive deployment account that starts Docker Desktop. Do not run it as SYSTEM.

The manager must already be configured for the backup-management profile, and both the age identity and separate backup_verifier_token must be provisioned in the existing Compose secret locations. Do not run the legacy db-backup-scheduler and Settings-managed schedule together.

**Linux Docker Engine — systemd timer**

Replace the example deployment account and checkout directory with the actual operator-owned installation path. Create /etc/systemd/system/folio-backup-verification.service:

\`\`\`ini
[Unit]
Description=Verify pending Folio scheduled database backups
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
User=folio-deploy
WorkingDirectory=/opt/folio
ExecStart=/usr/bin/bash /opt/folio/scripts/verify-pending-backups.sh
\`\`\`

Create /etc/systemd/system/folio-backup-verification.timer:

\`\`\`ini
[Unit]
Description=Poll for pending Folio scheduled backup verification

[Timer]
OnCalendar=*-*-* *:0/15:00
Persistent=true
Unit=folio-backup-verification.service

[Install]
WantedBy=timers.target
\`\`\`

Enable the timer and inspect its next activation and logs:

\`\`\`sh
sudo systemctl daemon-reload
sudo systemctl enable --now folio-backup-verification.timer
systemctl list-timers folio-backup-verification.timer
journalctl -u folio-backup-verification.service
\`\`\`

The service must run as the deployment account already authorized to access the Docker daemon; do not run the host script as root merely to gain Docker access. Keep the unit files and checkout writable only by trusted host administrators/deployment operators.

**Windows Docker Desktop — Task Scheduler**

Run this in the deployment account's PowerShell session, replacing C:\\Folio with the real checkout directory:

\`\`\`powershell
schtasks.exe /Create /SC MINUTE /MO 15 /TN "Folio Backup Verification" /TR 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\\Folio\\scripts\\verify-pending-backups.ps1"' /IT /RL LIMITED /F
\`\`\`

The task runs as the account that registers it, only while that account is logged on (/IT). This matches Docker Desktop's user session. In Task Scheduler, keep **If the task is already running** set to **Do not start a new instance**. Do not select **Run with highest privileges** or change the task to SYSTEM. Check the task's history and last result after a run. To remove it, run schtasks.exe /Delete /TN "Folio Backup Verification" /F.

**Manual trigger and retry behavior**

Run bash scripts/verify-pending-backups.sh on Linux or powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\verify-pending-backups.ps1 on Windows to trigger the same pending queue immediately. A poll with no pending scheduled packages exits successfully without changing state. If the manager, Docker daemon, identity, lock or receipt channel is temporarily unavailable, the package remains **Unchecked** and the next poll retries it. A positively detected corrupt/tampered package can receive a durable **Failed** integrity receipt and is not automatically treated as a transient retry. The polling trigger normally considers each successful scheduled backup within 15 minutes while the host and manager are available; it is not an inline completion callback.

The initial verifier supports only format-2 **Database only** packages; it rejects whole recovery-set packages until all component-specific payload validators are integrated.

The manager must already be running with the `backup-management` profile, the separate `backup_verifier_token` file must exist, and the selected package must be present beneath `FOLIO_BACKUP_PATH/recovery-sets`. The verifier receives the offline age identity as a read-only Compose secret only for this invocation. It has a read-only recovery-package mount, no database credential, no database network, no Docker socket and no original image-library mount. It holds the exclusive global maintenance-operation lock while it hashes and verifies the package. Decrypted SQL is streamed through gzip and database-identity validation; it is never written to disk or imported.

Run the following from the repository root, replacing the placeholder with the exact backup-set UUID shown in Settings:

```sh
docker compose --file compose.yaml --file compose.backup-management.yaml --file compose.recovery.yaml --profile backup-management --profile backup-verification run --rm --no-deps backup-verifier BACKUP_SET_UUID
```

A successful receipt updates the package's **Integrity** state only. **Source provenance** remains `Local job`, and **Restore test** remains `Not tested`; integrity verification does not perform a disposable restore. A confirmed ciphertext/decryption/gzip/SQL validation failure can be recorded as **Failed**. A malformed package, unavailable key, failed verifier startup or unavailable manager/report channel leaves the record **Unchecked** and protected.

Keep public recipients needed by retained packages in the trusted recipient file. Do not remove a recipient during key rotation while packages encrypted to it still need verification or recovery. Keep the identity and both bearer tokens in the protected host secret directory with restrictive ACLs, and include them in the separately encrypted operator recovery copy.


Newly created packages are displayed as **Created — not verified** with integrity **Not yet verified**, source provenance **Local job**, and restore test **Not tested**. The manager has only the public encryption recipients; it cannot perform authenticated decryption, so neither the UI nor this job state claims that integrity verification has passed. The retention preview/deletion controls are not enabled, unverified packages are protected, upload staging is not enabled, and the live Restore action is absent. Continue to use the documented offline verification and operator restore procedure above. This profile is not an upload or browser-triggered restore service.

Stop the manager profile to disable future Settings-managed scheduling without removing the recorded packages/state:

```sh
docker compose --file compose.yaml --file compose.backup-management.yaml stop backup-manager
```

Keep `backup_manager_token`, `db_root_password`, the public recipient file, the private age identity and the host `.env` protected as separate materials. The manager never receives the private identity; keep its key custody/off-host backup procedure independent.

## Original image-library backup and restore

The MariaDB archive contains the catalog and metadata, not the image files themselves. Back up the **entire host folder configured by `FOLIO_LIBRARY_PATH`**, including every source subfolder, to a separate disk or off-host backup destination. Preserve the directory tree: Folio mounts this host root at `/library`, and catalog records refer to paths beneath that mount. Never use Folio or a container to write to the original image library.

### Windows host — PowerShell / Robocopy

Replace the example paths with your actual `FOLIO_LIBRARY_PATH` and a separate backup drive. This copies the contents of the source root and does not delete extra files already at the destination:

```powershell
$Source = 'D:\D Drive'
$Backup = 'E:\Folio-Backups\image-library'
$Log = 'E:\Folio-Backups\image-library-backup.log'

New-Item -ItemType Directory -Force -Path $Backup | Out-Null
robocopy $Source $Backup /E /COPY:DAT /DCOPY:DAT /R:2 /W:5 /XJ /FFT /MT:8 /TEE /LOG:$Log
if ($LASTEXITCODE -ge 8) {
    throw "Robocopy failed with exit code $LASTEXITCODE. Review $Log."
}
```

Restore into a **new, empty host folder** first. Do not restore over or delete the original library:

```powershell
$Backup = 'E:\Folio-Backups\image-library'
$Restore = 'D:\Folio-Library-Restored'
$Log = 'E:\Folio-Backups\image-library-restore.log'

if (Test-Path -LiteralPath $Restore) {
    throw 'Choose a new restore destination that does not already exist.'
}
New-Item -ItemType Directory -Force -Path $Restore | Out-Null
robocopy $Backup $Restore /E /COPY:DAT /DCOPY:DAT /R:2 /W:5 /XJ /FFT /MT:8 /TEE /LOG:$Log
if ($LASTEXITCODE -ge 8) {
    throw "Robocopy failed with exit code $LASTEXITCODE. Review $Log."
}
```

Robocopy exit codes from 0 through 7 are non-failure outcomes; 8 or higher indicates a copy failure. Check the log, compare source and restored file counts and total byte sizes, and compare SHA-256 hashes for representative files (or a full manifest for a high-assurance restore).

### Linux host — rsync

Replace the paths with the source root and a separate backup destination:

```sh
SOURCE='/mnt/storage/design-library'
BACKUP='/mnt/backup/Folio/image-library'

mkdir -p "$BACKUP"
rsync -a --human-readable --info=progress2 -- "$SOURCE/" "$BACKUP/"
```

Restore into a new, empty directory so the original source remains untouched:

```sh
BACKUP='/mnt/backup/Folio/image-library'
RESTORE='/mnt/storage/design-library-restored'

test ! -e "$RESTORE" || {
  echo "Choose a new restore destination that does not already exist." >&2
  exit 1
}
mkdir -p "$RESTORE"
rsync -a --human-readable --info=progress2 -- "$BACKUP/" "$RESTORE/"
```

Do not add `--delete` to these commands. Verify file counts, total sizes and representative SHA-256 hashes before using the restored tree.

### Reconnect a restored image library to Folio

1. Restore the MariaDB catalog using the database procedure above. Keep both `app` and `worker` stopped throughout the database restore.
2. Restore the complete image-library tree independently, preserving every relative folder name.
3. Set `FOLIO_LIBRARY_PATH` in the private `.env` to the restored host root. The in-container mount remains `/library`; keeping the same relative tree means the catalog's existing `/library/...` paths remain valid.
4. Validate and restart the stack:

   ```sh
   docker compose config --quiet
   docker compose up -d
   ```

5. Check the expected source folders, project/image counts, image previews and a sample of known files. Keep the original library and backup copy until this comparison is satisfactory.

The app-data volume contains generated thumbnails and can be rebuilt; it is not a substitute for backing up original image files. For full server recovery, protect `.env` host configuration and the `secrets/` credential directory separately; encrypt the credential backup and restrict access. When the opt-in ingress profile is used, back up Caddy's `/data` and `/config` named volumes separately from SQL. `/data` contains managed certificate private keys and the local CA root key, so its backup must be encrypted and access-restricted. Restore both Caddy volumes before starting ingress on a replacement host; if the local CA key cannot be recovered, remove the old client trust and repeat the documented root-certificate installation. Phase 4's [data durability and recovery plan](../superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md) defines the broader encrypted clean-host recovery requirements.

## Routine operations

Run commands from the repository directory; Compose loads `.env` automatically:

```sh
# View service status
docker compose ps

# Follow app, indexing worker and database logs
docker compose logs -f app worker db

# Stop containers without deleting persistent data
docker compose down

# Start again
docker compose up -d

# Rebuild the app after updating the checkout
docker compose pull db
docker compose build --pull app
docker compose up -d
```

Do not use `docker compose down -v` for routine stops or upgrades. The `-v` option deletes the named database and app-data volumes.

## Storage and folder settings

- Keep the host image library outside the repository and back it up independently.
- The `/library` mount is read-only. Folio can index and preview images but cannot write, rename, or delete originals.
- The app data volume stores generated thumbnails. Thumbnails are derived data and can be regenerated from the source images.
- The MariaDB volume contains the catalog, projects, project membership, scan state, and palette metadata. Use the maintenance backup command before upgrades or migrations.
- The host backup folder stores logical SQL archives and their checksum/metadata sidecars. Keep it outside the repository or in an ignored `backups` folder.
- Any additional image source must be mounted into the container at a path beneath `/library`. When adding a folder through Settings, enter its container path (for example, `/library/Brand References`), not its Windows or Linux host path. This initial Compose file mounts one host root; mount a common parent directory if you have several source folders.

## Optional Caddy ingress and TLS

The normal deployment remains private and loopback-only. A plain `docker compose up -d` does not start Caddy: the app continues to bind to `127.0.0.1`, MariaDB has no published host port, and the web app and worker are not directly exposed to other devices. Caddy is opt-in:

```sh
docker compose --profile ingress config --quiet
docker compose --profile ingress up -d
```

Before enabling the profile, perform a route preflight on the Docker host. Check the proposed subnet against host routes, VPN routes and existing Docker networks. The sample values below are not guaranteed to be conflict-free; if any overlap exists, choose a replacement subnet/gateway/Caddy/app tuple together.

```dotenv
FOLIO_DOMAIN=localhost
FOLIO_INGRESS_BIND=127.0.0.1
FOLIO_PROXY_SUBNET=10.255.240.0/24
FOLIO_PROXY_GATEWAY=10.255.240.1
FOLIO_PROXY_IP=10.255.240.2
FOLIO_APP_PROXY_IP=10.255.240.3
TRUST_PROXY=10.255.240.2
SESSION_COOKIE_SECURE=true
```

The supported subnet is canonical IPv4 CIDR with at least a `/29` prefix. The gateway, Caddy address and app address must be distinct usable host addresses inside the subnet; none may be the network or broadcast address. Compose assigns both service addresses statically. `FOLIO_PROXY_SUBNET` is only for Docker IPAM: Express does not trust the subnet. It trusts only the exact Caddy peer `FOLIO_PROXY_IP`. `TRUST_PROXY` must exactly match that address, and `SESSION_COOKIE_SECURE=true` must be enabled with it. The default `false/false` pair remains the direct loopback HTTP configuration. Invalid, missing or colliding address values and mismatched proxy/cookie settings fail closed.

By default, Caddy's host ports 80 and 443 bind to `127.0.0.1`; keep `FOLIO_INGRESS_BIND=127.0.0.1` for local HTTPS. The Caddy container is non-root, has a read-only root filesystem, drops capabilities other than the bind capability it needs, disables its admin API, and persists its certificate and configuration state in `/data` and `/config`. Its Caddyfile uses `skip_install_trust`, so it does not install a local root certificate inside the container or on the host.

### Trusting a local/internal Caddy certificate

For `FOLIO_DOMAIN=localhost` or an internal-only hostname, Caddy issues a certificate from its local CA. Browsers and clients do not automatically trust that CA. Export **only** the public root certificate:

```sh
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./folio-caddy-root.crt
```

Verify the SHA-256 fingerprint before installing it. On Windows:

```powershell
certutil -hashfile .\folio-caddy-root.crt SHA256
```

On Linux:

```sh
sha256sum ./folio-caddy-root.crt
```

Install the verified certificate in the required client trust stores. On Windows, use an elevated terminal:

```powershell
certutil -addstore -f ROOT .\folio-caddy-root.crt
```

On Linux:

```sh
sudo install -m 0644 ./folio-caddy-root.crt /usr/local/share/ca-certificates/folio-caddy-root.crt
sudo update-ca-certificates
```

Some browsers maintain a separate trust store; add the certificate there when required. Remove an old root before installing a replacement if the local CA is rotated. **Never copy, export or distribute** `/data/caddy/pki/authorities/local/root.key`; it remains private in the Caddy data volume. Public ACME certificates do not require local-root installation.

### Future public-domain prerequisites — not enabled by this runbook

Public ACME issuance requires a real domain with correct public DNS, inbound reachability for ports 80/443 to the Docker host, router/firewall rules permitting those connections, and outbound DNS/HTTPS access from Caddy to the ACME service. The operator would also have to deliberately change `FOLIO_INGRESS_BIND` to an externally reachable interface. These prerequisites are not proven by the localhost Caddy smoke test. No real domain, public bind address, DNS change or firewall change is configured by this repository work. Keep public/LAN exposure disabled until the remaining Docker readiness phases and production-readiness gates are complete.


## Security and access boundaries

- By default, the app is bound to `127.0.0.1` on the host. Other devices cannot connect through the published port.
- The database is not published to the host network.
- Production authentication is enabled; the health endpoint exposes only a plain `ok` response and no database or configuration details.
- Session cookies remain `HttpOnly` and `SameSite=Lax`. Direct loopback HTTP uses the safe `SESSION_COOKIE_SECURE=false` default. The opt-in Caddy TLS profile requires `SESSION_COOKIE_SECURE=true` paired with the exact configured Caddy address in `TRUST_PROXY`; a partial or mismatched pair fails closed. Do not expose direct HTTP outside the host.
- The app and indexing worker run non-root, drop Linux capabilities, enable `no-new-privileges`, and use read-only root filesystems. Both mount `/library` read-only; the worker has no published port.
- The maintenance profile is opt-in and runs the official MariaDB client image with a read-only script mount, a non-root host-mapped user, and write access only to the configured backup folder. It receives only the file-backed MariaDB root credential when explicitly invoked; the script creates and removes a private temporary client option file in tmpfs.
- `TRUST_PROXY=false` is the mandatory default for direct loopback HTTP. With the opt-in Caddy profile only, Express trusts the exact static Caddy peer configured by `FOLIO_PROXY_IP`; it does not trust a subnet, private address range or hop count. Caddy replaces the client-supplied forwarded headers. A request from a backend-only peer cannot make the app treat its HTTP connection as HTTPS by spoofing `X-Forwarded-Proto`.
- Keep `.env` private because it contains host paths and deployment settings. Keep `secrets/` more tightly restricted: it contains credentials and must never be committed or included in shared/public backups.

This Compose configuration is intentionally local-only. Do not expose the port to your LAN or the internet by changing the host binding until a separate network-access and HTTPS design has been reviewed.


### Database account separation

The `provision-db-users` and `grant-db-users` one-shot services receive the MariaDB root credential plus the three role password files. They reconcile `folio_app`, `folio_worker` and `folio_migrator` (configurable through `.env`) in two stages around the migration. The existing `db_password` remains the app account password file. The worker and migrator receive only their own role secrets; the app receives only its existing app/auth/session files. Do not delete the legacy app user or rotate these role files without coordinating the Compose environment and database user passwords. The app and worker have separate table-level grants; neither receives DDL, and only the migrator receives schema migration privileges. The bootstrap migrator temporarily receives read/update access to `scan_state` and `project_images` only when those legacy tables exist, and read-only `sources` access for the existing rescan backfill; the finalizer removes those backfill privileges.
) { throw 'Every recipient must be canonical post-quantum age1pq1.' }
   }
   $Recipients | Set-Content -LiteralPath .\secrets\age-recipients-overlap.txt -Encoding Ascii
   ```
5. Prove the overlap list works before activation. The challenge is created only in a disposable tmpfs; the secrets directory is mounted read-only. Both the previous and replacement identity must decrypt the same ciphertext:
   ```powershell
   docker run --rm --read-only --tmpfs /tmp:rw,noexec,nosuid,nodev,size=16m --mount "type=bind,src=$Secrets,dst=/age-keys,readonly" --entrypoint /bin/bash folio-maintenance:local -ec 'set -euo pipefail; umask 077; printf "Folio additive recipient rollover" > /tmp/challenge.txt; AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -R /age-keys/age-recipients-overlap.txt -o /tmp/challenge.age < /tmp/challenge.txt; for identity in /age-keys/age-identity.txt /age-keys/age-identity-next.txt; do AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -d -i "$identity" /tmp/challenge.age | cmp -s - /tmp/challenge.txt; done'
   ```
6. Update the private root `.env` paths together, after the overlap test succeeds:
   ```dotenv
   FOLIO_AGE_RECIPIENTS_PATH=./secrets/age-recipients-overlap.txt
   FOLIO_AGE_IDENTITY_PATH=./secrets/age-identity-next.txt
   ```
   Keep the previous identity and original recipient file unchanged. Create a fresh encrypted database archive using the documented `db-tools backup` command, then run the documented `db-restore-tools verify` command against that same archive first with the replacement identity and again with the previous identity. For the second check, set `$env:FOLIO_AGE_IDENTITY_PATH = "./secrets/age-identity.txt"` in PowerShell for that one command, then restore it to `"./secrets/age-identity-next.txt"`. Do not run a live restore as a rotation test.
7. Recreate the Compose scheduler using the overlap recipient file, then re-enable the host verification timer/task. Confirm a new scheduled package is encrypted and verified with the replacement identity and that integrity, source provenance and restore-test state remain independent:
   ```powershell
   docker compose --file compose.yaml --file compose.recovery.yaml --profile backup up -d --force-recreate db-backup-scheduler
   ```
   Resume the host timer/task using the service manager and task name configured on this host.
8. For an older archive whose recorded recipient set does not include the replacement key, temporarily point both `FOLIO_AGE_RECIPIENTS_PATH` and `FOLIO_AGE_IDENTITY_PATH` to the matching archived pair, validate that pair with the same disposable challenge, and use the existing one-shot verify/restore helper. Restore the current overlap paths immediately afterward. Never assume the replacement identity can decrypt old-only ciphertext.

**Rollback:** pause both schedulers again, restore the previous `.env` recipient and identity paths as a pair, confirm the previous challenge decrypts, recreate `db-backup-scheduler`, then resume the host trigger. Keep the replacement files and any packages encrypted to the overlap list; do not delete either key as part of rollback.

**Retirement rule:** do not remove an old recipient or destroy its private identity until every backup encrypted only to it has been formally retired under a separately approved retention/re-encryption policy and clean-restore evidence exists. There is currently no automated archive re-encryption or deletion path, so key retirement is not an available operation. This documented rollover is a runbook, not proof that the operator's host key custody or recovery drill has passed.

### Create and verify a backup

The recovery overlay is intentionally opt-in; normal application startup does not require age key files:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile maintenance run --rm db-tools backup
```

A format-2 database component contains three files in the host backup folder: `.sql.gz.age` ciphertext, a SHA-256 checksum over the encrypted bytes (`.sha256`), and bounded component metadata (`.meta`). The dump is streamed from MariaDB through gzip directly into age; plaintext SQL is not written as a persistent archive or temporary file. The archive is published last after its metadata and checksum are complete. Keep the three files together and protect the folder like the database itself.

Verify the complete encrypted payload before planning a restore:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile restore run --rm --no-deps db-restore-tools verify folio-db-<timestamp>.sql.gz.age
```

Verification checks the ciphertext size and SHA-256, bounded metadata, and the full age decryption plus gzip validation. Age provides confidentiality and detects changes to an encrypted stream, but it does not prove who created the archive: anyone holding the public recipient can create a valid encrypted file. The SHA-256 sidecar is not a digital signature, and neither it nor the `.meta` sidecar authenticates the archive publisher. Restore only from an operator-controlled backup directory; do not restore files supplied by an untrusted source, even when `verify` succeeds. Before adding uploads, remote imports or web-triggered restore, bind the archive digest to a trusted provenance record and verify that record before decrypting or importing. The `.meta` sidecar is not the canonical Phase 4 recovery-set manifest/evidence index, and component verification is not a clean-host restore test.

### Restore a backup

Restore is an explicit operator operation. Stop both database writers first and keep them stopped until the restore has completed and the database has been checked:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml stop db-backup-scheduler
docker compose stop worker app

# Replace the database using the one-shot helper that alone receives the private identity.
docker compose --file compose.yaml --file compose.recovery.yaml --profile restore run --rm --no-deps db-restore-tools restore folio-db-<timestamp>.sql.gz.age --replace-database

docker compose up -d app worker
# Re-enable scheduled backups only after the restored database is checked:
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup up -d db-backup-scheduler
```

The helper verifies that the private identity matches the configured public recipients, checks the requested archive (including complete authenticated decryption and gzip validation) before writing a safety copy or replacing the database, then creates a new encrypted format-2 safety backup. Existing format-1 `.sql.gz` backups remain restorable; their restore still requires the configured PQ identity/recipient pair because the pre-restore safety copy and rollback path are encrypted format 2. If the SQL import fails, the helper attempts to recover from the encrypted safety backup and reports its location. If automatic recovery also fails, preserve that safety archive and perform operator-led recovery. Never restart app/worker until database health and the restored catalog have been checked.

These are database-only components. They do not include original image files, generated thumbnails, `.env`, application secrets or Caddy `/data` and `/config` volumes. Back up the complete original image-library root independently; Folio keeps `/library` read-only. Protect `secrets/` and the private age identity separately with encrypted, access-controlled off-host copies. The scheduler below covers only the encrypted database component; it does not package the complete recovery set, recover Caddy state, or expose backup/restore controls in Settings.

### Caddy component backup and restore, service secrets and runtime configuration

A database dump is not a complete Folio recovery set. Keep each recovery component in its own encrypted archive family:

- runtime-secrets contains exactly the six service credential files. The exporter can read those six files and the public age recipients. The restore helper receives the private identity only when explicitly invoked and writes into a protected staging folder; it never replaces the live secrets directory.
- runtime-config contains the private host .env settings and the deployment files compose.yaml, compose.recovery.yaml, caddy/Caddyfile and caddy/entrypoint.sh. It refuses to archive an .env file that contains recognized raw password, token or secret assignments. Restores go to staging for review, not over the running checkout.
- caddy-data and caddy-config are separate encrypted snapshots of the two Caddy named volumes. Caddy /data contains managed certificate private keys and the local CA root.key. Treat the data archive as highly sensitive.

Caddy component archives contain only descendants beneath the existing `/data/caddy` or `/config/caddy` state directory. The Docker-managed volume mountpoint (`root:root`, mode `0755`) and Caddy storage root (`root:root`, sticky mode `1777`) are preserved in place and are never archived, cleared or extracted over. Every archived descendant is validated as owned by the Caddy service identity; restore extracts as that non-root identity (`--no-same-owner`) inside the preserved sticky directory, so no Docker socket, root helper or `chown` capability is needed. Empty Caddy state directories are represented by valid empty archives.

The eight component services are opt-in one-shot maintenance jobs. They have no network, Docker socket, host PID namespace, published ports, library mount, database mount or app-data mount. Exporters mount their source read-only and receive only public recipients. Restore helpers mount only the exact Caddy destination volume they replace (or a protected staging directory for secrets/config) and receive the read-only private identity. All component jobs use the same exclusive maintenance lock as database backup, verification, restore and scheduling. Verification and secret/config staging restore mount their component archive folder read-only; the separate shared lock file remains writable. Only component backup and Caddy restore need a writable component archive folder, because Caddy restore publishes its encrypted pre-restore safety archive there.

Create four component archive subfolders (caddy-data, caddy-config, runtime-secrets and runtime-config) and the staging folder on the host. Each helper mounts only its matching component subfolder, separate from the SQL backup folder and the other component folders. A runtime-secrets restore helper therefore cannot list or read Caddy ciphertext, and a Caddy helper cannot list database or runtime-secret archives. On Linux, the group ID configured by FOLIO_BACKUP_GID must be the dedicated backup group that can access the component subfolders and the private age identity/recipient files. Give each component subfolder mode 2770 and the key files mode 0640 with that group; the Caddy helper runs as UID/GID 10001:10001 with the backup group as a supplementary group. The shared database maintenance lock is mounted as a single file, not as the whole .folio-state directory. After the first database maintenance backup creates the lock, its mode is set to 0660. On Windows Docker Desktop, configure equivalent restrictive NTFS ACLs for the component folder, the lock file, and the key files; Linux UID/GID mode bits inside a container do not prove that the host ACLs are correct.

~~~sh
mkdir -p ./backups/components/caddy-data ./backups/components/caddy-config ./backups/components/runtime-secrets ./backups/components/runtime-config ./recovery-staging

set -Eeuo pipefail

# Read the exact group ID configured for FOLIO_BACKUP_GID in .env.
BACKUP_GID="$(awk -F= '$1 == "FOLIO_BACKUP_GID" { print $2 }' .env)"
case "$BACKUP_GID" in
  ''|*[!0-9]*) echo "Set a numeric FOLIO_BACKUP_GID in .env first." >&2; exit 1 ;;
esac

# On Linux, apply that dedicated group to each component archive folder.
for component_dir in ./backups/components/caddy-data ./backups/components/caddy-config ./backups/components/runtime-secrets ./backups/components/runtime-config; do
  chgrp "$BACKUP_GID" "$component_dir"
  chmod 2770 "$component_dir"
done

# Initialize the common lock by completing one database backup first.
docker compose --file compose.yaml --file compose.recovery.yaml --profile maintenance run --rm --no-deps db-tools backup

# Preserve the user's opt-in state: do not start an inactive ingress service.
caddy_was_running="$(docker compose --profile ingress ps --status running -q caddy)"
restore_caddy_state() {
  if [ -n "$caddy_was_running" ]; then
    docker compose --profile ingress start caddy
  fi
}
trap restore_caddy_state EXIT

# Snapshot Caddy's mutable volumes only when ingress was already enabled.
if [ -n "$caddy_was_running" ]; then
  docker compose --profile ingress stop caddy
  docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps caddy-data-backup backup
  docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps caddy-config-backup backup
fi

# Service secrets and runtime configuration are always separate encrypted archives.
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps runtime-secrets-backup backup
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-backup run --rm --no-deps runtime-config-backup backup

restore_caddy_state
trap - EXIT
~~~

When ingress is disabled, skip the two Caddy volume commands. The recovery manifest rules do not permit Caddy components in a recovery set whose ingress setting is disabled. If ingress is enabled, both caddy-data and caddy-config must be backed up and restored together.

Validate encrypted archives before planning a restore. A verification service has the private age identity because decryption is required; the export service never receives it:

~~~sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps caddy-data-restore verify folio-caddy-data-manual-<timestamp>.tar.age
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps runtime-secrets-restore verify folio-runtime-secrets-manual-<timestamp>.tar.age
~~~

Secrets and runtime configuration restores are staging operations. They do not overwrite the live files:

~~~sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps runtime-secrets-restore restore folio-runtime-secrets-manual-<timestamp>.tar.age
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps runtime-config-restore restore folio-runtime-config-manual-<timestamp>.tar.age
~~~

The helper prints the generated staging subfolder beneath FOLIO_RECOVERY_STAGING_PATH. Secret files are staged with mode 0600 in a mode 0700 directory. Apply the target host's owner and ACL policy before copying them into FOLIO_SECRETS_PATH, then run the Docker secret-access verifier before starting app, worker or database. Review staged runtime configuration against the trusted Git revision and the target host's library/backup paths before applying it. Do not make the staging folder world-readable or copy it into shared/public storage.

For a Caddy restore, first stop Caddy and keep public/LAN ingress disabled. The Caddy restore command requires the explicit --replace-component flag, validates the encrypted archive and all tar members before mutation, creates and validates an encrypted pre-restore safety archive, then replaces only its matching named volume. The `caddy-data` validator rejects ACL-bearing entries and group/other write permissions; every `.key` file must be a regular file, owner-readable and non-executable, with no group/other permissions. An interrupted extraction triggers rollback from the encrypted pre-restore archive; the operator command exits non-zero after a successful rollback so the failed restore is not reported as success. Restore both caddy-data and caddy-config before restarting Caddy. Review the Caddy certificate state and configuration before enabling ingress. Never export or distribute /data/caddy/pki/authorities/local/root.key in plaintext. If that key cannot be recovered, retire the old local CA trust and distribute a newly fingerprint-verified public root certificate; do not recreate the old private key.

On a replacement host where the Caddy named volumes do not exist yet, first let Docker initialize their directory skeleton from the pinned Caddy image without starting ingress. Creating the container mounts and seeds the empty named volumes but leaves Caddy stopped; verify it is not running before restoration:

```sh
docker compose --profile ingress create --no-deps caddy
test -z "$(docker compose --profile ingress ps --status running -q caddy)"
```

For an explicit Caddy recovery, record whether ingress was running, stop it, restore both matching volumes, verify the restored certificate/configuration state, and restart ingress only if it was running beforehand:

```sh
caddy_was_running="$(docker compose --profile ingress ps --status running -q caddy)"
if [ -n "$caddy_was_running" ]; then
  docker compose --profile ingress stop caddy
fi

docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps caddy-data-restore restore folio-caddy-data-manual-<timestamp>.tar.age --replace-component
docker compose --file compose.yaml --file compose.recovery.yaml --profile component-restore run --rm --no-deps caddy-config-restore restore folio-caddy-config-manual-<timestamp>.tar.age --replace-component

# Review recovered state before enabling ingress.
if [ -n "$caddy_was_running" ]; then
  docker compose --profile ingress start caddy
fi
```

Component restore rejects ciphertext archives larger than 4 GiB, expanded payloads larger than 8 GiB, and archives containing more than 20,000 members. Caddy source snapshots are checked against the same expanded-size and member-count bounds before encryption; an oversized component is rejected instead of producing an archive that the restore path cannot safely accept.

Component archive sidecars provide ciphertext size, SHA-256 and component metadata. They do not yet constitute the canonical whole-recovery-set manifest, trusted archive provenance, or a restore-test evidence record. A component verify operation checks the encrypted payload and archive structure; it does not prove the archive publisher or a successful clean-host recovery. Whole-set packaging, provenance evidence, retention, Settings management and clean-host/off-host acceptance remain later Phase 4 work.

### Opt in to scheduled database backups

Automatic scheduling is separate from the normal Folio stack and is **off unless explicitly enabled**. Enable it only after the normal Folio deployment has completed database provisioning and application migrations; the backup profile waits for MariaDB health but does not replace the normal app setup/migration flow. Choose a whole-hour interval from 1 to 720 in the private root `.env`; there is deliberately no built-in cadence. For example, set `FOLIO_BACKUP_INTERVAL_HOURS=24` only when a daily interval is the schedule you have chosen.

Start the scheduler with the recovery overlay and its dedicated profile:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup up -d db-backup-scheduler
```

When no successful encrypted database backup is recorded, the first run starts immediately. Thereafter, the interval is measured from the last successful backup: completion of the latest successful format-2 database backup, including a manual or pre-restore safety backup. The schedule uses UTC. After host or container downtime, missed intervals are coalesced into one backup; missed runs are never replayed as a burst. A failed attempt is recorded and retried no sooner than one interval after the failure.

The scheduler and one-shot maintenance commands share an exclusive lock in `backups/.folio-state/`. A scheduled backup, manual backup, verification or restore cannot overlap another maintenance operation. A one-shot command that finds the lock busy exits with status 75 and can be retried after the current operation completes.

Inspect durable, non-secret scheduler status and logs:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup exec -T db-backup-scheduler cat /backups/.folio-state/scheduler-status.json
docker compose --file compose.yaml --file compose.recovery.yaml --profile backup logs --tail=50 db-backup-scheduler
```

The scheduler receives only the database maintenance credential and public age recipients. It never receives the private age identity (the restore identity), the original `/library` mount, app data or the Docker socket. The schedule state, last-success marker and JSON status live outside MariaDB under `backups/.folio-state/`; keep this folder with the backup directory. **Automatic retention is disabled; pruning is not implemented and no archive is deleted automatically.** This legacy `db-backup-scheduler` is separate from the Settings-managed manager described below; use one schedule source at a time.

Stop and remove the scheduler container to disable future scheduled runs without deleting backups or state:

```sh
docker compose --file compose.yaml --file compose.recovery.yaml stop db-backup-scheduler
docker compose --file compose.yaml --file compose.recovery.yaml rm -sf db-backup-scheduler
```

Before an operator restore, stop the scheduler so the maintenance window is explicit. The shared lock still prevents overlapping operations if a one-shot command is started concurrently.

### Settings-managed database backup controls (separate opt-in profile)

Folio can expose authenticated **Backup & Restore** controls in Settings through a dedicated internal manager service. This is an opt-in database-only management surface; it does not replace the documented operator recovery helpers or the separately managed image-library backup. It is independent from the legacy `db-backup-scheduler` profile above. When using Settings-managed scheduling, leave `FOLIO_BACKUP_INTERVAL_HOURS` empty and do not start `db-backup-scheduler`; otherwise two separate schedulers may create duplicate recovery points (the shared maintenance lock prevents overlap, not duplicate schedules).

The service requires the same file-backed MariaDB root credential and post-quantum public recipient file used by the existing maintenance path, plus two separate internal bearer tokens: the manager token shared with the app and the verifier-report token shared only with the manager and one-shot verifier. It does **not** receive the private age identity, Docker socket, host PID namespace, Caddy volumes or original `/library` mount. The web app receives only the bearer token and internal manager URL; it has no backup-directory mount or database-root credential. The manager publishes no host port and is reachable only over Folio's private Compose network.

Before enabling the profile:

1. Create the backup directory and check its host permissions. The configured `FOLIO_BACKUP_UID`/`FOLIO_BACKUP_GID` account must be able to create the lock, manager state and encrypted packages beneath `FOLIO_BACKUP_PATH`.
2. Create two independent high-entropy token files under `FOLIO_SECRETS_PATH`: `backup_manager_token` and `backup_verifier_token`. Do not reuse one token for both roles. Windows PowerShell:
   ```powershell
   New-Item -ItemType Directory -Force .\secrets, .\backups | Out-Null
   foreach ($name in @("backup_manager_token", "backup_verifier_token")) {
     $bytes = New-Object byte[] 32
     $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
     $rng.GetBytes($bytes)
     $rng.Dispose()
     [IO.File]::WriteAllText((Join-Path ".\secrets" $name), [Convert]::ToHexString($bytes).ToLowerInvariant())
   }
   ```
   Linux:
   ```sh
   mkdir -p ./secrets ./backups
   umask 077
   for name in backup_manager_token backup_verifier_token; do
     openssl rand -hex 32 > "./secrets/$name"
     chmod 600 "./secrets/$name"
   done
   ```
   The app receives only `backup_manager_token`. The manager and one-shot verifier receive `backup_verifier_token` to authenticate digest-bound verification receipts; the verifier token is not a decryption key. Never put either token in `.env`, command arguments, issue comments or source control. Restrict both Windows file ACLs to the deployment account and administrators.
3. Set `FOLIO_SOURCE_REVISION` to the exact 40-character Git revision of the source used to build the deployed Folio image. For a source checkout built from its current commit, `git rev-parse HEAD` identifies that value. Record a stable, operator-chosen opaque `FOLIO_LIBRARY_MOUNT_ID` (the example `primary-library` is only a label, not a path). Set `FOLIO_INGRESS_ENABLED=false` when the Caddy ingress profile is off and `true` when it is enabled. These values are provenance metadata, not credentials.
4. Confirm `FOLIO_AGE_RECIPIENTS_PATH` points to the public post-quantum recipient file configured for new format-2 backups. The manager's backup workflow validates the public recipient policy before publishing a package.


### Rotate Backup Manager bearer tokens

Rotate the two manager tokens as a coordinated service operation. This procedure does **not** rotate the age identity or change encrypted-backup recipients. Keep the current pair in a protected, encrypted operator recovery copy before beginning; never print either token or place it in a command argument, environment variable, issue or log.

1. Disable the 15-minute host verification trigger so it cannot start another verifier during the change:
   - Linux: `sudo systemctl stop folio-backup-verification.timer`.
   - Windows PowerShell: `Disable-ScheduledTask -TaskName "Folio Backup Verification"`.
   Wait for any already-running verifier invocation to finish. Disable the Settings-managed backup schedule and wait until the Backup & Restore history shows no queued or running job. Do not kill a verifier or backup while it holds the shared maintenance lock.
2. Generate two independent 32-byte tokens in temporary files under the protected `secrets` directory. Linux:
   ```sh
   umask 077
   openssl rand -hex 32 > ./secrets/backup_manager_token.next
   openssl rand -hex 32 > ./secrets/backup_verifier_token.next
   chmod 600 ./secrets/backup_manager_token.next ./secrets/backup_verifier_token.next
   ```
   Windows PowerShell:
   ```powershell
   $Secrets = ".\secrets"
   foreach ($name in @("backup_manager_token", "backup_verifier_token")) {
     $bytes = New-Object byte[] 32
     $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
     $rng.GetBytes($bytes)
     $rng.Dispose()
     $next = Join-Path $Secrets ($name + ".next")
     [IO.File]::WriteAllText($next, [Convert]::ToHexString($bytes).ToLowerInvariant())
     Set-Acl -Path $next -AclObject (Get-Acl -Path (Join-Path $Secrets $name))
   }
   ```
3. Stop the two long-lived consumers using the same Compose overlays used to start the manager:
   ```sh
   docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management stop app backup-manager
   ```
   While both are stopped, replace the files by renaming the prepared files:
   ```sh
   mv ./secrets/backup_manager_token.next ./secrets/backup_manager_token
   mv ./secrets/backup_verifier_token.next ./secrets/backup_verifier_token
   ```
   On Windows PowerShell:
   ```powershell
   Move-Item -Force .\secrets\backup_manager_token.next .\secrets\backup_manager_token
   Move-Item -Force .\secrets\backup_verifier_token.next .\secrets\backup_verifier_token
   ```
   Preserve the restricted ACLs on both resulting files.
4. Recreate both services so the app and manager read the new file-backed secrets and reload them in process:
   ```sh
   docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management up -d --force-recreate app backup-manager
   docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management ps app backup-manager
   ```
   Confirm the app and manager are healthy, Settings can load backup history, and a new authenticated manager operation succeeds. Run the pending verifier once after a scheduled package is available to confirm the manager/verifier token pair can still exchange a digest-bound receipt.
5. Re-enable the Settings-managed backup schedule and the host trigger:
   - Linux: `sudo systemctl start folio-backup-verification.timer`.
   - Windows PowerShell: `Enable-ScheduledTask -TaskName "Folio Backup Verification"`.
   Retain the old token pair in the encrypted recovery copy until the new services and verifier receipt path have been verified. Then retire the old pair from that recovery location according to the operator's secret-destruction policy.

**Rollback:** stop the host trigger again, stop `app` and `backup-manager`, restore both previous token files as a pair from the protected recovery copy, recreate both services with the same `up -d --force-recreate` command, verify health and Settings authentication, then re-enable the Settings schedule and host trigger. Never restore only one half of a token pair if the app/manager or manager/verifier are left configured with different values.

Do not independently replace a token file while its consumer container is running: Compose file-backed secrets are read-only host-file mounts, and the process may have already loaded the previous value. Recreating both consumers while stopped avoids a mixed-token window and ensures fresh mounts. Keep the manager token separate from the verifier token; neither is an encryption key. Age recipient/identity rotation remains a separate recovery migration: retain every old key pairing needed by existing archives, and do not remove an old recipient until those archives have been re-encrypted or retired under an explicitly tested policy.

Enable the internal manager with the main Compose file and its overlay:

```sh
docker compose --file compose.yaml --file compose.backup-management.yaml --profile backup-management up -d --build
```

Use the same two Compose files on subsequent `ps`, `logs`, `stop` and `down` commands so the app keeps its manager URL/token configuration. With ingress enabled, add `--profile ingress` and set the provenance flag to `true`. The manager has no published host port; check it through the app's Settings page rather than exposing port 5058.

The Settings surface currently supports an explicit manual encrypted **Database only** backup and an optional persisted schedule (1–720 whole hours and a valid IANA timezone). No schedule is enabled by default. The current manager does not yet create a complete Folio recovery set: the recovery-set scope remains disabled because runtime secrets/config and Caddy capture are not wired into this path. The service writes its job journal and backup index under `backups/.folio-state/manager/`, outside MariaDB, and packages under `backups/recovery-sets/`.

### Automatic scheduled database package integrity verification

[ADR-004](../decisions/ADR-004-host-scheduled-backup-verification.md) accepts a cross-platform host-scheduler trigger. Every 15 minutes, the host runs the disposable verifier in pending mode. It selects up to 20 oldest unchecked format-2 **Database only** packages created by the Settings scheduler. Manual backups and whole recovery-set packages are not selected. If more than 20 packages are waiting, later polls drain the remainder.

The trigger uses the existing Docker CLI and Compose service. No Folio container receives the Docker socket, Docker API credentials or host control. Compose starts the manager only when required and waits for its healthcheck. The one-shot verifier receives the age identity and verifier-report token only as read-only secrets during that invocation. The verifier-report token can list pending backup IDs and submit digest-bound receipts; it cannot list the backup index or manage backups. A successful receipt changes **Integrity** only. **Source provenance** remains **Local job**, and **Restore test** remains **Not tested**.

The host scheduler account must already be trusted to operate the Folio Compose deployment and read the configured host-side secret files. Protect the repository checkout, Compose files, trigger scripts and secret directory from writes by Folio application/container accounts. On Linux, use the existing deployment account with Docker daemon access; membership in the Docker group is a powerful host privilege. On Windows Docker Desktop, run the task as the same interactive deployment account that starts Docker Desktop. Do not run it as SYSTEM.

The manager must already be configured for the backup-management profile, and both the age identity and separate backup_verifier_token must be provisioned in the existing Compose secret locations. Do not run the legacy db-backup-scheduler and Settings-managed schedule together.

**Linux Docker Engine — systemd timer**

Replace the example deployment account and checkout directory with the actual operator-owned installation path. Create /etc/systemd/system/folio-backup-verification.service:

\`\`\`ini
[Unit]
Description=Verify pending Folio scheduled database backups
Requires=docker.service
After=docker.service

[Service]
Type=oneshot
User=folio-deploy
WorkingDirectory=/opt/folio
ExecStart=/usr/bin/bash /opt/folio/scripts/verify-pending-backups.sh
\`\`\`

Create /etc/systemd/system/folio-backup-verification.timer:

\`\`\`ini
[Unit]
Description=Poll for pending Folio scheduled backup verification

[Timer]
OnCalendar=*-*-* *:0/15:00
Persistent=true
Unit=folio-backup-verification.service

[Install]
WantedBy=timers.target
\`\`\`

Enable the timer and inspect its next activation and logs:

\`\`\`sh
sudo systemctl daemon-reload
sudo systemctl enable --now folio-backup-verification.timer
systemctl list-timers folio-backup-verification.timer
journalctl -u folio-backup-verification.service
\`\`\`

The service must run as the deployment account already authorized to access the Docker daemon; do not run the host script as root merely to gain Docker access. Keep the unit files and checkout writable only by trusted host administrators/deployment operators.

**Windows Docker Desktop — Task Scheduler**

Run this in the deployment account's PowerShell session, replacing C:\\Folio with the real checkout directory:

\`\`\`powershell
schtasks.exe /Create /SC MINUTE /MO 15 /TN "Folio Backup Verification" /TR 'powershell.exe -NoProfile -ExecutionPolicy Bypass -File "C:\\Folio\\scripts\\verify-pending-backups.ps1"' /IT /RL LIMITED /F
\`\`\`

The task runs as the account that registers it, only while that account is logged on (/IT). This matches Docker Desktop's user session. In Task Scheduler, keep **If the task is already running** set to **Do not start a new instance**. Do not select **Run with highest privileges** or change the task to SYSTEM. Check the task's history and last result after a run. To remove it, run schtasks.exe /Delete /TN "Folio Backup Verification" /F.

**Manual trigger and retry behavior**

Run bash scripts/verify-pending-backups.sh on Linux or powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\\scripts\\verify-pending-backups.ps1 on Windows to trigger the same pending queue immediately. A poll with no pending scheduled packages exits successfully without changing state. If the manager, Docker daemon, identity, lock or receipt channel is temporarily unavailable, the package remains **Unchecked** and the next poll retries it. A positively detected corrupt/tampered package can receive a durable **Failed** integrity receipt and is not automatically treated as a transient retry. The polling trigger normally considers each successful scheduled backup within 15 minutes while the host and manager are available; it is not an inline completion callback.

The initial verifier supports only format-2 **Database only** packages; it rejects whole recovery-set packages until all component-specific payload validators are integrated.

The manager must already be running with the `backup-management` profile, the separate `backup_verifier_token` file must exist, and the selected package must be present beneath `FOLIO_BACKUP_PATH/recovery-sets`. The verifier receives the offline age identity as a read-only Compose secret only for this invocation. It has a read-only recovery-package mount, no database credential, no database network, no Docker socket and no original image-library mount. It holds the exclusive global maintenance-operation lock while it hashes and verifies the package. Decrypted SQL is streamed through gzip and database-identity validation; it is never written to disk or imported.

Run the following from the repository root, replacing the placeholder with the exact backup-set UUID shown in Settings:

```sh
docker compose --file compose.yaml --file compose.backup-management.yaml --file compose.recovery.yaml --profile backup-management --profile backup-verification run --rm --no-deps backup-verifier BACKUP_SET_UUID
```

A successful receipt updates the package's **Integrity** state only. **Source provenance** remains `Local job`, and **Restore test** remains `Not tested`; integrity verification does not perform a disposable restore. A confirmed ciphertext/decryption/gzip/SQL validation failure can be recorded as **Failed**. A malformed package, unavailable key, failed verifier startup or unavailable manager/report channel leaves the record **Unchecked** and protected.

Keep public recipients needed by retained packages in the trusted recipient file. Do not remove a recipient during key rotation while packages encrypted to it still need verification or recovery. Keep the identity and both bearer tokens in the protected host secret directory with restrictive ACLs, and include them in the separately encrypted operator recovery copy.


Newly created packages are displayed as **Created — not verified** with integrity **Not yet verified**, source provenance **Local job**, and restore test **Not tested**. The manager has only the public encryption recipients; it cannot perform authenticated decryption, so neither the UI nor this job state claims that integrity verification has passed. The retention preview/deletion controls are not enabled, unverified packages are protected, upload staging is not enabled, and the live Restore action is absent. Continue to use the documented offline verification and operator restore procedure above. This profile is not an upload or browser-triggered restore service.

Stop the manager profile to disable future Settings-managed scheduling without removing the recorded packages/state:

```sh
docker compose --file compose.yaml --file compose.backup-management.yaml stop backup-manager
```

Keep `backup_manager_token`, `db_root_password`, the public recipient file, the private age identity and the host `.env` protected as separate materials. The manager never receives the private identity; keep its key custody/off-host backup procedure independent.

## Original image-library backup and restore

The MariaDB archive contains the catalog and metadata, not the image files themselves. Back up the **entire host folder configured by `FOLIO_LIBRARY_PATH`**, including every source subfolder, to a separate disk or off-host backup destination. Preserve the directory tree: Folio mounts this host root at `/library`, and catalog records refer to paths beneath that mount. Never use Folio or a container to write to the original image library.

### Windows host — PowerShell / Robocopy

Replace the example paths with your actual `FOLIO_LIBRARY_PATH` and a separate backup drive. This copies the contents of the source root and does not delete extra files already at the destination:

```powershell
$Source = 'D:\D Drive'
$Backup = 'E:\Folio-Backups\image-library'
$Log = 'E:\Folio-Backups\image-library-backup.log'

New-Item -ItemType Directory -Force -Path $Backup | Out-Null
robocopy $Source $Backup /E /COPY:DAT /DCOPY:DAT /R:2 /W:5 /XJ /FFT /MT:8 /TEE /LOG:$Log
if ($LASTEXITCODE -ge 8) {
    throw "Robocopy failed with exit code $LASTEXITCODE. Review $Log."
}
```

Restore into a **new, empty host folder** first. Do not restore over or delete the original library:

```powershell
$Backup = 'E:\Folio-Backups\image-library'
$Restore = 'D:\Folio-Library-Restored'
$Log = 'E:\Folio-Backups\image-library-restore.log'

if (Test-Path -LiteralPath $Restore) {
    throw 'Choose a new restore destination that does not already exist.'
}
New-Item -ItemType Directory -Force -Path $Restore | Out-Null
robocopy $Backup $Restore /E /COPY:DAT /DCOPY:DAT /R:2 /W:5 /XJ /FFT /MT:8 /TEE /LOG:$Log
if ($LASTEXITCODE -ge 8) {
    throw "Robocopy failed with exit code $LASTEXITCODE. Review $Log."
}
```

Robocopy exit codes from 0 through 7 are non-failure outcomes; 8 or higher indicates a copy failure. Check the log, compare source and restored file counts and total byte sizes, and compare SHA-256 hashes for representative files (or a full manifest for a high-assurance restore).

### Linux host — rsync

Replace the paths with the source root and a separate backup destination:

```sh
SOURCE='/mnt/storage/design-library'
BACKUP='/mnt/backup/Folio/image-library'

mkdir -p "$BACKUP"
rsync -a --human-readable --info=progress2 -- "$SOURCE/" "$BACKUP/"
```

Restore into a new, empty directory so the original source remains untouched:

```sh
BACKUP='/mnt/backup/Folio/image-library'
RESTORE='/mnt/storage/design-library-restored'

test ! -e "$RESTORE" || {
  echo "Choose a new restore destination that does not already exist." >&2
  exit 1
}
mkdir -p "$RESTORE"
rsync -a --human-readable --info=progress2 -- "$BACKUP/" "$RESTORE/"
```

Do not add `--delete` to these commands. Verify file counts, total sizes and representative SHA-256 hashes before using the restored tree.

### Reconnect a restored image library to Folio

1. Restore the MariaDB catalog using the database procedure above. Keep both `app` and `worker` stopped throughout the database restore.
2. Restore the complete image-library tree independently, preserving every relative folder name.
3. Set `FOLIO_LIBRARY_PATH` in the private `.env` to the restored host root. The in-container mount remains `/library`; keeping the same relative tree means the catalog's existing `/library/...` paths remain valid.
4. Validate and restart the stack:

   ```sh
   docker compose config --quiet
   docker compose up -d
   ```

5. Check the expected source folders, project/image counts, image previews and a sample of known files. Keep the original library and backup copy until this comparison is satisfactory.

The app-data volume contains generated thumbnails and can be rebuilt; it is not a substitute for backing up original image files. For full server recovery, protect `.env` host configuration and the `secrets/` credential directory separately; encrypt the credential backup and restrict access. When the opt-in ingress profile is used, back up Caddy's `/data` and `/config` named volumes separately from SQL. `/data` contains managed certificate private keys and the local CA root key, so its backup must be encrypted and access-restricted. Restore both Caddy volumes before starting ingress on a replacement host; if the local CA key cannot be recovered, remove the old client trust and repeat the documented root-certificate installation. Phase 4's [data durability and recovery plan](../superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md) defines the broader encrypted clean-host recovery requirements.

## Routine operations

Run commands from the repository directory; Compose loads `.env` automatically:

```sh
# View service status
docker compose ps

# Follow app, indexing worker and database logs
docker compose logs -f app worker db

# Stop containers without deleting persistent data
docker compose down

# Start again
docker compose up -d

# Rebuild the app after updating the checkout
docker compose pull db
docker compose build --pull app
docker compose up -d
```

Do not use `docker compose down -v` for routine stops or upgrades. The `-v` option deletes the named database and app-data volumes.

## Storage and folder settings

- Keep the host image library outside the repository and back it up independently.
- The `/library` mount is read-only. Folio can index and preview images but cannot write, rename, or delete originals.
- The app data volume stores generated thumbnails. Thumbnails are derived data and can be regenerated from the source images.
- The MariaDB volume contains the catalog, projects, project membership, scan state, and palette metadata. Use the maintenance backup command before upgrades or migrations.
- The host backup folder stores logical SQL archives and their checksum/metadata sidecars. Keep it outside the repository or in an ignored `backups` folder.
- Any additional image source must be mounted into the container at a path beneath `/library`. When adding a folder through Settings, enter its container path (for example, `/library/Brand References`), not its Windows or Linux host path. This initial Compose file mounts one host root; mount a common parent directory if you have several source folders.

## Optional Caddy ingress and TLS

The normal deployment remains private and loopback-only. A plain `docker compose up -d` does not start Caddy: the app continues to bind to `127.0.0.1`, MariaDB has no published host port, and the web app and worker are not directly exposed to other devices. Caddy is opt-in:

```sh
docker compose --profile ingress config --quiet
docker compose --profile ingress up -d
```

Before enabling the profile, perform a route preflight on the Docker host. Check the proposed subnet against host routes, VPN routes and existing Docker networks. The sample values below are not guaranteed to be conflict-free; if any overlap exists, choose a replacement subnet/gateway/Caddy/app tuple together.

```dotenv
FOLIO_DOMAIN=localhost
FOLIO_INGRESS_BIND=127.0.0.1
FOLIO_PROXY_SUBNET=10.255.240.0/24
FOLIO_PROXY_GATEWAY=10.255.240.1
FOLIO_PROXY_IP=10.255.240.2
FOLIO_APP_PROXY_IP=10.255.240.3
TRUST_PROXY=10.255.240.2
SESSION_COOKIE_SECURE=true
```

The supported subnet is canonical IPv4 CIDR with at least a `/29` prefix. The gateway, Caddy address and app address must be distinct usable host addresses inside the subnet; none may be the network or broadcast address. Compose assigns both service addresses statically. `FOLIO_PROXY_SUBNET` is only for Docker IPAM: Express does not trust the subnet. It trusts only the exact Caddy peer `FOLIO_PROXY_IP`. `TRUST_PROXY` must exactly match that address, and `SESSION_COOKIE_SECURE=true` must be enabled with it. The default `false/false` pair remains the direct loopback HTTP configuration. Invalid, missing or colliding address values and mismatched proxy/cookie settings fail closed.

By default, Caddy's host ports 80 and 443 bind to `127.0.0.1`; keep `FOLIO_INGRESS_BIND=127.0.0.1` for local HTTPS. The Caddy container is non-root, has a read-only root filesystem, drops capabilities other than the bind capability it needs, disables its admin API, and persists its certificate and configuration state in `/data` and `/config`. Its Caddyfile uses `skip_install_trust`, so it does not install a local root certificate inside the container or on the host.

### Trusting a local/internal Caddy certificate

For `FOLIO_DOMAIN=localhost` or an internal-only hostname, Caddy issues a certificate from its local CA. Browsers and clients do not automatically trust that CA. Export **only** the public root certificate:

```sh
docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt ./folio-caddy-root.crt
```

Verify the SHA-256 fingerprint before installing it. On Windows:

```powershell
certutil -hashfile .\folio-caddy-root.crt SHA256
```

On Linux:

```sh
sha256sum ./folio-caddy-root.crt
```

Install the verified certificate in the required client trust stores. On Windows, use an elevated terminal:

```powershell
certutil -addstore -f ROOT .\folio-caddy-root.crt
```

On Linux:

```sh
sudo install -m 0644 ./folio-caddy-root.crt /usr/local/share/ca-certificates/folio-caddy-root.crt
sudo update-ca-certificates
```

Some browsers maintain a separate trust store; add the certificate there when required. Remove an old root before installing a replacement if the local CA is rotated. **Never copy, export or distribute** `/data/caddy/pki/authorities/local/root.key`; it remains private in the Caddy data volume. Public ACME certificates do not require local-root installation.

### Future public-domain prerequisites — not enabled by this runbook

Public ACME issuance requires a real domain with correct public DNS, inbound reachability for ports 80/443 to the Docker host, router/firewall rules permitting those connections, and outbound DNS/HTTPS access from Caddy to the ACME service. The operator would also have to deliberately change `FOLIO_INGRESS_BIND` to an externally reachable interface. These prerequisites are not proven by the localhost Caddy smoke test. No real domain, public bind address, DNS change or firewall change is configured by this repository work. Keep public/LAN exposure disabled until the remaining Docker readiness phases and production-readiness gates are complete.


## Security and access boundaries

- By default, the app is bound to `127.0.0.1` on the host. Other devices cannot connect through the published port.
- The database is not published to the host network.
- Production authentication is enabled; the health endpoint exposes only a plain `ok` response and no database or configuration details.
- Session cookies remain `HttpOnly` and `SameSite=Lax`. Direct loopback HTTP uses the safe `SESSION_COOKIE_SECURE=false` default. The opt-in Caddy TLS profile requires `SESSION_COOKIE_SECURE=true` paired with the exact configured Caddy address in `TRUST_PROXY`; a partial or mismatched pair fails closed. Do not expose direct HTTP outside the host.
- The app and indexing worker run non-root, drop Linux capabilities, enable `no-new-privileges`, and use read-only root filesystems. Both mount `/library` read-only; the worker has no published port.
- The maintenance profile is opt-in and runs the official MariaDB client image with a read-only script mount, a non-root host-mapped user, and write access only to the configured backup folder. It receives only the file-backed MariaDB root credential when explicitly invoked; the script creates and removes a private temporary client option file in tmpfs.
- `TRUST_PROXY=false` is the mandatory default for direct loopback HTTP. With the opt-in Caddy profile only, Express trusts the exact static Caddy peer configured by `FOLIO_PROXY_IP`; it does not trust a subnet, private address range or hop count. Caddy replaces the client-supplied forwarded headers. A request from a backend-only peer cannot make the app treat its HTTP connection as HTTPS by spoofing `X-Forwarded-Proto`.
- Keep `.env` private because it contains host paths and deployment settings. Keep `secrets/` more tightly restricted: it contains credentials and must never be committed or included in shared/public backups.

This Compose configuration is intentionally local-only. Do not expose the port to your LAN or the internet by changing the host binding until a separate network-access and HTTPS design has been reviewed.


### Database account separation

The `provision-db-users` and `grant-db-users` one-shot services receive the MariaDB root credential plus the three role password files. They reconcile `folio_app`, `folio_worker` and `folio_migrator` (configurable through `.env`) in two stages around the migration. The existing `db_password` remains the app account password file. The worker and migrator receive only their own role secrets; the app receives only its existing app/auth/session files. Do not delete the legacy app user or rotate these role files without coordinating the Compose environment and database user passwords. The app and worker have separate table-level grants; neither receives DDL, and only the migrator receives schema migration privileges. The bootstrap migrator temporarily receives read/update access to `scan_state` and `project_images` only when those legacy tables exist, and read-only `sources` access for the existing rescan backfill; the finalizer removes those backfill privileges.
