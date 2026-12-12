import assert from 'node:assert/strict';
import type { BackupJob } from '../src/backups/backup-contracts.ts';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  canTransitionBackupJob,
  normalizeBackupJobProgress,
  parseBackupId,
  parseBackupJobId,
  parseIdempotencyKey,
  parseStagedUploadId,
  toSafeBackupManagerError,
  validateBackupScheduleInput,
  validateBackupSummary,
  validateRetentionPolicy,
  validateRetentionPreview,
  validateStagedBackupUpload,
} from '../src/backups/backup-contracts.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

const backupId = '9b2a3d7e-6f12-4d3e-8a90-7b3e9c5a1d42';
const otherBackupId = '8a2b3c4d-5e6f-4789-8abc-123456789012';
const jobId = '7a2b3c4d-5e6f-4789-8abc-123456789012';
const uploadId = '6a2b3c4d-5e6f-4789-8abc-123456789012';
const retryToken = ['5a2b3c4d', '5e6f', '4789', '8abc', '123456789012'].join('-');

test('retention has a distinct durable job operation', () => {
  const retentionJob: Pick<BackupJob, 'operation'> = { operation: 'retention' };
  assert.equal(retentionJob.operation, 'retention');
});

function validSummary(overrides: Record<string, unknown> = {}) {
  return {
    id: backupId,
    createdAtUtc: '2026-12-08T12:00:00.000Z',
    type: 'database',
    origin: 'manual',
    sourceProvenance: 'unverified-import',
    formatVersion: 2,
    folioVersion: '0.1.0',
    databaseVersion: '11.4.5-MariaDB',
    schemaVersion: '20261208',
    sizeBytes: 1024,
    status: 'verified',
    integrityState: 'verified',
    restoreTest: {
      status: 'failed',
      lastTestedAtUtc: '2026-12-08T13:00:00.000Z',
      failureCode: 'restore-test-failed',
    },
    compatibility: {
      state: 'compatible',
      warnings: [],
    },
    components: [
      { kind: 'database', sizeBytes: 1024, encrypted: true, required: true },
    ],
    ...overrides,
  };
}

test('accepts a fully specified schedule without inventing interval or scope defaults', () => {
  const result = validateBackupScheduleInput({
    enabled: true,
    intervalHours: 24,
    timeZone: 'Asia/Kolkata',
    scope: 'database',
    retention: { enabled: false },
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.intervalHours, 24);
    assert.equal(result.value.timeZone, 'Asia/Kolkata');
    assert.deepEqual(result.value.retention, { enabled: false });
  }
});

test('accepts a disabled schedule only when its configuration is still valid', () => {
  const result = validateBackupScheduleInput({
    enabled: false,
    intervalHours: 720,
    timeZone: 'UTC',
    scope: 'recovery-set',
    retention: { enabled: false },
  });

  assert.equal(result.ok, true);
});

test('rejects missing, fractional, zero and out-of-range schedule intervals', () => {
  const base = {
    enabled: true,
    intervalHours: 24,
    timeZone: 'UTC',
    scope: 'database',
    retention: { enabled: false },
  };

  for (const intervalHours of [undefined, 0, 0.5, 721, Number.MAX_SAFE_INTEGER + 1]) {
    const result = validateBackupScheduleInput({ ...base, intervalHours });
    assert.equal(result.ok, false, 'must reject interval ' + String(intervalHours));
  }
});

test('rejects invalid IANA timezones, unknown scopes and unrecognized schedule fields', () => {
  const base = {
    enabled: true,
    intervalHours: 1,
    timeZone: 'UTC',
    scope: 'database',
    retention: { enabled: false },
  };

  assert.equal(validateBackupScheduleInput({ ...base, timeZone: 'Mars/Olympus_Mons' }).ok, false);
  assert.equal(validateBackupScheduleInput({ ...base, scope: 'full' }).ok, false);
  assert.equal(validateBackupScheduleInput({ ...base, hostPath: '/backups' }).ok, false);
});

test('retention remains opt-in and permits an explicitly disabled empty policy', () => {
  const result = validateRetentionPolicy({ enabled: false });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.enabled, false);
    assert.equal(result.value.maxBackupSets, undefined);
  }
});

test('enabled retention requires at least one explicit bounded limit', () => {
  assert.equal(validateRetentionPolicy({ enabled: true }).ok, false);
  assert.equal(validateRetentionPolicy({ enabled: true, maxBackupSets: 10 }).ok, true);
  assert.equal(validateRetentionPolicy({ enabled: true, maxAgeDays: 30 }).ok, true);
  assert.equal(validateRetentionPolicy({ enabled: true, maxBytes: 1024 }).ok, true);
  assert.equal(validateRetentionPolicy({
    enabled: true,
    maxBackupSets: 10,
    maxAgeDays: 30,
    maxBytes: 1024,
  }).ok, true);
});

test('retention rejects invalid count, age, byte bounds and unknown fields', () => {
  for (const policy of [
    { enabled: true, maxBackupSets: 0 },
    { enabled: true, maxBackupSets: 366 },
    { enabled: true, maxAgeDays: 0 },
    { enabled: true, maxAgeDays: 3651 },
    { enabled: true, maxBytes: 0 },
    { enabled: true, maxBytes: Number.MAX_SAFE_INTEGER + 1 },
    { enabled: true, maxBytes: 1.5 },
    { enabled: true, maxBackupSets: 1, arbitraryPath: '/tmp' },
  ]) {
    assert.equal(validateRetentionPolicy(policy).ok, false, JSON.stringify(policy));
  }
});

test('backup, job, upload and idempotency identifiers accept only canonical opaque UUIDs', () => {
  assert.equal(parseBackupId(backupId), backupId);
  assert.equal(parseBackupJobId(jobId), jobId);
  assert.equal(parseStagedUploadId(uploadId), uploadId);
  assert.equal(parseIdempotencyKey(retryToken), retryToken);

  for (const unsafe of [
    '../backup',
    '../../etc/passwd',
    '/backups/archive',
    'C:\\backup.zip',
    'backup\\..\\secret',
    'not-a-uuid',
    backupId.toUpperCase(),
    backupId + '\\n',
    '',
    null,
    42,
  ]) {
    assert.equal(parseBackupId(unsafe), null, 'must reject ' + String(unsafe));
    assert.equal(parseBackupJobId(unsafe), null, 'must reject job ID ' + String(unsafe));
    assert.equal(parseStagedUploadId(unsafe), null, 'must reject upload ID ' + String(unsafe));
    assert.equal(parseIdempotencyKey(unsafe), null, 'must reject idempotency key ' + String(unsafe));
  }
});

test('job transitions follow the durable one-way lifecycle and reject terminal rewrites', () => {
  assert.equal(canTransitionBackupJob('queued', 'running'), true);
  assert.equal(canTransitionBackupJob('queued', 'failed'), true);
  assert.equal(canTransitionBackupJob('queued', 'cancelled'), true);
  assert.equal(canTransitionBackupJob('running', 'verifying'), true);
  assert.equal(canTransitionBackupJob('running', 'completed'), true);
  assert.equal(canTransitionBackupJob('verifying', 'completed'), true);
  assert.equal(canTransitionBackupJob('running', 'queued'), false);
  assert.equal(canTransitionBackupJob('queued', 'completed'), false);
  assert.equal(canTransitionBackupJob('completed', 'running'), false);
  assert.equal(canTransitionBackupJob('failed', 'completed'), false);
  assert.equal(canTransitionBackupJob('cancelled', 'running'), false);
});

test('job progress remains indeterminate unless valid completed and total units exist', () => {
  assert.deepEqual(
    normalizeBackupJobProgress('Preparing archive'),
    { kind: 'indeterminate', phase: 'Preparing archive' },
  );
  assert.deepEqual(
    normalizeBackupJobProgress('Encrypting', 25, 100),
    { kind: 'determinate', phase: 'Encrypting', completedUnits: 25, totalUnits: 100, percentage: 25 },
  );
  assert.equal(normalizeBackupJobProgress('Encrypting', 0, 0).kind, 'indeterminate');
  assert.equal(normalizeBackupJobProgress('Encrypting', -1, 100).kind, 'indeterminate');
  assert.equal(normalizeBackupJobProgress('Encrypting', 101, 100).kind, 'indeterminate');
  assert.equal(normalizeBackupJobProgress('Encrypting', 1.5, 10).kind, 'indeterminate');
});

test('backup summaries preserve integrity, source provenance and restore-test evidence independently', () => {
  const result = validateBackupSummary(validSummary());

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.integrityState, 'verified');
    assert.equal(result.value.sourceProvenance, 'unverified-import');
    assert.equal(result.value.restoreTest.status, 'failed');
    assert.equal(result.value.restoreTest.failureCode, 'restore-test-failed');
  }
});

test('backup summary validator rejects malformed dates, unsafe sizes and unknown evidence states', () => {
  assert.equal(validateBackupSummary(validSummary({ createdAtUtc: 'yesterday' })).ok, false);
  assert.equal(validateBackupSummary(validSummary({ sizeBytes: Number.MAX_SAFE_INTEGER + 1 })).ok, false);
  assert.equal(validateBackupSummary(validSummary({ integrityState: 'passed' })).ok, false);
  assert.equal(validateBackupSummary(validSummary({ sourceProvenance: 'trusted-manifest' })).ok, false);
  assert.equal(validateBackupSummary(validSummary({
    restoreTest: { status: 'passed', lastTestedAtUtc: null, failureCode: null },
  })).ok, false);
});

test('manager errors expose only stable safe codes and never echo host paths or secrets', () => {
  const error = toSafeBackupManagerError(
    new Error('failed at /backups/private/archive.age with password=hunter2'),
  );

  assert.equal(typeof error.code, 'string');
  assert.equal(typeof error.message, 'string');
  assert.equal(error.message.includes('/backups'), false);
  assert.equal(error.message.includes('hunter2'), false);
});

test('staged uploads accept a safe basename and bounded metadata, never a caller-selected path', () => {
  const input = {
    idempotencyKey: retryToken,
    fileName: 'folio-recovery-20261208.folio-backup',
    sizeBytes: 2048,
    sha256: 'a'.repeat(64),
  };
  assert.equal(validateStagedBackupUpload(input).ok, true);
  assert.equal(validateStagedBackupUpload({ ...input, fileName: '../backup.folio-backup' }).ok, false);
  assert.equal(validateStagedBackupUpload({ ...input, fileName: '/tmp/backup.folio-backup' }).ok, false);
  assert.equal(validateStagedBackupUpload({ ...input, fileName: 'C:\\backup.folio-backup' }).ok, false);
  assert.equal(validateStagedBackupUpload({ ...input, sizeBytes: 0 }).ok, false);
});

test('retention preview protects the last complete integrity-verified recovery point', () => {
  const onlyKnownGood = validSummary();
  const preview = {
    generatedAtUtc: '2026-12-08T14:00:00.000Z',
    indexRevision: 'revision-42',
    eligible: [],
    protected: [{ backupId, sizeBytes: 1024, reason: 'last-known-good' }],
    estimatedReclaimedBytes: 0,
  };

  assert.equal(validateRetentionPreview(preview, [onlyKnownGood]).ok, true);
  assert.equal(validateRetentionPreview({
    ...preview,
    eligible: [{ backupId, sizeBytes: 1024 }],
    protected: [],
    estimatedReclaimedBytes: 1024,
  }, [onlyKnownGood]).ok, false);
});

test('retention preview rejects overlapping IDs, stale index revisions and in-use candidates', () => {
  const summaries = [
    validSummary(),
    validSummary({
      id: otherBackupId,
      createdAtUtc: '2026-12-07T12:00:00.000Z',
      status: 'verified',
    }),
  ];
  const preview = {
    generatedAtUtc: '2026-12-08T14:00:00.000Z',
    indexRevision: 'revision-42',
    eligible: [{ backupId: otherBackupId, sizeBytes: 1024 }],
    protected: [{ backupId, sizeBytes: 1024, reason: 'last-known-good' }],
    estimatedReclaimedBytes: 1024,
  };

  assert.equal(validateRetentionPreview(preview, summaries, {
    currentIndexRevision: 'revision-42',
    inUseBackupIds: [],
  }).ok, true);
  assert.equal(validateRetentionPreview(preview, summaries, {
    currentIndexRevision: 'revision-43',
    inUseBackupIds: [],
  }).ok, false);
  assert.equal(validateRetentionPreview(preview, summaries, {
    currentIndexRevision: 'revision-42',
    inUseBackupIds: [otherBackupId],
  }).ok, false);
  assert.equal(validateRetentionPreview({
    ...preview,
    eligible: [...preview.eligible, { backupId, sizeBytes: 1024 }],
  }, summaries).ok, false, 'the same backup cannot be eligible and protected');
});

test('retention preview only marks verified backups with complete component inventories as eligible', () => {
  const preview = {
    generatedAtUtc: '2026-12-08T14:00:00.000Z',
    indexRevision: 'revision-42',
    eligible: [{ backupId: otherBackupId, sizeBytes: 1024 }],
    protected: [{ backupId, sizeBytes: 1024, reason: 'last-known-good' }],
    estimatedReclaimedBytes: 1024,
  };
  const completeRecoveryComponents = [
    { kind: 'database', sizeBytes: 512, encrypted: true, required: true },
    { kind: 'runtime-config', sizeBytes: 128, encrypted: true, required: true },
    { kind: 'runtime-secrets', sizeBytes: 256, encrypted: true, required: true },
  ];

  const completeRecoverySet = validSummary({
    id: otherBackupId,
    type: 'recovery-set',
    components: completeRecoveryComponents,
  });
  assert.equal(validateRetentionPreview(preview, [validSummary(), completeRecoverySet]).ok, true);

  const rejectedCandidates = [
    validSummary({ id: otherBackupId, status: 'failed' }),
    validSummary({ id: otherBackupId, integrityState: 'unchecked' }),
    validSummary({ id: otherBackupId, type: 'recovery-set' }),
    validSummary({
      id: otherBackupId,
      type: 'recovery-set',
      components: [
        ...completeRecoveryComponents,
        { kind: 'caddy-data', sizeBytes: 64, encrypted: true, required: true },
      ],
    }),
  ];

  for (const candidate of rejectedCandidates) {
    const result = validateRetentionPreview(preview, [validSummary(), candidate]);
    assert.equal(result.ok, false);
    if (result.ok === false) {
      assert.ok(result.issues.some((entry) => entry.path.startsWith('eligible.0')));
    }
  }
});

test('the public management contract contains no live restore operation', () => {
  const contracts = read('src/backups/backup-contracts.ts');
  assert.match(contracts, /export interface BackupManagementPort/);
  assert.doesNotMatch(contracts, /restoreBackup\s*\(/);
  assert.doesNotMatch(contracts, /docker\.sock|child_process|execFile|spawn\s*\(/);
});

test('backup summaries enforce scope inventory and truthful verified states', () => {
  const incompleteRecoverySet = validSummary({ type: 'recovery-set' });
  assert.equal(validateBackupSummary(incompleteRecoverySet).ok, false);

  const databaseWithExtraComponent = validSummary({
    components: [
      { kind: 'database', sizeBytes: 1024, encrypted: true, required: true },
      { kind: 'runtime-config', sizeBytes: 128, encrypted: true, required: false },
    ],
  });
  assert.equal(validateBackupSummary(databaseWithExtraComponent).ok, false);

  const unverifiedStatus = validSummary({ integrityState: 'unchecked' });
  assert.equal(validateBackupSummary(unverifiedStatus).ok, false);

  const incompatibleWithoutWarning = validSummary({ status: 'incompatible' });
  assert.equal(validateBackupSummary(incompatibleWithoutWarning).ok, false);

  const validRecoverySet = validSummary({
    type: 'recovery-set',
    components: [
      { kind: 'database', sizeBytes: 1024, encrypted: true, required: true },
      { kind: 'runtime-config', sizeBytes: 128, encrypted: true, required: true },
      { kind: 'runtime-secrets', sizeBytes: 256, encrypted: true, required: true },
    ],
  });
  assert.equal(validateBackupSummary(validRecoverySet).ok, true);

  const unpairedCaddy = validSummary({
    type: 'recovery-set',
    components: [
      { kind: 'database', sizeBytes: 1024, encrypted: true, required: true },
      { kind: 'runtime-config', sizeBytes: 128, encrypted: true, required: true },
      { kind: 'runtime-secrets', sizeBytes: 256, encrypted: true, required: true },
      { kind: 'caddy-data', sizeBytes: 64, encrypted: true, required: true },
    ],
  });
  assert.equal(validateBackupSummary(unpairedCaddy).ok, false);
});

test('backup summaries accept only the supported legacy and encrypted archive formats', () => {
  assert.equal(validateBackupSummary(validSummary({ formatVersion: 1 })).ok, true);
  assert.equal(validateBackupSummary(validSummary({ formatVersion: 2 })).ok, true);
  for (const formatVersion of [0, 3, 1000, 1.5]) {
    assert.equal(validateBackupSummary(validSummary({ formatVersion })).ok, false);
  }
});

test('unverified records must remain visibly unverified and cannot enter a retention-eligible state', () => {
  const unverified = validSummary({
    status: 'unverified',
    integrityState: 'unchecked',
    sourceProvenance: 'local-job',
  });
  assert.equal(validateBackupSummary(unverified).ok, true);

  const falselyVerified = validSummary({
    status: 'unverified',
    integrityState: 'verified',
  });
  assert.equal(validateBackupSummary(falselyVerified).ok, false);

  const preview = {
    generatedAtUtc: '2026-12-10T08:00:00.000Z',
    indexRevision: 'revision-42',
    eligible: [],
    protected: [{ backupId, sizeBytes: 1024, reason: 'integrity-not-verified' }],
    estimatedReclaimedBytes: 0,
  };
  assert.equal(validateRetentionPreview(preview, [unverified]).ok, true);
  assert.equal(validateRetentionPreview({
    ...preview,
    protected: [{ backupId, sizeBytes: 1024, reason: 'policy-excluded' }],
  }, [unverified]).ok, false);
});
