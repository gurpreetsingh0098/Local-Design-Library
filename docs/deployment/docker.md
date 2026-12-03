# Docker deployment

Docker Compose is the only supported way to run or deploy Folio. It supports Docker Desktop using Linux containers on Windows and Docker Engine with the Compose plugin on Linux. The app and its background indexing worker run on Node.js 26 in Linux containers. The app is published on host loopback only; this default deployment does not configure LAN access, a reverse proxy, or public HTTPS.

## Architecture

```text
Browser (this computer)
        |
127.0.0.1:<FOLIO_PORT>
        |
Folio app container (Node.js 26)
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

## Environment files

Folio keeps the legacy host-side database settings separate from the current Docker deployment settings. These files are not interchangeable.

| File | Purpose | Git and build treatment |
|---|---|---|
| `.env` | Optional host-side Node.js configuration loaded by `dotenv/config`. The Windows catalog exporter reads it to connect to the existing Windows MariaDB database; the SQLite import utility also uses it for its MariaDB connection. | Local-only. Ignored by Git and excluded from the Docker build context. |
| `docker.env` | Private Docker Compose interpolation file for the destination stack: host image/backup paths, target database settings, application sign-in and session credentials. | Local-only. Ignored by Git and excluded from the Docker build context. Create it from `docker.env.example`. |
| `docker.env.example` | Starter template for `docker.env`, with secret values left blank. | Tracked in Git; it is not loaded automatically. |

**Always pass `--env-file docker.env` to Docker Compose.** Compose otherwise looks for a root `.env` by default. In this repository that file belongs to the legacy host-side database workflow, so omitting the explicit option can make Compose read the wrong database name or credentials. The documented commands consistently select `docker.env`.

The production app runs in Docker; the Docker build excludes both local files. Compose reads `docker.env` for interpolation, then `compose.yaml` explicitly maps the required values into the relevant services. It does not blindly copy every variable into every container.

Keep the legacy `.env` until the one-time legacy catalog cutover has been verified and no host-side migration utility still needs it. Never commit either private file or share its contents.

## First installation

1. Install Docker Desktop on Windows and ensure it is using Linux containers, or install Docker Engine and the Compose plugin on Linux.
2. From the repository root, copy `docker.env.example` to `docker.env`.
3. Edit `docker.env`. The required secret values are intentionally blank in the example file, and Compose refuses to start until you set them:
   - `FOLIO_LIBRARY_PATH`: absolute path to the image folder on the Docker host. For Windows, use a forward-slash path such as `D:/D Drive`; for Linux, use a path such as `/mnt/storage/design-library`.
   - `DB_PASSWORD`: a unique strong password for Folio's database account.
   - `MARIADB_ROOT_PASSWORD`: a different strong password used only for database administration.
   - `AUTH_PASSWORD`: the password used to sign in to Folio; it must be at least 16 characters.
   - `SESSION_SECRET`: a random secret with at least 32 characters.
   - `FOLIO_BACKUP_PATH`: optional host folder for database backups; defaults to `./backups`.
   - `FOLIO_PORT`: optional host port; defaults to `5057`.
4. Generate secrets rather than using the example values. With Node.js installed on the host, generate a 32-byte hexadecimal secret with:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   Generate separate values for the database password, MariaDB root password, and session secret. Choose a separate private sign-in password for `AUTH_PASSWORD`.
5. Create the backup folder on the host before using backup commands. Windows PowerShell: `New-Item -ItemType Directory -Force .\backups | Out-Null`. Linux: `mkdir -p ./backups`. Set `FOLIO_BACKUP_UID` and `FOLIO_BACKUP_GID` in `docker.env` to the values from `id -u` and `id -g` on Linux; the defaults are `1000`.
6. Validate the Compose file and start Folio:

   ```sh
   docker compose --env-file docker.env config --quiet
   docker compose --env-file docker.env up -d --build
   ```

7. Open `http://127.0.0.1:5057` (or the configured `FOLIO_PORT`) and sign in with `AUTH_PASSWORD`.

The first app startup initializes the MariaDB schema and, if the database is empty, registers `/library` as the initial image source. Once the app is healthy, the worker begins indexing the library and generating image palettes. It continuously checks for queued scans and visual-analysis work, including folders added later in Settings.

## Database backup and restore

The maintenance commands create and restore logical MariaDB backups without placing database credentials in command-line arguments. Create the backup folder on the host before using these commands. The folder defaults to `./backups` and can be changed with `FOLIO_BACKUP_PATH` in `docker.env`.

Create a database backup:

```sh
docker compose --env-file docker.env --profile maintenance run --rm db-tools backup
```

Each backup consists of three files in the host backup folder: a compressed SQL archive (`.sql.gz`), a SHA-256 checksum (`.sha256`) and metadata (`.meta`). Keep all three together. The archive and sidecars are written through temporary files, and the final archive is published only after the dump and checksum are complete. Backups are not included in the app image. Protect the folder like the database itself; it contains your catalog, projects and library metadata.

Restore a backup only when you explicitly intend to replace the Docker database:

```sh
# Stop the indexing worker first, then the web app. Both can write to MariaDB.
docker compose --env-file docker.env stop worker app

# Replace the database from a backup in the configured host folder.
docker compose --env-file docker.env --profile maintenance run --rm db-tools restore folio-db-<timestamp>.sql.gz --replace-database

# Start the app and worker again after the restore completes.
docker compose --env-file docker.env up -d app worker
```

The restore command validates the filename, database metadata, SHA-256 checksum and gzip stream before changing the database. It then creates a fresh safety backup of the current database. If importing the requested archive fails, the maintenance command attempts to restore that safety backup automatically and reports its location. Keep the safety backup until the restored catalog has been checked. **Both the web app and indexing worker must remain stopped for the entire restore**, otherwise the worker can continue changing scan or palette tables while the database is being replaced. The maintenance container does not control the Docker daemon or stop application containers itself.

These are database-only backups. They do not include the original image folders or the generated thumbnail cache. Back up original image folders independently; thumbnails can be regenerated. Back up `docker.env` separately and privately because it contains database and sign-in secrets. The current implementation is manual: it does not schedule backups or automatically prune older archives.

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
3. Set `FOLIO_LIBRARY_PATH` in the private `docker.env` to the restored host root. The in-container mount remains `/library`; keeping the same relative tree means the catalog's existing `/library/...` paths remain valid.
4. Validate and restart the stack:

   ```sh
   docker compose --env-file docker.env config --quiet
   docker compose --env-file docker.env up -d
   ```

5. Check the expected source folders, project/image counts, image previews and a sample of known files. Keep the original library and backup copy until this comparison is satisfactory.

The app-data volume contains generated thumbnails and can be rebuilt; it is not a substitute for backing up original image files. For full server recovery, also protect `docker.env` and any later Phase 3 secret/Caddy state independently. Phase 4's [data durability and recovery plan](../superpowers/plans/2026-12-02-folio-phase-4-data-durability-and-recovery.md) defines the broader encrypted clean-host recovery requirements.

## Routine operations

Run commands from the repository directory and include `--env-file docker.env`:

```sh
# View service status
docker compose --env-file docker.env ps

# Follow app, indexing worker and database logs
docker compose --env-file docker.env logs -f app worker db

# Stop containers without deleting persistent data
docker compose --env-file docker.env down

# Start again
docker compose --env-file docker.env up -d

# Rebuild the app after updating the checkout
docker compose --env-file docker.env pull db
docker compose --env-file docker.env build --pull app
docker compose --env-file docker.env up -d
```

Do not use `docker compose down -v` for routine stops or upgrades. The `-v` option deletes the named database and app-data volumes.

## Storage and folder settings

- Keep the host image library outside the repository and back it up independently.
- The `/library` mount is read-only. Folio can index and preview images but cannot write, rename, or delete originals.
- The app data volume stores generated thumbnails. Thumbnails are derived data and can be regenerated from the source images.
- The MariaDB volume contains the catalog, projects, project membership, scan state, and palette metadata. Use the maintenance backup command before upgrades or migrations.
- The host backup folder stores logical SQL archives and their checksum/metadata sidecars. Keep it outside the repository or in an ignored `backups` folder.
- Any additional image source must be mounted into the container at a path beneath `/library`. When adding a folder through Settings, enter its container path (for example, `/library/Brand References`), not its Windows or Linux host path. This initial Compose file mounts one host root; mount a common parent directory if you have several source folders.

## One-time legacy Windows catalog migration

This one-time migration utility can move an existing legacy Windows MariaDB catalog into the Docker deployment without exposing the old database to Docker. It is migration tooling, not a supported Windows application runtime. The Windows exporter connects to the loopback-only MariaDB instance on the host, writes a compressed logical dump and the same checksum/metadata sidecars used by the Docker restore command, and never changes the source database.

Before starting:

- Keep the original Windows image folders in place. Set `FOLIO_LIBRARY_PATH` to the common host folder containing every saved source folder. For the default `D:\\D Drive` library, use `D:/D Drive`; inside Docker this becomes `/library`.
- Set `DB_NAME=local_design_library` in `docker.env` to match the database name in the Windows `.env`. The default `folio` name will not accept this backup's metadata.
- Create the backup folder (the default `./backups`) and ensure Docker Desktop can access both it and the image folder.
- Keep `docker.env` separate from the Windows `.env`; the database username/password and sign-in credentials are not transferred by the dump.

With Folio stopped on Windows but its local MariaDB server still running, open PowerShell in the repository folder and run:

```powershell
npm run export:windows-catalog
```

The command uses `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER` and `DB_PASSWORD` from the local `.env`. It locates `mariadb-dump.exe` next to the MariaDB installation under Program Files. Set `MARIADB_DUMP_PATH` in the current PowerShell session only if the client is installed elsewhere. The exporter streams the dump into gzip, creates a SHA-256 checksum and metadata sidecar, and publishes the final archive only after the dump exits successfully.

Start only the Docker database; do not start the app yet:

```powershell
docker compose --env-file docker.env config --quiet
docker compose --env-file docker.env build catalog-tools
docker compose --env-file docker.env up -d db
```

Restore the Windows catalog into the Docker database. Use the exact archive filename printed by the export command:

```powershell
docker compose --env-file docker.env --profile maintenance run --rm db-tools restore folio-db-<timestamp>.sql.gz --replace-database
```

This replaces only the Docker database. The restore command first creates a safety backup of the Docker database and validates the archive checksum, metadata and gzip stream. It does not connect to or modify the Windows database.

Next, preview the path changes. For the default source root:

```powershell
docker compose --env-file docker.env --profile maintenance run --rm catalog-tools --map "D:\\D Drive=/library"
```

The preview must show every source record mapped beneath `/library`. The tool fails closed when a source is not covered, a mapped folder is missing, a symlink resolves outside the read-only library root, or two sources resolve to the same target. For additional Windows roots that are also mounted beneath `FOLIO_LIBRARY_PATH`, add another `--map "OLD_ROOT=/library/relative-folder"` argument for each root.

Only after reviewing the preview, apply the mapping:

```powershell
docker compose --env-file docker.env --profile maintenance run --rm catalog-tools --map "D:\\D Drive=/library" --apply
```

The remapper updates only `sources.path` and its platform-specific `sources.path_hash`, in one MariaDB transaction. Image rows and their relative paths, projects, project-image ordering, scan state, visual-analysis records and palette colors remain unchanged. No source image is opened for writing, moved, renamed or deleted.

Start the Docker app and worker, then verify the migrated catalog:

```powershell
docker compose --env-file docker.env up -d
docker compose --env-file docker.env ps
```

Check the project list and ordering, archived/pinned projects, gallery counts, filters, image previews and palette search. Compare a few known folders and images against the still-preserved source catalog. Keep the original catalog and exported backup until the Docker copy has been reviewed.

Do not copy the Windows MariaDB data directory directly into the Linux MariaDB volume. The logical dump preserves the database records while the explicit remapping step changes only the absolute source roots and recomputes hashes using Linux path semantics.

## Security and access boundaries

- By default, the app is bound to `127.0.0.1` on the host. Other devices cannot connect through the published port.
- The database is not published to the host network.
- Production authentication is enabled; the health endpoint exposes only a plain `ok` response and no database or configuration details.
- Session cookies remain `HttpOnly` and `SameSite=Lax`. The Compose app explicitly sets `SESSION_COOKIE_SECURE=false` because this deployment is HTTP-only and bound to host loopback; production deployments default to secure cookies unless they explicitly override this setting. Do not expose this local HTTP service outside the host.
- The app and indexing worker run non-root, drop Linux capabilities, enable `no-new-privileges`, and use read-only root filesystems. Both mount `/library` read-only; the worker has no published port.
- The maintenance profile is opt-in and runs the official MariaDB client image with a read-only script mount, a non-root host-mapped user, and write access only to the configured backup folder. It receives the MariaDB root password only when explicitly invoked.
- `TRUST_PROXY=false` is mandatory because this deployment connects directly to the local host without a reverse proxy. The app rejects any non-false value while the ingress profile is unsupported; forwarded headers are never trusted by the loopback-only deployment. Do not try to enable proxy trust before ADR-001 is accepted and the ingress profile is implemented.
- Keep `docker.env` private. It contains database credentials and authentication secrets and must never be committed or included in backups shared publicly.

This Compose configuration is intentionally local-only. Do not expose the port to your LAN or the internet by changing the host binding until a separate network-access and HTTPS design has been reviewed.
