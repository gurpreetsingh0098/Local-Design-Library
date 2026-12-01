# Docker deployment

Folio's Docker Compose deployment is designed for one local machine. It supports Docker Desktop on Windows and Docker Engine with the Compose plugin on Linux. The app runs on Node.js 26 and is published on host loopback only; this deployment does not configure LAN access, a reverse proxy, or public HTTPS.

## Architecture

```text
Browser (this computer)
        |
127.0.0.1:<FOLIO_PORT>
        |
Folio app container (Node.js 26)
        |                    \
        |                     \ read-only bind mount
        |                      \
MariaDB container             Host image library
        |                      /library
        |
Persistent named volume

Folio app data (thumbnail cache)
        |
Persistent named volume

Host backup folder
        |
Maintenance-only MariaDB client container
```

- The app and MariaDB are separate services on a private Compose network.
- MariaDB has no published host port.
- The app runs as the unprivileged `node` user with a read-only container filesystem. Only `/app/data` is a writable named volume; `/tmp` is a size-limited temporary filesystem.
- The host image folder is mounted at `/library` read-only. Folio does not modify original images.
- MariaDB data and Folio thumbnail data live in named volumes and survive container recreation and ordinary `docker compose down`.
- Database maintenance uses a separate, opt-in Compose profile. It is not started during normal app operation.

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

The first startup initializes the MariaDB schema. If the database is empty, Folio registers `/library` as its initial image source and starts indexing it. Initial indexing and palette analysis can continue after the web server becomes available.

## Database backup and restore

The maintenance commands create and restore logical MariaDB backups without placing database credentials in command-line arguments. Create the backup folder on the host before using these commands. The folder defaults to `./backups` and can be changed with `FOLIO_BACKUP_PATH` in `docker.env`.

Create a database backup:

```sh
docker compose --env-file docker.env --profile maintenance run --rm db-tools backup
```

Each backup consists of three files in the host backup folder: a compressed SQL archive (`.sql.gz`), a SHA-256 checksum (`.sha256`) and metadata (`.meta`). Keep all three together. The archive and sidecars are written through temporary files, and the final archive is published only after the dump and checksum are complete. Backups are not included in the app image. Protect the folder like the database itself; it contains your catalog, projects and library metadata.

Restore a backup only when you explicitly intend to replace the Docker database:

```sh
# Stop Folio so it cannot write to the database during restoration.
docker compose --env-file docker.env stop app

# Replace the database from a backup in the configured host folder.
docker compose --env-file docker.env --profile maintenance run --rm db-tools restore folio-db-<timestamp>.sql.gz --replace-database

# Start Folio again after the restore completes.
docker compose --env-file docker.env up -d app
```

The restore command validates the filename, database metadata, SHA-256 checksum and gzip stream before changing the database. It then creates a fresh safety backup of the current database. If importing the requested archive fails, the maintenance command attempts to restore that safety backup automatically and reports its location. Keep the safety backup until the restored catalog has been checked. The app must be stopped before running a restore; the maintenance container does not control the Docker daemon or stop application containers itself.

These are database-only backups. They do not include the original image folders or the generated thumbnail cache. Back up original image folders independently; thumbnails can be regenerated. Back up `docker.env` separately and privately because it contains database and sign-in secrets. The current implementation is manual: it does not schedule backups or automatically prune older archives.

## Routine operations

Run commands from the repository directory and include `--env-file docker.env`:

```sh
# View service status
docker compose --env-file docker.env ps

# Follow app and database logs
docker compose --env-file docker.env logs -f app db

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

## Existing Windows installation and data migration

This first Docker foundation deliberately does not import or alter an existing Windows MariaDB catalog. It is safe to point a fresh Docker installation at the existing image folder: the empty Docker database will build a new index from those original files.

Do not copy the Windows MariaDB data directory directly into the Linux MariaDB volume, and do not restore an existing catalog dump without remapping its source paths. The existing catalog stores absolute filesystem paths; Windows paths such as `D:\\D Drive` are not valid container paths such as `/library`. A follow-up migration step should preserve projects and catalog metadata while mapping source roots before switching your primary installation. Keep the existing Windows app and database untouched until that migration has been verified.

## Security and access boundaries

- By default, the app is bound to `127.0.0.1` on the host. Other devices cannot connect through the published port.
- The database is not published to the host network.
- Production authentication is enabled; the health endpoint exposes only a plain `ok` response and no database or configuration details.
- The app container runs non-root, drops Linux capabilities, enables `no-new-privileges`, and uses a read-only root filesystem.
- The maintenance profile is opt-in and runs the official MariaDB client image with a read-only script mount, a non-root host-mapped user, and write access only to the configured backup folder. It receives the MariaDB root password only when explicitly invoked.
- `TRUST_PROXY=false` is set because this deployment connects directly to the local host without a reverse proxy. Do not enable proxy trust unless you add and correctly configure a trusted proxy.
- Keep `docker.env` private. It contains database credentials and authentication secrets and must never be committed or included in backups shared publicly.
- Folio Manager currently controls the Windows `Start.bat` installation; it does not manage Docker Compose containers. Use the Compose commands in this guide for Docker operations.

This Compose configuration is intentionally local-only. Do not expose the port to your LAN or the internet by changing the host binding until a separate network-access and HTTPS design has been reviewed.
