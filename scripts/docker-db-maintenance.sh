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
RECIPIENTS_FILE="${FOLIO_AGE_RECIPIENTS_FILE:-}"
IDENTITY_FILE="${AGE_IDENTITY_FILE:-}"
STATE_DIR="$BACKUP_DIR/.folio-state"
MAINTENANCE_LOCK_FD=""
PUBLIC_RECIPIENT_IDS=""
VALIDATED_FORMAT=""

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
  [[ ! -L "$BACKUP_DIR" ]] || die "Backup directory must not be a symbolic link."
  mkdir -p -- "$BACKUP_DIR"
  [[ -d "$BACKUP_DIR" && -w "$BACKUP_DIR" && ! -L "$BACKUP_DIR" ]] || die "Backup directory is not a writable real directory: $BACKUP_DIR"
  [[ ! -L "$STATE_DIR" ]] || die "Backup state directory must not be a symbolic link."
  mkdir -p -m 700 -- "$STATE_DIR"
  [[ -d "$STATE_DIR" && -w "$STATE_DIR" && ! -L "$STATE_DIR" ]] || die "Backup state directory is not a writable real directory."
  chmod 700 -- "$STATE_DIR"
}

acquire_maintenance_lock() {
  if [[ "${FOLIO_BACKUP_OPERATION_LOCK_HELD:-0}" == "1" ]]; then
    return
  fi
  prepare_backup_dir
  local lock_file="$STATE_DIR/maintenance.lock"
  [[ ! -L "$lock_file" ]] || die "Maintenance lock must not be a symbolic link."
  if [[ -e "$lock_file" && ! -f "$lock_file" ]]; then
    die "Maintenance lock must be a regular file."
  fi
  (umask 077; : >> "$lock_file") || die "Could not create maintenance lock."
  chmod 660 -- "$lock_file"
  [[ -f "$lock_file" && ! -L "$lock_file" && -w "$lock_file" ]] || die "Maintenance lock is not writable."
  exec {MAINTENANCE_LOCK_FD}>>"$lock_file"
  if ! flock -n "$MAINTENANCE_LOCK_FD"; then
    echo "Another Folio backup, verification or restore operation is already running." >&2
    exit 75
  fi
}

write_backup_success_marker() {
  local archive="$1" origin="$2" marker_tmp filename
  case "$origin" in
    manual|scheduled|pre-restore) ;;
    *) die "Backup origin is unsupported." ;;
  esac
  filename="$(basename -- "$archive")"
  [[ "$filename" =~ ^folio-db-[A-Za-z0-9._-]+\.sql\.gz\.age$ ]] || die "Backup filename is invalid."
  [[ ! -L "$STATE_DIR/last-success" ]] || die "Last-success marker must not be a symbolic link."
  marker_tmp="$(mktemp "$STATE_DIR/last-success.XXXXXX")" || die "Could not create the last-success marker."
  printf '%s\n%s\n%s\n' "$(date -u +%s)" "$filename" "$origin" > "$marker_tmp"
  chmod 600 -- "$marker_tmp"
  mv -f -- "$marker_tmp" "$STATE_DIR/last-success"
}

require_public_recipients() {
  [[ -n "$RECIPIENTS_FILE" && -f "$RECIPIENTS_FILE" && ! -L "$RECIPIENTS_FILE" && -r "$RECIPIENTS_FILE" ]] \
    || die "FOLIO_AGE_RECIPIENTS_FILE must reference a readable regular public-recipient file."

  local size recipient canonical count=0 recipient_ids=""
  size="$(stat -c '%s' -- "$RECIPIENTS_FILE")"
  [[ "$size" =~ ^[0-9]+$ ]] && (( size > 0 && size <= 32768 )) \
    || die "The public age recipient file must be between 1 and 32768 bytes."

  local -A seen=()
  while IFS= read -r recipient || [[ -n "$recipient" ]]; do
    [[ "$recipient" =~ ^age1pq1[023456789acdefghjklmnpqrstuvwxyz]+$ ]] \
      || die "Every new-backup recipient must be a canonical post-quantum age1pq1 recipient."
    canonical="${recipient,,}"
    [[ -z "${seen[$canonical]+present}" ]] || die "The public age recipient file contains a duplicate recipient."
    seen["$canonical"]=1
    count=$((count + 1))
    (( count <= 8 )) || die "The public age recipient file may contain at most 8 recipients."
    if [[ -n "$recipient_ids" ]]; then recipient_ids+=",";
    fi
    recipient_ids+="$recipient"
  done < "$RECIPIENTS_FILE"

  (( count >= 1 )) || die "The public age recipient file contains no recipients."

  local probe_dir
  probe_dir="$(mktemp -d /tmp/folio-age-recipient-check.XXXXXX)" || die "Could not create the age recipient validation directory."
  if ! AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -R "$RECIPIENTS_FILE" -o "$probe_dir/probe.age" </dev/null; then
    rm -rf -- "$probe_dir"
    die "The configured public age recipient file could not be used for post-quantum encryption."
  fi
  rm -rf -- "$probe_dir"
  PUBLIC_RECIPIENT_IDS="$recipient_ids"
}

validate_identity_file() {
  [[ -n "$IDENTITY_FILE" && -f "$IDENTITY_FILE" && ! -L "$IDENTITY_FILE" && -r "$IDENTITY_FILE" ]] \
    || die "AGE_IDENTITY_FILE must reference a readable regular identity file mounted only for an explicit restore."
  local size
  size="$(stat -c '%s' -- "$IDENTITY_FILE")"
  [[ "$size" =~ ^[0-9]+$ ]] && (( size > 0 && size <= 65536 )) \
    || die "The age identity file must be between 1 and 65536 bytes."
}

require_restore_key_pair() {
  validate_identity_file
  require_public_recipients

  local probe_dir
  probe_dir="$(mktemp -d /tmp/folio-age-key-pair-check.XXXXXX)" || die "Could not create the age key-pair validation directory."
  chmod 700 -- "$probe_dir"
  printf 'Folio restore key-pair validation\n' > "$probe_dir/challenge"
  chmod 600 -- "$probe_dir/challenge"

  if ! AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -R "$RECIPIENTS_FILE" -o "$probe_dir/challenge.age" < "$probe_dir/challenge"; then
    rm -rf -- "$probe_dir"
    die "Could not create the age restore key-pair challenge."
  fi
  if ! AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -d -i "$IDENTITY_FILE" "$probe_dir/challenge.age" | cmp -s - "$probe_dir/challenge"; then
    rm -rf -- "$probe_dir"
    die "The configured restore identity cannot decrypt a safety backup encrypted to the configured public recipients."
  fi
  rm -rf -- "$probe_dir"
}

database_metadata() {
  local server_version table_count schema_version
  server_version="$(mariadb "${MYSQL_ARGS[@]}" --batch --skip-column-names --execute='SELECT VERSION()' | tr -d '\r')"
  [[ "$server_version" =~ ^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$ ]] || die "MariaDB returned an unsupported server-version value."

  table_count="$(mariadb "${MYSQL_ARGS[@]}" --batch --skip-column-names --execute="SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = '${MARIADB_DATABASE}' AND TABLE_NAME = 'folio_schema_migrations'" | tr -d '\r')"
  [[ "$table_count" =~ ^[0-9]+$ ]] || die "Could not determine the current schema version."
  if [[ "$table_count" == "0" ]]; then
    schema_version="legacy"
  else
    schema_version="$(mariadb "${MYSQL_ARGS[@]}" --batch --skip-column-names --execute="SELECT COALESCE(MAX(version), 'legacy') FROM ${MARIADB_DATABASE}.folio_schema_migrations WHERE state = 'applied'" | tr -d '\r')"
  fi
  [[ "$schema_version" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || die "MariaDB returned an unsupported schema-version value."

  printf '%s\n%s\n' "$server_version" "$schema_version"
}

create_encrypted_backup() {
  require_public_recipients
  prepare_backup_dir

  local origin="${1:-${FOLIO_BACKUP_ORIGIN:-manual}}"
  local timestamp base archive partial_archive partial_sha partial_meta digest created_at server_version schema_version archive_size db_meta
  timestamp="$(date -u +%Y%m%dT%H%M%S%N)"
  base="folio-db-$timestamp.sql.gz.age"
  archive="$BACKUP_DIR/$base"
  partial_archive="$archive.partial.$$"
  partial_sha="$archive.sha256.partial.$$"
  partial_meta="$archive.meta.partial.$$"
  created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  [[ ! -e "$archive" && ! -L "$archive" && ! -e "$archive.sha256" && ! -e "$archive.meta" ]] || die "A backup with this timestamp already exists."
  TEMP_FILES+=("$partial_archive" "$partial_sha" "$partial_meta")

  db_meta="$(database_metadata)" || die "Could not read database version metadata."
  server_version="${db_meta%%$'\n'*}"
  schema_version="${db_meta#*$'\n'}"

  mariadb-dump "${MYSQL_ARGS[@]}" \
    --single-transaction --quick --routines --events --triggers --hex-blob \
    --add-drop-database --databases "$MARIADB_DATABASE" \
    | gzip -c \
    | AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -R "$RECIPIENTS_FILE" -o "$partial_archive"

  [[ -f "$partial_archive" && ! -L "$partial_archive" && -s "$partial_archive" ]] || die "Encrypted backup output is missing or empty."
  archive_size="$(stat -c '%s' -- "$partial_archive")"
  digest="$(sha256sum -- "$partial_archive" | awk '{print $1}')"
  printf '%s\n' "$digest" > "$partial_sha"
  {
    printf 'format=2\n'
    printf 'database=%s\n' "$MARIADB_DATABASE"
    printf 'created_at_utc=%s\n' "$created_at"
    printf 'server_version=%s\n' "$server_version"
    printf 'schema_version=%s\n' "$schema_version"
    printf 'compression=gzip\n'
    printf 'encryption=age\n'
    printf 'archive_size_bytes=%s\n' "$archive_size"
    printf 'recipient_ids=%s\n' "$PUBLIC_RECIPIENT_IDS"
  } > "$partial_meta"

  chmod 600 -- "$partial_archive" "$partial_sha" "$partial_meta"
  mv -- "$partial_meta" "$archive.meta"
  mv -- "$partial_sha" "$archive.sha256"
  mv -- "$partial_archive" "$archive"

  LAST_BACKUP_FILE="$archive"
  write_backup_success_marker "$archive" "$origin"
  printf 'Encrypted database backup created: %s\n' "$archive"
}

validate_database_dump_identity() {
  local archive="$1" format="$2"
  local awk_script='
    function reject(message) {
      print message > "/dev/stderr"
      failed = 1
      exit 1
    }
    /^-- Host:/ {
      marker = "Database: " expected_database
      if (index($0, marker) == 0) reject("The SQL dump database header does not match the configured database.")
      remainder = substr($0, index($0, marker) + length(marker))
      if (remainder !~ /^[[:space:]]*$/) reject("The SQL dump database header is ambiguous.")
      saw_header = 1
    }
    /^CREATE DATABASE / {
      marker = "`" expected_database "`"
      if (index($0, marker) == 0) reject("The SQL dump CREATE DATABASE statement does not match the configured database.")
      saw_create = 1
    }
    /^USE `/ {
      statement = $0
      sub(/^USE `/, "", statement)
      sub(/`;[[:space:]]*$/, "", statement)
      gsub(/``/, "`", statement)
      if (statement != expected_database) reject("The SQL dump USE statement does not match the configured database.")
      saw_use = 1
    }
    END {
      if (failed) exit 1
      if (!saw_header || !saw_create || !saw_use) {
        print "The SQL dump is missing its database identity header, CREATE DATABASE or USE statement." > "/dev/stderr"
        exit 1
      }
    }
  '

  if [[ "$format" == "2" ]]; then
    if ! AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -d -i "$IDENTITY_FILE" "$archive" \
      | gzip -dc \
      | awk -v expected_database="$MARIADB_DATABASE" "$awk_script"; then
      die "Encrypted backup authentication, gzip validation or database identity validation failed; refusing to restore."
    fi
  elif [[ "$format" == "1" ]]; then
    if ! gzip -dc -- "$archive" | awk -v expected_database="$MARIADB_DATABASE" "$awk_script"; then
      die "Legacy backup gzip or database identity validation failed; refusing to restore."
    fi
  else
    die "Database dump format is unsupported."
  fi
}

read_and_validate_digest() {
  local digest_file="$1" archive="$2" expected_digest actual_digest line_count digest_bytes
  [[ -f "$archive" && ! -L "$archive" ]] || die "Backup archive not found or not a regular file."
  [[ -f "$digest_file" && ! -L "$digest_file" && -r "$digest_file" ]] || die "Backup checksum file is missing or unreadable."
  digest_bytes="$(stat -c '%s' -- "$digest_file")"
  [[ "$digest_bytes" == "65" ]] || die "Backup checksum file must contain exactly 64 hexadecimal characters and one newline."
  line_count="$(wc -l < "$digest_file")"
  [[ "$line_count" == "1" ]] || die "Backup checksum file must contain exactly one line."
  IFS= read -r expected_digest < "$digest_file" || true
  [[ "$expected_digest" =~ ^[a-fA-F0-9]{64}$ ]] || die "Backup checksum file is invalid."
  actual_digest="$(sha256sum -- "$archive" | awk '{print $1}')"
  [[ "$actual_digest" == "$expected_digest" ]] || die "Backup checksum does not match; refusing to restore."
}

validate_legacy_backup() {
  local name="$1"
  local archive="$BACKUP_DIR/$name"
  local metadata_file="$archive.meta"

  [[ "$name" =~ ^folio-db-[A-Za-z0-9._-]+\.sql\.gz$ ]] || die "Use a legacy format-1 backup filename ending in .sql.gz."
  [[ -f "$metadata_file" && ! -L "$metadata_file" && -r "$metadata_file" ]] || die "Backup metadata file is missing."
  read_and_validate_digest "$archive.sha256" "$archive"
  grep -Fxq 'format=1' "$metadata_file" || die "Legacy backup format is unsupported."
  grep -Fxq "database=$MARIADB_DATABASE" "$metadata_file" || die "Backup belongs to a different database."
  validate_database_dump_identity "$archive" "1"

  VALIDATED_ARCHIVE="$archive"
  VALIDATED_FORMAT="1"
}

validate_encrypted_backup() {
  local name="$1"
  local archive="$BACKUP_DIR/$name"
  local metadata_file="$archive.meta"
  local metadata_size actual_size key value line
  local -A fields=()

  [[ "$name" =~ ^folio-db-[A-Za-z0-9._-]+\.sql\.gz\.age$ ]] || die "Use a format-2 backup filename ending in .sql.gz.age."
  [[ -f "$metadata_file" && ! -L "$metadata_file" && -r "$metadata_file" ]] || die "Encrypted backup metadata file is missing or unreadable."
  metadata_size="$(stat -c '%s' -- "$metadata_file")"
  [[ "$metadata_size" =~ ^[0-9]+$ ]] && (( metadata_size > 0 && metadata_size <= 32768 )) || die "Encrypted backup metadata exceeds its size limit."

  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" == *=* && "$line" != *$'\r'* ]] || die "Encrypted backup metadata contains an invalid line."
    key="${line%%=*}"
    value="${line#*=}"
    case "$key" in
      format|database|created_at_utc|server_version|schema_version|compression|encryption|archive_size_bytes|recipient_ids) ;;
      *) die "Encrypted backup metadata contains an unsupported field." ;;
    esac
    [[ -z "${fields[$key]+present}" ]] || die "Encrypted backup metadata contains a duplicate field."
    fields["$key"]="$value"
  done < "$metadata_file"

  (( ${#fields[@]} == 9 )) || die "Encrypted backup metadata is incomplete."
  [[ "${fields[format]}" == "2" ]] || die "Backup archive format is unsupported."
  [[ "${fields[database]}" == "$MARIADB_DATABASE" ]] || die "Backup belongs to a different database."
  [[ "${fields[created_at_utc]}" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] || die "Backup creation timestamp is invalid."
  [[ "${fields[server_version]}" =~ ^[A-Za-z0-9._:+~()-]{1,128}$ ]] || die "Backup server-version metadata is invalid."
  [[ "${fields[schema_version]}" =~ ^[A-Za-z0-9._-]{1,64}$ ]] || die "Backup schema-version metadata is invalid."
  [[ "${fields[compression]}" == "gzip" && "${fields[encryption]}" == "age" ]] || die "Backup compression or encryption metadata is unsupported."
  [[ "${fields[archive_size_bytes]}" =~ ^[1-9][0-9]{0,15}$ ]] || die "Backup ciphertext size metadata is invalid."
  [[ "${fields[recipient_ids]}" =~ ^age1[a-z0-9,]+$ ]] || die "Backup recipient metadata is invalid."

  actual_size="$(stat -c '%s' -- "$archive")"
  [[ "$actual_size" == "${fields[archive_size_bytes]}" ]] || die "Encrypted backup size does not match its metadata."
  read_and_validate_digest "$archive.sha256" "$archive"

  validate_identity_file
  validate_database_dump_identity "$archive" "2"

  VALIDATED_ARCHIVE="$archive"
  VALIDATED_FORMAT="2"
}

validate_requested_backup() {
  local name="$1"
  case "$name" in
    *.sql.gz.age) validate_encrypted_backup "$name" ;;
    *.sql.gz) validate_legacy_backup "$name" ;;
    *) die "Backup filename must end in .sql.gz.age (format 2) or .sql.gz (legacy format 1)." ;;
  esac
}

restore_archive() {
  local archive="$1" format="$2"
  if [[ "$format" == "2" ]]; then
    AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -d -i "$IDENTITY_FILE" "$archive" \
      | gzip -dc \
      | mariadb "${MYSQL_ARGS[@]}"
  else
    gzip -dc -- "$archive" | mariadb "${MYSQL_ARGS[@]}"
  fi
}

backup_command() {
  [[ "$#" -eq 0 ]] || die "Usage: backup"
  acquire_maintenance_lock
  create_encrypted_backup
}

verify_command() {
  [[ "$#" -eq 1 ]] || die "Usage: verify <backup-filename>"
  acquire_maintenance_lock
  validate_requested_backup "$1"
  printf 'Backup integrity and payload verification passed: %s\n' "$VALIDATED_ARCHIVE"
}

restore_command() {
  [[ "$#" -eq 2 && "$2" == "--replace-database" ]] \
    || die "Usage: restore <backup-filename.sql.gz.age|legacy.sql.gz> --replace-database"

  acquire_maintenance_lock
  require_restore_key_pair
  validate_requested_backup "$1"
  local requested_archive="$VALIDATED_ARCHIVE"
  local requested_format="$VALIDATED_FORMAT"

  echo "Creating an encrypted safety backup before replacing database $MARIADB_DATABASE..."
  create_encrypted_backup pre-restore
  local safety_archive="$LAST_BACKUP_FILE"
  local safety_name
  safety_name="$(basename -- "$safety_archive")"
  validate_encrypted_backup "$safety_name"
  safety_archive="$VALIDATED_ARCHIVE"

  echo "Restoring database $MARIADB_DATABASE from $1..."
  if restore_archive "$requested_archive" "$requested_format"; then
    echo "Database restore completed. Encrypted safety backup retained at: $safety_archive"
    return 0
  fi

  echo "Restore failed. Attempting to recover the pre-restore database..." >&2
  if restore_archive "$safety_archive" "2"; then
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
  verify)
    shift
    verify_command "$@"
    ;;
  restore)
    shift
    restore_command "$@"
    ;;
  *)
    die "Usage: folio-db-maintenance {backup|verify|restore ...}"
    ;;
esac
