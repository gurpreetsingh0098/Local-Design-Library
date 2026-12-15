#!/usr/bin/env bash
set -Eeuo pipefail
umask 007
export LC_ALL=C

die() {
  printf '%s\n' "$1" >&2
  exit 1
}

COMPONENT="$FOLIO_COMPONENT_KIND"
BACKUP_DIR="$FOLIO_BACKUP_DIR"
LOCK_FILE="$FOLIO_MAINTENANCE_LOCK_FILE"
RECIPIENTS_FILE="$FOLIO_AGE_RECIPIENTS_FILE"
IDENTITY_FILE="$AGE_IDENTITY_FILE"
SOURCE_DIR="$FOLIO_COMPONENT_SOURCE_DIR"
TEMP_FILES=()
LAST_COMPONENT_ARCHIVE=""
MAX_COMPONENT_ARCHIVE_BYTES=4294967296
MAX_COMPONENT_MEMBER_COUNT=20000
MAX_COMPONENT_PAYLOAD_BYTES=8589934592

case "$COMPONENT" in
  runtime-secrets|runtime-config|caddy-data|caddy-config) ;;
  *) die "FOLIO_COMPONENT_KIND is unsupported." ;;
esac

cleanup() {
  local file
  for file in "${TEMP_FILES[@]}"; do rm -f -- "$file"; done
}
trap cleanup EXIT

prepare_backup_storage() {
  local require_write="${1:-false}"
  [[ ! -L "$BACKUP_DIR" ]] || die "The backup directory must not be a symbolic link."
  [[ -d "$BACKUP_DIR" && -r "$BACKUP_DIR" && -x "$BACKUP_DIR" ]] \
    || die "The backup directory must exist and be readable by the maintenance user."
  if [[ "$require_write" == "true" && ! -w "$BACKUP_DIR" ]]; then
    die "This operation must publish a safety archive, but the backup directory is not writable."
  fi
  [[ -f "$LOCK_FILE" && ! -L "$LOCK_FILE" && -w "$LOCK_FILE" ]] \
    || die "The shared maintenance lock file must exist and be writable; create it with a database maintenance backup first."
}

acquire_maintenance_lock() {
  prepare_backup_storage "${1:-false}"
  exec {MAINTENANCE_LOCK_FD}>>"$LOCK_FILE"
  if ! flock -n "$MAINTENANCE_LOCK_FD"; then
    printf '%s\n' "Another Folio backup, verification or restore operation is already running." >&2
    exit 75
  fi
}

require_public_recipients() {
  [[ -f "$RECIPIENTS_FILE" && ! -L "$RECIPIENTS_FILE" && -r "$RECIPIENTS_FILE" ]] \
    || die "The public age recipient file is not readable."
  local size recipient canonical count=0
  size="$(stat -c '%s' -- "$RECIPIENTS_FILE")"
  [[ "$size" =~ ^[0-9]+$ ]] && (( size > 0 && size <= 32768 )) \
    || die "The public age recipient file has an invalid size."
  local -A seen=()
  while IFS= read -r recipient || [[ -n "$recipient" ]]; do
    [[ "$recipient" =~ ^age1pq1[023456789acdefghjklmnpqrstuvwxyz]+$ ]] \
      || die "Every new component archive must use a post-quantum age recipient."
    canonical="$(printf '%s' "$recipient" | tr '[:upper:]' '[:lower:]')"
    [[ -z "${seen[$canonical]+present}" ]] || die "The public recipient file contains a duplicate recipient."
    seen["$canonical"]=1
    count=$((count + 1))
    (( count <= 8 )) || die "The public recipient file contains too many recipients."
  done < "$RECIPIENTS_FILE"
  (( count > 0 )) || die "The public age recipient file is empty."
}

read_public_recipient_ids() {
  local recipient ids=""
  while IFS= read -r recipient || [[ -n "$recipient" ]]; do
    if [[ -n "$ids" ]]; then ids+=","; fi
    ids+="$recipient"
  done < "$RECIPIENTS_FILE"
  printf '%s' "$ids"
}

require_restore_identity() {
  [[ -n "$IDENTITY_FILE" && -f "$IDENTITY_FILE" && ! -L "$IDENTITY_FILE" && -r "$IDENTITY_FILE" ]] \
    || die "A read-only age identity is required only for an explicit restore or verification operation."
  local size
  size="$(stat -c '%s' -- "$IDENTITY_FILE")"
  [[ "$size" =~ ^[0-9]+$ ]] && (( size > 0 && size <= 65536 )) \
    || die "The configured age identity has an invalid size."
}

require_restore_key_pair() {
  require_restore_identity
  require_public_recipients
  local challenge_dir
  challenge_dir="$(mktemp -d /tmp/folio-component-key-check.XXXXXX)"
  chmod 700 -- "$challenge_dir"
  printf '%s\n' "Folio component recovery key check" > "$challenge_dir/challenge"
  chmod 600 -- "$challenge_dir/challenge"
  if ! AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -R "$RECIPIENTS_FILE" -o "$challenge_dir/challenge.age" < "$challenge_dir/challenge"; then
    rm -rf -- "$challenge_dir"
    die "The public age recipients could not encrypt a recovery challenge."
  fi
  if ! AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -d -i "$IDENTITY_FILE" "$challenge_dir/challenge.age" \
    | cmp -s - "$challenge_dir/challenge"; then
    rm -rf -- "$challenge_dir"
    die "The configured age identity does not match the trusted public recipients."
  fi
  rm -rf -- "$challenge_dir"
}

assert_regular_file() {
  local file="$1"
  [[ -f "$file" && ! -L "$file" && -r "$file" ]] \
    || die "A required recovery input is missing, unreadable or not a regular file."
}

validate_source_component() {
  local file name owner_ids grep_status
  case "$COMPONENT" in
    caddy-data|caddy-config)
      [[ -d "$SOURCE_DIR" && ! -L "$SOURCE_DIR" && -r "$SOURCE_DIR" ]] \
        || die "The read-only Caddy source volume is unavailable."
      [[ -d "$SOURCE_DIR/caddy" && ! -L "$SOURCE_DIR/caddy" && -r "$SOURCE_DIR/caddy" ]] \
        || die "The Caddy storage directory is unavailable or unsafe."
      [[ -z "$(find "$SOURCE_DIR" -mindepth 1 -maxdepth 1 ! -name caddy -print -quit)" ]] \
        || die "The Caddy volume contains an unexpected top-level entry."
      local caddy_root_metadata
      caddy_root_metadata="$(stat -c '%A %u:%g %a' -- "$SOURCE_DIR/caddy")"
      [[ "$caddy_root_metadata" == "drwxrwxrwt 0:0 1777" ]] \
        || die "The Docker-managed Caddy storage directory must remain root-owned mode 1777."
      [[ -z "$(find "$SOURCE_DIR/caddy" -mindepth 1 \( ! -type f -a ! -type d \) -print -quit)" ]] \
        || die "Caddy state contains a link or special file; export is refused."
      owner_ids="$(find "$SOURCE_DIR/caddy" -mindepth 1 -printf '%U:%G\n' | sort -u)"
      [[ -z "$owner_ids" || "$owner_ids" == "$(id -u):$(id -g)" ]] \
        || die "Caddy state below its Docker-managed root must be owned by the non-root maintenance user."
      local source_member_count source_payload_bytes
      source_member_count="$(find "$SOURCE_DIR/caddy" -mindepth 1 -printf '.' | wc -c)"
      [[ "$source_member_count" =~ ^[0-9]+$ ]] && (( source_member_count < MAX_COMPONENT_MEMBER_COUNT )) \
        || die "Caddy state exceeds the supported archive member count."
      source_payload_bytes="$(find "$SOURCE_DIR/caddy" -type f -printf '%s\n' | awk '{ total += $1 } END { printf "%.0f\n", total }')"
      [[ "$source_payload_bytes" =~ ^[0-9]+$ ]] && (( source_payload_bytes <= MAX_COMPONENT_PAYLOAD_BYTES )) \
        || die "Caddy state exceeds the supported uncompressed archive size."
      while IFS= read -r -d '' file; do
        name="$(printf '%s' "$file" | sed "s#^$SOURCE_DIR/##")"
        [[ "$name" =~ ^caddy/[A-Za-z0-9._/@+-]+$ ]] \
          || die "Caddy state contains a path that the recovery format does not support."
        [[ "$name" != *"/../"* && "$name" != ../* && "$name" != */.. ]] \
          || die "Caddy state contains an unsafe relative path."
      done < <(find "$SOURCE_DIR/caddy" -mindepth 1 -print0)
      ;;
    runtime-secrets)
      local secret_name
      for secret_name in db_password db_worker_password db_migrator_password db_root_password auth_password session_secret; do
        assert_regular_file "/run/secrets/$secret_name"
      done
      ;;
    runtime-config)
      [[ -d "$SOURCE_DIR/caddy" && ! -L "$SOURCE_DIR/caddy" ]] \
        || die "The Caddy configuration source must be a real directory."
      for file in .env compose.yaml compose.recovery.yaml caddy/Caddyfile caddy/entrypoint.sh; do
        assert_regular_file "$SOURCE_DIR/$file"
      done
      if grep -Eiq '^[[:space:]]*(export[[:space:]]+)?(DB_PASSWORD|DB_ROOT_PASSWORD|MARIADB_ROOT_PASSWORD|AUTH_PASSWORD|SESSION_SECRET|SIGNING_KEY|ENCRYPTION_KEY|[A-Z][A-Z0-9_]*_(PASSWORD|PASSWD|SECRET(_KEY)?|TOKEN|API_KEY|PRIVATE_KEY|ACCESS_KEY(_ID)?|CREDENTIAL|BEARER|ENCRYPTION_KEY|SIGNING_KEY))[[:space:]]*=' "$SOURCE_DIR/.env"; then
        die "The .env snapshot contains a raw secret value; remove credentials before creating a runtime-config archive."
      else
        grep_status=$?
        (( grep_status == 1 )) || die "The .env secret scan could not complete."
      fi
      ;;
  esac
}

create_component_tar_stream() {
  case "$COMPONENT" in
    caddy-data|caddy-config)
      find "$SOURCE_DIR/caddy" -mindepth 1 -printf 'caddy/%P\0' \
        | tar --create --file=- --directory="$SOURCE_DIR" --numeric-owner --acls --xattrs --xattrs-include='*' --format=posix --no-recursion --null --files-from=-
      ;;
    runtime-secrets)
      tar --create --file=- --directory=/run/secrets --numeric-owner --acls --xattrs --xattrs-include='*' --format=posix -- \
        db_password db_worker_password db_migrator_password db_root_password auth_password session_secret
      ;;
    runtime-config)
      tar --create --file=- --directory="$SOURCE_DIR" --numeric-owner --acls --xattrs --xattrs-include='*' --format=posix -- \
        .env compose.yaml compose.recovery.yaml caddy/Caddyfile caddy/entrypoint.sh
      ;;
  esac
}

create_component_backup() {
  local origin="$1"
  [[ "$origin" == "manual" || "$origin" == "pre-restore" ]] || die "The component archive origin is invalid."
  require_public_recipients
  validate_source_component
  validate_source_tar_stream

  local timestamp base archive partial_archive partial_sha partial_meta digest created_at archive_size recipient_ids
  timestamp="$(date -u +%Y%m%dT%H%M%S%N)"
  base="folio-$COMPONENT-$origin-$timestamp.tar.age"
  archive="$BACKUP_DIR/$base"
  partial_archive="$archive.partial.$$"
  partial_sha="$archive.sha256.partial.$$"
  partial_meta="$archive.meta.partial.$$"
  TEMP_FILES+=("$partial_archive" "$partial_sha" "$partial_meta")

  [[ ! -e "$archive" && ! -e "$archive.sha256" && ! -e "$archive.meta" ]] \
    || die "A component archive with the generated identifier already exists."
  create_component_tar_stream \
    | AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -R "$RECIPIENTS_FILE" -o "$partial_archive"

  archive_size="$(stat -c '%s' -- "$partial_archive")"
  [[ "$archive_size" =~ ^[1-9][0-9]{0,15}$ ]] && (( archive_size <= MAX_COMPONENT_ARCHIVE_BYTES )) \
    || die "The encrypted component archive exceeds the supported size limit."
  digest="$(sha256sum -- "$partial_archive" | awk '{print $1}')"
  created_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  recipient_ids="$(read_public_recipient_ids)"
  printf '%s\n' "$digest" > "$partial_sha"
  {
    printf 'format=1\n'
    printf 'component=%s\n' "$COMPONENT"
    printf 'origin=%s\n' "$origin"
    printf 'created_at_utc=%s\n' "$created_at"
    printf 'archive_size_bytes=%s\n' "$archive_size"
    printf 'recipient_ids=%s\n' "$recipient_ids"
  } > "$partial_meta"

  chmod 660 -- "$partial_archive" "$partial_sha" "$partial_meta"
  mv -- "$partial_meta" "$archive.meta"
  mv -- "$partial_sha" "$archive.sha256"
  mv -- "$partial_archive" "$archive"
  LAST_COMPONENT_ARCHIVE="$archive"
  printf 'Encrypted %s component archive created: %s\n' "$COMPONENT" "$base"
}

validate_archive_metadata() {
  local name="$1"
  local archive="$BACKUP_DIR/$name"
  local metadata="$archive.meta"
  local checksum="$archive.sha256"
  local metadata_size checksum_size actual_size expected_size expected_digest actual_digest created_at recipient_ids
  [[ "$name" =~ ^folio-(runtime-secrets|runtime-config|caddy-data|caddy-config)-(manual|pre-restore)-[0-9]{8}T[0-9]{15}\.tar\.age$ ]] \
    || die "The component archive filename is invalid."
  [[ "$name" == "folio-$COMPONENT-"* ]] || die "The archive belongs to a different recovery component."
  [[ -f "$archive" && ! -L "$archive" && -r "$archive" ]] || die "The encrypted component archive is missing or unreadable."
  [[ -f "$metadata" && ! -L "$metadata" && -r "$metadata" ]] || die "The component metadata sidecar is missing."
  [[ -f "$checksum" && ! -L "$checksum" && -r "$checksum" ]] || die "The component checksum sidecar is missing."

  metadata_size="$(stat -c '%s' -- "$metadata")"
  [[ "$metadata_size" =~ ^[0-9]+$ ]] && (( metadata_size > 0 && metadata_size <= 32768 )) \
    || die "The component metadata sidecar exceeds its size limit."
  awk -F= '
    BEGIN {
      allowed["format"]=1
      allowed["component"]=1
      allowed["origin"]=1
      allowed["created_at_utc"]=1
      allowed["archive_size_bytes"]=1
      allowed["recipient_ids"]=1
    }
    {
      if (NF < 2 || !($1 in allowed) || seen[$1]++) exit 1
      count++
    }
    END { if (count != 6) exit 1 }
  ' "$metadata" || die "The component metadata sidecar is malformed or incomplete."
  grep -Fxq 'format=1' "$metadata" || die "The component archive format is unsupported."
  grep -Fxq "component=$COMPONENT" "$metadata" || die "The component metadata does not match the requested recovery component."
  grep -Eq '^origin=(manual|pre-restore)$' "$metadata" || die "The component archive origin is unsupported."
  created_at="$(sed -n 's/^created_at_utc=//p' "$metadata")"
  [[ "$created_at" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] \
    || die "The component creation timestamp is invalid."
  expected_size="$(sed -n 's/^archive_size_bytes=//p' "$metadata")"
  [[ "$expected_size" =~ ^[1-9][0-9]{0,15}$ ]] && (( expected_size <= MAX_COMPONENT_ARCHIVE_BYTES )) \
    || die "The component archive size metadata is invalid or exceeds the supported size limit."
  recipient_ids="$(sed -n 's/^recipient_ids=//p' "$metadata")"
  [[ "$recipient_ids" =~ ^age1pq1[023456789acdefghjklmnpqrstuvwxyz]+(,age1pq1[023456789acdefghjklmnpqrstuvwxyz]+){0,7}$ ]] \
    || die "The component recipient metadata is invalid."

  actual_size="$(stat -c '%s' -- "$archive")"
  [[ "$actual_size" == "$expected_size" ]] || die "The component archive size does not match its metadata."
  checksum_size="$(stat -c '%s' -- "$checksum")"
  [[ "$checksum_size" == "65" ]] || die "The component checksum sidecar has an invalid size."
  [[ "$(wc -l < "$checksum")" == "1" ]] || die "The component checksum sidecar must contain exactly one line."
  IFS= read -r expected_digest < "$checksum" || true
  [[ "$expected_digest" =~ ^[a-f0-9]{64}$ ]] || die "The component checksum sidecar is invalid."
  actual_digest="$(sha256sum -- "$archive" | awk '{print $1}')"
  [[ "$actual_digest" == "$expected_digest" ]] || die "The component archive checksum does not match."
}

validate_tar_listing() {
  local expected_uid expected_gid
  expected_uid="$(id -u)"
  expected_gid="$(id -g)"

  awk -v component="$COMPONENT" -v expected_uid="$expected_uid" -v expected_gid="$expected_gid" '
    function reject(message) {
      print "Component archive member validation failed: " message > "/dev/stderr"
      failed = 1
      exit 1
    }
    {
      if (NF != 6) reject("unsupported or ambiguous member name")
      if ($3 !~ /^[0-9]+$/) reject("member size is invalid")
      total_bytes += $3
      if (total_bytes > 8589934592) reject("expanded payload exceeds the supported size limit")
      count++
      if (count > 20000) reject("archive contains too many members")
      kind = substr($1, 1, 1)
      mode = $1
      if (kind != "-" && kind != "d") reject("links and special files are not allowed")
      owner_count = split($2, owner, "/")
      if (owner_count != 2 || owner[1] !~ /^[0-9]+$/ || owner[2] !~ /^[0-9]+$/) {
        reject("numeric owner metadata is invalid")
      }
      member = $6
      sub(/^\.\//, "", member)
      sub(/\/$/, "", member)
      if (member == "") member = "."
      if (member != "." && (member ~ /^\// || member ~ /(^|\/)\.\.?($|\/)/)) reject("absolute or traversal path")
      if (member !~ /^[A-Za-z0-9._\/@+-]+$/ && member != ".") reject("unsupported path characters")
      if (seen[member]++) reject("duplicate archive member")

      if (component == "caddy-data" || component == "caddy-config") {
        if (member !~ /^caddy\//) reject("Caddy archive members must be beneath the preserved Docker-managed caddy directory")
        if (owner[1] != expected_uid || owner[2] != expected_gid) reject("Caddy state entries beneath the Docker-managed root must match the non-root restore user")
      }
      if (component == "caddy-data") {
        if (mode ~ /\+/) reject("Caddy data extended ACLs are not supported because they can widen access to private-key material")
        if (substr(mode, 6, 1) == "w" || substr(mode, 7, 1) ~ /[sS]/ ||
            substr(mode, 9, 1) == "w" || substr(mode, 10, 1) ~ /[tT]/) {
          reject("Caddy data group/other permissions must not permit writes")
        }
        if (member ~ /(^|\/)[^\/]+\.key$/) {
          if (kind != "-") reject("Caddy private keys must be regular files")
          if (substr(mode, 5, 3) != "---" || substr(mode, 8, 3) != "---" || mode ~ /\+/) {
            reject("Caddy private-key files must be owner-only; group/other permissions are not allowed")
          }
          if (substr(mode, 2, 3) !~ /^rw?-/) {
            reject("Caddy private-key files must be owner-readable and non-executable")
          }
        }
      } else if (component == "runtime-secrets") {
        if (kind != "-") reject("secret entries must be regular files")
        if (member !~ /^(db_password|db_worker_password|db_migrator_password|db_root_password|auth_password|session_secret)$/) {
          reject("unexpected secret filename")
        }
      } else if (component == "runtime-config") {
        if (kind == "d" && member == "caddy") next
        if (kind != "-") reject("runtime configuration entries must be regular files")
        if (member !~ /^(\.env|compose\.yaml|compose\.recovery\.yaml|caddy\/Caddyfile|caddy\/entrypoint\.sh)$/) {
          reject("unexpected runtime configuration filename")
        }
        file_count++
      }
    }
    END {
      if (failed) exit 1
      if (component == "runtime-secrets" && count != 6) {
        print "Component archive does not contain the complete required secret set." > "/dev/stderr"
        exit 1
      }
      if (component == "runtime-config" && file_count != 5) {
        print "Component archive does not contain the complete required configuration set." > "/dev/stderr"
        exit 1
      }
      if (count == 0 && component != "caddy-data" && component != "caddy-config") {
        print "Component archive contains no members." > "/dev/stderr"
        exit 1
      }
    }
  '
}

validate_tar_members() {
  local archive="$1"
  # Keep GNU tar reading the complete authenticated stream, including legal end-block padding.
  AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -d -i "$IDENTITY_FILE" "$archive" \
    | tar --list --ignore-zeros --verbose --numeric-owner --full-time --quoting-style=escape --file=- \
    | validate_tar_listing
}

validate_source_tar_stream() {
  create_component_tar_stream \
    | tar --list --ignore-zeros --verbose --numeric-owner --full-time --quoting-style=escape --file=- \
    | validate_tar_listing
}
clear_caddy_target() {
  local state_dir=/target/caddy
  if [[ ! -d "$state_dir" || -L "$state_dir" ]]; then
    printf '%s\n' "The Docker-managed Caddy storage directory is unavailable." >&2
    return 1
  fi
  local root_metadata owner_ids
  root_metadata="$(stat -c '%A %u:%g %a' -- "$state_dir")"
  [[ "$root_metadata" == "drwxrwxrwt 0:0 1777" ]] || {
    printf '%s\n' "The Docker-managed Caddy storage directory must remain root-owned mode 1777." >&2
    return 1
  }
  owner_ids="$(find "$state_dir" -mindepth 1 -printf '%U:%G\n' | sort -u)"
  [[ -z "$owner_ids" || "$owner_ids" == "$(id -u):$(id -g)" ]] || {
    printf '%s\n' "Caddy state entries beneath the storage root must match the non-root restore user." >&2
    return 1
  }
  find "$state_dir" -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +
}

extract_caddy_archive() {
  local archive="$1"
  AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -d -i "$IDENTITY_FILE" "$archive" \
    | tar --extract --ignore-zeros --file=- --directory=/target --no-same-owner --same-permissions \
      --acls --xattrs --xattrs-include='*' --delay-directory-restore
}

restore_caddy_component() {
  local requested_name="$1"
  local safety_archive safety_name

  validate_archive_metadata "$requested_name"
  validate_tar_members "$BACKUP_DIR/$requested_name"
  create_component_backup "pre-restore"
  safety_archive="$LAST_COMPONENT_ARCHIVE"
  safety_name="$(basename -- "$safety_archive")"
  [[ -f "$safety_archive" && ! -L "$safety_archive" ]] || die "The encrypted pre-restore safety archive was not published."
  validate_archive_metadata "$safety_name"
  validate_tar_members "$safety_archive"

  if clear_caddy_target && extract_caddy_archive "$BACKUP_DIR/$requested_name"; then
    printf 'Caddy %s volume restored. Safety archive retained: %s\n' "$COMPONENT" "$safety_name"
    return 0
  fi

  printf '%s\n' "Caddy component restore failed; attempting rollback from the encrypted safety archive." >&2
  if clear_caddy_target && extract_caddy_archive "$safety_archive"; then
    printf '%s\n' "The previous Caddy component was recovered from the encrypted safety archive." >&2
    return 1
  fi
  die "CRITICAL: Caddy component restore and automatic rollback failed. Preserve the safety archive and perform operator-led recovery."
}

restore_to_staging() {
  local requested_name="$1"
  local staging_name staging_path
  [[ -d /staging && -w /staging && ! -L /staging ]] \
    || die "The protected recovery staging directory must exist and be writable."
  staging_name="$COMPONENT-$(date -u +%Y%m%dT%H%M%S%N)"
  staging_path="/staging/$staging_name"
  [[ ! -e "$staging_path" && ! -L "$staging_path" ]] || die "The recovery staging destination already exists."
  mkdir -m 700 -- "$staging_path"

  if ! AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -d -i "$IDENTITY_FILE" "$BACKUP_DIR/$requested_name" \
    | tar --extract --ignore-zeros --file=- --directory="$staging_path" --no-same-owner --same-permissions \
      --acls --xattrs --xattrs-include='*' --delay-directory-restore; then
    rm -rf -- "$staging_path"
    die "The component could not be extracted to recovery staging."
  fi

  if [[ "$COMPONENT" == "runtime-secrets" ]]; then
    local secret_name
    for secret_name in db_password db_worker_password db_migrator_password db_root_password auth_password session_secret; do
      [[ -f "$staging_path/$secret_name" && ! -L "$staging_path/$secret_name" ]] \
        || { rm -rf -- "$staging_path"; die "The staged secret set is incomplete."; }
      chmod 600 -- "$staging_path/$secret_name"
    done
    chmod 700 -- "$staging_path"
  else
    local config_file
    for config_file in .env compose.yaml compose.recovery.yaml caddy/Caddyfile caddy/entrypoint.sh; do
      [[ -f "$staging_path/$config_file" && ! -L "$staging_path/$config_file" ]] \
        || { rm -rf -- "$staging_path"; die "The staged runtime configuration set is incomplete."; }
    done
    chmod 600 -- "$staging_path/.env"
    chmod 700 -- "$staging_path"
  fi

  printf 'Validated %s component staged at: %s\n' "$COMPONENT" "$(basename -- "$staging_path")"
  printf '%s\n' "Staging does not overwrite live secrets or deployment configuration."
}

main() {
  local action="$1"
  shift
  case "$action" in
    backup)
      [[ "$#" -eq 0 ]] || die "Usage: backup"
      acquire_maintenance_lock true
      create_component_backup "manual"
      ;;
    verify)
      [[ "$#" -eq 1 ]] || die "Usage: verify <component-archive.tar.age>"
      acquire_maintenance_lock
      require_restore_key_pair
      validate_archive_metadata "$1"
      validate_tar_members "$BACKUP_DIR/$1"
      printf 'Component integrity and payload validation passed: %s\n' "$1"
      ;;
    restore)
      if [[ "$COMPONENT" == "caddy-data" || "$COMPONENT" == "caddy-config" ]]; then
        [[ "$#" -eq 2 && "$2" == "--replace-component" ]] \
          || die "Usage: restore <component-archive.tar.age> --replace-component"
      else
        [[ "$#" -eq 1 ]] || die "Usage: restore <component-archive.tar.age>"
      fi
      if [[ "$COMPONENT" == "caddy-data" || "$COMPONENT" == "caddy-config" ]]; then
        acquire_maintenance_lock true
      else
        acquire_maintenance_lock
      fi
      require_restore_key_pair
      validate_archive_metadata "$1"
      validate_tar_members "$BACKUP_DIR/$1"
      if [[ "$COMPONENT" == "caddy-data" || "$COMPONENT" == "caddy-config" ]]; then
        restore_caddy_component "$1"
      else
        restore_to_staging "$1"
      fi
      ;;
    *)
      die "Usage: folio-component-maintenance {backup|verify|restore ...}"
      ;;
  esac
}

[[ "$#" -ge 1 ]] || die "Usage: folio-component-maintenance {backup|verify|restore ...}"
main "$@"
