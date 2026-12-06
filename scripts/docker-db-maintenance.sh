#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

die() {
  echo "$*" >&2
  exit 1
}

: "${MARIADB_DATABASE:?MARIADB_DATABASE is required}"
: "${MARIADB_ROOT_PASSWORD_FILE:?MARIADB_ROOT_PASSWORD_FILE is required}"

DB_HOST="${DB_HOST:-db}"
DB_PORT="${DB_PORT:-3306}"
BACKUP_DIR="${FOLIO_BACKUP_DIR:-/backups}"
CLIENT_SECRET_DIR=""
CLIENT_OPTION_FILE=""
TEMP_FILES=()
LAST_BACKUP_FILE=""

cleanup() {
  local file
  for file in "${TEMP_FILES[@]}"; do
    rm -f -- "$file"
  done
  if [[ -n "$CLIENT_SECRET_DIR" ]]; then
    rm -rf -- "$CLIENT_SECRET_DIR"
  fi
}
trap cleanup EXIT

if [[ ! "$MARIADB_DATABASE" =~ ^[A-Za-z0-9_]+$ ]]; then
  die "MARIADB_DATABASE must contain only letters, numbers and underscores."
fi
if [[ ! "$DB_PORT" =~ ^[0-9]{1,5}$ ]] || (( DB_PORT < 1 || DB_PORT > 65535 )); then
  die "DB_PORT must be a valid TCP port."
fi
if [[ ! -f "$MARIADB_ROOT_PASSWORD_FILE" || -L "$MARIADB_ROOT_PASSWORD_FILE" || ! -r "$MARIADB_ROOT_PASSWORD_FILE" ]]; then
  die "MARIADB_ROOT_PASSWORD_FILE must reference a readable single-line secret file."
fi

# Read one logical line and reject extra lines, including blank trailing lines.
exec {secret_fd}< "$MARIADB_ROOT_PASSWORD_FILE" || die "MARIADB_ROOT_PASSWORD_FILE must be readable."
root_password=""
extra_line=""
if IFS= read -r root_password <&"$secret_fd"; then
  root_line_terminated=1
else
  root_line_terminated=0
fi
if IFS= read -r extra_line <&"$secret_fd"; then
  exec {secret_fd}<&-
  die "MARIADB_ROOT_PASSWORD_FILE must contain exactly one line."
fi
exec {secret_fd}<&-

# Accept a final LF/CRLF, but reject any embedded or unterminated CR.
if (( root_line_terminated )) && [[ "$root_password" == *$'\r' ]]; then
  root_password="${root_password%$'\r'}"
fi
[[ -n "$root_password" ]] || die "MARIADB_ROOT_PASSWORD_FILE must not be empty."
[[ "$root_password" != *$'\r'* ]] || die "MARIADB_ROOT_PASSWORD_FILE must contain a single-line secret."

escape_option_file_value() {
  local value="$1"
  value="${value//\\/\\\\}"
  value="${value//\"/\\\"}"
  printf '"%s"' "$value"
}

# --defaults-file must be the first client option; the file exists only in tmpfs.
CLIENT_SECRET_DIR="$(mktemp -d /tmp/folio-db-client.XXXXXX)" || die "Could not create a private MariaDB client directory."
chmod 700 -- "$CLIENT_SECRET_DIR"
CLIENT_OPTION_FILE="$CLIENT_SECRET_DIR/client.cnf"
{
  printf '[client]\nuser=root\npassword='
  escape_option_file_value "$root_password"
  printf '\n'
} > "$CLIENT_OPTION_FILE"
chmod 600 -- "$CLIENT_OPTION_FILE"
unset root_password extra_line

MYSQL_ARGS=(--defaults-file="$CLIENT_OPTION_FILE" --protocol=TCP --host="$DB_HOST" --port="$DB_PORT" --user=root)

prepare_backup_dir() {
  mkdir -p -- "$BACKUP_DIR"
  [[ -d "$BACKUP_DIR" && -w "$BACKUP_DIR" ]] || die "Backup directory is not writable: $BACKUP_DIR"
}

create_backup() {
  prepare_backup_dir

  local timestamp base archive partial_archive partial_sha partial_meta digest created_at
  timestamp="$(date -u +%Y%m%dT%H%M%S%N)"
  base="folio-db-$timestamp.sql.gz"
  archive="$BACKUP_DIR/$base"
  partial_archive="$archive.partial.$$"
  partial_sha="$archive.sha256.partial.$$"
  partial_meta="$archive.meta.partial.$$"
  created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  [[ ! -e "$archive" && ! -e "$archive.sha256" && ! -e "$archive.meta" ]] || die "A backup with this timestamp already exists."
  TEMP_FILES+=("$partial_archive" "$partial_sha" "$partial_meta")

  mariadb-dump "${MYSQL_ARGS[@]}" \
    --single-transaction --quick --routines --events --triggers --hex-blob \
    --add-drop-database --databases "$MARIADB_DATABASE" | gzip -c > "$partial_archive"
  gzip -t -- "$partial_archive"

  digest="$(sha256sum -- "$partial_archive" | awk '{print $1}')"
  printf '%s\n' "$digest" > "$partial_sha"
  {
    printf 'format=1\n'
    printf 'database=%s\n' "$MARIADB_DATABASE"
    printf 'created_at_utc=%s\n' "$created_at"
  } > "$partial_meta"

  chmod 600 "$partial_archive" "$partial_sha" "$partial_meta"
  mv -- "$partial_meta" "$archive.meta"
  mv -- "$partial_sha" "$archive.sha256"
  mv -- "$partial_archive" "$archive"

  LAST_BACKUP_FILE="$archive"
  printf 'Database backup created: %s\n' "$archive"
}

validate_backup() {
  local name="$1"
  local archive="$BACKUP_DIR/$name"
  local digest_file="$archive.sha256"
  local metadata_file="$archive.meta"
  local expected_digest actual_digest

  [[ "$name" =~ ^folio-db-[A-Za-z0-9._-]+\.sql\.gz$ ]] || die "Use a backup filename beginning with folio-db- and ending in .sql.gz."
  [[ -f "$archive" && ! -L "$archive" ]] || die "Backup archive not found or not a regular file: $name"
  [[ -f "$digest_file" && ! -L "$digest_file" ]] || die "Backup checksum file is missing: $name.sha256"
  [[ -f "$metadata_file" && ! -L "$metadata_file" ]] || die "Backup metadata file is missing: $name.meta"

  IFS= read -r expected_digest < "$digest_file" || true
  [[ "$expected_digest" =~ ^[a-fA-F0-9]{64}$ ]] || die "Backup checksum file is invalid: $name.sha256"
  actual_digest="$(sha256sum -- "$archive" | awk '{print $1}')"
  [[ "$actual_digest" == "$expected_digest" ]] || die "Backup checksum does not match; refusing to restore: $name"
  grep -Fxq 'format=1' "$metadata_file" || die "Backup format is unsupported: $name"
  grep -Fxq "database=$MARIADB_DATABASE" "$metadata_file" || die "Backup belongs to a different database: $name"
  gzip -t -- "$archive" || die "Backup gzip stream is invalid: $name"

  VALIDATED_ARCHIVE="$archive"
}

restore_archive() {
  local archive="$1"
  if gzip -dc -- "$archive" | mariadb "${MYSQL_ARGS[@]}"; then
    return 0
  fi
  return 1
}

backup_command() {
  [[ "$#" -eq 0 ]] || die "Usage: backup"
  create_backup
}

restore_command() {
  [[ "$#" -eq 2 && "$2" == "--replace-database" ]] \
    || die "Usage: restore <backup-filename.sql.gz> --replace-database"

  validate_backup "$1"
  local requested_archive="$VALIDATED_ARCHIVE"

  echo "Creating a safety backup before replacing database $MARIADB_DATABASE..."
  create_backup
  local safety_archive="$LAST_BACKUP_FILE"
  validate_backup "$(basename -- "$safety_archive")"
  safety_archive="$VALIDATED_ARCHIVE"

  echo "Restoring database $MARIADB_DATABASE from $1..."
  if restore_archive "$requested_archive"; then
    echo "Database restore completed. Safety backup retained at: $safety_archive"
    return 0
  fi

  echo "Restore failed. Attempting to recover the pre-restore database..." >&2
  if restore_archive "$safety_archive"; then
    echo "The pre-restore database was recovered from: $safety_archive" >&2
  else
    echo "CRITICAL: automatic recovery also failed. Preserve and manually restore: $safety_archive" >&2
  fi
  return 1
}

case "${1:-}" in
  backup)
    shift
    backup_command "$@"
    ;;
  restore)
    shift
    restore_command "$@"
    ;;
  *)
    die "Usage: folio-db-maintenance {backup|restore ...}"
    ;;
esac
