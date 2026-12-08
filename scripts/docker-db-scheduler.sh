#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

die() {
  echo "$*" >&2
  exit 1
}

: "${MARIADB_DATABASE:?MARIADB_DATABASE is required}"
: "${MARIADB_ROOT_PASSWORD_FILE:?MARIADB_ROOT_PASSWORD_FILE is required}"

interval_input="${FOLIO_BACKUP_INTERVAL_HOURS:-}"
[[ "$interval_input" =~ ^[0-9]{1,3}$ ]] || die "FOLIO_BACKUP_INTERVAL_HOURS must be an explicit integer from 1 through 720."
interval_hours=$((10#$interval_input))
if (( interval_hours < 1 || interval_hours > 720 )); then
  die "FOLIO_BACKUP_INTERVAL_HOURS must be from 1 through 720."
fi

[[ "$MARIADB_DATABASE" =~ ^[A-Za-z0-9_]+$ ]] || die "MARIADB_DATABASE must contain only letters, numbers and underscores."
[[ -f "$MARIADB_ROOT_PASSWORD_FILE" && ! -L "$MARIADB_ROOT_PASSWORD_FILE" && -r "$MARIADB_ROOT_PASSWORD_FILE" ]] \
  || die "The database maintenance credential is not readable."
RECIPIENTS_FILE="${FOLIO_AGE_RECIPIENTS_FILE:-}"
[[ -n "$RECIPIENTS_FILE" && -f "$RECIPIENTS_FILE" && ! -L "$RECIPIENTS_FILE" && -r "$RECIPIENTS_FILE" ]] \
  || die "The public age recipient file is not readable."

BACKUP_DIR="${FOLIO_BACKUP_DIR:-/backups}"
STATE_DIR="$BACKUP_DIR/.folio-state"
MAINTENANCE_SCRIPT="${FOLIO_DB_MAINTENANCE_SCRIPT:-/usr/local/bin/folio-db-maintenance}"
STATE_FILE="$STATE_DIR/scheduler.state"
STATUS_FILE="$STATE_DIR/scheduler-status.json"
LAST_SUCCESS_FILE="$STATE_DIR/last-success"
MAINTENANCE_LOCK="$STATE_DIR/maintenance.lock"
SCHEDULER_LOCK="$STATE_DIR/scheduler.lock"
INTERVAL_SECONDS=$((interval_hours * 3600))

LAST_ATTEMPT_EPOCH=0
LAST_STATUS="never"
LAST_FAILURE_CODE="none"
LAST_SUCCESS_EPOCH=0
LAST_BACKUP_FILENAME=""
LAST_BACKUP_ORIGIN=""

prepare_state_dir() {
  [[ ! -L "$BACKUP_DIR" ]] || die "Backup directory must not be a symbolic link."
  mkdir -p -- "$BACKUP_DIR"
  [[ -d "$BACKUP_DIR" && -w "$BACKUP_DIR" && ! -L "$BACKUP_DIR" ]] \
    || die "Backup directory is not a writable real directory: $BACKUP_DIR"
  [[ ! -L "$STATE_DIR" ]] || die "Backup state directory must not be a symbolic link."
  mkdir -p -m 700 -- "$STATE_DIR"
  [[ -d "$STATE_DIR" && -w "$STATE_DIR" && ! -L "$STATE_DIR" ]] \
    || die "Backup state directory is not a writable real directory."
  chmod 700 -- "$STATE_DIR"
}

prepare_lock_file() {
  local file="$1"
  [[ ! -L "$file" ]] || die "A maintenance lock path must not be a symbolic link."
  if [[ -e "$file" && ! -f "$file" ]]; then
    die "A maintenance lock path must be a regular file."
  fi
  (umask 077; : >> "$file") || die "Could not create a maintenance lock file."
  chmod 660 -- "$file"
  [[ -f "$file" && ! -L "$file" && -w "$file" ]] || die "A maintenance lock file is not writable."
}

persist_scheduler_state() {
  local temporary
  [[ ! -L "$STATE_FILE" ]] || die "Scheduler state must not be a symbolic link."
  temporary="$(mktemp "$STATE_DIR/scheduler-state.XXXXXX")" || die "Could not create scheduler state."
  printf '%s\n%s\n%s\n' "$LAST_ATTEMPT_EPOCH" "$LAST_STATUS" "$LAST_FAILURE_CODE" > "$temporary"
  chmod 600 -- "$temporary"
  mv -f -- "$temporary" "$STATE_FILE"
}

read_scheduler_state() {
  local -a values=()
  [[ ! -L "$STATE_FILE" ]] || die "Scheduler state must not be a symbolic link."
  if [[ -e "$STATE_FILE" ]]; then
    [[ -f "$STATE_FILE" && -r "$STATE_FILE" ]] || die "Scheduler state is not a readable regular file."
    local size
    size="$(stat -c '%s' -- "$STATE_FILE")"
    [[ "$size" =~ ^[0-9]+$ ]] && (( size <= 512 )) || die "Scheduler state exceeds its size limit."
    mapfile -t values < "$STATE_FILE"
    (( ${#values[@]} == 3 )) || die "Scheduler state is malformed; refusing to reset the schedule."
    LAST_ATTEMPT_EPOCH="${values[0]}"
    LAST_STATUS="${values[1]}"
    LAST_FAILURE_CODE="${values[2]}"
    [[ "$LAST_ATTEMPT_EPOCH" =~ ^(0|[1-9][0-9]{0,11})$ ]] || die "Scheduler attempt timestamp is invalid."
    [[ "$LAST_STATUS" =~ ^(never|running|success|failed)$ ]] || die "Scheduler status is invalid."
    [[ "$LAST_FAILURE_CODE" =~ ^(none|backup_failed|scheduler_interrupted)$ ]] || die "Scheduler failure code is invalid."
  fi
}

read_last_success() {
  local -a values=()
  LAST_SUCCESS_EPOCH=0
  LAST_BACKUP_FILENAME=""
  LAST_BACKUP_ORIGIN=""
  [[ ! -L "$LAST_SUCCESS_FILE" ]] || die "The last-success marker must not be a symbolic link."
  [[ -e "$LAST_SUCCESS_FILE" ]] || return 0
  [[ -f "$LAST_SUCCESS_FILE" && -r "$LAST_SUCCESS_FILE" ]] || die "The last-success marker is not a readable regular file."
  local size
  size="$(stat -c '%s' -- "$LAST_SUCCESS_FILE")"
  [[ "$size" =~ ^[0-9]+$ ]] && (( size <= 512 )) || die "The last-success marker exceeds its size limit."
  mapfile -t values < "$LAST_SUCCESS_FILE"
  (( ${#values[@]} == 3 )) || die "The last-success marker is malformed."
  [[ "${values[0]}" =~ ^[1-9][0-9]{0,11}$ ]] || die "The last-success timestamp is invalid."
  [[ "${values[1]}" =~ ^folio-db-[A-Za-z0-9._-]+\.sql\.gz\.age$ ]] || die "The last-success backup filename is invalid."
  [[ "${values[2]}" =~ ^(manual|scheduled|pre-restore)$ ]] || die "The last-success origin is invalid."
  LAST_SUCCESS_EPOCH="${values[0]}"
  LAST_BACKUP_FILENAME="${values[1]}"
  LAST_BACKUP_ORIGIN="${values[2]}"
}

epoch_to_utc() {
  date -u --date="@$1" +'%Y-%m-%dT%H:%M:%SZ'
}

calculate_next_due() {
  local now="$1"
  local due="$now"
  if (( LAST_SUCCESS_EPOCH > 0 )); then
    due=$((LAST_SUCCESS_EPOCH + INTERVAL_SECONDS))
  fi
  if [[ "$LAST_STATUS" == "failed" ]] && (( LAST_ATTEMPT_EPOCH > 0 )); then
    local retry_due=$((LAST_ATTEMPT_EPOCH + INTERVAL_SECONDS))
    if (( retry_due > due )); then
      due="$retry_due"
    fi
  fi
  printf '%s\n' "$due"
}

publish_status() {
  local now next_due retry_after attempt_iso success_iso next_due_iso retry_iso
  local failure_json filename_json origin_json temporary
  now="$(date -u +%s)"
  next_due="$(calculate_next_due "$now")"
  next_due_iso="$(epoch_to_utc "$next_due")"
  attempt_iso="null"
  success_iso="null"
  retry_iso="null"
  failure_json="null"
  filename_json="null"
  origin_json="null"

  if (( LAST_ATTEMPT_EPOCH > 0 )); then
    attempt_iso="\"$(epoch_to_utc "$LAST_ATTEMPT_EPOCH")\""
  fi
  if (( LAST_SUCCESS_EPOCH > 0 )); then
    success_iso="\"$(epoch_to_utc "$LAST_SUCCESS_EPOCH")\""
    filename_json="\"$LAST_BACKUP_FILENAME\""
    origin_json="\"$LAST_BACKUP_ORIGIN\""
  fi
  if [[ "$LAST_STATUS" == "failed" ]] && (( LAST_ATTEMPT_EPOCH > 0 )); then
    retry_after=$((LAST_ATTEMPT_EPOCH + INTERVAL_SECONDS))
    retry_iso="\"$(epoch_to_utc "$retry_after")\""
  fi
  if [[ "$LAST_FAILURE_CODE" != "none" ]]; then
    failure_json="\"$LAST_FAILURE_CODE\""
  fi

  [[ ! -L "$STATUS_FILE" ]] || die "Scheduler status must not be a symbolic link."
  temporary="$(mktemp "$STATE_DIR/scheduler-status.XXXXXX")" || die "Could not create scheduler status."
  cat > "$temporary" <<EOF
{"schemaVersion":1,"enabled":true,"intervalHours":$interval_hours,"timeZone":"UTC","lastStatus":"$LAST_STATUS","lastAttemptAtUtc":$attempt_iso,"lastSuccessAtUtc":$success_iso,"nextDueAtUtc":"$next_due_iso","retryAfterAtUtc":$retry_iso,"lastBackupFilename":$filename_json,"lastBackupOrigin":$origin_json,"lastFailureCode":$failure_json,"retentionEnabled":false,"updatedAtUtc":"$(epoch_to_utc "$now")"}
EOF
  chmod 600 -- "$temporary"
  mv -f -- "$temporary" "$STATUS_FILE"
}

recover_interrupted_attempt() {
  [[ "$LAST_STATUS" == "running" ]] || return 0
  read_last_success
  if (( LAST_SUCCESS_EPOCH >= LAST_ATTEMPT_EPOCH && LAST_SUCCESS_EPOCH > 0 )); then
    LAST_STATUS="success"
    LAST_FAILURE_CODE="none"
  else
    LAST_STATUS="failed"
    LAST_FAILURE_CODE="scheduler_interrupted"
  fi
  persist_scheduler_state
}

run_backup_if_due() {
  local now due
  read_last_success
  now="$(date -u +%s)"
  due="$(calculate_next_due "$now")"
  (( now >= due )) || return 0

  prepare_lock_file "$MAINTENANCE_LOCK"
  exec 9>>"$MAINTENANCE_LOCK"
  if ! flock -n 9; then
    exec 9>&-
    return 0
  fi

  # Re-check after locking because a manual backup may have just completed.
  read_last_success
  now="$(date -u +%s)"
  due="$(calculate_next_due "$now")"
  if (( now >= due )); then
    LAST_ATTEMPT_EPOCH="$now"
    LAST_STATUS="running"
    LAST_FAILURE_CODE="none"
    persist_scheduler_state
    publish_status

    if FOLIO_BACKUP_OPERATION_LOCK_HELD=1 FOLIO_BACKUP_ORIGIN=scheduled /bin/bash "$MAINTENANCE_SCRIPT" backup; then
      read_last_success
      if (( LAST_SUCCESS_EPOCH >= LAST_ATTEMPT_EPOCH )) && [[ "$LAST_BACKUP_ORIGIN" == "scheduled" ]]; then
        LAST_STATUS="success"
        LAST_FAILURE_CODE="none"
      else
        LAST_STATUS="failed"
        LAST_FAILURE_CODE="backup_failed"
      fi
    else
      LAST_STATUS="failed"
      LAST_FAILURE_CODE="backup_failed"
    fi
    persist_scheduler_state
  fi
  exec 9>&-
}

prepare_state_dir
prepare_lock_file "$SCHEDULER_LOCK"
exec 8>>"$SCHEDULER_LOCK"
flock -n 8 || die "Another Folio database-backup scheduler is already running."

read_scheduler_state
read_last_success
recover_interrupted_attempt
publish_status

while true; do
  run_backup_if_due
  read_last_success
  publish_status
  sleep 60
done
