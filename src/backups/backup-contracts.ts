import {
  RECOVERY_COMPONENT_KINDS,
  type RecoveryBackupOrigin,
  type RecoveryBackupScope,
  type RecoveryComponentKind,
} from './recovery-manifest.ts';

export type ContractValidationIssue = { path: string; code: string };
export type ContractValidation<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ContractValidationIssue[] };

export type BackupSourceProvenance = 'local-job' | 'signature-verified' | 'unverified-import';
export type BackupIntegrityState = 'unchecked' | 'verified' | 'failed';
export type BackupRestoreTestState = 'not-tested' | 'passed' | 'failed';
export type BackupSummaryStatus =
  | 'queued'
  | 'running'
  | 'verifying'
  | 'verified'
  | 'failed'
  | 'incomplete'
  | 'incompatible';
export type BackupCompatibilityState = 'compatible' | 'incompatible' | 'unknown';

export interface RetentionPolicy {
  enabled: boolean;
  maxBackupSets?: number;
  maxAgeDays?: number;
  maxBytes?: number;
}

export interface BackupScheduleInput {
  enabled: boolean;
  intervalHours: number;
  timeZone: string;
  scope: RecoveryBackupScope;
  retention: RetentionPolicy;
}

export interface BackupSchedule extends BackupScheduleInput {
  lastSuccessAtUtc: string | null;
  nextDueAtUtc: string | null;
}

export interface CreateBackupInput {
  idempotencyKey: string;
}

export interface BackupComponentSummary {
  kind: RecoveryComponentKind;
  archiveFilename: string;
  sizeBytes: number;
  encryption: 'age' | 'none';
}

export interface BackupCompatibility {
  state: BackupCompatibilityState;
  reasonCodes: string[];
}

export interface BackupRestoreTestEvidence {
  state: BackupRestoreTestState;
  lastTestedAtUtc: string | null;
  failureCode: string | null;
}

export interface BackupSummary {
  id: string;
  createdAtUtc: string;
  type: RecoveryBackupScope;
  origin: RecoveryBackupOrigin;
  sourceProvenance: BackupSourceProvenance;
  formatVersion: 1 | 2;
  folioVersion: string;
  databaseVersion: string;
  schemaVersion: string;
  sizeBytes: number;
  status: BackupSummaryStatus;
  integrityState: BackupIntegrityState;
  restoreTest: BackupRestoreTestEvidence;
  compatibility: BackupCompatibility;
  components: BackupComponentSummary[];
}

export interface BackupDetails extends BackupSummary {
  manifestSha256: string;
  manifestSummary: Record<string, string | number | boolean | null>;
  warnings: string[];
}

export type BackupJobOperation = 'backup' | 'verify' | 'upload' | 'delete';
export const BACKUP_JOB_STATES = [
  'queued',
  'running',
  'verifying',
  'completed',
  'failed',
  'cancelled',
] as const;
export type BackupJobState = (typeof BACKUP_JOB_STATES)[number];

export type BackupJobProgress =
  | { kind: 'indeterminate' }
  | { kind: 'determinate'; completedUnits: number; totalUnits: number };

export interface BackupJob {
  id: string;
  operation: BackupJobOperation;
  state: BackupJobState;
  createdAtUtc: string;
  startedAtUtc?: string;
  finishedAtUtc?: string;
  phase: string;
  progress: BackupJobProgress;
  message?: string;
  failureCode?: string;
}

export interface StagedBackupUpload {
  idempotencyKey: string;
  originalFilename: string;
  sizeBytes: number;
  sha256: string;
  contentType: 'application/x-tar';
}

export interface StagedBackup {
  id: string;
  originalFilename: string;
  sizeBytes: number;
  stagedAtUtc: string;
  status: 'staged' | 'rejected' | 'incompatible';
  sourceProvenance: 'unverified-import';
  integrityState: BackupIntegrityState;
  restoreTest: BackupRestoreTestEvidence;
  validationIssues: ContractValidationIssue[];
}

export interface BackupDownload {
  filename: string;
  sizeBytes: number;
  sha256: string;
  contentType: 'application/x-tar';
  downloadToken: string;
}

export interface RetentionPreviewItem {
  backupId: string;
  sizeBytes: number;
  reasonCode: string;
}

export interface RetentionPreview {
  evaluatedAtUtc: string;
  policy: RetentionPolicy;
  eligible: RetentionPreviewItem[];
  protected: RetentionPreviewItem[];
  estimatedReclaimedBytes: number;
}

export type BackupManagementErrorCode =
  | 'manager_unavailable'
  | 'backup_destination_unavailable'
  | 'maintenance_locked'
  | 'not_found'
  | 'incompatible_backup'
  | 'integrity_failed'
  | 'invalid_request';

export interface BackupManagementError {
  name: 'BackupManagementError';
  code: BackupManagementErrorCode;
  retryable: boolean;
  message: string;
}

export interface BackupManagementPort {
  listBackups(): Promise<BackupSummary[]>;
  getSchedule(): Promise<BackupSchedule>;
  updateSchedule(input: BackupScheduleInput): Promise<BackupSchedule>;
  createBackup(input: CreateBackupInput): Promise<BackupJob>;
  getJob(jobId: string): Promise<BackupJob | null>;
  getBackupDetails(backupId: string): Promise<BackupDetails | null>;
  stageUpload(input: StagedBackupUpload): Promise<StagedBackup>;
  getStagedUpload(uploadId: string): Promise<StagedBackup | null>;
  deleteBackup(backupId: string): Promise<void>;
  getDownload(backupId: string): Promise<BackupDownload>;
  previewRetention(policy: RetentionPolicy): Promise<RetentionPreview>;
}

const MAX_MESSAGE_LENGTH = 240;
const SAFE_OPAQUE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{7,127}$/;
const SAFE_REASON_CODE = /^[a-z][a-z0-9_]{0,63}$/;
const SAFE_FILENAME = /^[a-z0-9][a-z0-9T._-]{0,123}$/;
const UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const COMPONENT_KIND_SET = new Set<string>(RECOVERY_COMPONENT_KINDS);
const ORIGIN_SET = new Set<string>(['manual', 'scheduled', 'pre-update', 'imported']);
const SUMMARY_STATUS_SET = new Set<string>([
  'queued', 'running', 'verifying', 'verified', 'failed', 'incomplete', 'incompatible',
]);
const SOURCE_PROVENANCE_SET = new Set<string>(['local-job', 'signature-verified', 'unverified-import']);
const INTEGRITY_STATE_SET = new Set<string>(['unchecked', 'verified', 'failed']);
const RESTORE_TEST_STATE_SET = new Set<string>(['not-tested', 'passed', 'failed']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const keys = new Set(allowed);
  return Object.keys(value).every((key) => keys.has(key));
}

function isSafeText(value: unknown, maximumLength: number): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= maximumLength
    && !/[\u0000-\u001f\u007f]/.test(value);
}

function isValidUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !UTC_TIMESTAMP.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function isSafeFilename(value: unknown): value is string {
  return typeof value === 'string'
    && SAFE_FILENAME.test(value)
    && !value.includes('..');
}

function success<T>(value: T): ContractValidation<T> {
  return { ok: true, value };
}

function invalid<T>(path: string, code: string): ContractValidation<T> {
  return { ok: false, issues: [{ path, code }] };
}

export function isSafeBackupId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_OPAQUE_ID.test(value);
}

export function isSafeJobId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_OPAQUE_ID.test(value);
}

export function isSafeStagedUploadId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_OPAQUE_ID.test(value);
}

export function isSafeIdempotencyKey(value: unknown): value is string {
  return typeof value === 'string' && SAFE_OPAQUE_ID.test(value);
}

function validateIanaTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 128) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date(0));
    return true;
  } catch {
    return false;
  }
}

export function validateBackupManagementError(value: unknown): ContractValidation<BackupManagementError> {
  const codes: readonly BackupManagementErrorCode[] = [
    'manager_unavailable',
    'backup_destination_unavailable',
    'maintenance_locked',
    'not_found',
    'incompatible_backup',
    'integrity_failed',
    'invalid_request',
  ];
  if (!isRecord(value) || !hasOnlyKeys(value, ['name', 'code', 'retryable', 'message'])) {
    return invalid('
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'maxBackupSets', 'maxAgeDays', 'maxBytes'])) {
    return invalid('$', 'invalid_retention_policy');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');

  const limits: Array<[string, unknown, number, number]> = [
    ['maxBackupSets', value.maxBackupSets, 1, 365],
    ['maxAgeDays', value.maxAgeDays, 1, 3650],
    ['maxBytes', value.maxBytes, 1, Number.MAX_SAFE_INTEGER],
  ];
  for (const [key, limit, minimum, maximum] of limits) {
    if (limit === undefined) continue;
    if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < minimum || limit > maximum) {
      return invalid('$.' + key, 'invalid_retention_limit');
    }
  }

  if (
    value.enabled
    && value.maxBackupSets === undefined
    && value.maxAgeDays === undefined
    && value.maxBytes === undefined
  ) {
    return invalid('$', 'retention_limit_required');
  }

  return success({
    enabled: value.enabled,
    ...(value.maxBackupSets === undefined ? {} : { maxBackupSets: value.maxBackupSets as number }),
    ...(value.maxAgeDays === undefined ? {} : { maxAgeDays: value.maxAgeDays as number }),
    ...(value.maxBytes === undefined ? {} : { maxBytes: value.maxBytes as number }),
  });
}

export function validateBackupScheduleInput(value: unknown): ContractValidation<BackupScheduleInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'intervalHours', 'timeZone', 'scope', 'retention'])) {
    return invalid('$', 'invalid_backup_schedule');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');
  if (
    typeof value.intervalHours !== 'number'
    || !Number.isInteger(value.intervalHours)
    || value.intervalHours < 1
    || value.intervalHours > 720
  ) {
    return invalid('$.intervalHours', 'invalid_interval');
  }
  if (!validateIanaTimeZone(value.timeZone)) return invalid('$.timeZone', 'invalid_time_zone');
  if (value.scope !== 'database' && value.scope !== 'recovery-set') return invalid('$.scope', 'invalid_backup_scope');
  const retention = validateRetentionPolicy(value.retention);
  if (!retention.ok) {
    return {
      ok: false,
      issues: retention.issues.map((issue) => ({
        ...issue,
        path: '$.retention' + (issue.path === '$' ? '' : issue.path.slice(1)),
      })),
    };
  }
  return success({
    enabled: value.enabled,
    intervalHours: value.intervalHours,
    timeZone: value.timeZone,
    scope: value.scope as RecoveryBackupScope,
    retention: retention.value,
  });
}

export function isAllowedBackupJobTransition(
  from: BackupJobState,
  to: BackupJobState,
): boolean {
  const transitions: Record<BackupJobState, readonly BackupJobState[]> = {
    queued: ['running', 'failed', 'cancelled'],
    running: ['verifying', 'completed', 'failed', 'cancelled'],
    verifying: ['completed', 'failed', 'cancelled'],
    completed: [],
    failed: [],
    cancelled: [],
  };
  return transitions[from]?.includes(to) ?? false;
}

export function createDeterminateProgress(
  completedUnits: number,
  totalUnits: number,
): ContractValidation<BackupJobProgress> {
  if (!Number.isSafeInteger(completedUnits) || completedUnits < 0) {
    return invalid('$.completedUnits', 'invalid_completed_units');
  }
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) {
    return invalid('$.totalUnits', 'invalid_total_units');
  }
  if (completedUnits > totalUnits) return invalid('$.completedUnits', 'completed_exceeds_total');
  return success({ kind: 'determinate', completedUnits, totalUnits });
}

export function validateBackupJobProgress(value: unknown): ContractValidation<BackupJobProgress> {
  if (!isRecord(value)) return invalid('$', 'invalid_progress');
  if (value.kind === 'indeterminate') {
    return hasOnlyKeys(value, ['kind']) ? success({ kind: 'indeterminate' }) : invalid('$', 'unknown_progress_field');
  }
  if (value.kind !== 'determinate' || !hasOnlyKeys(value, ['kind', 'completedUnits', 'totalUnits'])) {
    return invalid('$', 'invalid_progress');
  }
  return createDeterminateProgress(value.completedUnits as number, value.totalUnits as number);
}

export function sanitizeBackupJobMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/(password|passwd|secret|token|api[_ -]?key|private[_ -]?key|credential)\b\s*[:=]\s*[^\s;,]+/gi, '$1=[redacted]')
    .replace(/\b(?:[A-Za-z]:\\|\/)(?:[^\\/\s]+[\\/])+[^\s;,)]*/g, '[path]')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

function isValidProgress(value: unknown): value is BackupJobProgress {
  return validateBackupJobProgress(value).ok;
}

export function validateBackupJob(value: unknown): ContractValidation<BackupJob> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'operation', 'state', 'createdAtUtc', 'startedAtUtc', 'finishedAtUtc',
    'phase', 'progress', 'message', 'failureCode',
  ])) return invalid('$', 'invalid_backup_job');

  if (!isSafeJobId(value.id)) return invalid('$.id', 'invalid_job_id');
  if (!['backup', 'verify', 'upload', 'delete'].includes(String(value.operation))) {
    return invalid('$.operation', 'invalid_operation');
  }
  if (!BACKUP_JOB_STATES.includes(value.state as BackupJobState)) return invalid('$.state', 'invalid_job_state');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.startedAtUtc !== undefined && !isValidUtcTimestamp(value.startedAtUtc)) {
    return invalid('$.startedAtUtc', 'invalid_utc_timestamp');
  }
  if (value.finishedAtUtc !== undefined && !isValidUtcTimestamp(value.finishedAtUtc)) {
    return invalid('$.finishedAtUtc', 'invalid_utc_timestamp');
  }
  const created = new Date(value.createdAtUtc).getTime();
  const started = value.startedAtUtc === undefined ? null : new Date(value.startedAtUtc).getTime();
  const finished = value.finishedAtUtc === undefined ? null : new Date(value.finishedAtUtc).getTime();
  if (started !== null && started < created) return invalid('$.startedAtUtc', 'timestamp_before_created');
  if (finished !== null && (started === null || finished < started)) return invalid('$.finishedAtUtc', 'timestamp_before_started');
  if (value.state === 'queued' && (started !== null || finished !== null)) return invalid('$.state', 'queued_job_has_started');
  if (value.state === 'running' || value.state === 'verifying') {
    if (started === null || finished !== null) return invalid('$.state', 'invalid_active_job_timestamps');
  }
  if (['completed', 'failed', 'cancelled'].includes(String(value.state)) && (started === null || finished === null)) {
    return invalid('$.state', 'terminal_job_missing_timestamps');
  }
  if (!isSafeText(value.phase, 64) || !/^[a-z][a-z0-9_-]*$/.test(value.phase)) return invalid('$.phase', 'invalid_job_phase');
  const progress = validateBackupJobProgress(value.progress);
  if (!progress.ok) return invalid('$.progress', 'invalid_job_progress');
  if (value.message !== undefined && typeof value.message !== 'string') return invalid('$.message', 'invalid_job_message');
  if (value.failureCode !== undefined && (typeof value.failureCode !== 'string' || !SAFE_REASON_CODE.test(value.failureCode))) {
    return invalid('$.failureCode', 'invalid_failure_code');
  }
  if (value.state === 'failed' && !value.failureCode) return invalid('$.failureCode', 'failure_code_required');
  if (value.state !== 'failed' && value.failureCode !== undefined) return invalid('$.failureCode', 'unexpected_failure_code');

  return success({
    id: value.id,
    operation: value.operation as BackupJobOperation,
    state: value.state as BackupJobState,
    createdAtUtc: value.createdAtUtc,
    ...(value.startedAtUtc === undefined ? {} : { startedAtUtc: value.startedAtUtc }),
    ...(value.finishedAtUtc === undefined ? {} : { finishedAtUtc: value.finishedAtUtc }),
    phase: value.phase,
    progress: progress.value,
    ...(value.message === undefined ? {} : { message: sanitizeBackupJobMessage(value.message) }),
    ...(value.failureCode === undefined ? {} : { failureCode: value.failureCode }),
  });
}

function validateRestoreTest(value: unknown): value is BackupRestoreTestEvidence {
  if (!isRecord(value) || !hasOnlyKeys(value, ['state', 'lastTestedAtUtc', 'failureCode'])) return false;
  if (!RESTORE_TEST_STATE_SET.has(String(value.state))) return false;
  if (value.state === 'not-tested') {
    return value.lastTestedAtUtc === null && value.failureCode === null;
  }
  if (!isValidUtcTimestamp(value.lastTestedAtUtc)) return false;
  if (value.state === 'passed') return value.failureCode === null;
  return typeof value.failureCode === 'string' && SAFE_REASON_CODE.test(value.failureCode);
}

export function validateBackupSummary(value: unknown): ContractValidation<BackupSummary> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'createdAtUtc', 'type', 'origin', 'sourceProvenance', 'formatVersion',
    'folioVersion', 'databaseVersion', 'schemaVersion', 'sizeBytes', 'status',
    'integrityState', 'restoreTest', 'compatibility', 'components',
  ])) return invalid('$', 'invalid_backup_summary');
  if (!isSafeBackupId(value.id)) return invalid('$.id', 'invalid_backup_id');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.type !== 'database' && value.type !== 'recovery-set') return invalid('$.type', 'invalid_backup_type');
  if (!ORIGIN_SET.has(String(value.origin))) return invalid('$.origin', 'invalid_backup_origin');
  if (!SOURCE_PROVENANCE_SET.has(String(value.sourceProvenance))) return invalid('$.sourceProvenance', 'invalid_source_provenance');
  if (value.formatVersion !== 1 && value.formatVersion !== 2) return invalid('$.formatVersion', 'invalid_format_version');
  const versionFields: Array<[string, unknown]> = [
    ['folioVersion', value.folioVersion],
    ['databaseVersion', value.databaseVersion],
    ['schemaVersion', value.schemaVersion],
  ];
  for (const [key, field] of versionFields) {
    if (!isSafeText(field, 128)) return invalid('$.' + key, 'invalid_version');
  }
  if (typeof value.sizeBytes !== 'number' || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes <= 0) {
    return invalid('$.sizeBytes', 'invalid_size');
  }
  if (!SUMMARY_STATUS_SET.has(String(value.status))) return invalid('$.status', 'invalid_backup_status');
  if (!INTEGRITY_STATE_SET.has(String(value.integrityState))) return invalid('$.integrityState', 'invalid_integrity_state');
  if (value.status === 'verified' && value.integrityState !== 'verified') return invalid('$.status', 'verified_status_requires_verified_integrity');
  if (!validateRestoreTest(value.restoreTest)) return invalid('$.restoreTest', 'invalid_restore_test_evidence');
  if (!isRecord(value.compatibility) || !hasOnlyKeys(value.compatibility, ['state', 'reasonCodes'])) {
    return invalid('$.compatibility', 'invalid_compatibility');
  }
  if (!['compatible', 'incompatible', 'unknown'].includes(String(value.compatibility.state))) {
    return invalid('$.compatibility.state', 'invalid_compatibility_state');
  }
  if (!Array.isArray(value.compatibility.reasonCodes) || value.compatibility.reasonCodes.some((code) => (
    typeof code !== 'string' || !SAFE_REASON_CODE.test(code)
  ))) return invalid('$.compatibility.reasonCodes', 'invalid_compatibility_reason_codes');
  if (!Array.isArray(value.components) || value.components.length === 0 || value.components.length > 8) {
    return invalid('$.components', 'invalid_component_count');
  }
  const seenKinds = new Set<string>();
  const components: BackupComponentSummary[] = [];
  for (const [index, component] of value.components.entries()) {
    const componentPath = '$.components[' + index + ']';
    if (!isRecord(component) || !hasOnlyKeys(component, ['kind', 'archiveFilename', 'sizeBytes', 'encryption'])) {
      return invalid(componentPath, 'invalid_component');
    }
    if (!COMPONENT_KIND_SET.has(String(component.kind))) return invalid(componentPath + '.kind', 'unsupported_component');
    if (seenKinds.has(String(component.kind))) return invalid('$.components', 'duplicate_component');
    seenKinds.add(String(component.kind));
    if (!isSafeFilename(component.archiveFilename)) return invalid(componentPath + '.archiveFilename', 'unsafe_filename');
    if (typeof component.sizeBytes !== 'number' || !Number.isSafeInteger(component.sizeBytes) || component.sizeBytes <= 0) {
      return invalid(componentPath + '.sizeBytes', 'invalid_component_size');
    }
    if (component.encryption !== 'age' && component.encryption !== 'none') {
      return invalid(componentPath + '.encryption', 'invalid_component_encryption');
    }
    components.push({
      kind: component.kind as RecoveryComponentKind,
      archiveFilename: component.archiveFilename,
      sizeBytes: component.sizeBytes,
      encryption: component.encryption,
    });
  }

  return success({
    id: value.id,
    createdAtUtc: value.createdAtUtc,
    type: value.type,
    origin: value.origin as RecoveryBackupOrigin,
    sourceProvenance: value.sourceProvenance as BackupSourceProvenance,
    formatVersion: value.formatVersion,
    folioVersion: value.folioVersion,
    databaseVersion: value.databaseVersion,
    schemaVersion: value.schemaVersion,
    sizeBytes: value.sizeBytes,
    status: value.status as BackupSummaryStatus,
    integrityState: value.integrityState as BackupIntegrityState,
    restoreTest: value.restoreTest,
    compatibility: {
      state: value.compatibility.state as BackupCompatibilityState,
      reasonCodes: [...value.compatibility.reasonCodes] as string[],
    },
    components,
  });
}
, 'invalid_backup_management_error');
  }
  if (value.name !== 'BackupManagementError') return invalid('$.name', 'invalid_error_name');
  if (typeof value.code !== 'string' || !codes.includes(value.code as BackupManagementErrorCode)) {
    return invalid('$.code', 'invalid_management_error_code');
  }
  if (typeof value.retryable !== 'boolean') return invalid('$.retryable', 'invalid_boolean');
  if (typeof value.message !== 'string') return invalid('$.message', 'invalid_job_message');
  return success({
    name: 'BackupManagementError',
    code: value.code as BackupManagementErrorCode,
    retryable: value.retryable,
    message: sanitizeBackupJobMessage(value.message),
  });
}

export function validateStagedBackupUpload(value: unknown): ContractValidation<StagedBackupUpload> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'idempotencyKey', 'originalFilename', 'sizeBytes', 'sha256', 'contentType',
  ])) return invalid('
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'maxBackupSets', 'maxAgeDays', 'maxBytes'])) {
    return invalid('$', 'invalid_retention_policy');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');

  const limits: Array<[string, unknown, number, number]> = [
    ['maxBackupSets', value.maxBackupSets, 1, 365],
    ['maxAgeDays', value.maxAgeDays, 1, 3650],
    ['maxBytes', value.maxBytes, 1, Number.MAX_SAFE_INTEGER],
  ];
  for (const [key, limit, minimum, maximum] of limits) {
    if (limit === undefined) continue;
    if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < minimum || limit > maximum) {
      return invalid('$.' + key, 'invalid_retention_limit');
    }
  }

  if (
    value.enabled
    && value.maxBackupSets === undefined
    && value.maxAgeDays === undefined
    && value.maxBytes === undefined
  ) {
    return invalid('$', 'retention_limit_required');
  }

  return success({
    enabled: value.enabled,
    ...(value.maxBackupSets === undefined ? {} : { maxBackupSets: value.maxBackupSets as number }),
    ...(value.maxAgeDays === undefined ? {} : { maxAgeDays: value.maxAgeDays as number }),
    ...(value.maxBytes === undefined ? {} : { maxBytes: value.maxBytes as number }),
  });
}

export function validateBackupScheduleInput(value: unknown): ContractValidation<BackupScheduleInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'intervalHours', 'timeZone', 'scope', 'retention'])) {
    return invalid('$', 'invalid_backup_schedule');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');
  if (
    typeof value.intervalHours !== 'number'
    || !Number.isInteger(value.intervalHours)
    || value.intervalHours < 1
    || value.intervalHours > 720
  ) {
    return invalid('$.intervalHours', 'invalid_interval');
  }
  if (!validateIanaTimeZone(value.timeZone)) return invalid('$.timeZone', 'invalid_time_zone');
  if (value.scope !== 'database' && value.scope !== 'recovery-set') return invalid('$.scope', 'invalid_backup_scope');
  const retention = validateRetentionPolicy(value.retention);
  if (!retention.ok) {
    return {
      ok: false,
      issues: retention.issues.map((issue) => ({
        ...issue,
        path: '$.retention' + (issue.path === '$' ? '' : issue.path.slice(1)),
      })),
    };
  }
  return success({
    enabled: value.enabled,
    intervalHours: value.intervalHours,
    timeZone: value.timeZone,
    scope: value.scope as RecoveryBackupScope,
    retention: retention.value,
  });
}

export function isAllowedBackupJobTransition(
  from: BackupJobState,
  to: BackupJobState,
): boolean {
  const transitions: Record<BackupJobState, readonly BackupJobState[]> = {
    queued: ['running', 'failed', 'cancelled'],
    running: ['verifying', 'completed', 'failed', 'cancelled'],
    verifying: ['completed', 'failed', 'cancelled'],
    completed: [],
    failed: [],
    cancelled: [],
  };
  return transitions[from]?.includes(to) ?? false;
}

export function createDeterminateProgress(
  completedUnits: number,
  totalUnits: number,
): ContractValidation<BackupJobProgress> {
  if (!Number.isSafeInteger(completedUnits) || completedUnits < 0) {
    return invalid('$.completedUnits', 'invalid_completed_units');
  }
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) {
    return invalid('$.totalUnits', 'invalid_total_units');
  }
  if (completedUnits > totalUnits) return invalid('$.completedUnits', 'completed_exceeds_total');
  return success({ kind: 'determinate', completedUnits, totalUnits });
}

export function validateBackupJobProgress(value: unknown): ContractValidation<BackupJobProgress> {
  if (!isRecord(value)) return invalid('$', 'invalid_progress');
  if (value.kind === 'indeterminate') {
    return hasOnlyKeys(value, ['kind']) ? success({ kind: 'indeterminate' }) : invalid('$', 'unknown_progress_field');
  }
  if (value.kind !== 'determinate' || !hasOnlyKeys(value, ['kind', 'completedUnits', 'totalUnits'])) {
    return invalid('$', 'invalid_progress');
  }
  return createDeterminateProgress(value.completedUnits as number, value.totalUnits as number);
}

export function sanitizeBackupJobMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/(password|passwd|secret|token|api[_ -]?key|private[_ -]?key|credential)\b\s*[:=]\s*[^\s;,]+/gi, '$1=[redacted]')
    .replace(/\b(?:[A-Za-z]:\\|\/)(?:[^\\/\s]+[\\/])+[^\s;,)]*/g, '[path]')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

function isValidProgress(value: unknown): value is BackupJobProgress {
  return validateBackupJobProgress(value).ok;
}

export function validateBackupJob(value: unknown): ContractValidation<BackupJob> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'operation', 'state', 'createdAtUtc', 'startedAtUtc', 'finishedAtUtc',
    'phase', 'progress', 'message', 'failureCode',
  ])) return invalid('$', 'invalid_backup_job');

  if (!isSafeJobId(value.id)) return invalid('$.id', 'invalid_job_id');
  if (!['backup', 'verify', 'upload', 'delete'].includes(String(value.operation))) {
    return invalid('$.operation', 'invalid_operation');
  }
  if (!BACKUP_JOB_STATES.includes(value.state as BackupJobState)) return invalid('$.state', 'invalid_job_state');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.startedAtUtc !== undefined && !isValidUtcTimestamp(value.startedAtUtc)) {
    return invalid('$.startedAtUtc', 'invalid_utc_timestamp');
  }
  if (value.finishedAtUtc !== undefined && !isValidUtcTimestamp(value.finishedAtUtc)) {
    return invalid('$.finishedAtUtc', 'invalid_utc_timestamp');
  }
  const created = new Date(value.createdAtUtc).getTime();
  const started = value.startedAtUtc === undefined ? null : new Date(value.startedAtUtc).getTime();
  const finished = value.finishedAtUtc === undefined ? null : new Date(value.finishedAtUtc).getTime();
  if (started !== null && started < created) return invalid('$.startedAtUtc', 'timestamp_before_created');
  if (finished !== null && (started === null || finished < started)) return invalid('$.finishedAtUtc', 'timestamp_before_started');
  if (value.state === 'queued' && (started !== null || finished !== null)) return invalid('$.state', 'queued_job_has_started');
  if (value.state === 'running' || value.state === 'verifying') {
    if (started === null || finished !== null) return invalid('$.state', 'invalid_active_job_timestamps');
  }
  if (['completed', 'failed', 'cancelled'].includes(String(value.state)) && (started === null || finished === null)) {
    return invalid('$.state', 'terminal_job_missing_timestamps');
  }
  if (!isSafeText(value.phase, 64) || !/^[a-z][a-z0-9_-]*$/.test(value.phase)) return invalid('$.phase', 'invalid_job_phase');
  const progress = validateBackupJobProgress(value.progress);
  if (!progress.ok) return invalid('$.progress', 'invalid_job_progress');
  if (value.message !== undefined && typeof value.message !== 'string') return invalid('$.message', 'invalid_job_message');
  if (value.failureCode !== undefined && (typeof value.failureCode !== 'string' || !SAFE_REASON_CODE.test(value.failureCode))) {
    return invalid('$.failureCode', 'invalid_failure_code');
  }
  if (value.state === 'failed' && !value.failureCode) return invalid('$.failureCode', 'failure_code_required');
  if (value.state !== 'failed' && value.failureCode !== undefined) return invalid('$.failureCode', 'unexpected_failure_code');

  return success({
    id: value.id,
    operation: value.operation as BackupJobOperation,
    state: value.state as BackupJobState,
    createdAtUtc: value.createdAtUtc,
    ...(value.startedAtUtc === undefined ? {} : { startedAtUtc: value.startedAtUtc }),
    ...(value.finishedAtUtc === undefined ? {} : { finishedAtUtc: value.finishedAtUtc }),
    phase: value.phase,
    progress: progress.value,
    ...(value.message === undefined ? {} : { message: sanitizeBackupJobMessage(value.message) }),
    ...(value.failureCode === undefined ? {} : { failureCode: value.failureCode }),
  });
}

function validateRestoreTest(value: unknown): value is BackupRestoreTestEvidence {
  if (!isRecord(value) || !hasOnlyKeys(value, ['state', 'lastTestedAtUtc', 'failureCode'])) return false;
  if (!RESTORE_TEST_STATE_SET.has(String(value.state))) return false;
  if (value.state === 'not-tested') {
    return value.lastTestedAtUtc === null && value.failureCode === null;
  }
  if (!isValidUtcTimestamp(value.lastTestedAtUtc)) return false;
  if (value.state === 'passed') return value.failureCode === null;
  return typeof value.failureCode === 'string' && SAFE_REASON_CODE.test(value.failureCode);
}

export function validateBackupSummary(value: unknown): ContractValidation<BackupSummary> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'createdAtUtc', 'type', 'origin', 'sourceProvenance', 'formatVersion',
    'folioVersion', 'databaseVersion', 'schemaVersion', 'sizeBytes', 'status',
    'integrityState', 'restoreTest', 'compatibility', 'components',
  ])) return invalid('$', 'invalid_backup_summary');
  if (!isSafeBackupId(value.id)) return invalid('$.id', 'invalid_backup_id');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.type !== 'database' && value.type !== 'recovery-set') return invalid('$.type', 'invalid_backup_type');
  if (!ORIGIN_SET.has(String(value.origin))) return invalid('$.origin', 'invalid_backup_origin');
  if (!SOURCE_PROVENANCE_SET.has(String(value.sourceProvenance))) return invalid('$.sourceProvenance', 'invalid_source_provenance');
  if (value.formatVersion !== 1 && value.formatVersion !== 2) return invalid('$.formatVersion', 'invalid_format_version');
  const versionFields: Array<[string, unknown]> = [
    ['folioVersion', value.folioVersion],
    ['databaseVersion', value.databaseVersion],
    ['schemaVersion', value.schemaVersion],
  ];
  for (const [key, field] of versionFields) {
    if (!isSafeText(field, 128)) return invalid('$.' + key, 'invalid_version');
  }
  if (typeof value.sizeBytes !== 'number' || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes <= 0) {
    return invalid('$.sizeBytes', 'invalid_size');
  }
  if (!SUMMARY_STATUS_SET.has(String(value.status))) return invalid('$.status', 'invalid_backup_status');
  if (!INTEGRITY_STATE_SET.has(String(value.integrityState))) return invalid('$.integrityState', 'invalid_integrity_state');
  if (value.status === 'verified' && value.integrityState !== 'verified') return invalid('$.status', 'verified_status_requires_verified_integrity');
  if (!validateRestoreTest(value.restoreTest)) return invalid('$.restoreTest', 'invalid_restore_test_evidence');
  if (!isRecord(value.compatibility) || !hasOnlyKeys(value.compatibility, ['state', 'reasonCodes'])) {
    return invalid('$.compatibility', 'invalid_compatibility');
  }
  if (!['compatible', 'incompatible', 'unknown'].includes(String(value.compatibility.state))) {
    return invalid('$.compatibility.state', 'invalid_compatibility_state');
  }
  if (!Array.isArray(value.compatibility.reasonCodes) || value.compatibility.reasonCodes.some((code) => (
    typeof code !== 'string' || !SAFE_REASON_CODE.test(code)
  ))) return invalid('$.compatibility.reasonCodes', 'invalid_compatibility_reason_codes');
  if (!Array.isArray(value.components) || value.components.length === 0 || value.components.length > 8) {
    return invalid('$.components', 'invalid_component_count');
  }
  const seenKinds = new Set<string>();
  const components: BackupComponentSummary[] = [];
  for (const [index, component] of value.components.entries()) {
    const componentPath = '$.components[' + index + ']';
    if (!isRecord(component) || !hasOnlyKeys(component, ['kind', 'archiveFilename', 'sizeBytes', 'encryption'])) {
      return invalid(componentPath, 'invalid_component');
    }
    if (!COMPONENT_KIND_SET.has(String(component.kind))) return invalid(componentPath + '.kind', 'unsupported_component');
    if (seenKinds.has(String(component.kind))) return invalid('$.components', 'duplicate_component');
    seenKinds.add(String(component.kind));
    if (!isSafeFilename(component.archiveFilename)) return invalid(componentPath + '.archiveFilename', 'unsafe_filename');
    if (typeof component.sizeBytes !== 'number' || !Number.isSafeInteger(component.sizeBytes) || component.sizeBytes <= 0) {
      return invalid(componentPath + '.sizeBytes', 'invalid_component_size');
    }
    if (component.encryption !== 'age' && component.encryption !== 'none') {
      return invalid(componentPath + '.encryption', 'invalid_component_encryption');
    }
    components.push({
      kind: component.kind as RecoveryComponentKind,
      archiveFilename: component.archiveFilename,
      sizeBytes: component.sizeBytes,
      encryption: component.encryption,
    });
  }

  return success({
    id: value.id,
    createdAtUtc: value.createdAtUtc,
    type: value.type,
    origin: value.origin as RecoveryBackupOrigin,
    sourceProvenance: value.sourceProvenance as BackupSourceProvenance,
    formatVersion: value.formatVersion,
    folioVersion: value.folioVersion,
    databaseVersion: value.databaseVersion,
    schemaVersion: value.schemaVersion,
    sizeBytes: value.sizeBytes,
    status: value.status as BackupSummaryStatus,
    integrityState: value.integrityState as BackupIntegrityState,
    restoreTest: value.restoreTest,
    compatibility: {
      state: value.compatibility.state as BackupCompatibilityState,
      reasonCodes: [...value.compatibility.reasonCodes] as string[],
    },
    components,
  });
}
, 'invalid_staged_upload');
  if (!isSafeIdempotencyKey(value.idempotencyKey)) return invalid('$.idempotencyKey', 'invalid_idempotency_key');
  if (!isSafeFilename(value.originalFilename)) return invalid('$.originalFilename', 'unsafe_filename');
  if (typeof value.sizeBytes !== 'number' || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes <= 0) {
    return invalid('$.sizeBytes', 'invalid_size');
  }
  if (typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)) return invalid('$.sha256', 'invalid_sha256');
  if (value.contentType !== 'application/x-tar') return invalid('$.contentType', 'unsupported_content_type');
  return success({
    idempotencyKey: value.idempotencyKey,
    originalFilename: value.originalFilename,
    sizeBytes: value.sizeBytes,
    sha256: value.sha256,
    contentType: 'application/x-tar',
  });
}

function validateRetentionPreviewItem(value: unknown, path: string): ContractValidation<RetentionPreviewItem> {
  if (!isRecord(value) || !hasOnlyKeys(value, ['backupId', 'sizeBytes', 'reasonCode'])) {
    return invalid(path, 'invalid_retention_preview_item');
  }
  if (!isSafeBackupId(value.backupId)) return invalid(path + '.backupId', 'invalid_backup_id');
  if (typeof value.sizeBytes !== 'number' || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes <= 0) {
    return invalid(path + '.sizeBytes', 'invalid_size');
  }
  if (typeof value.reasonCode !== 'string' || !SAFE_REASON_CODE.test(value.reasonCode)) {
    return invalid(path + '.reasonCode', 'invalid_reason_code');
  }
  return success({
    backupId: value.backupId,
    sizeBytes: value.sizeBytes,
    reasonCode: value.reasonCode,
  });
}

export function validateRetentionPreview(value: unknown): ContractValidation<RetentionPreview> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'evaluatedAtUtc', 'policy', 'eligible', 'protected', 'estimatedReclaimedBytes',
  ])) return invalid('
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'maxBackupSets', 'maxAgeDays', 'maxBytes'])) {
    return invalid('$', 'invalid_retention_policy');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');

  const limits: Array<[string, unknown, number, number]> = [
    ['maxBackupSets', value.maxBackupSets, 1, 365],
    ['maxAgeDays', value.maxAgeDays, 1, 3650],
    ['maxBytes', value.maxBytes, 1, Number.MAX_SAFE_INTEGER],
  ];
  for (const [key, limit, minimum, maximum] of limits) {
    if (limit === undefined) continue;
    if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < minimum || limit > maximum) {
      return invalid('$.' + key, 'invalid_retention_limit');
    }
  }

  if (
    value.enabled
    && value.maxBackupSets === undefined
    && value.maxAgeDays === undefined
    && value.maxBytes === undefined
  ) {
    return invalid('$', 'retention_limit_required');
  }

  return success({
    enabled: value.enabled,
    ...(value.maxBackupSets === undefined ? {} : { maxBackupSets: value.maxBackupSets as number }),
    ...(value.maxAgeDays === undefined ? {} : { maxAgeDays: value.maxAgeDays as number }),
    ...(value.maxBytes === undefined ? {} : { maxBytes: value.maxBytes as number }),
  });
}

export function validateBackupScheduleInput(value: unknown): ContractValidation<BackupScheduleInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'intervalHours', 'timeZone', 'scope', 'retention'])) {
    return invalid('$', 'invalid_backup_schedule');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');
  if (
    typeof value.intervalHours !== 'number'
    || !Number.isInteger(value.intervalHours)
    || value.intervalHours < 1
    || value.intervalHours > 720
  ) {
    return invalid('$.intervalHours', 'invalid_interval');
  }
  if (!validateIanaTimeZone(value.timeZone)) return invalid('$.timeZone', 'invalid_time_zone');
  if (value.scope !== 'database' && value.scope !== 'recovery-set') return invalid('$.scope', 'invalid_backup_scope');
  const retention = validateRetentionPolicy(value.retention);
  if (!retention.ok) {
    return {
      ok: false,
      issues: retention.issues.map((issue) => ({
        ...issue,
        path: '$.retention' + (issue.path === '$' ? '' : issue.path.slice(1)),
      })),
    };
  }
  return success({
    enabled: value.enabled,
    intervalHours: value.intervalHours,
    timeZone: value.timeZone,
    scope: value.scope as RecoveryBackupScope,
    retention: retention.value,
  });
}

export function isAllowedBackupJobTransition(
  from: BackupJobState,
  to: BackupJobState,
): boolean {
  const transitions: Record<BackupJobState, readonly BackupJobState[]> = {
    queued: ['running', 'failed', 'cancelled'],
    running: ['verifying', 'completed', 'failed', 'cancelled'],
    verifying: ['completed', 'failed', 'cancelled'],
    completed: [],
    failed: [],
    cancelled: [],
  };
  return transitions[from]?.includes(to) ?? false;
}

export function createDeterminateProgress(
  completedUnits: number,
  totalUnits: number,
): ContractValidation<BackupJobProgress> {
  if (!Number.isSafeInteger(completedUnits) || completedUnits < 0) {
    return invalid('$.completedUnits', 'invalid_completed_units');
  }
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) {
    return invalid('$.totalUnits', 'invalid_total_units');
  }
  if (completedUnits > totalUnits) return invalid('$.completedUnits', 'completed_exceeds_total');
  return success({ kind: 'determinate', completedUnits, totalUnits });
}

export function validateBackupJobProgress(value: unknown): ContractValidation<BackupJobProgress> {
  if (!isRecord(value)) return invalid('$', 'invalid_progress');
  if (value.kind === 'indeterminate') {
    return hasOnlyKeys(value, ['kind']) ? success({ kind: 'indeterminate' }) : invalid('$', 'unknown_progress_field');
  }
  if (value.kind !== 'determinate' || !hasOnlyKeys(value, ['kind', 'completedUnits', 'totalUnits'])) {
    return invalid('$', 'invalid_progress');
  }
  return createDeterminateProgress(value.completedUnits as number, value.totalUnits as number);
}

export function sanitizeBackupJobMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/(password|passwd|secret|token|api[_ -]?key|private[_ -]?key|credential)\b\s*[:=]\s*[^\s;,]+/gi, '$1=[redacted]')
    .replace(/\b(?:[A-Za-z]:\\|\/)(?:[^\\/\s]+[\\/])+[^\s;,)]*/g, '[path]')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

function isValidProgress(value: unknown): value is BackupJobProgress {
  return validateBackupJobProgress(value).ok;
}

export function validateBackupJob(value: unknown): ContractValidation<BackupJob> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'operation', 'state', 'createdAtUtc', 'startedAtUtc', 'finishedAtUtc',
    'phase', 'progress', 'message', 'failureCode',
  ])) return invalid('$', 'invalid_backup_job');

  if (!isSafeJobId(value.id)) return invalid('$.id', 'invalid_job_id');
  if (!['backup', 'verify', 'upload', 'delete'].includes(String(value.operation))) {
    return invalid('$.operation', 'invalid_operation');
  }
  if (!BACKUP_JOB_STATES.includes(value.state as BackupJobState)) return invalid('$.state', 'invalid_job_state');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.startedAtUtc !== undefined && !isValidUtcTimestamp(value.startedAtUtc)) {
    return invalid('$.startedAtUtc', 'invalid_utc_timestamp');
  }
  if (value.finishedAtUtc !== undefined && !isValidUtcTimestamp(value.finishedAtUtc)) {
    return invalid('$.finishedAtUtc', 'invalid_utc_timestamp');
  }
  const created = new Date(value.createdAtUtc).getTime();
  const started = value.startedAtUtc === undefined ? null : new Date(value.startedAtUtc).getTime();
  const finished = value.finishedAtUtc === undefined ? null : new Date(value.finishedAtUtc).getTime();
  if (started !== null && started < created) return invalid('$.startedAtUtc', 'timestamp_before_created');
  if (finished !== null && (started === null || finished < started)) return invalid('$.finishedAtUtc', 'timestamp_before_started');
  if (value.state === 'queued' && (started !== null || finished !== null)) return invalid('$.state', 'queued_job_has_started');
  if (value.state === 'running' || value.state === 'verifying') {
    if (started === null || finished !== null) return invalid('$.state', 'invalid_active_job_timestamps');
  }
  if (['completed', 'failed', 'cancelled'].includes(String(value.state)) && (started === null || finished === null)) {
    return invalid('$.state', 'terminal_job_missing_timestamps');
  }
  if (!isSafeText(value.phase, 64) || !/^[a-z][a-z0-9_-]*$/.test(value.phase)) return invalid('$.phase', 'invalid_job_phase');
  const progress = validateBackupJobProgress(value.progress);
  if (!progress.ok) return invalid('$.progress', 'invalid_job_progress');
  if (value.message !== undefined && typeof value.message !== 'string') return invalid('$.message', 'invalid_job_message');
  if (value.failureCode !== undefined && (typeof value.failureCode !== 'string' || !SAFE_REASON_CODE.test(value.failureCode))) {
    return invalid('$.failureCode', 'invalid_failure_code');
  }
  if (value.state === 'failed' && !value.failureCode) return invalid('$.failureCode', 'failure_code_required');
  if (value.state !== 'failed' && value.failureCode !== undefined) return invalid('$.failureCode', 'unexpected_failure_code');

  return success({
    id: value.id,
    operation: value.operation as BackupJobOperation,
    state: value.state as BackupJobState,
    createdAtUtc: value.createdAtUtc,
    ...(value.startedAtUtc === undefined ? {} : { startedAtUtc: value.startedAtUtc }),
    ...(value.finishedAtUtc === undefined ? {} : { finishedAtUtc: value.finishedAtUtc }),
    phase: value.phase,
    progress: progress.value,
    ...(value.message === undefined ? {} : { message: sanitizeBackupJobMessage(value.message) }),
    ...(value.failureCode === undefined ? {} : { failureCode: value.failureCode }),
  });
}

function validateRestoreTest(value: unknown): value is BackupRestoreTestEvidence {
  if (!isRecord(value) || !hasOnlyKeys(value, ['state', 'lastTestedAtUtc', 'failureCode'])) return false;
  if (!RESTORE_TEST_STATE_SET.has(String(value.state))) return false;
  if (value.state === 'not-tested') {
    return value.lastTestedAtUtc === null && value.failureCode === null;
  }
  if (!isValidUtcTimestamp(value.lastTestedAtUtc)) return false;
  if (value.state === 'passed') return value.failureCode === null;
  return typeof value.failureCode === 'string' && SAFE_REASON_CODE.test(value.failureCode);
}

export function validateBackupSummary(value: unknown): ContractValidation<BackupSummary> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'createdAtUtc', 'type', 'origin', 'sourceProvenance', 'formatVersion',
    'folioVersion', 'databaseVersion', 'schemaVersion', 'sizeBytes', 'status',
    'integrityState', 'restoreTest', 'compatibility', 'components',
  ])) return invalid('$', 'invalid_backup_summary');
  if (!isSafeBackupId(value.id)) return invalid('$.id', 'invalid_backup_id');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.type !== 'database' && value.type !== 'recovery-set') return invalid('$.type', 'invalid_backup_type');
  if (!ORIGIN_SET.has(String(value.origin))) return invalid('$.origin', 'invalid_backup_origin');
  if (!SOURCE_PROVENANCE_SET.has(String(value.sourceProvenance))) return invalid('$.sourceProvenance', 'invalid_source_provenance');
  if (value.formatVersion !== 1 && value.formatVersion !== 2) return invalid('$.formatVersion', 'invalid_format_version');
  const versionFields: Array<[string, unknown]> = [
    ['folioVersion', value.folioVersion],
    ['databaseVersion', value.databaseVersion],
    ['schemaVersion', value.schemaVersion],
  ];
  for (const [key, field] of versionFields) {
    if (!isSafeText(field, 128)) return invalid('$.' + key, 'invalid_version');
  }
  if (typeof value.sizeBytes !== 'number' || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes <= 0) {
    return invalid('$.sizeBytes', 'invalid_size');
  }
  if (!SUMMARY_STATUS_SET.has(String(value.status))) return invalid('$.status', 'invalid_backup_status');
  if (!INTEGRITY_STATE_SET.has(String(value.integrityState))) return invalid('$.integrityState', 'invalid_integrity_state');
  if (value.status === 'verified' && value.integrityState !== 'verified') return invalid('$.status', 'verified_status_requires_verified_integrity');
  if (!validateRestoreTest(value.restoreTest)) return invalid('$.restoreTest', 'invalid_restore_test_evidence');
  if (!isRecord(value.compatibility) || !hasOnlyKeys(value.compatibility, ['state', 'reasonCodes'])) {
    return invalid('$.compatibility', 'invalid_compatibility');
  }
  if (!['compatible', 'incompatible', 'unknown'].includes(String(value.compatibility.state))) {
    return invalid('$.compatibility.state', 'invalid_compatibility_state');
  }
  if (!Array.isArray(value.compatibility.reasonCodes) || value.compatibility.reasonCodes.some((code) => (
    typeof code !== 'string' || !SAFE_REASON_CODE.test(code)
  ))) return invalid('$.compatibility.reasonCodes', 'invalid_compatibility_reason_codes');
  if (!Array.isArray(value.components) || value.components.length === 0 || value.components.length > 8) {
    return invalid('$.components', 'invalid_component_count');
  }
  const seenKinds = new Set<string>();
  const components: BackupComponentSummary[] = [];
  for (const [index, component] of value.components.entries()) {
    const componentPath = '$.components[' + index + ']';
    if (!isRecord(component) || !hasOnlyKeys(component, ['kind', 'archiveFilename', 'sizeBytes', 'encryption'])) {
      return invalid(componentPath, 'invalid_component');
    }
    if (!COMPONENT_KIND_SET.has(String(component.kind))) return invalid(componentPath + '.kind', 'unsupported_component');
    if (seenKinds.has(String(component.kind))) return invalid('$.components', 'duplicate_component');
    seenKinds.add(String(component.kind));
    if (!isSafeFilename(component.archiveFilename)) return invalid(componentPath + '.archiveFilename', 'unsafe_filename');
    if (typeof component.sizeBytes !== 'number' || !Number.isSafeInteger(component.sizeBytes) || component.sizeBytes <= 0) {
      return invalid(componentPath + '.sizeBytes', 'invalid_component_size');
    }
    if (component.encryption !== 'age' && component.encryption !== 'none') {
      return invalid(componentPath + '.encryption', 'invalid_component_encryption');
    }
    components.push({
      kind: component.kind as RecoveryComponentKind,
      archiveFilename: component.archiveFilename,
      sizeBytes: component.sizeBytes,
      encryption: component.encryption,
    });
  }

  return success({
    id: value.id,
    createdAtUtc: value.createdAtUtc,
    type: value.type,
    origin: value.origin as RecoveryBackupOrigin,
    sourceProvenance: value.sourceProvenance as BackupSourceProvenance,
    formatVersion: value.formatVersion,
    folioVersion: value.folioVersion,
    databaseVersion: value.databaseVersion,
    schemaVersion: value.schemaVersion,
    sizeBytes: value.sizeBytes,
    status: value.status as BackupSummaryStatus,
    integrityState: value.integrityState as BackupIntegrityState,
    restoreTest: value.restoreTest,
    compatibility: {
      state: value.compatibility.state as BackupCompatibilityState,
      reasonCodes: [...value.compatibility.reasonCodes] as string[],
    },
    components,
  });
}
, 'invalid_retention_preview');
  if (!isValidUtcTimestamp(value.evaluatedAtUtc)) return invalid('$.evaluatedAtUtc', 'invalid_utc_timestamp');
  const policy = validateRetentionPolicy(value.policy);
  if (!policy.ok) return { ok: false, issues: policy.issues.map((issue) => ({
    ...issue,
    path: '$.policy' + (issue.path === '
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'maxBackupSets', 'maxAgeDays', 'maxBytes'])) {
    return invalid('$', 'invalid_retention_policy');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');

  const limits: Array<[string, unknown, number, number]> = [
    ['maxBackupSets', value.maxBackupSets, 1, 365],
    ['maxAgeDays', value.maxAgeDays, 1, 3650],
    ['maxBytes', value.maxBytes, 1, Number.MAX_SAFE_INTEGER],
  ];
  for (const [key, limit, minimum, maximum] of limits) {
    if (limit === undefined) continue;
    if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < minimum || limit > maximum) {
      return invalid('$.' + key, 'invalid_retention_limit');
    }
  }

  if (
    value.enabled
    && value.maxBackupSets === undefined
    && value.maxAgeDays === undefined
    && value.maxBytes === undefined
  ) {
    return invalid('$', 'retention_limit_required');
  }

  return success({
    enabled: value.enabled,
    ...(value.maxBackupSets === undefined ? {} : { maxBackupSets: value.maxBackupSets as number }),
    ...(value.maxAgeDays === undefined ? {} : { maxAgeDays: value.maxAgeDays as number }),
    ...(value.maxBytes === undefined ? {} : { maxBytes: value.maxBytes as number }),
  });
}

export function validateBackupScheduleInput(value: unknown): ContractValidation<BackupScheduleInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'intervalHours', 'timeZone', 'scope', 'retention'])) {
    return invalid('$', 'invalid_backup_schedule');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');
  if (
    typeof value.intervalHours !== 'number'
    || !Number.isInteger(value.intervalHours)
    || value.intervalHours < 1
    || value.intervalHours > 720
  ) {
    return invalid('$.intervalHours', 'invalid_interval');
  }
  if (!validateIanaTimeZone(value.timeZone)) return invalid('$.timeZone', 'invalid_time_zone');
  if (value.scope !== 'database' && value.scope !== 'recovery-set') return invalid('$.scope', 'invalid_backup_scope');
  const retention = validateRetentionPolicy(value.retention);
  if (!retention.ok) {
    return {
      ok: false,
      issues: retention.issues.map((issue) => ({
        ...issue,
        path: '$.retention' + (issue.path === '$' ? '' : issue.path.slice(1)),
      })),
    };
  }
  return success({
    enabled: value.enabled,
    intervalHours: value.intervalHours,
    timeZone: value.timeZone,
    scope: value.scope as RecoveryBackupScope,
    retention: retention.value,
  });
}

export function isAllowedBackupJobTransition(
  from: BackupJobState,
  to: BackupJobState,
): boolean {
  const transitions: Record<BackupJobState, readonly BackupJobState[]> = {
    queued: ['running', 'failed', 'cancelled'],
    running: ['verifying', 'completed', 'failed', 'cancelled'],
    verifying: ['completed', 'failed', 'cancelled'],
    completed: [],
    failed: [],
    cancelled: [],
  };
  return transitions[from]?.includes(to) ?? false;
}

export function createDeterminateProgress(
  completedUnits: number,
  totalUnits: number,
): ContractValidation<BackupJobProgress> {
  if (!Number.isSafeInteger(completedUnits) || completedUnits < 0) {
    return invalid('$.completedUnits', 'invalid_completed_units');
  }
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) {
    return invalid('$.totalUnits', 'invalid_total_units');
  }
  if (completedUnits > totalUnits) return invalid('$.completedUnits', 'completed_exceeds_total');
  return success({ kind: 'determinate', completedUnits, totalUnits });
}

export function validateBackupJobProgress(value: unknown): ContractValidation<BackupJobProgress> {
  if (!isRecord(value)) return invalid('$', 'invalid_progress');
  if (value.kind === 'indeterminate') {
    return hasOnlyKeys(value, ['kind']) ? success({ kind: 'indeterminate' }) : invalid('$', 'unknown_progress_field');
  }
  if (value.kind !== 'determinate' || !hasOnlyKeys(value, ['kind', 'completedUnits', 'totalUnits'])) {
    return invalid('$', 'invalid_progress');
  }
  return createDeterminateProgress(value.completedUnits as number, value.totalUnits as number);
}

export function sanitizeBackupJobMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/(password|passwd|secret|token|api[_ -]?key|private[_ -]?key|credential)\b\s*[:=]\s*[^\s;,]+/gi, '$1=[redacted]')
    .replace(/\b(?:[A-Za-z]:\\|\/)(?:[^\\/\s]+[\\/])+[^\s;,)]*/g, '[path]')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

function isValidProgress(value: unknown): value is BackupJobProgress {
  return validateBackupJobProgress(value).ok;
}

export function validateBackupJob(value: unknown): ContractValidation<BackupJob> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'operation', 'state', 'createdAtUtc', 'startedAtUtc', 'finishedAtUtc',
    'phase', 'progress', 'message', 'failureCode',
  ])) return invalid('$', 'invalid_backup_job');

  if (!isSafeJobId(value.id)) return invalid('$.id', 'invalid_job_id');
  if (!['backup', 'verify', 'upload', 'delete'].includes(String(value.operation))) {
    return invalid('$.operation', 'invalid_operation');
  }
  if (!BACKUP_JOB_STATES.includes(value.state as BackupJobState)) return invalid('$.state', 'invalid_job_state');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.startedAtUtc !== undefined && !isValidUtcTimestamp(value.startedAtUtc)) {
    return invalid('$.startedAtUtc', 'invalid_utc_timestamp');
  }
  if (value.finishedAtUtc !== undefined && !isValidUtcTimestamp(value.finishedAtUtc)) {
    return invalid('$.finishedAtUtc', 'invalid_utc_timestamp');
  }
  const created = new Date(value.createdAtUtc).getTime();
  const started = value.startedAtUtc === undefined ? null : new Date(value.startedAtUtc).getTime();
  const finished = value.finishedAtUtc === undefined ? null : new Date(value.finishedAtUtc).getTime();
  if (started !== null && started < created) return invalid('$.startedAtUtc', 'timestamp_before_created');
  if (finished !== null && (started === null || finished < started)) return invalid('$.finishedAtUtc', 'timestamp_before_started');
  if (value.state === 'queued' && (started !== null || finished !== null)) return invalid('$.state', 'queued_job_has_started');
  if (value.state === 'running' || value.state === 'verifying') {
    if (started === null || finished !== null) return invalid('$.state', 'invalid_active_job_timestamps');
  }
  if (['completed', 'failed', 'cancelled'].includes(String(value.state)) && (started === null || finished === null)) {
    return invalid('$.state', 'terminal_job_missing_timestamps');
  }
  if (!isSafeText(value.phase, 64) || !/^[a-z][a-z0-9_-]*$/.test(value.phase)) return invalid('$.phase', 'invalid_job_phase');
  const progress = validateBackupJobProgress(value.progress);
  if (!progress.ok) return invalid('$.progress', 'invalid_job_progress');
  if (value.message !== undefined && typeof value.message !== 'string') return invalid('$.message', 'invalid_job_message');
  if (value.failureCode !== undefined && (typeof value.failureCode !== 'string' || !SAFE_REASON_CODE.test(value.failureCode))) {
    return invalid('$.failureCode', 'invalid_failure_code');
  }
  if (value.state === 'failed' && !value.failureCode) return invalid('$.failureCode', 'failure_code_required');
  if (value.state !== 'failed' && value.failureCode !== undefined) return invalid('$.failureCode', 'unexpected_failure_code');

  return success({
    id: value.id,
    operation: value.operation as BackupJobOperation,
    state: value.state as BackupJobState,
    createdAtUtc: value.createdAtUtc,
    ...(value.startedAtUtc === undefined ? {} : { startedAtUtc: value.startedAtUtc }),
    ...(value.finishedAtUtc === undefined ? {} : { finishedAtUtc: value.finishedAtUtc }),
    phase: value.phase,
    progress: progress.value,
    ...(value.message === undefined ? {} : { message: sanitizeBackupJobMessage(value.message) }),
    ...(value.failureCode === undefined ? {} : { failureCode: value.failureCode }),
  });
}

function validateRestoreTest(value: unknown): value is BackupRestoreTestEvidence {
  if (!isRecord(value) || !hasOnlyKeys(value, ['state', 'lastTestedAtUtc', 'failureCode'])) return false;
  if (!RESTORE_TEST_STATE_SET.has(String(value.state))) return false;
  if (value.state === 'not-tested') {
    return value.lastTestedAtUtc === null && value.failureCode === null;
  }
  if (!isValidUtcTimestamp(value.lastTestedAtUtc)) return false;
  if (value.state === 'passed') return value.failureCode === null;
  return typeof value.failureCode === 'string' && SAFE_REASON_CODE.test(value.failureCode);
}

export function validateBackupSummary(value: unknown): ContractValidation<BackupSummary> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'createdAtUtc', 'type', 'origin', 'sourceProvenance', 'formatVersion',
    'folioVersion', 'databaseVersion', 'schemaVersion', 'sizeBytes', 'status',
    'integrityState', 'restoreTest', 'compatibility', 'components',
  ])) return invalid('$', 'invalid_backup_summary');
  if (!isSafeBackupId(value.id)) return invalid('$.id', 'invalid_backup_id');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.type !== 'database' && value.type !== 'recovery-set') return invalid('$.type', 'invalid_backup_type');
  if (!ORIGIN_SET.has(String(value.origin))) return invalid('$.origin', 'invalid_backup_origin');
  if (!SOURCE_PROVENANCE_SET.has(String(value.sourceProvenance))) return invalid('$.sourceProvenance', 'invalid_source_provenance');
  if (value.formatVersion !== 1 && value.formatVersion !== 2) return invalid('$.formatVersion', 'invalid_format_version');
  const versionFields: Array<[string, unknown]> = [
    ['folioVersion', value.folioVersion],
    ['databaseVersion', value.databaseVersion],
    ['schemaVersion', value.schemaVersion],
  ];
  for (const [key, field] of versionFields) {
    if (!isSafeText(field, 128)) return invalid('$.' + key, 'invalid_version');
  }
  if (typeof value.sizeBytes !== 'number' || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes <= 0) {
    return invalid('$.sizeBytes', 'invalid_size');
  }
  if (!SUMMARY_STATUS_SET.has(String(value.status))) return invalid('$.status', 'invalid_backup_status');
  if (!INTEGRITY_STATE_SET.has(String(value.integrityState))) return invalid('$.integrityState', 'invalid_integrity_state');
  if (value.status === 'verified' && value.integrityState !== 'verified') return invalid('$.status', 'verified_status_requires_verified_integrity');
  if (!validateRestoreTest(value.restoreTest)) return invalid('$.restoreTest', 'invalid_restore_test_evidence');
  if (!isRecord(value.compatibility) || !hasOnlyKeys(value.compatibility, ['state', 'reasonCodes'])) {
    return invalid('$.compatibility', 'invalid_compatibility');
  }
  if (!['compatible', 'incompatible', 'unknown'].includes(String(value.compatibility.state))) {
    return invalid('$.compatibility.state', 'invalid_compatibility_state');
  }
  if (!Array.isArray(value.compatibility.reasonCodes) || value.compatibility.reasonCodes.some((code) => (
    typeof code !== 'string' || !SAFE_REASON_CODE.test(code)
  ))) return invalid('$.compatibility.reasonCodes', 'invalid_compatibility_reason_codes');
  if (!Array.isArray(value.components) || value.components.length === 0 || value.components.length > 8) {
    return invalid('$.components', 'invalid_component_count');
  }
  const seenKinds = new Set<string>();
  const components: BackupComponentSummary[] = [];
  for (const [index, component] of value.components.entries()) {
    const componentPath = '$.components[' + index + ']';
    if (!isRecord(component) || !hasOnlyKeys(component, ['kind', 'archiveFilename', 'sizeBytes', 'encryption'])) {
      return invalid(componentPath, 'invalid_component');
    }
    if (!COMPONENT_KIND_SET.has(String(component.kind))) return invalid(componentPath + '.kind', 'unsupported_component');
    if (seenKinds.has(String(component.kind))) return invalid('$.components', 'duplicate_component');
    seenKinds.add(String(component.kind));
    if (!isSafeFilename(component.archiveFilename)) return invalid(componentPath + '.archiveFilename', 'unsafe_filename');
    if (typeof component.sizeBytes !== 'number' || !Number.isSafeInteger(component.sizeBytes) || component.sizeBytes <= 0) {
      return invalid(componentPath + '.sizeBytes', 'invalid_component_size');
    }
    if (component.encryption !== 'age' && component.encryption !== 'none') {
      return invalid(componentPath + '.encryption', 'invalid_component_encryption');
    }
    components.push({
      kind: component.kind as RecoveryComponentKind,
      archiveFilename: component.archiveFilename,
      sizeBytes: component.sizeBytes,
      encryption: component.encryption,
    });
  }

  return success({
    id: value.id,
    createdAtUtc: value.createdAtUtc,
    type: value.type,
    origin: value.origin as RecoveryBackupOrigin,
    sourceProvenance: value.sourceProvenance as BackupSourceProvenance,
    formatVersion: value.formatVersion,
    folioVersion: value.folioVersion,
    databaseVersion: value.databaseVersion,
    schemaVersion: value.schemaVersion,
    sizeBytes: value.sizeBytes,
    status: value.status as BackupSummaryStatus,
    integrityState: value.integrityState as BackupIntegrityState,
    restoreTest: value.restoreTest,
    compatibility: {
      state: value.compatibility.state as BackupCompatibilityState,
      reasonCodes: [...value.compatibility.reasonCodes] as string[],
    },
    components,
  });
}
 ? '' : issue.path.slice(1)),
  })) };
  if (!Array.isArray(value.eligible) || value.eligible.length > 1000) return invalid('$.eligible', 'invalid_retention_items');
  if (!Array.isArray(value.protected) || value.protected.length > 1000) return invalid('$.protected', 'invalid_retention_items');

  const eligible: RetentionPreviewItem[] = [];
  const protectedItems: RetentionPreviewItem[] = [];
  const seen = new Set<string>();
  let estimatedReclaimedBytes = 0;
  for (const [index, item] of value.eligible.entries()) {
    const checked = validateRetentionPreviewItem(item, '$.eligible[' + index + ']');
    if (!checked.ok) return checked;
    if (seen.has(checked.value.backupId)) return invalid('$.eligible', 'duplicate_backup_id');
    seen.add(checked.value.backupId);
    eligible.push(checked.value);
    estimatedReclaimedBytes += checked.value.sizeBytes;
    if (!Number.isSafeInteger(estimatedReclaimedBytes)) return invalid('$.estimatedReclaimedBytes', 'size_total_overflow');
  }
  for (const [index, item] of value.protected.entries()) {
    const checked = validateRetentionPreviewItem(item, '$.protected[' + index + ']');
    if (!checked.ok) return checked;
    if (seen.has(checked.value.backupId)) return invalid('$.protected', 'duplicate_backup_id');
    seen.add(checked.value.backupId);
    protectedItems.push(checked.value);
  }
  if (typeof value.estimatedReclaimedBytes !== 'number'
    || !Number.isSafeInteger(value.estimatedReclaimedBytes)
    || value.estimatedReclaimedBytes !== estimatedReclaimedBytes) {
    return invalid('$.estimatedReclaimedBytes', 'retention_total_mismatch');
  }
  if (!policy.value.enabled && eligible.length > 0) return invalid('$.eligible', 'disabled_retention_cannot_delete');
  return success({
    evaluatedAtUtc: value.evaluatedAtUtc,
    policy: policy.value,
    eligible,
    protected: protectedItems,
    estimatedReclaimedBytes,
  });
}

export function validateRetentionPolicy(value: unknown): ContractValidation<RetentionPolicy> {
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'maxBackupSets', 'maxAgeDays', 'maxBytes'])) {
    return invalid('$', 'invalid_retention_policy');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');

  const limits: Array<[string, unknown, number, number]> = [
    ['maxBackupSets', value.maxBackupSets, 1, 365],
    ['maxAgeDays', value.maxAgeDays, 1, 3650],
    ['maxBytes', value.maxBytes, 1, Number.MAX_SAFE_INTEGER],
  ];
  for (const [key, limit, minimum, maximum] of limits) {
    if (limit === undefined) continue;
    if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < minimum || limit > maximum) {
      return invalid('$.' + key, 'invalid_retention_limit');
    }
  }

  if (
    value.enabled
    && value.maxBackupSets === undefined
    && value.maxAgeDays === undefined
    && value.maxBytes === undefined
  ) {
    return invalid('$', 'retention_limit_required');
  }

  return success({
    enabled: value.enabled,
    ...(value.maxBackupSets === undefined ? {} : { maxBackupSets: value.maxBackupSets as number }),
    ...(value.maxAgeDays === undefined ? {} : { maxAgeDays: value.maxAgeDays as number }),
    ...(value.maxBytes === undefined ? {} : { maxBytes: value.maxBytes as number }),
  });
}

export function validateBackupScheduleInput(value: unknown): ContractValidation<BackupScheduleInput> {
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'intervalHours', 'timeZone', 'scope', 'retention'])) {
    return invalid('$', 'invalid_backup_schedule');
  }
  if (typeof value.enabled !== 'boolean') return invalid('$.enabled', 'invalid_boolean');
  if (
    typeof value.intervalHours !== 'number'
    || !Number.isInteger(value.intervalHours)
    || value.intervalHours < 1
    || value.intervalHours > 720
  ) {
    return invalid('$.intervalHours', 'invalid_interval');
  }
  if (!validateIanaTimeZone(value.timeZone)) return invalid('$.timeZone', 'invalid_time_zone');
  if (value.scope !== 'database' && value.scope !== 'recovery-set') return invalid('$.scope', 'invalid_backup_scope');
  const retention = validateRetentionPolicy(value.retention);
  if (!retention.ok) {
    return {
      ok: false,
      issues: retention.issues.map((issue) => ({
        ...issue,
        path: '$.retention' + (issue.path === '$' ? '' : issue.path.slice(1)),
      })),
    };
  }
  return success({
    enabled: value.enabled,
    intervalHours: value.intervalHours,
    timeZone: value.timeZone,
    scope: value.scope as RecoveryBackupScope,
    retention: retention.value,
  });
}

export function isAllowedBackupJobTransition(
  from: BackupJobState,
  to: BackupJobState,
): boolean {
  const transitions: Record<BackupJobState, readonly BackupJobState[]> = {
    queued: ['running', 'failed', 'cancelled'],
    running: ['verifying', 'completed', 'failed', 'cancelled'],
    verifying: ['completed', 'failed', 'cancelled'],
    completed: [],
    failed: [],
    cancelled: [],
  };
  return transitions[from]?.includes(to) ?? false;
}

export function createDeterminateProgress(
  completedUnits: number,
  totalUnits: number,
): ContractValidation<BackupJobProgress> {
  if (!Number.isSafeInteger(completedUnits) || completedUnits < 0) {
    return invalid('$.completedUnits', 'invalid_completed_units');
  }
  if (!Number.isSafeInteger(totalUnits) || totalUnits <= 0) {
    return invalid('$.totalUnits', 'invalid_total_units');
  }
  if (completedUnits > totalUnits) return invalid('$.completedUnits', 'completed_exceeds_total');
  return success({ kind: 'determinate', completedUnits, totalUnits });
}

export function validateBackupJobProgress(value: unknown): ContractValidation<BackupJobProgress> {
  if (!isRecord(value)) return invalid('$', 'invalid_progress');
  if (value.kind === 'indeterminate') {
    return hasOnlyKeys(value, ['kind']) ? success({ kind: 'indeterminate' }) : invalid('$', 'unknown_progress_field');
  }
  if (value.kind !== 'determinate' || !hasOnlyKeys(value, ['kind', 'completedUnits', 'totalUnits'])) {
    return invalid('$', 'invalid_progress');
  }
  return createDeterminateProgress(value.completedUnits as number, value.totalUnits as number);
}

export function sanitizeBackupJobMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/(password|passwd|secret|token|api[_ -]?key|private[_ -]?key|credential)\b\s*[:=]\s*[^\s;,]+/gi, '$1=[redacted]')
    .replace(/\b(?:[A-Za-z]:\\|\/)(?:[^\\/\s]+[\\/])+[^\s;,)]*/g, '[path]')
    .trim()
    .slice(0, MAX_MESSAGE_LENGTH);
}

function isValidProgress(value: unknown): value is BackupJobProgress {
  return validateBackupJobProgress(value).ok;
}

export function validateBackupJob(value: unknown): ContractValidation<BackupJob> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'operation', 'state', 'createdAtUtc', 'startedAtUtc', 'finishedAtUtc',
    'phase', 'progress', 'message', 'failureCode',
  ])) return invalid('$', 'invalid_backup_job');

  if (!isSafeJobId(value.id)) return invalid('$.id', 'invalid_job_id');
  if (!['backup', 'verify', 'upload', 'delete'].includes(String(value.operation))) {
    return invalid('$.operation', 'invalid_operation');
  }
  if (!BACKUP_JOB_STATES.includes(value.state as BackupJobState)) return invalid('$.state', 'invalid_job_state');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.startedAtUtc !== undefined && !isValidUtcTimestamp(value.startedAtUtc)) {
    return invalid('$.startedAtUtc', 'invalid_utc_timestamp');
  }
  if (value.finishedAtUtc !== undefined && !isValidUtcTimestamp(value.finishedAtUtc)) {
    return invalid('$.finishedAtUtc', 'invalid_utc_timestamp');
  }
  const created = new Date(value.createdAtUtc).getTime();
  const started = value.startedAtUtc === undefined ? null : new Date(value.startedAtUtc).getTime();
  const finished = value.finishedAtUtc === undefined ? null : new Date(value.finishedAtUtc).getTime();
  if (started !== null && started < created) return invalid('$.startedAtUtc', 'timestamp_before_created');
  if (finished !== null && (started === null || finished < started)) return invalid('$.finishedAtUtc', 'timestamp_before_started');
  if (value.state === 'queued' && (started !== null || finished !== null)) return invalid('$.state', 'queued_job_has_started');
  if (value.state === 'running' || value.state === 'verifying') {
    if (started === null || finished !== null) return invalid('$.state', 'invalid_active_job_timestamps');
  }
  if (['completed', 'failed', 'cancelled'].includes(String(value.state)) && (started === null || finished === null)) {
    return invalid('$.state', 'terminal_job_missing_timestamps');
  }
  if (!isSafeText(value.phase, 64) || !/^[a-z][a-z0-9_-]*$/.test(value.phase)) return invalid('$.phase', 'invalid_job_phase');
  const progress = validateBackupJobProgress(value.progress);
  if (!progress.ok) return invalid('$.progress', 'invalid_job_progress');
  if (value.message !== undefined && typeof value.message !== 'string') return invalid('$.message', 'invalid_job_message');
  if (value.failureCode !== undefined && (typeof value.failureCode !== 'string' || !SAFE_REASON_CODE.test(value.failureCode))) {
    return invalid('$.failureCode', 'invalid_failure_code');
  }
  if (value.state === 'failed' && !value.failureCode) return invalid('$.failureCode', 'failure_code_required');
  if (value.state !== 'failed' && value.failureCode !== undefined) return invalid('$.failureCode', 'unexpected_failure_code');

  return success({
    id: value.id,
    operation: value.operation as BackupJobOperation,
    state: value.state as BackupJobState,
    createdAtUtc: value.createdAtUtc,
    ...(value.startedAtUtc === undefined ? {} : { startedAtUtc: value.startedAtUtc }),
    ...(value.finishedAtUtc === undefined ? {} : { finishedAtUtc: value.finishedAtUtc }),
    phase: value.phase,
    progress: progress.value,
    ...(value.message === undefined ? {} : { message: sanitizeBackupJobMessage(value.message) }),
    ...(value.failureCode === undefined ? {} : { failureCode: value.failureCode }),
  });
}

function validateRestoreTest(value: unknown): value is BackupRestoreTestEvidence {
  if (!isRecord(value) || !hasOnlyKeys(value, ['state', 'lastTestedAtUtc', 'failureCode'])) return false;
  if (!RESTORE_TEST_STATE_SET.has(String(value.state))) return false;
  if (value.state === 'not-tested') {
    return value.lastTestedAtUtc === null && value.failureCode === null;
  }
  if (!isValidUtcTimestamp(value.lastTestedAtUtc)) return false;
  if (value.state === 'passed') return value.failureCode === null;
  return typeof value.failureCode === 'string' && SAFE_REASON_CODE.test(value.failureCode);
}

export function validateBackupSummary(value: unknown): ContractValidation<BackupSummary> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'createdAtUtc', 'type', 'origin', 'sourceProvenance', 'formatVersion',
    'folioVersion', 'databaseVersion', 'schemaVersion', 'sizeBytes', 'status',
    'integrityState', 'restoreTest', 'compatibility', 'components',
  ])) return invalid('$', 'invalid_backup_summary');
  if (!isSafeBackupId(value.id)) return invalid('$.id', 'invalid_backup_id');
  if (!isValidUtcTimestamp(value.createdAtUtc)) return invalid('$.createdAtUtc', 'invalid_utc_timestamp');
  if (value.type !== 'database' && value.type !== 'recovery-set') return invalid('$.type', 'invalid_backup_type');
  if (!ORIGIN_SET.has(String(value.origin))) return invalid('$.origin', 'invalid_backup_origin');
  if (!SOURCE_PROVENANCE_SET.has(String(value.sourceProvenance))) return invalid('$.sourceProvenance', 'invalid_source_provenance');
  if (value.formatVersion !== 1 && value.formatVersion !== 2) return invalid('$.formatVersion', 'invalid_format_version');
  const versionFields: Array<[string, unknown]> = [
    ['folioVersion', value.folioVersion],
    ['databaseVersion', value.databaseVersion],
    ['schemaVersion', value.schemaVersion],
  ];
  for (const [key, field] of versionFields) {
    if (!isSafeText(field, 128)) return invalid('$.' + key, 'invalid_version');
  }
  if (typeof value.sizeBytes !== 'number' || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes <= 0) {
    return invalid('$.sizeBytes', 'invalid_size');
  }
  if (!SUMMARY_STATUS_SET.has(String(value.status))) return invalid('$.status', 'invalid_backup_status');
  if (!INTEGRITY_STATE_SET.has(String(value.integrityState))) return invalid('$.integrityState', 'invalid_integrity_state');
  if (value.status === 'verified' && value.integrityState !== 'verified') return invalid('$.status', 'verified_status_requires_verified_integrity');
  if (!validateRestoreTest(value.restoreTest)) return invalid('$.restoreTest', 'invalid_restore_test_evidence');
  if (!isRecord(value.compatibility) || !hasOnlyKeys(value.compatibility, ['state', 'reasonCodes'])) {
    return invalid('$.compatibility', 'invalid_compatibility');
  }
  if (!['compatible', 'incompatible', 'unknown'].includes(String(value.compatibility.state))) {
    return invalid('$.compatibility.state', 'invalid_compatibility_state');
  }
  if (!Array.isArray(value.compatibility.reasonCodes) || value.compatibility.reasonCodes.some((code) => (
    typeof code !== 'string' || !SAFE_REASON_CODE.test(code)
  ))) return invalid('$.compatibility.reasonCodes', 'invalid_compatibility_reason_codes');
  if (!Array.isArray(value.components) || value.components.length === 0 || value.components.length > 8) {
    return invalid('$.components', 'invalid_component_count');
  }
  const seenKinds = new Set<string>();
  const components: BackupComponentSummary[] = [];
  for (const [index, component] of value.components.entries()) {
    const componentPath = '$.components[' + index + ']';
    if (!isRecord(component) || !hasOnlyKeys(component, ['kind', 'archiveFilename', 'sizeBytes', 'encryption'])) {
      return invalid(componentPath, 'invalid_component');
    }
    if (!COMPONENT_KIND_SET.has(String(component.kind))) return invalid(componentPath + '.kind', 'unsupported_component');
    if (seenKinds.has(String(component.kind))) return invalid('$.components', 'duplicate_component');
    seenKinds.add(String(component.kind));
    if (!isSafeFilename(component.archiveFilename)) return invalid(componentPath + '.archiveFilename', 'unsafe_filename');
    if (typeof component.sizeBytes !== 'number' || !Number.isSafeInteger(component.sizeBytes) || component.sizeBytes <= 0) {
      return invalid(componentPath + '.sizeBytes', 'invalid_component_size');
    }
    if (component.encryption !== 'age' && component.encryption !== 'none') {
      return invalid(componentPath + '.encryption', 'invalid_component_encryption');
    }
    components.push({
      kind: component.kind as RecoveryComponentKind,
      archiveFilename: component.archiveFilename,
      sizeBytes: component.sizeBytes,
      encryption: component.encryption,
    });
  }

  return success({
    id: value.id,
    createdAtUtc: value.createdAtUtc,
    type: value.type,
    origin: value.origin as RecoveryBackupOrigin,
    sourceProvenance: value.sourceProvenance as BackupSourceProvenance,
    formatVersion: value.formatVersion,
    folioVersion: value.folioVersion,
    databaseVersion: value.databaseVersion,
    schemaVersion: value.schemaVersion,
    sizeBytes: value.sizeBytes,
    status: value.status as BackupSummaryStatus,
    integrityState: value.integrityState as BackupIntegrityState,
    restoreTest: value.restoreTest,
    compatibility: {
      state: value.compatibility.state as BackupCompatibilityState,
      reasonCodes: [...value.compatibility.reasonCodes] as string[],
    },
    components,
  });
}
