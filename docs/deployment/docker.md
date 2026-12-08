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

The maintenance commands create and restore logical MariaDB backups without placing database credentials in command-line arguments. The opt-in maintenance image is built separately from the Folio app image and includes the pinned MariaDB 11.4.14 client, archive tools and age v1.4.0. The age Linux release archives and Sigsum proofs are pinned by SHA-256 for amd64 and arm64; the official Sigsum transparency proof is verified during the image build against the age project's published trust keys. No age executable or Sigsum verifier is added to the app/worker image.

Build the maintenance image when first setting up the stack or after pulling an update that changes its Dockerfile:

```sh
docker compose --profile maintenance build db-tools
```

The existing format-1 SQL backup/restore commands below remain database-only and **are not encrypted by age yet**. The pinned age tools are the verified foundation for the later encrypted format-2 archive implementation. That future writer must set `AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT` for new format-2 encryption and use only trusted operator-configured post-quantum recipients. A private age identity is not mounted into this service at this stage; the later restore workflow must provide it only to an explicitly invoked restore helper as a read-only secret. Never put private identities in the manifest, app, worker or scheduled backup service.

Create the backup folder on the host before using these commands. The folder defaults to `./backups` and can be changed with `FOLIO_BACKUP_PATH` in `.env`.

Create a database backup:

```sh
docker compose --profile maintenance run --rm db-tools backup
```

Each backup consists of three files in the host backup folder: a compressed SQL archive (`.sql.gz`), a SHA-256 checksum (`.sha256`) and metadata (`.meta`). Keep all three together. The archive and sidecars are written through temporary files, and the final archive is published only after the dump and checksum are complete. Backups are not included in the app image. Protect the folder like the database itself; it contains your catalog, projects and library metadata.

Restore a backup only when you explicitly intend to replace the Docker database:

```sh
# Stop the indexing worker first, then the web app. Both can write to MariaDB.
docker compose stop worker app

# Replace the database from a backup in the configured host folder.
docker compose --profile maintenance run --rm db-tools restore folio-db-<timestamp>.sql.gz --replace-database

# Start the app and worker again after the restore completes.
docker compose up -d app worker
```

The restore command validates the filename, database metadata, SHA-256 checksum and gzip stream before changing the database. It then creates a fresh safety backup of the current database. If importing the requested archive fails, the maintenance command attempts to restore that safety backup automatically and reports its location. Keep the safety backup until the restored catalog has been checked. **Both the web app and indexing worker must remain stopped for the entire restore**, otherwise the worker can continue changing scan or palette tables while the database is being replaced. The maintenance container does not control the Docker daemon or stop application containers itself.

These are database-only backups. They do not include the original image folders or the generated thumbnail cache. Back up original image folders independently; thumbnails can be regenerated. Back up the `secrets/` directory separately to encrypted, access-controlled storage; it contains the credentials needed to recover the database and sign-in boundary. The `.env` file contains host configuration, not the secret values. The current implementation is manual: it does not schedule backups or automatically prune older archives.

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
