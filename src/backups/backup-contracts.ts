import type {
  RecoveryBackupOrigin,
  RecoveryBackupScope,
  RecoveryComponentKind,
} from './recovery-manifest.js';

export const RECOVERY_COMPONENT_KINDS = [
  'database',
  'runtime-config',
  'runtime-secrets',
  'caddy-data',
  'caddy-config',
  'app-data',
] as const;

export type BackupId = string & { readonly __brand: 'BackupId' };
export type BackupJobId = string & { readonly __brand: 'BackupJobId' };
export type StagedUploadId = string & { readonly __brand: 'StagedUploadId' };
export type IdempotencyKey = string & { readonly __brand: 'IdempotencyKey' };

export type BackupIntegrityState = 'unchecked' | 'verified' | 'failed';
export type BackupRestoreTestState = 'not-tested' | 'passed' | 'failed';
export type BackupSourceProvenance = 'local-job' | 'signature-verified' | 'unverified-import';
export type BackupRecordStatus =
  | 'queued'
  | 'running'
  | 'verifying'
  | 'unverified'
  | 'verified'
  | 'failed'
  | 'incomplete'
  | 'incompatible';
export type BackupJobState = 'queued' | 'running' | 'verifying' | 'completed' | 'failed' | 'cancelled';
export type BackupJobOperation = 'backup' | 'verify' | 'upload' | 'delete' | 'retention';
export type BackupFailureCode =
  | 'manager-unavailable'
  | 'operation-failed'
  | 'backup-failed'
  | 'integrity-check-failed'
  | 'restore-test-failed'
  | 'upload-rejected'
  | 'incompatible-backup'
  | 'operation-conflict'
  | 'manager-restarted';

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

export interface BackupComponentSummary {
  kind: RecoveryComponentKind;
  sizeBytes: number;
  encrypted: boolean;
  required: boolean;
}

export interface BackupRestoreTest {
  status: BackupRestoreTestState;
  lastTestedAtUtc: string | null;
  failureCode: BackupFailureCode | null;
}

export interface BackupCompatibility {
  state: 'compatible' | 'warning' | 'incompatible';
  warnings: string[];
}

export interface BackupSummary {
  id: BackupId;
  createdAtUtc: string;
  type: RecoveryBackupScope;
  origin: RecoveryBackupOrigin;
  sourceProvenance: BackupSourceProvenance;
  formatVersion: 1 | 2;
  folioVersion: string;
  databaseVersion: string;
  schemaVersion: string;
  sizeBytes: number;
  status: BackupRecordStatus;
  integrityState: BackupIntegrityState;
  restoreTest: BackupRestoreTest;
  compatibility: BackupCompatibility;
  components: BackupComponentSummary[];
}

export type BackupJobProgress =
  | { kind: 'indeterminate'; phase: string }
  | {
      kind: 'determinate';
      phase: string;
      completedUnits: number;
      totalUnits: number;
      percentage: number;
    };

export interface BackupJob {
  id: BackupJobId;
  operation: BackupJobOperation;
  state: BackupJobState;
  createdAtUtc: string;
  startedAtUtc?: string | null;
  finishedAtUtc?: string | null;
  phase: string;
  progress: BackupJobProgress;
  message?: string | null;
  failureCode?: BackupFailureCode | null;
  origin?: 'manual' | 'scheduled';
}

export interface CreateBackupInput {
  idempotencyKey: IdempotencyKey;
  scope?: RecoveryBackupScope;
}

export interface StagedBackupUpload {
  idempotencyKey: IdempotencyKey;
  fileName: string;
  sizeBytes: number;
  sha256: string;
}

export interface StagedBackup {
  id: StagedUploadId;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  state: 'staged' | 'validating' | 'validated' | 'rejected';
  validationIssues: ValidationIssue[];
  summary: BackupSummary | null;
}

export interface BackupDetails {
  summary: BackupSummary;
  manifest: Readonly<Record<string, unknown>> | null;
  components: BackupComponentSummary[];
  verification: {
    integrityState: BackupIntegrityState;
    checkedAtUtc: string | null;
    failureCode: BackupFailureCode | null;
  };
}

export interface BackupDownload {
  fileName: string;
  contentType: 'application/vnd.folio.backup';
  sizeBytes: number;
  /** An opaque byte stream; storage paths are deliberately not exposed. */
  body: AsyncIterable<Uint8Array>;
}

export interface RetentionPreviewEntry {
  backupId: BackupId;
  sizeBytes: number;
}

export interface ProtectedRetentionEntry extends RetentionPreviewEntry {
  reason: 'last-known-good' | 'in-use' | 'policy-excluded' | 'active-operation' | 'integrity-not-verified' | 'incomplete-inventory';
}

export interface RetentionPreview {
  generatedAtUtc: string;
  indexRevision: string;
  eligible: RetentionPreviewEntry[];
  protected: ProtectedRetentionEntry[];
  estimatedReclaimedBytes: number;
}

export interface RetentionPreviewValidationContext {
  currentIndexRevision?: string;
  inUseBackupIds?: readonly string[];
}

/** The exact read-only preview a user reviewed before requesting one prune operation. */
export interface RetentionDeleteRequest {
  policy: RetentionPolicy;
  indexRevision: string;
}

export interface ValidationIssue {
  path: string;
  code: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ValidationIssue[] };

export interface SafeBackupManagerError {
  code: BackupFailureCode;
  message: string;
  retryable: boolean;
}

/**
 * The browser-facing layer depends on this narrow port. Implementations own
 * persistence, serialization, idempotency and operation-lock enforcement.
 * Restore is intentionally absent until its orchestration decision is accepted.
 */
export interface BackupManagementPort {
  listBackups(): Promise<BackupSummary[]>;
  getSchedule(): Promise<BackupSchedule | null>;
  listJobs(): Promise<BackupJob[]>;
  updateSchedule(input: BackupScheduleInput): Promise<BackupSchedule>;
  createBackup(input: CreateBackupInput): Promise<BackupJob>;
  getJob(jobId: string): Promise<BackupJob | null>;
  getBackupDetails(backupId: string): Promise<BackupDetails | null>;
  stageUpload(input: StagedBackupUpload): Promise<StagedBackup>;
  getStagedUpload(uploadId: string): Promise<StagedBackup | null>;
  deleteBackup(backupId: string, request: RetentionDeleteRequest): Promise<void>;
  getDownload(backupId: string): Promise<BackupDownload>;
  previewRetention(policy: RetentionPolicy): Promise<RetentionPreview>;
}

const BACKUP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,118}\.folio-backup$/;
const COMPONENT_KIND_SET = new Set<string>(RECOVERY_COMPONENT_KINDS);
const BACKUP_ORIGIN_SET = new Set<string>(['manual', 'scheduled', 'pre-update', 'imported']);
const BACKUP_SCOPE_SET = new Set<string>(['database', 'recovery-set']);
const BACKUP_STATUS_SET = new Set<string>([
  'queued', 'running', 'verifying', 'unverified', 'verified', 'failed', 'incomplete', 'incompatible',
]);
const FAILURE_CODE_SET = new Set<string>([
  'manager-unavailable',
  'operation-failed',
  'backup-failed',
  'integrity-check-failed',
  'restore-test-failed',
  'upload-rejected',
  'incompatible-backup',
  'operation-conflict',
  'manager-restarted',
]);
const SOURCE_PROVENANCE_SET = new Set<string>([
  'local-job', 'signature-verified', 'unverified-import',
]);

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  value: UnknownRecord,
  allowed: readonly string[],
): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(value).every((key) => allowedSet.has(key));
}

function isSafeIntegerInRange(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= minimum
    && value <= maximum;
}

function isPositiveSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isBoundedString(value: unknown, maximum = 256): value is string {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= maximum
    && value.trim() === value
    && !/[\u0000-\u001f\u007f]/.test(value);
}

function isUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    return false;
  }

  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

function isNullableUtcTimestamp(value: unknown): value is string | null {
  return value === null || isUtcTimestamp(value);
}

function invalid<T>(...issues: ValidationIssue[]): ValidationResult<T> {
  return { ok: false, issues };
}

function valid<T>(value: T): ValidationResult<T> {
  return { ok: true, value };
}

function issue(path: string, code: string): ValidationIssue {
  return { path, code };
}

export function parseBackupId(value: unknown): BackupId | null {
  return typeof value === 'string' && BACKUP_ID_PATTERN.test(value)
    ? value as BackupId
    : null;
}

export function parseBackupJobId(value: unknown): BackupJobId | null {
  return typeof value === 'string' && BACKUP_ID_PATTERN.test(value)
    ? value as BackupJobId
    : null;
}

export function parseStagedUploadId(value: unknown): StagedUploadId | null {
  return typeof value === 'string' && BACKUP_ID_PATTERN.test(value)
    ? value as StagedUploadId
    : null;
}

export function parseIdempotencyKey(value: unknown): IdempotencyKey | null {
  return typeof value === 'string' && BACKUP_ID_PATTERN.test(value)
    ? value as IdempotencyKey
    : null;
}

export function validateRetentionPolicy(value: unknown): ValidationResult<RetentionPolicy> {
  if (!isRecord(value) || !hasOnlyKeys(value, ['enabled', 'maxBackupSets', 'maxAgeDays', 'maxBytes'])) {
    return invalid(issue('retention', 'invalid-object'));
  }
  if (typeof value.enabled !== 'boolean') {
    return invalid(issue('retention.enabled', 'invalid-boolean'));
  }

  const issues: ValidationIssue[] = [];
  if (value.maxBackupSets !== undefined && !isSafeIntegerInRange(value.maxBackupSets, 1, 365)) {
    issues.push(issue('retention.maxBackupSets', 'out-of-range'));
  }
  if (value.maxAgeDays !== undefined && !isSafeIntegerInRange(value.maxAgeDays, 1, 3650)) {
    issues.push(issue('retention.maxAgeDays', 'out-of-range'));
  }
  if (value.maxBytes !== undefined && !isPositiveSafeInteger(value.maxBytes)) {
    issues.push(issue('retention.maxBytes', 'out-of-range'));
  }
  if (value.enabled
    && value.maxBackupSets === undefined
    && value.maxAgeDays === undefined
    && value.maxBytes === undefined) {
    issues.push(issue('retention', 'limit-required'));
  }

  if (issues.length > 0) return { ok: false, issues };

  const policy: RetentionPolicy = { enabled: value.enabled };
  if (value.maxBackupSets !== undefined) policy.maxBackupSets = value.maxBackupSets as number;
  if (value.maxAgeDays !== undefined) policy.maxAgeDays = value.maxAgeDays as number;
  if (value.maxBytes !== undefined) policy.maxBytes = value.maxBytes as number;
  return valid(policy);
}

export function validateBackupScheduleInput(value: unknown): ValidationResult<BackupScheduleInput> {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ['enabled', 'intervalHours', 'timeZone', 'scope', 'retention'])) {
    return invalid(issue('schedule', 'invalid-object'));
  }

  const issues: ValidationIssue[] = [];
  if (typeof value.enabled !== 'boolean') issues.push(issue('enabled', 'invalid-boolean'));
  if (!isSafeIntegerInRange(value.intervalHours, 1, 720)) {
    issues.push(issue('intervalHours', 'out-of-range'));
  }
  if (!isBoundedString(value.timeZone, 128)) {
    issues.push(issue('timeZone', 'invalid-time-zone'));
  } else {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value.timeZone }).format(0);
    } catch {
      issues.push(issue('timeZone', 'invalid-time-zone'));
    }
  }
  if (typeof value.scope !== 'string' || !BACKUP_SCOPE_SET.has(value.scope)) {
    issues.push(issue('scope', 'invalid-scope'));
  }

  const retention = validateRetentionPolicy(value.retention);
  if (retention.ok === false) {
    issues.push(...retention.issues);
  }
  if (issues.length > 0 || !retention.ok) return { ok: false, issues };

  return valid({
    enabled: value.enabled as boolean,
    intervalHours: value.intervalHours as number,
    timeZone: value.timeZone as string,
    scope: value.scope as RecoveryBackupScope,
    retention: retention.value,
  });
}

export function canTransitionBackupJob(from: BackupJobState, to: BackupJobState): boolean {
  const allowed: Record<BackupJobState, readonly BackupJobState[]> = {
    queued: ['running', 'failed', 'cancelled'],
    running: ['verifying', 'completed', 'failed', 'cancelled'],
    verifying: ['completed', 'failed'],
    completed: [],
    failed: [],
    cancelled: [],
  };
  return allowed[from]?.includes(to) ?? false;
}

export function normalizeBackupJobProgress(
  phase: string,
  completedUnits?: number,
  totalUnits?: number,
): BackupJobProgress {
  const safePhase = typeof phase === 'string' && phase.trim().length > 0
    ? phase.trim().slice(0, 120)
    : 'Preparing backup';

  if (!Number.isSafeInteger(completedUnits)
    || !Number.isSafeInteger(totalUnits)
    || (completedUnits as number) < 0
    || (totalUnits as number) <= 0
    || (completedUnits as number) > (totalUnits as number)) {
    return { kind: 'indeterminate', phase: safePhase };
  }

  const completed = completedUnits as number;
  const total = totalUnits as number;
  return {
    kind: 'determinate',
    phase: safePhase,
    completedUnits: completed,
    totalUnits: total,
    percentage: Math.round((completed / total) * 100),
  };
}

function safeFailureCode(value: unknown): BackupFailureCode | null {
  return typeof value === 'string' && FAILURE_CODE_SET.has(value)
    ? value as BackupFailureCode
    : null;
}

export function validateBackupSummary(value: unknown): ValidationResult<BackupSummary> {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'id', 'createdAtUtc', 'type', 'origin', 'sourceProvenance', 'formatVersion',
    'folioVersion', 'databaseVersion', 'schemaVersion', 'sizeBytes', 'status',
    'integrityState', 'restoreTest', 'compatibility', 'components',
  ])) {
    return invalid(issue('backup', 'invalid-object'));
  }

  const issues: ValidationIssue[] = [];
  const id = parseBackupId(value.id);
  if (!id) issues.push(issue('id', 'invalid-id'));
  if (!isUtcTimestamp(value.createdAtUtc)) issues.push(issue('createdAtUtc', 'invalid-utc-timestamp'));
  if (typeof value.type !== 'string' || !BACKUP_SCOPE_SET.has(value.type)) issues.push(issue('type', 'invalid-scope'));
  if (typeof value.origin !== 'string' || !BACKUP_ORIGIN_SET.has(value.origin)) issues.push(issue('origin', 'invalid-origin'));
  if (typeof value.sourceProvenance !== 'string' || !SOURCE_PROVENANCE_SET.has(value.sourceProvenance)) {
    issues.push(issue('sourceProvenance', 'invalid-provenance'));
  }
  if (value.formatVersion !== 1 && value.formatVersion !== 2) issues.push(issue('formatVersion', 'invalid-format-version'));
  if (!isBoundedString(value.folioVersion, 80)) issues.push(issue('folioVersion', 'invalid-version'));
  if (!isBoundedString(value.databaseVersion, 120)) issues.push(issue('databaseVersion', 'invalid-version'));
  if (!isBoundedString(value.schemaVersion, 120)) issues.push(issue('schemaVersion', 'invalid-version'));
  if (!isPositiveSafeInteger(value.sizeBytes)) issues.push(issue('sizeBytes', 'invalid-size'));
  if (typeof value.status !== 'string' || !BACKUP_STATUS_SET.has(value.status)) issues.push(issue('status', 'invalid-status'));
  if (typeof value.integrityState !== 'string'
    || !['unchecked', 'verified', 'failed'].includes(value.integrityState)) {
    issues.push(issue('integrityState', 'invalid-integrity-state'));
  }

  let restoreTest: BackupRestoreTest | null = null;
  if (!isRecord(value.restoreTest)
    || !hasOnlyKeys(value.restoreTest, ['status', 'lastTestedAtUtc', 'failureCode'])) {
    issues.push(issue('restoreTest', 'invalid-object'));
  } else {
    const state = value.restoreTest.status;
    const testedAt = value.restoreTest.lastTestedAtUtc;
    const failure = value.restoreTest.failureCode;
    const validState = state === 'not-tested' || state === 'passed' || state === 'failed';
    const validTimestamp = isNullableUtcTimestamp(testedAt);
    const validFailure = failure === null || safeFailureCode(failure) !== null;

    if (!validState) issues.push(issue('restoreTest.status', 'invalid-state'));
    if (!validTimestamp) issues.push(issue('restoreTest.lastTestedAtUtc', 'invalid-timestamp'));
    if (!validFailure) issues.push(issue('restoreTest.failureCode', 'invalid-failure-code'));

    if (validState && validTimestamp && validFailure) {
      if (state === 'not-tested' && (testedAt !== null || failure !== null)) {
        issues.push(issue('restoreTest', 'not-tested-must-be-empty'));
      }
      if (state === 'passed' && (typeof testedAt !== 'string' || failure !== null)) {
        issues.push(issue('restoreTest', 'passed-requires-success-time'));
      }
      if (state === 'failed' && (typeof testedAt !== 'string' || failure === null)) {
        issues.push(issue('restoreTest', 'failed-requires-safe-failure'));
      }
      if (state === 'not-tested' || state === 'passed' || state === 'failed') {
        restoreTest = {
          status: state,
          lastTestedAtUtc: testedAt as string | null,
          failureCode: failure as BackupFailureCode | null,
        };
      }
    }
  }

  let compatibility: BackupCompatibility | null = null;
  if (!isRecord(value.compatibility)
    || !hasOnlyKeys(value.compatibility, ['state', 'warnings'])) {
    issues.push(issue('compatibility', 'invalid-object'));
  } else {
    const state = value.compatibility.state;
    const warnings = value.compatibility.warnings;
    if (state !== 'compatible' && state !== 'warning' && state !== 'incompatible') {
      issues.push(issue('compatibility.state', 'invalid-state'));
    }
    if (!Array.isArray(warnings)
      || !warnings.every((warning) => isBoundedString(warning, 240))) {
      issues.push(issue('compatibility.warnings', 'invalid-warnings'));
    }
    if ((state === 'compatible' || state === 'warning' || state === 'incompatible')
      && Array.isArray(warnings)
      && warnings.every((warning) => isBoundedString(warning, 240))) {
      compatibility = { state, warnings: [...warnings] as string[] };
    }
  }

  const components: BackupComponentSummary[] = [];
  if (!Array.isArray(value.components) || value.components.length === 0 || value.components.length > 8) {
    issues.push(issue('components', 'invalid-component-count'));
  } else {
    const seen = new Set<string>();
    for (let index = 0; index < value.components.length; index += 1) {
      const component = value.components[index];
      const path = 'components.' + index;
      if (!isRecord(component)
        || !hasOnlyKeys(component, ['kind', 'sizeBytes', 'encrypted', 'required'])) {
        issues.push(issue(path, 'invalid-component'));
        continue;
      }
      if (typeof component.kind !== 'string' || !COMPONENT_KIND_SET.has(component.kind)) {
        issues.push(issue(path + '.kind', 'invalid-kind'));
        continue;
      }
      if (seen.has(component.kind)) issues.push(issue(path + '.kind', 'duplicate-kind'));
      seen.add(component.kind);
      if (!isPositiveSafeInteger(component.sizeBytes)) issues.push(issue(path + '.sizeBytes', 'invalid-size'));
      if (typeof component.encrypted !== 'boolean') issues.push(issue(path + '.encrypted', 'invalid-boolean'));
      if (typeof component.required !== 'boolean') issues.push(issue(path + '.required', 'invalid-boolean'));
      if (isPositiveSafeInteger(component.sizeBytes)
        && typeof component.encrypted === 'boolean'
        && typeof component.required === 'boolean') {
        components.push({
          kind: component.kind as RecoveryComponentKind,
          sizeBytes: component.sizeBytes,
          encrypted: component.encrypted,
          required: component.required,
        });
      }
    }
  }


  if (value.status === 'unverified' && value.integrityState !== 'unchecked') {
    issues.push(issue('status', 'unverified-requires-unchecked-integrity'));
  }
  if (value.status === 'verified' && value.integrityState !== 'verified') {
    issues.push(issue('status', 'verified-requires-verified-integrity'));
  }
  if (value.status === 'incompatible' && compatibility?.state !== 'incompatible') {
    issues.push(issue('status', 'incompatible-requires-incompatible-compatibility'));
  }

  const componentByKind = new Map(components.map((component) => [component.kind, component]));
  if (value.type === 'database') {
    if (components.length !== 1 || componentByKind.get('database')?.required !== true) {
      issues.push(issue('components', 'database-scope-must-contain-only-required-database'));
    }
  } else if (value.type === 'recovery-set') {
    for (const kind of ['database', 'runtime-config', 'runtime-secrets'] as const) {
      if (componentByKind.get(kind)?.required !== true) {
        issues.push(issue('components', 'recovery-set-missing-required-component'));
      }
    }

    const hasCaddyData = componentByKind.has('caddy-data');
    const hasCaddyConfig = componentByKind.has('caddy-config');
    if (hasCaddyData !== hasCaddyConfig) {
      issues.push(issue('components', 'recovery-set-caddy-components-must-be-paired'));
    }
    if (hasCaddyData && (
      componentByKind.get('caddy-data')?.required !== true
      || componentByKind.get('caddy-config')?.required !== true
    )) {
      issues.push(issue('components', 'recovery-set-caddy-pair-must-be-required'));
    }
  }

  if (issues.length > 0 || !id || !restoreTest || !compatibility) return { ok: false, issues };
  return valid({
    id,
    createdAtUtc: value.createdAtUtc as string,
    type: value.type as RecoveryBackupScope,
    origin: value.origin as RecoveryBackupOrigin,
    sourceProvenance: value.sourceProvenance as BackupSourceProvenance,
    formatVersion: value.formatVersion as 1 | 2,
    folioVersion: value.folioVersion as string,
    databaseVersion: value.databaseVersion as string,
    schemaVersion: value.schemaVersion as string,
    sizeBytes: value.sizeBytes as number,
    status: value.status as BackupRecordStatus,
    integrityState: value.integrityState as BackupIntegrityState,
    restoreTest,
    compatibility,
    components,
  });
}

export function toSafeBackupManagerError(_error: unknown): SafeBackupManagerError {
  // Never reflect arbitrary service text: it may contain private paths or credentials.
  return {
    code: 'manager-unavailable',
    message: 'The backup service is temporarily unavailable. Please try again.',
    retryable: true,
  };
}

export function validateStagedBackupUpload(value: unknown): ValidationResult<StagedBackupUpload> {
  if (!isRecord(value) || !hasOnlyKeys(value, ['idempotencyKey', 'fileName', 'sizeBytes', 'sha256'])) {
    return invalid(issue('upload', 'invalid-object'));
  }

  const issues: ValidationIssue[] = [];
  const token = parseIdempotencyKey(value.idempotencyKey);
  if (!token) issues.push(issue('idempotencyKey', 'invalid-key'));
  if (typeof value.fileName !== 'string'
    || !FILE_NAME_PATTERN.test(value.fileName)
    || value.fileName.includes('..')
    || value.fileName.includes('/')
    || value.fileName.includes('\\')) {
    issues.push(issue('fileName', 'unsafe-file-name'));
  }
  if (!isPositiveSafeInteger(value.sizeBytes)) issues.push(issue('sizeBytes', 'invalid-size'));
  if (typeof value.sha256 !== 'string' || !SHA256_PATTERN.test(value.sha256)) {
    issues.push(issue('sha256', 'invalid-checksum'));
  }
  if (issues.length > 0 || !token) return { ok: false, issues };

  return valid({
    idempotencyKey: token,
    fileName: value.fileName as string,
    sizeBytes: value.sizeBytes as number,
    sha256: value.sha256 as string,
  });
}

function validateRetentionEntry(
  value: unknown,
  path: string,
  protectedEntry: boolean,
): ValidationResult<RetentionPreviewEntry | ProtectedRetentionEntry> {
  if (!isRecord(value)
    || !hasOnlyKeys(value, protectedEntry
      ? ['backupId', 'sizeBytes', 'reason']
      : ['backupId', 'sizeBytes'])) {
    return invalid(issue(path, 'invalid-entry'));
  }
  const id = parseBackupId(value.backupId);
  if (!id) return invalid(issue(path + '.backupId', 'invalid-id'));
  if (!isPositiveSafeInteger(value.sizeBytes)) return invalid(issue(path + '.sizeBytes', 'invalid-size'));
  if (!protectedEntry) return valid({ backupId: id, sizeBytes: value.sizeBytes });

  const reason = value.reason;
  if (reason !== 'last-known-good' && reason !== 'in-use'
    && reason !== 'policy-excluded' && reason !== 'active-operation'
    && reason !== 'integrity-not-verified' && reason !== 'incomplete-inventory') {
    return invalid(issue(path + '.reason', 'invalid-reason'));
  }
  return valid({ backupId: id, sizeBytes: value.sizeBytes, reason });
}

/**
 * Retention may only target a complete recovery point. Recovery sets always
 * contain the database and both runtime archives; Caddy data/config are an
 * all-or-nothing pair when ingress is part of the recovery set.
 */
export function hasCompleteComponentInventory(summary: BackupSummary): boolean {
  const components = new Map(summary.components.map((component) => [component.kind, component]));

  if (summary.type === 'database') {
    return summary.components.length === 1 && components.get('database')?.required === true;
  }

  const requiredKinds = ['database', 'runtime-config', 'runtime-secrets'] as const;
  if (!requiredKinds.every((kind) => components.get(kind)?.required === true)) return false;

  const hasCaddyData = components.has('caddy-data');
  const hasCaddyConfig = components.has('caddy-config');
  if (hasCaddyData !== hasCaddyConfig) return false;
  if (hasCaddyData
    && (components.get('caddy-data')?.required !== true
      || components.get('caddy-config')?.required !== true)) {
    return false;
  }

  return true;
}

export function validateRetentionPreview(
  value: unknown,
  summaries: readonly unknown[],
  context: RetentionPreviewValidationContext = {},
): ValidationResult<RetentionPreview> {
  if (!isRecord(value)
    || !hasOnlyKeys(value, ['generatedAtUtc', 'indexRevision', 'eligible', 'protected', 'estimatedReclaimedBytes'])) {
    return invalid(issue('preview', 'invalid-object'));
  }

  const issues: ValidationIssue[] = [];
  if (!isUtcTimestamp(value.generatedAtUtc)) issues.push(issue('generatedAtUtc', 'invalid-utc-timestamp'));
  if (!isBoundedString(value.indexRevision, 128)) issues.push(issue('indexRevision', 'invalid-revision'));
  if (context.currentIndexRevision !== undefined
    && value.indexRevision !== context.currentIndexRevision) {
    issues.push(issue('indexRevision', 'stale-preview'));
  }
  if (!Array.isArray(value.eligible)) issues.push(issue('eligible', 'invalid-list'));
  if (!Array.isArray(value.protected)) issues.push(issue('protected', 'invalid-list'));
  if (!isSafeIntegerInRange(value.estimatedReclaimedBytes, 0, Number.MAX_SAFE_INTEGER)) {
    issues.push(issue('estimatedReclaimedBytes', 'invalid-size'));
  }
  if (issues.length > 0 || !Array.isArray(value.eligible) || !Array.isArray(value.protected)) {
    return { ok: false, issues };
  }

  const known = new Map<string, BackupSummary>();
  for (const candidate of summaries) {
    const parsedSummary = validateBackupSummary(candidate);
    if (parsedSummary.ok === true) known.set(parsedSummary.value.id, parsedSummary.value);
  }

  const eligible: RetentionPreviewEntry[] = [];
  const protectedEntries: ProtectedRetentionEntry[] = [];
  const eligibleIds = new Set<string>();
  const protectedIds = new Set<string>();
  let reclaimedBytes = 0;

  for (let index = 0; index < value.eligible.length; index += 1) {
    const parsed = validateRetentionEntry(value.eligible[index], 'eligible.' + index, false);
    if (parsed.ok === false) {
      issues.push(...parsed.issues);
      continue;
    }
    const entry = parsed.value as RetentionPreviewEntry;
    const summary = known.get(entry.backupId);
    if (!summary) {
      issues.push(issue('eligible.' + index + '.backupId', 'unknown-backup'));
    } else {
      if (summary.sizeBytes !== entry.sizeBytes) {
        issues.push(issue('eligible.' + index + '.sizeBytes', 'size-mismatch'));
      }
      if (summary.status !== 'verified') {
        issues.push(issue('eligible.' + index + '.status', 'backup-not-verified'));
      }
      if (summary.integrityState !== 'verified') {
        issues.push(issue('eligible.' + index + '.integrityState', 'integrity-not-verified'));
      }
      if (!hasCompleteComponentInventory(summary)) {
        issues.push(issue('eligible.' + index + '.components', 'incomplete-component-inventory'));
      }
    }
    if (eligibleIds.has(entry.backupId)) issues.push(issue('eligible.' + index + '.backupId', 'duplicate-id'));
    eligibleIds.add(entry.backupId);
    reclaimedBytes += entry.sizeBytes;
    eligible.push(entry);
  }

  for (let index = 0; index < value.protected.length; index += 1) {
    const parsed = validateRetentionEntry(value.protected[index], 'protected.' + index, true);
    if (parsed.ok === false) {
      issues.push(...parsed.issues);
      continue;
    }
    const entry = parsed.value as ProtectedRetentionEntry;
    const summary = known.get(entry.backupId);
    if (!summary) issues.push(issue('protected.' + index + '.backupId', 'unknown-backup'));
    else {
      if (summary.sizeBytes !== entry.sizeBytes) {
        issues.push(issue('protected.' + index + '.sizeBytes', 'size-mismatch'));
      }
      if (summary.integrityState !== 'verified' && entry.reason !== 'integrity-not-verified') {
        issues.push(issue('protected.' + index + '.reason', 'unverified-backup-must-remain-protected'));
      }
    }
    if (protectedIds.has(entry.backupId)) issues.push(issue('protected.' + index + '.backupId', 'duplicate-id'));
    protectedIds.add(entry.backupId);
    protectedEntries.push(entry);
  }

  for (const id of eligibleIds) {
    if (protectedIds.has(id)) issues.push(issue('eligible', 'eligible-and-protected-overlap'));
  }

  const inUse = new Set(context.inUseBackupIds ?? []);
  for (const id of inUse) {
    if (eligibleIds.has(id)) issues.push(issue('eligible', 'backup-in-use'));
  }

  const lastKnownGood = [...known.values()]
    .filter((summary) => summary.status === 'verified' && summary.integrityState === 'verified' && hasCompleteComponentInventory(summary))
    .sort((left, right) => right.createdAtUtc.localeCompare(left.createdAtUtc))[0];
  if (lastKnownGood && eligibleIds.has(lastKnownGood.id)) {
    issues.push(issue('eligible', 'last-known-good-protected'));
  }

  if (reclaimedBytes !== value.estimatedReclaimedBytes) {
    issues.push(issue('estimatedReclaimedBytes', 'estimate-mismatch'));
  }
  if (issues.length > 0) return { ok: false, issues };

  return valid({
    generatedAtUtc: value.generatedAtUtc as string,
    indexRevision: value.indexRevision as string,
    eligible,
    protected: protectedEntries,
    estimatedReclaimedBytes: value.estimatedReclaimedBytes as number,
  });
}
