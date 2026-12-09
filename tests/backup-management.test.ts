import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BACKUP_JOB_STATES,
  createDeterminateProgress,
  isAllowedBackupJobTransition,
  isSafeBackupId,
  isSafeIdempotencyKey,
  isSafeJobId,
  isSafeStagedUploadId,
  sanitizeBackupJobMessage,
  validateBackupJob,
  validateBackupJobProgress,
  validateBackupManagementError,
  validateBackupScheduleInput,
  validateRetentionPreview,
  validateStagedBackupUpload,
  validateBackupSummary,
  validateRetentionPolicy,
} from '../src/backups/backup-contracts.ts';

const validRetention = { enabled: false };
const validSchedule = {
  enabled: true,
  intervalHours: 24,
  timeZone: 'Asia/Kolkata',
  scope: 'recovery-set',
  retention: validRetention,
};

const validSummary = {
  id: '9b2a3d7e-6f12-4d3e-8a90-7b3e9c5a1d42',
  createdAtUtc: '2026-12-09T00:00:00.000Z',
  type: 'recovery-set',
  origin: 'manual',
  sourceProvenance: 'unverified-import',
  formatVersion: 2,
  folioVersion: '1.0.0',
  databaseVersion: '11.4.14-MariaDB',
  schemaVersion: '20261208',
  sizeBytes: 1024,
  status: 'verified',
  integrityState: 'verified',
  restoreTest: {
    state: 'not-tested',
    lastTestedAtUtc: null,
    failureCode: null,
  },
  compatibility: {
    state: 'compatible',
    reasonCodes: [],
  },
  components: [
    {
      kind: 'database',
      archiveFilename: 'folio-db-20261209.sql.gz.age',
      sizeBytes: 1024,
      encryption: 'age',
    },
  ],
};

const validProgress = { kind: 'determinate', completedUnits: 3, totalUnits: 4 };

function job(overrides: Record<string, unknown> = {}) {
  return {
    id: '6c031361-d188-40f3-8751-31f24f6d317b',
    operation: 'backup',
    state: 'running',
    createdAtUtc: '2026-12-09T00:00:00.000Z',
    startedAtUtc: '2026-12-09T00:00:01.000Z',
    phase: 'encrypting',
    progress: { kind: 'indeterminate' },
    message: 'Creating encrypted backup',
    ...overrides,
  };
}

test('accepts a bounded schedule with a valid IANA display timezone', () => {
  const result = validateBackupScheduleInput(validSchedule);
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.intervalHours, 24);
    assert.equal(result.value.timeZone, 'Asia/Kolkata');
    assert.equal(result.value.retention.enabled, false);
  }
});

test('rejects invalid schedule interval, timezone, scope and unknown properties', () => {
  for (const intervalHours of [0, -1, 721, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(validateBackupScheduleInput({ ...validSchedule, intervalHours }).ok, false);
  }
  for (const timeZone of ['', 'Mars/Olympus', '../UTC', 'UTC/../Etc']) {
    assert.equal(validateBackupScheduleInput({ ...validSchedule, timeZone }).ok, false);
  }
  assert.equal(validateBackupScheduleInput({ ...validSchedule, scope: 'everything' }).ok, false);
  assert.equal(validateBackupScheduleInput({ ...validSchedule, dockerSocket: '/var/run/docker.sock' }).ok, false);
});

test('disabled retention never enables pruning and accepts no limits', () => {
  const result = validateRetentionPolicy({ enabled: false });
  assert.equal(result.ok, true);
  if (result.ok) assert.equal(result.value.enabled, false);
});

test('enabled retention requires at least one bounded policy limit', () => {
  assert.equal(validateRetentionPolicy({ enabled: true }).ok, false);
  assert.equal(validateRetentionPolicy({ enabled: true, maxBackupSets: 1 }).ok, true);
  assert.equal(validateRetentionPolicy({ enabled: true, maxAgeDays: 3650 }).ok, true);
  assert.equal(validateRetentionPolicy({ enabled: true, maxBytes: 1 }).ok, true);
  assert.equal(validateRetentionPolicy({ enabled: true, maxBackupSets: 366 }).ok, false);
  assert.equal(validateRetentionPolicy({ enabled: true, maxAgeDays: 0 }).ok, false);
  assert.equal(validateRetentionPolicy({ enabled: true, maxBytes: Number.MAX_SAFE_INTEGER + 1 }).ok, false);
  assert.equal(validateRetentionPolicy({ enabled: true, maxBackupSets: 4, arbitraryPath: '/tmp' }).ok, false);
});

test('opaque backup, job and staged-upload IDs reject path and shell syntax', () => {
  const safe = '9b2a3d7e-6f12-4d3e-8a90-7b3e9c5a1d42';
  assert.equal(isSafeBackupId(safe), true);
  assert.equal(isSafeJobId(safe), true);
  assert.equal(isSafeStagedUploadId(safe), true);
  assert.equal(isSafeIdempotencyKey(safe), true);
  for (const id of ['../backup', '/tmp/backup', 'C:\\temp\\backup', 'a b c', 'backup; rm -rf /', '', '.', '..']) {
    assert.equal(isSafeBackupId(id), false);
    assert.equal(isSafeJobId(id), false);
    assert.equal(isSafeStagedUploadId(id), false);
    assert.equal(isSafeIdempotencyKey(id), false);
  }
});

test('job states expose only durable lifecycle values and legal transitions', () => {
  assert.deepEqual(BACKUP_JOB_STATES, ['queued', 'running', 'verifying', 'completed', 'failed', 'cancelled']);
  assert.equal(isAllowedBackupJobTransition('queued', 'running'), true);
  assert.equal(isAllowedBackupJobTransition('queued', 'failed'), true);
  assert.equal(isAllowedBackupJobTransition('running', 'verifying'), true);
  assert.equal(isAllowedBackupJobTransition('running', 'completed'), true);
  assert.equal(isAllowedBackupJobTransition('verifying', 'completed'), true);
  assert.equal(isAllowedBackupJobTransition('completed', 'running'), false);
  assert.equal(isAllowedBackupJobTransition('failed', 'verifying'), false);
  assert.equal(isAllowedBackupJobTransition('queued', 'completed'), false);
});

test('determinate progress is accepted only with safe, internally consistent completed/total units', () => {
  assert.deepEqual(validateBackupJobProgress({ kind: 'indeterminate' }), { ok: true, value: { kind: 'indeterminate' } });
  const valid = createDeterminateProgress(3, 4);
  assert.equal(valid.ok, true);
  if (valid.ok) assert.deepEqual(valid.value, validProgress);
  for (const [completed, total] of [[-1, 4], [5, 4], [1, 0], [1.5, 4], [1, Number.MAX_SAFE_INTEGER + 1]]) {
    assert.equal(createDeterminateProgress(completed, total).ok, false);
  }
  assert.equal(validateBackupJobProgress({ kind: 'determinate', completedUnits: 1, totalUnits: 0 }).ok, false);
  assert.equal(validateBackupJobProgress({ kind: 'determinate', completedUnits: 1, totalUnits: 2, percent: 99 }).ok, false);
});

test('validates job lifecycle, timestamps, safe IDs and sanitized user-facing messages', () => {
  assert.equal(validateBackupJob(job()).ok, true);
  assert.equal(validateBackupJob(job({ id: '../tmp' })).ok, false);
  assert.equal(validateBackupJob(job({ state: 'done' })).ok, false);
  assert.equal(validateBackupJob(job({ finishedAtUtc: '2026-12-08T23:59:59.000Z' })).ok, false);
  assert.equal(validateBackupJob(job({ progress: { kind: 'determinate', completedUnits: 5, totalUnits: 4 } })).ok, false);
  const message = sanitizeBackupJobMessage('Backup failed: DB_PASSWORD=private-value at /run/secrets/db_password');
  assert.equal(message.includes('private-value'), false);
  assert.equal(message.includes('/run/secrets/db_password'), false);
});

test('integrity, provenance and restore-test evidence remain independent', () => {
  assert.equal(validateBackupSummary(validSummary).ok, true);
  assert.equal(validateBackupSummary({
    ...validSummary,
    sourceProvenance: 'unverified-import',
    integrityState: 'verified',
    restoreTest: { state: 'not-tested', lastTestedAtUtc: null, failureCode: null },
  }).ok, true);
  assert.equal(validateBackupSummary({
    ...validSummary,
    sourceProvenance: 'signature-verified',
    integrityState: 'failed',
    restoreTest: { state: 'passed', lastTestedAtUtc: '2026-12-09T00:00:00.000Z', failureCode: null },
  }).ok, true);
  assert.equal(validateBackupSummary({
    ...validSummary,
    sourceProvenance: 'trusted-because-hash-matched',
  }).ok, false);
  assert.equal(validateBackupSummary({
    ...validSummary,
    integrityState: 'verified',
    restoreTest: { state: 'passed', lastTestedAtUtc: null, failureCode: null },
  }).ok, false);
  assert.equal(validateBackupSummary({
    ...validSummary,
    components: [{ ...validSummary.components[0], archiveFilename: '../escape.tar.age' }],
  }).ok, false);
});

test('sanitizes bounded job messages without exposing secret assignments or filesystem paths', () => {
  const message = sanitizeBackupJobMessage('DB_PASSWORD=top-secret; private key: abc123; restore /var/lib/folio/backups failed');
  assert.equal(message.includes('top-secret'), false);
  assert.equal(message.includes('abc123'), false);
  assert.equal(message.includes('/var/lib/folio/backups'), false);
  assert.ok(message.length <= 240);
  assert.equal(sanitizeBackupJobMessage(''), '');
});

test('exposes maintenance-manager outage as a typed retryable error state', () => {
  const result = validateBackupManagementError({
    name: 'BackupManagementError',
    code: 'manager_unavailable',
    retryable: true,
    message: 'The backup maintenance service is unavailable',
  });
  assert.equal(result.ok, true);
  assert.equal(validateBackupManagementError({
    name: 'BackupManagementError',
    code: 'unknown',
    retryable: true,
    message: 'Failure',
  }).ok, false);
});

test('validates staged uploads without accepting host paths or untrusted file names', () => {
  const input = {
    idempotencyKey: 'upload-2026-12-09-0001',
    originalFilename: 'folio-recovery-set.tar',
    sizeBytes: 1024,
    sha256: 'a'.repeat(64),
    contentType: 'application/x-tar',
  };
  assert.equal(validateStagedBackupUpload(input).ok, true);
  assert.equal(validateStagedBackupUpload({ ...input, originalFilename: '../../etc/passwd' }).ok, false);
  assert.equal(validateStagedBackupUpload({ ...input, sizeBytes: 0 }).ok, false);
  assert.equal(validateStagedBackupUpload({ ...input, sha256: 'bad' }).ok, false);
  assert.equal(validateStagedBackupUpload({ ...input, contentType: 'text/plain' }).ok, false);
});

test('retention preview distinguishes eligible and protected recovery points', () => {
  const preview = {
    evaluatedAtUtc: '2026-12-09T00:00:00.000Z',
    policy: { enabled: true, maxBackupSets: 5 },
    eligible: [{ backupId: 'backup-2026-12-01', sizeBytes: 1024, reasonCode: 'outside_retention_limit' }],
    protected: [{ backupId: 'backup-2026-12-08', sizeBytes: 2048, reasonCode: 'last_verified_recovery_point' }],
    estimatedReclaimedBytes: 1024,
  };
  assert.equal(validateRetentionPreview(preview).ok, true);
  assert.equal(validateRetentionPreview({ ...preview, estimatedReclaimedBytes: -1 }).ok, false);
  assert.equal(validateRetentionPreview({
    ...preview,
    eligible: [{ ...preview.eligible[0], backupId: '../outside' }],
  }).ok, false);
});

test('job transition rejects unknown or terminal-state transitions', () => {
  assert.equal(isAllowedBackupJobTransition('running', 'unknown' as never), false);
  assert.equal(isAllowedBackupJobTransition('completed', 'cancelled'), false);
});
