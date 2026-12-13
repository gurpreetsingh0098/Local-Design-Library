#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

die() {
  printf 'Folio recovery-set packager: %s\n' "$*" >&2
  exit 1
}

SCOPE=""
DATABASE_ARCHIVE=""
RUNTIME_CONFIG_ARCHIVE=""
RUNTIME_SECRETS_ARCHIVE=""
CADDY_DATA_ARCHIVE=""
CADDY_CONFIG_ARCHIVE=""
ORIGIN="${FOLIO_RECOVERY_ORIGIN:-manual}"

DATABASE_DIR="${FOLIO_RECOVERY_DATABASE_DIR:-/database}"
COMPONENT_ROOT="${FOLIO_RECOVERY_COMPONENT_ROOT:-/components}"
PACKAGE_DIR="${FOLIO_RECOVERY_PACKAGE_DIR:-/recovery-sets}"
LOCK_FILE="${FOLIO_MAINTENANCE_LOCK_FILE:-/maintenance.lock}"
DATABASE_NAME="${FOLIO_DATABASE_NAME:-folio}"
MAX_COMPONENT_ARCHIVE_BYTES=4294967296
MAX_PACKAGE_BYTES=17179869184

TEMP_DIR=""
PARTIAL_PACKAGE_DIR=""
PARTIAL_PACKAGE=""
PARTIAL_CHECKSUM=""
PARTIAL_EVIDENCE=""
FINAL_PACKAGE_DIR=""
LOCK_FD=""

usage() {
  cat <<'EOF'
Usage:
  folio-recovery-set create --scope database --database <format-2-archive>
  folio-recovery-set create --scope recovery-set --database <format-2-archive> \
    --runtime-config <archive> --runtime-secrets <archive> [--caddy-data <archive> --caddy-config <archive>]

Required operator metadata is supplied through the dedicated Compose service environment:
  FOLIO_SOURCE_REVISION, FOLIO_LIBRARY_MOUNT_ID, FOLIO_INGRESS_ENABLED
A recovery-set also requires FOLIO_LIBRARY_BACKUP_REFERENCE.
EOF
}

cleanup() {
  local status=$?
  [[ -z "$TEMP_DIR" || ! -d "$TEMP_DIR" ]] || rm -rf -- "$TEMP_DIR"
  [[ -z "$PARTIAL_PACKAGE_DIR" || ! -e "$PARTIAL_PACKAGE_DIR" ]] || rm -rf -- "$PARTIAL_PACKAGE_DIR"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

parse_arguments() {
  [[ "${1:-}" == "create" ]] || {
    usage >&2
    die "Only the create operation is supported."
  }
  shift

  while (( $# > 0 )); do
    case "$1" in
      --scope)
        (( $# >= 2 )) || die "--scope requires a value."
        [[ -z "$SCOPE" ]] || die "--scope may be provided only once."
        SCOPE="$2"
        shift 2
        ;;
      --database)
        (( $# >= 2 )) || die "--database requires a filename."
        [[ -z "$DATABASE_ARCHIVE" ]] || die "--database may be provided only once."
        DATABASE_ARCHIVE="$2"
        shift 2
        ;;
      --runtime-config)
        (( $# >= 2 )) || die "--runtime-config requires a filename."
        [[ -z "$RUNTIME_CONFIG_ARCHIVE" ]] || die "--runtime-config may be provided only once."
        RUNTIME_CONFIG_ARCHIVE="$2"
        shift 2
        ;;
      --runtime-secrets)
        (( $# >= 2 )) || die "--runtime-secrets requires a filename."
        [[ -z "$RUNTIME_SECRETS_ARCHIVE" ]] || die "--runtime-secrets may be provided only once."
        RUNTIME_SECRETS_ARCHIVE="$2"
        shift 2
        ;;
      --caddy-data)
        (( $# >= 2 )) || die "--caddy-data requires a filename."
        [[ -z "$CADDY_DATA_ARCHIVE" ]] || die "--caddy-data may be provided only once."
        CADDY_DATA_ARCHIVE="$2"
        shift 2
        ;;
      --caddy-config)
        (( $# >= 2 )) || die "--caddy-config requires a filename."
        [[ -z "$CADDY_CONFIG_ARCHIVE" ]] || die "--caddy-config may be provided only once."
        CADDY_CONFIG_ARCHIVE="$2"
        shift 2
        ;;
      --help|-h)
        usage
        exit 0
        ;;
      *)
        die "Unsupported argument: $1"
        ;;
    esac
  done

  [[ "$SCOPE" == "database" || "$SCOPE" == "recovery-set" ]] || die "Scope must be database or recovery-set."
  [[ -n "$DATABASE_ARCHIVE" ]] || die "A format-2 encrypted database archive is required."

  if [[ "$SCOPE" == "database" ]]; then
    [[ -z "$RUNTIME_CONFIG_ARCHIVE" && -z "$RUNTIME_SECRETS_ARCHIVE" \
      && -z "$CADDY_DATA_ARCHIVE" && -z "$CADDY_CONFIG_ARCHIVE" ]] \
      || die "A database-only package must contain exactly the database component."
  else
    [[ -n "$RUNTIME_CONFIG_ARCHIVE" && -n "$RUNTIME_SECRETS_ARCHIVE" ]] \
      || die "A recovery set requires runtime-config and runtime-secrets components."
  fi
}

resolve_folio_version() {
  if [[ -z "${FOLIO_VERSION:-}" ]]; then
    local package_file="${FOLIO_PACKAGE_JSON:-/folio/package.json}"
    [[ -f "$package_file" && ! -L "$package_file" && -r "$package_file" ]] || die "FOLIO_VERSION is unset and the read-only package.json mount is unavailable."
    FOLIO_VERSION="$(sed -n 's/^[[:space:]]*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$package_file" | head -n 1)"
  fi
}

validate_operator_metadata() {
  resolve_folio_version
  [[ "${FOLIO_SOURCE_REVISION:-}" =~ ^[a-f0-9]{40}$ ]] \
    || die "FOLIO_SOURCE_REVISION must be an explicit 40-character lowercase Git commit SHA."
  [[ "${FOLIO_VERSION:-}" =~ ^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$ ]] \
    || die "FOLIO_VERSION must be an explicit, safe release/version value."
  [[ "$DATABASE_NAME" =~ ^[A-Za-z0-9_]{1,64}$ ]] || die "FOLIO_DATABASE_NAME is invalid."
  [[ "${FOLIO_LIBRARY_MOUNT_ID:-}" =~ ^[a-z0-9][a-z0-9_-]{0,63}$ ]] \
    || die "FOLIO_LIBRARY_MOUNT_ID must be an opaque ID, not a host path."
  [[ "${FOLIO_INGRESS_ENABLED:-}" == "true" || "${FOLIO_INGRESS_ENABLED:-}" == "false" ]] \
    || die "FOLIO_INGRESS_ENABLED must be explicitly set to true or false."
  [[ "$ORIGIN" == "manual" || "$ORIGIN" == "scheduled" ]] \
    || die "Recovery-set origin must be manual or scheduled until pre-update component capture is implemented."

  if [[ "$SCOPE" == "recovery-set" ]]; then
    local reference="${FOLIO_LIBRARY_BACKUP_REFERENCE:-}"
    [[ "$reference" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ && "$reference" != *".."* ]] \
      || die "FOLIO_LIBRARY_BACKUP_REFERENCE must be an opaque snapshot/reference ID, not a path."
    if [[ "$FOLIO_INGRESS_ENABLED" == "true" ]]; then
      [[ -n "$CADDY_DATA_ARCHIVE" && -n "$CADDY_CONFIG_ARCHIVE" ]] \
        || die "Ingress-enabled recovery sets require both Caddy /data and /config archives."
    else
      [[ -z "$CADDY_DATA_ARCHIVE" && -z "$CADDY_CONFIG_ARCHIVE" ]] \
        || die "Caddy components are not permitted when FOLIO_INGRESS_ENABLED=false."
    fi
  fi

  if [[ -n "${FOLIO_IMAGE_DIGEST:-}" ]]; then
    [[ "$FOLIO_IMAGE_DIGEST" =~ ^sha256:[a-f0-9]{64}$ ]] || die "FOLIO_IMAGE_DIGEST is invalid."
  fi
}

prepare_paths_and_lock() {
  [[ -d "$DATABASE_DIR" && ! -L "$DATABASE_DIR" && -r "$DATABASE_DIR" ]] \
    || die "The database archive directory must be a readable, non-symlink directory."
  [[ -d "$COMPONENT_ROOT" && ! -L "$COMPONENT_ROOT" && -r "$COMPONENT_ROOT" ]] \
    || die "The component archive root must be a readable, non-symlink directory."
  [[ -d "$PACKAGE_DIR" && ! -L "$PACKAGE_DIR" && -w "$PACKAGE_DIR" ]] \
    || die "The recovery-set package directory must exist, be writable and not be a symlink."
  [[ -f "$LOCK_FILE" && ! -L "$LOCK_FILE" && -r "$LOCK_FILE" && -w "$LOCK_FILE" ]] \
    || die "The shared maintenance lock must be an existing writable regular file."

  exec {LOCK_FD}>>"$LOCK_FILE"
  if ! flock -n "$LOCK_FD"; then
    die "Another backup, verification, packaging or restore operation is running."
  fi

}

read_metadata() {
  local metadata_file="$1"
  local allowed_fields="$2"
  local expected_count="$3"
  local line key value metadata_size

  [[ -f "$metadata_file" && ! -L "$metadata_file" && -r "$metadata_file" ]] \
    || die "Required component metadata is missing or is not a regular file."
  metadata_size="$(stat -c '%s' -- "$metadata_file")"
  [[ "$metadata_size" =~ ^[0-9]+$ ]] && (( metadata_size > 0 && metadata_size <= 32768 )) \
    || die "Component metadata exceeds its size limit."

  declare -gA META=()
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ "$line" == *=* && "$line" != *$'\r'* ]] || die "Component metadata contains an invalid line."
    key="${line%%=*}"
    value="${line#*=}"
    case "|$allowed_fields|" in
      *"|$key|"*) ;;
      *) die "Component metadata contains an unsupported field." ;;
    esac
    [[ -z "${META[$key]+present}" ]] || die "Component metadata contains a duplicate field."
    META["$key"]="$value"
  done < "$metadata_file"

  (( ${#META[@]} == expected_count )) || die "Component metadata is incomplete."
}

validate_recipients() {
  local recipients="$1"
  local recipient_pattern='age1pq1[023456789acdefghjklmnpqrstuvwxyz]+'
  [[ "$recipients" =~ ^${recipient_pattern}(,${recipient_pattern}){0,7}$ ]] \
    || die "New format-2 components must use one to eight post-quantum age recipients."
  local -a items=()
  IFS=',' read -r -a items <<< "$recipients"
  local item
  local -A seen=()
  for item in "${items[@]}"; do
    [[ ${#item} -eq 1959 ]] || die "Post-quantum age recipient length is invalid."
    [[ -z "${seen[$item]+present}" ]] || die "Component metadata contains duplicate age recipients."
    seen["$item"]=1
  done
}

validate_ciphertext_and_sidecars() {
  local archive_path="$1"
  local expected_size="$2"
  local expected_digest_file="$3"
  local component_label="$4"
  local size actual_digest expected_digest checksum_lines

  [[ -f "$archive_path" && ! -L "$archive_path" && -r "$archive_path" ]] \
    || die "An encrypted component archive is missing or is not a regular file."
  head -c 32 -- "$archive_path" | grep -a -q 'age-encryption.org/v1' \
    || die "Component payload is not an age-encrypted archive."
  size="$(stat -c '%s' -- "$archive_path")"
  [[ "$size" =~ ^[1-9][0-9]{0,15}$ ]] || die "Encrypted component size is invalid."
  [[ "$size" == "$expected_size" ]] || die "Encrypted component size does not match its metadata for $component_label (actual=$size expected=$expected_size)."
  [[ ! -L "$expected_digest_file" && -f "$expected_digest_file" && -r "$expected_digest_file" ]] \
    || die "Encrypted component checksum sidecar is missing or unsafe."
  checksum_lines="$(wc -l < "$expected_digest_file")"
  [[ "$checksum_lines" == "1" && "$(stat -c '%s' -- "$expected_digest_file")" == "65" ]] \
    || die "Encrypted component checksum sidecar must contain one SHA-256 line."
  IFS= read -r expected_digest < "$expected_digest_file" || true
  [[ "$expected_digest" =~ ^[a-f0-9]{64}$ ]] || die "Encrypted component checksum sidecar is invalid."
  actual_digest="$(sha256sum -- "$archive_path" | awk '{print $1}')"
  [[ "$actual_digest" == "$expected_digest" ]] || die "Encrypted component checksum mismatch; refusing to package."
}

validate_database_component() {
  local filename="$1"
  local metadata_file="$DATABASE_DIR/$filename.meta"
  local archive_path="$DATABASE_DIR/$filename"
  [[ "$filename" =~ ^folio-db-[A-Za-z0-9._-]+\.sql\.gz\.age$ ]] \
    || die "Database component filename is invalid or is not an encrypted format-2 archive."

  read_metadata "$metadata_file" \
    "format|database|created_at_utc|server_version|schema_version|compression|encryption|archive_size_bytes|recipient_ids" 9
  [[ "${META[format]}" == "2" ]] || die "Only encrypted format-2 database archives can be packaged in a recovery manifest."
  [[ "${META[database]}" == "$DATABASE_NAME" ]] || die "Database archive belongs to a different database."
  [[ "${META[created_at_utc]}" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] \
    || die "Database archive timestamp metadata is invalid."
  [[ "${META[server_version]}" =~ ^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$ ]] || die "Database server-version metadata is invalid."
  [[ "${META[schema_version]}" =~ ^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$ ]] || die "Database schema-version metadata is invalid."
  [[ "${META[compression]}" == "gzip" && "${META[encryption]}" == "age" ]] \
    || die "Database archive compression or encryption metadata is unsupported."
  validate_recipients "${META[recipient_ids]}"
  [[ "${META[archive_size_bytes]}" =~ ^[1-9][0-9]{0,15}$ ]] || die "Database archive size metadata is invalid."
  (( ${META[archive_size_bytes]} <= MAX_PACKAGE_BYTES )) || die "Database archive exceeds the recovery-set package limit."
  validate_ciphertext_and_sidecars "$archive_path" "${META[archive_size_bytes]}" "$archive_path.sha256" "database:$filename"

  COMPONENT_SIZE[database]="${META[archive_size_bytes]}"
  COMPONENT_SHA[database]="$(awk '{print $1}' "$archive_path.sha256")"
  COMPONENT_RECIPIENTS[database]="${META[recipient_ids]}"
  local manifest_filename="${filename/T/-}"
  [[ "$manifest_filename" =~ ^[a-z0-9][a-z0-9._-]{0,123}\.age$ ]] \
    || die "Database archive filename cannot be represented by the canonical manifest contract."
  COMPONENT_SOURCE_FILENAME[database]="$filename"
  COMPONENT_FILENAME[database]="$manifest_filename"
}

validate_component_archive() {
  local kind="$1"
  local filename="$2"
  local directory="$COMPONENT_ROOT/$kind"
  local archive_path="$directory/$filename"

  [[ "$kind" == "runtime-config" || "$kind" == "runtime-secrets" \
    || "$kind" == "caddy-data" || "$kind" == "caddy-config" ]] || die "Unsupported recovery component."
  [[ -d "$directory" && ! -L "$directory" && -r "$directory" ]] || die "Component archive directory must be a readable real directory."
  [[ "$filename" =~ ^folio-(runtime-config|runtime-secrets|caddy-data|caddy-config)-manual-[0-9]{8}T[0-9]{15}\.tar\.age$ ]] \
    || die "Component archive filename is invalid or is not a manual encrypted archive."

  read_metadata "$archive_path.meta" \
    "format|component|origin|created_at_utc|archive_size_bytes|recipient_ids" 6
  [[ "${META[format]}" == "1" && "${META[component]}" == "$kind" && "${META[origin]}" == "manual" ]] \
    || die "Component metadata does not match the selected recovery component."
  [[ "${META[created_at_utc]}" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$ ]] \
    || die "Component archive timestamp metadata is invalid."
  [[ "${META[archive_size_bytes]}" =~ ^[1-9][0-9]{0,15}$ ]] \
    && (( ${META[archive_size_bytes]} <= MAX_COMPONENT_ARCHIVE_BYTES )) \
    || die "Component archive size metadata is invalid or exceeds the supported limit."
  validate_recipients "${META[recipient_ids]}"
  validate_ciphertext_and_sidecars "$archive_path" "${META[archive_size_bytes]}" "$archive_path.sha256" "$kind:$filename"

  COMPONENT_SIZE["$kind"]="${META[archive_size_bytes]}"
  COMPONENT_SHA["$kind"]="$(awk '{print $1}' "$archive_path.sha256")"
  COMPONENT_RECIPIENTS["$kind"]="${META[recipient_ids]}"
  local manifest_filename="${filename/T/-}"
  [[ "$manifest_filename" =~ ^[a-z0-9][a-z0-9._-]{0,123}\.age$ ]] \
    || die "Component archive filename cannot be represented by the canonical manifest contract."
  COMPONENT_SOURCE_FILENAME["$kind"]="$filename"
  COMPONENT_FILENAME["$kind"]="$manifest_filename"
}

create_manifest() {
  local backup_set_id="$1"
  local created_at="$2"
  local temporary_manifest="$TEMP_DIR/manifest.json"
  local first=1 kind recipients first_recipient recipient
  local -a RECIPIENT_ARRAY=()

  {
    printf '{"manifestVersion":1,"archiveFormatVersion":2,"backupSetId":"%s","createdAtUtc":"%s","origin":"%s","scope":"%s"' \
      "$backup_set_id" "$created_at" "$ORIGIN" "$SCOPE"
    printf ',"folio":{"version":"%s","sourceRevision":"%s"' "$FOLIO_VERSION" "$FOLIO_SOURCE_REVISION"
    if [[ -n "${FOLIO_IMAGE_DIGEST:-}" ]]; then
      printf ',"imageDigest":"%s"' "$FOLIO_IMAGE_DIGEST"
    fi
    printf '}'
    printf ',"database":{"name":"%s","serverVersion":"%s","schemaVersion":"%s"}' \
      "$DATABASE_NAME" "$DATABASE_SERVER_VERSION" "$DATABASE_SCHEMA_VERSION"
    printf ',"sourceLibrary":{"mountId":"%s"' "$FOLIO_LIBRARY_MOUNT_ID"
    if [[ "$SCOPE" == "recovery-set" ]]; then
      printf ',"operatorBackupReference":"%s"' "$FOLIO_LIBRARY_BACKUP_REFERENCE"
    elif [[ -n "${FOLIO_LIBRARY_BACKUP_REFERENCE:-}" ]]; then
      if [[ "${FOLIO_LIBRARY_BACKUP_REFERENCE}" =~ ^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$ \
        && "${FOLIO_LIBRARY_BACKUP_REFERENCE}" != *".."* ]]; then
        printf ',"operatorBackupReference":"%s"' "$FOLIO_LIBRARY_BACKUP_REFERENCE"
      fi
    fi
    printf '}'
    printf ',"ingress":{"enabled":%s},"components":[' "$FOLIO_INGRESS_ENABLED"
    for kind in "${COMPONENT_KINDS[@]}"; do
      [[ -n "${COMPONENT_FILENAME[$kind]+present}" ]] || continue
      recipients="${COMPONENT_RECIPIENTS[$kind]}"
      if (( first == 0 )); then printf ','; fi
      first=0
      printf '{"kind":"%s","archiveFilename":"%s","sizeBytes":%s,"sha256":"%s","encryption":{"algorithm":"age","recipientIds":[' \
        "$kind" "${COMPONENT_FILENAME[$kind]}" "${COMPONENT_SIZE[$kind]}" "${COMPONENT_SHA[$kind]}"
      first_recipient=1
      IFS=',' read -r -a RECIPIENT_ARRAY <<< "$recipients"
      for recipient in "${RECIPIENT_ARRAY[@]}"; do
        if (( first_recipient == 0 )); then printf ','; fi
        first_recipient=0
        printf '"%s"' "$recipient"
      done
      printf ']}}'
    done
    printf ']}\n'
  } > "$temporary_manifest"

  MANIFEST_SHA="$(sha256sum -- "$temporary_manifest" | awk '{print $1}')"
  printf '%s\n' "$MANIFEST_SHA" > "$TEMP_DIR/manifest.sha256"
}

append_package_member() {
  local kind="$1"
  local source_filename="$2"
  local manifest_filename="$3"
  local directory="$4"
  local transform="s|^|components/$kind/|;s|^components/$kind/$source_filename$|components/$kind/$manifest_filename|"
  tar --append --file "$PARTIAL_PACKAGE" --directory "$directory" --transform="$transform" "$source_filename"
}

create_package() {
  local backup_set_id created_at package_name package_sha package_size
  local kind source_filename manifest_filename total_component_size=0

  declare -gA COMPONENT_SIZE=()
  declare -gA COMPONENT_SHA=()
  declare -gA COMPONENT_RECIPIENTS=()
  declare -gA COMPONENT_FILENAME=()
  declare -gA COMPONENT_SOURCE_FILENAME=()
  declare -ga COMPONENT_KINDS=()

  validate_operator_metadata
  prepare_paths_and_lock
  validate_database_component "$DATABASE_ARCHIVE"
  DATABASE_SERVER_VERSION="${META[server_version]}"
  DATABASE_SCHEMA_VERSION="${META[schema_version]}"
  COMPONENT_KINDS+=(database)

  if [[ "$SCOPE" == "recovery-set" ]]; then
    validate_component_archive runtime-config "$RUNTIME_CONFIG_ARCHIVE"
    validate_component_archive runtime-secrets "$RUNTIME_SECRETS_ARCHIVE"
    COMPONENT_KINDS+=(runtime-config runtime-secrets)
    if [[ "$FOLIO_INGRESS_ENABLED" == "true" ]]; then
      validate_component_archive caddy-data "$CADDY_DATA_ARCHIVE"
      validate_component_archive caddy-config "$CADDY_CONFIG_ARCHIVE"
      COMPONENT_KINDS+=(caddy-data caddy-config)
    fi
  fi

  for kind in "${COMPONENT_KINDS[@]}"; do
    total_component_size=$(( total_component_size + COMPONENT_SIZE[$kind] ))
    (( total_component_size <= MAX_PACKAGE_BYTES )) || die "Selected components exceed the supported 16 GiB package limit."
  done

  backup_set_id="$(< /proc/sys/kernel/random/uuid)"
  [[ "$backup_set_id" =~ ^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$ ]] \
    || die "The operating system did not provide a canonical version-4 backup-set UUID."
  created_at="$(date -u +%Y-%m-%dT%H:%M:%S.000Z)"
  create_manifest "$backup_set_id" "$created_at"

  package_name="folio-$SCOPE-$backup_set_id.folio-backup"
  FINAL_PACKAGE_DIR="$PACKAGE_DIR/$backup_set_id"
  PARTIAL_PACKAGE_DIR="$PACKAGE_DIR/.$backup_set_id.partial.${BASHPID}"
  PARTIAL_PACKAGE="$PARTIAL_PACKAGE_DIR/$package_name"
  PARTIAL_CHECKSUM="$PARTIAL_PACKAGE.sha256"
  PARTIAL_EVIDENCE="$PARTIAL_PACKAGE_DIR/evidence.json"

  [[ ! -e "$FINAL_PACKAGE_DIR" && ! -L "$FINAL_PACKAGE_DIR" ]] \
    || die "A recovery set with this backup-set ID already exists."
  [[ ! -e "$PARTIAL_PACKAGE_DIR" && ! -L "$PARTIAL_PACKAGE_DIR" ]] \
    || die "A partial recovery-set output already exists."
  mkdir -m 700 -- "$PARTIAL_PACKAGE_DIR"

  tar --create --file "$PARTIAL_PACKAGE" --directory "$TEMP_DIR" manifest.json manifest.sha256
  chmod 600 -- "$PARTIAL_PACKAGE"

  for kind in "${COMPONENT_KINDS[@]}"; do
    source_filename="${COMPONENT_SOURCE_FILENAME[$kind]}"
    manifest_filename="${COMPONENT_FILENAME[$kind]}"
    case "$kind" in
      database) append_package_member database "$source_filename" "$manifest_filename" "$DATABASE_DIR" ;;
      *) append_package_member "$kind" "$source_filename" "$manifest_filename" "$COMPONENT_ROOT/$kind" ;;
    esac
  done

  package_size="$(stat -c '%s' -- "$PARTIAL_PACKAGE")"
  [[ "$package_size" =~ ^[1-9][0-9]{0,15}$ ]] && (( package_size <= MAX_PACKAGE_BYTES )) \
    || die "The portable recovery package exceeds the supported 16 GiB limit."
  package_sha="$(sha256sum -- "$PARTIAL_PACKAGE" | awk '{print $1}')"
  printf '%s\n' "$package_sha" > "$PARTIAL_CHECKSUM"
  {
    printf '{"schemaVersion":1,"backupSetId":"%s","createdAtUtc":"%s","manifestSha256":"%s",' \
      "$backup_set_id" "$created_at" "$MANIFEST_SHA"
    printf '"packageFilename":"%s","packageSizeBytes":%s,"packageSha256":"%s",' \
      "$package_name" "$package_size" "$package_sha"
    printf '"sourceProvenance":"local-job","integrityState":"unchecked",'
    printf '"restoreTest":{"state":"not-tested","lastTestedAtUtc":null,"failureCode":null}}\n'
  } > "$PARTIAL_EVIDENCE"
  chmod 600 -- "$PARTIAL_CHECKSUM" "$PARTIAL_EVIDENCE"

  mv -- "$PARTIAL_PACKAGE_DIR" "$FINAL_PACKAGE_DIR"

  printf 'Created %s package: %s\n' "$SCOPE" "$backup_set_id/$package_name"
  printf 'Backup-set ID: %s\n' "$backup_set_id"
  printf 'Manifest SHA-256: %s\n' "$MANIFEST_SHA"
  printf 'Source provenance: local-job (recorded in external evidence store)\n'
  printf 'Integrity: unchecked; authenticated decryption and payload validation are still required\n'
  printf 'Restore test: not-tested\n'
}

main() {
  parse_arguments "$@"
  validate_operator_metadata
  [[ ! -L "$DATABASE_DIR" && ! -L "$COMPONENT_ROOT" && ! -L "$PACKAGE_DIR" ]] \
    || die "Recovery paths must not be symlinks."
  TEMP_DIR="$(mktemp -d)"
  create_package
}

[[ $# -gt 0 ]] || { usage >&2; exit 2; }
main "$@"
