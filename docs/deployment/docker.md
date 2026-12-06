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

Folio app data (thumbnail cache)
        |
Persistent named volume

Host backup folder
        |
Maintenance-only MariaDB client container
```

- The web app, indexing worker and MariaDB are separate services on a private Compose network.
- The worker continuously processes pending folder scans and visual palette analysis. It starts after the app has initialized the schema and seeded initial scan state; no host cron job or host-installed Node.js runtime is required.
- MariaDB has no published host port.
- The app and indexing worker run as the unprivileged `node` user with read-only container filesystems, dropped Linux capabilities and `no-new-privileges`. The app's `/app/data` is a writable named volume; `/tmp` is a size-limited temporary filesystem.
- The host image folder is mounted at `/library` read-only. Folio does not modify original images.
- MariaDB data and Folio thumbnail data live in named volumes and survive container recreation and ordinary `docker compose down`.
- Database maintenance uses a separate, opt-in Compose profile. It is not started during normal app operation.

## Environment file

Folio uses the standard root `.env` file for non-secret Docker Compose settings. Copy the tracked `.env.example` template to `.env`. Compose automatically reads it from the repository root; it holds host paths, ports and non-secret application settings only.

Credentials are stored as four separate host files under `FOLIO_SECRETS_PATH` (default `./secrets`): `db_password`, `db_root_password`, `auth_password` and `session_secret`. Compose mounts each file only into the services that need it at `/run/secrets/`. The app and worker never receive the MariaDB root secret. These local Compose secrets are read-only bind mounts, not encrypted storage; protect the host directory with restrictive permissions/ACLs and back it up separately using an encrypted, access-controlled destination.

The `.env` file is ignored by Git and excluded from the Docker build context. The `secrets/` directory is also ignored and excluded. The tracked `.env.example` contains no credential values. Never commit the host secret files or include them in shared/public backups.

## Existing checkout previously using `docker.env`

If this checkout already has a private `docker.env`, back up both `.env` and `docker.env` privately before changing anything. Do not overwrite the existing `.env` blindly: it may contain settings for a retired host-side database. Copy the **non-secret Docker settings** (`DB_NAME`, `DB_USER`, `FOLIO_LIBRARY_PATH`, port, backup path and any other non-secret options) into the new root `.env`. Move the existing credential values into the four files under `FOLIO_SECRETS_PATH`: `DB_PASSWORD` to `db_password`, `MARIADB_ROOT_PASSWORD` to `db_root_password`, `AUTH_PASSWORD` to `auth_password`, and `SESSION_SECRET` to `session_secret`. Preserve the existing database and root passwords when reusing an initialized named MariaDB volume; changing a file alone does not rotate an already-initialized MariaDB account.

Then validate with `docker compose config --quiet` from the repository root. Normal commands no longer need `--env-file`. Once the stack configuration is confirmed, remove old secret-bearing values from `.env` and retire the old private `docker.env`. The repository continues to ignore `docker.env*` defensively.

## Existing checkout with secret values in `.env`

When updating an existing checkout, do not assume replacing `.env.example` changes your ignored local `.env`. Before starting the updated stack, migrate the four existing values from the current private `.env` into the matching files under `FOLIO_SECRETS_PATH`:

- `DB_PASSWORD` → `secrets/db_password`
- `MARIADB_ROOT_PASSWORD` → `secrets/db_root_password`
- `AUTH_PASSWORD` → `secrets/auth_password`
- `SESSION_SECRET` → `secrets/session_secret`

Use the values already in your current `.env`; do not generate a new database or root password when reusing an initialized MariaDB volume. Changing `db_password` alone does not rotate the password stored inside MariaDB. After securely writing and permissioning the files, remove those four assignments from `.env`, keep the other non-secret settings, and run the Compose validation and secret-access checks below. Do not echo secret contents into a terminal transcript or use them as command-line arguments. Keep a private recovery copy of the four files.

## First installation

1. Install Docker Desktop on Windows and ensure it is using Linux containers, or install Docker Engine and the Compose plugin on Linux.
2. From the repository root, copy `.env.example` to `.env`.
3. Edit `.env`. Set:
   - `FOLIO_LIBRARY_PATH`: absolute path to the image folder on the Docker host. For Windows, use a forward-slash path such as `D:/D Drive`; for Linux, use a path such as `/mnt/storage/design-library`.
   - `FOLIO_SECRETS_PATH`: host directory containing the four secret files; defaults to `./secrets`.
   - `DB_NAME` and `DB_USER`: database name and dedicated application account. Keep existing values when reusing a database volume.
   - `FOLIO_BACKUP_PATH`: optional host folder for database backups; defaults to `./backups`.
   - `FOLIO_PORT`: optional host port; defaults to `5057`.
4. Create the four private secret files. With Node.js installed on the host, run this from the repository root (it refuses to overwrite existing files):

   ```sh
   node -e "const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');const dir='./secrets';fs.mkdirSync(dir,{recursive:true,mode:0o700});const values={db_password:crypto.randomBytes(32).toString('hex'),db_root_password:crypto.randomBytes(32).toString('hex'),auth_password:crypto.randomBytes(24).toString('base64url'),session_secret:crypto.randomBytes(32).toString('hex')};for(const [name,value] of Object.entries(values))fs.writeFileSync(path.join(dir,name),value,{flag:'wx',mode:0o600});console.log('Created four secret files under '+dir+'.');"
   ```

   The sign-in password is stored in `secrets/auth_password`; read it locally with `cat ./secrets/auth_password` on Linux/macOS or `Get-Content .\secrets\auth_password` in PowerShell, then save it in a password manager. Do not paste secret values into shared logs, issues or chat.

   On Linux, `node` in the runtime image runs as an unprivileged user. After building the image, grant that user's group read access to the three app secrets while keeping the root credential private to the host maintenance user and MariaDB:
   ```sh
   docker compose build app
   node_gid="$(docker run --rm --entrypoint id folio:local -g node)"
   chgrp "$node_gid" ./secrets
   chmod 750 ./secrets
   chmod 640 ./secrets/db_password ./secrets/auth_password ./secrets/session_secret
   chmod 600 ./secrets/db_root_password
   ```
   Set `FOLIO_BACKUP_UID` and `FOLIO_BACKUP_GID` in `.env` to the host user's `id -u` and `id -g` so the opt-in maintenance service can read the root secret and write backups. If you use a different host account, set an equivalent explicit ACL rather than making the secret directory world-readable.

   On Windows Docker Desktop, restrict the folder and four files using NTFS ACLs. Grant read access only to the Windows account and Docker Desktop file-sharing context that must supply the files; do not grant broad `Everyone` access. Compose's local file-backed secrets are bind mounts, so Windows ACL behavior must be validated by starting the actual app, worker and maintenance services. Do not assume Linux UID/GID values or container `stat` output prove Windows ACL enforcement. The Windows Docker Desktop ACL acceptance check remains a separate host-side verification. After `docker compose up -d`, run `powershell -ExecutionPolicy Bypass -File .\\scripts\\verify-docker-secret-access.ps1` from the repository root. This checks required and forbidden secret mounts, read-only mount flags, and actual file readability from the app, worker, MariaDB and maintenance container identities. Run it on the Windows Docker Desktop host before treating its ACL behavior as accepted.
5. Create the backup folder on the host before using backup commands. Windows PowerShell: `New-Item -ItemType Directory -Force .\backups | Out-Null`. Linux: `mkdir -p ./backups`.
6. Validate the Compose file and start Folio:

   ```sh
   docker compose config --quiet
   docker compose up -d --build
   ```

7. Open `http://127.0.0.1:5057` (or the configured `FOLIO_PORT`) and sign in with `AUTH_PASSWORD`.

The first app startup initializes the MariaDB schema and, if the database is empty, registers `/library` as the initial image source. Once the app is healthy, the worker begins indexing the library and generating image palettes. It continuously checks for queued scans and visual-analysis work, including folders added later in Settings.

## Database backup and restore

The maintenance commands create and restore logical MariaDB backups without placing database credentials in command-line arguments. Create the backup folder on the host before using these commands. The folder defaults to `./backups` and can be changed with `FOLIO_BACKUP_PATH` in `.env`.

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

The app-data volume contains generated thumbnails and can be rebuilt; it is not a substitute for backing up original image files. For full server recovery, protect `.env` host configuration and the `secrets/` credential directory separately; encrypt the credential backup and restrict access. Caddy state will become a separate recovery item when Phase 3 ingress is implemented. Phase 4's [data durability and recovery plan](../superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md) defines the broader encrypted clean-host recovery requirements.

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

## Security and access boundaries

- By default, the app is bound to `127.0.0.1` on the host. Other devices cannot connect through the published port.
- The database is not published to the host network.
- Production authentication is enabled; the health endpoint exposes only a plain `ok` response and no database or configuration details.
- Session cookies remain `HttpOnly` and `SameSite=Lax`. The Compose app explicitly sets `SESSION_COOKIE_SECURE=false` because this deployment is HTTP-only and bound to host loopback; production deployments default to secure cookies unless they explicitly override this setting. Do not expose this local HTTP service outside the host.
- The app and indexing worker run non-root, drop Linux capabilities, enable `no-new-privileges`, and use read-only root filesystems. Both mount `/library` read-only; the worker has no published port.
- The maintenance profile is opt-in and runs the official MariaDB client image with a read-only script mount, a non-root host-mapped user, and write access only to the configured backup folder. It receives only the file-backed MariaDB root credential when explicitly invoked; the script creates and removes a private temporary client option file in tmpfs.
- `TRUST_PROXY=false` is mandatory because this default deployment connects directly to the local host without a reverse proxy. The app rejects any non-false value while the opt-in ingress profile is not yet implemented and verified; forwarded headers are never trusted by the loopback-only deployment.
- Keep `.env` private because it contains host paths and deployment settings. Keep `secrets/` more tightly restricted: it contains credentials and must never be committed or included in shared/public backups.

This Compose configuration is intentionally local-only. Do not expose the port to your LAN or the internet by changing the host binding until a separate network-access and HTTPS design has been reviewed.
