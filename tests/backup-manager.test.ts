import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import type { RecoveryManifestV2 } from '../src/backups/recovery-manifest.ts';
import type { BackupVerificationReceipt } from '../src/backups/verification-evidence.ts';
import { parseIdempotencyKey } from '../src/backups/backup-contracts.ts';
import { createBackupManager } from '../src/backups/backup-manager.ts';

const timestamp = '2026-12-10T08:00:00.000Z';

function manifest(backupSetId: string, createdAtUtc = timestamp): RecoveryManifestV2 {
  return {
    manifestVersion: 1,
    archiveFormatVersion: 2,
    backupSetId,
    createdAtUtc,
    origin: 'manual',
    scope: 'database',
    folio: { version: '0.1.0', sourceRevision: 'a'.repeat(40) },
    database: { name: 'folio', serverVersion: '11.4.14-MariaDB', schemaVersion: '20261208' },
    sourceLibrary: { mountId: 'primary-library' },
    ingress: { enabled: false },
    components: [{
      kind: 'database',
      archiveFilename: 'database.sql.gz.age',
      sizeBytes: 128,
      sha256: 'b'.repeat(64),
      encryption: { algorithm: 'age', recipientIds: ['age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj'] },
    }],
  };
}

async function fixture(options: { now?: () => Date } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'folio-backup-manager-'));
  const stateDirectory = path.join(root, 'state');
  const packageDirectory = path.join(root, 'packages');
  const maintenanceLockFile = path.join(root, 'maintenance.lock');
  await mkdir(stateDirectory);
  await mkdir(packageDirectory);
  await writeFile(maintenanceLockFile, '', { mode: 0o600 });
  let calls = 0;
  let lastManifestSha256 = '';
  const createdPackages = new Map<string, { manifestSha256: string; components: RecoveryManifestV2['components']; packageFileName: string }>();
  const createBackup = async (origin: 'manual' | 'scheduled') => {
    calls += 1;
    const id = randomUUID();
    const createdAtUtc = new Date(Date.parse(timestamp) + calls * 1000).toISOString();
    const packageFileName = `folio-database-${id}.folio-backup`;
    const packagePath = path.join(packageDirectory, id);
    const manifestValue = { ...manifest(id, createdAtUtc), origin };
    const manifestJson = JSON.stringify(manifestValue);
    lastManifestSha256 = createHash('sha256').update(manifestJson).digest('hex');
    createdPackages.set(id, { manifestSha256: lastManifestSha256, components: manifestValue.components, packageFileName });
    const packageContents = `portable-package-${origin}-${calls}`;
    await mkdir(packagePath);
    await writeFile(path.join(packagePath, packageFileName), packageContents, { mode: 0o600 });
    const packageSha256 = createHash('sha256').update(packageContents).digest('hex');
    await writeFile(path.join(packagePath, packageFileName + '.sha256'), packageSha256 + '\\n', { mode: 0o600 });
    await writeFile(path.join(packagePath, 'evidence.json'), JSON.stringify({
      schemaVersion: 1,
      backupSetId: id,
      createdAtUtc,
      manifestSha256: lastManifestSha256,
      packageFilename: packageFileName,
      packageSizeBytes: Buffer.byteLength(packageContents),
      packageSha256,
      sourceProvenance: 'local-job',
      integrityState: 'unchecked',
      restoreTest: { state: 'not-tested', lastTestedAtUtc: null, failureCode: null },
    }), { mode: 0o600 });
    return {
      manifest: manifestValue,
      manifestSha256: lastManifestSha256,
      packageFileName,
      packageSizeBytes: Buffer.byteLength(packageContents),
    };
  };
  const manager = await createBackupManager({
    stateDirectory,
    packageDirectory,
    maintenanceLockFile,
    createBackup,
    now: options.now ?? (() => new Date(timestamp)),
  });
  return {
    root,
    stateDirectory,
    packageDirectory,
    maintenanceLockFile,
    manager,
    get calls() { return calls; },
    get lastManifestSha256() { return lastManifestSha256; },
    createdPackages,
    createBackup,
    async dispose() {
      await rm(root, { recursive: true, force: true });
    },
  };
}

async function markDatabaseBackupVerified(
  value: Awaited<ReturnType<typeof fixture>>,
  backupId: string,
): Promise<void> {
  const metadata = value.createdPackages.get(backupId);
  assert.ok(metadata, 'test fixture should retain the manifest metadata for every package');
  const packagePath = path.join(value.packageDirectory, backupId, metadata.packageFileName);
  const packageBytes = await readFile(packagePath);
  const receipt: BackupVerificationReceipt = {
    backupId,
    packageSha256: createHash('sha256').update(packageBytes).digest('hex'),
    manifestSha256: metadata.manifestSha256,
    components: metadata.components.map((component) => ({
      kind: component.kind,
      sizeBytes: component.sizeBytes,
      sha256: component.sha256,
      payloadVerified: true,
    })),
    verifierVersion: '1.0.0',
    checkedAtUtc: '2026-12-13T09:00:00.000Z',
    result: 'verified',
    failureCode: null,
  };
  await value.manager.recordVerificationReceipt(backupId, receipt);
}

async function holdExternalMaintenanceLock(lockFile: string): Promise<() => Promise<void>> {
  const child = spawn('flock', [
    '-n',
    lockFile,
    process.execPath,
    '-e',
    "process.stdout.write('LOCK_HELD'); process.stdin.resume(); process.stdin.on('end', () => process.exit(0));",
  ], { stdio: ['pipe', 'pipe', 'ignore'] });
  let acquired = false;
  await new Promise<void>((resolve, reject) => {
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      if (chunk.includes('LOCK_HELD')) {
        acquired = true;
        resolve();
      }
    });
    child.once('error', reject);
    child.once('close', (code) => {
      if (!acquired) reject(new Error('External maintenance lock could not be acquired (' + code + ').'));
    });
  });
  return async () => {
    child.stdin?.end();
    await once(child, 'close');
  };
}

async function createRetentionJournalFixture(
  value: Awaited<ReturnType<typeof fixture>>,
  backupId: string,
): Promise<{ journalPath: string; tombstonePath: string }> {
  const metadata = value.createdPackages.get(backupId);
  assert.ok(metadata);
  const backup = (await value.manager.listBackups()).find((entry) => entry.id === backupId);
  assert.ok(backup);
  const packageDirectory = path.join(value.packageDirectory, backupId);
  const packagePath = path.join(packageDirectory, metadata.packageFileName);
  const packageSha256 = createHash('sha256').update(await readFile(packagePath)).digest('hex');
  const tombstoneDirectory = '.retention-delete-' + backupId + '-' + randomUUID();
  const journalPath = path.join(value.stateDirectory, 'retention-delete-' + backupId + '.json');
  await writeFile(journalPath, JSON.stringify({
    schemaVersion: 1,
    backupId,
    scope: 'database',
    packageFileName: metadata.packageFileName,
    packageSha256,
    manifestSha256: metadata.manifestSha256,
    createdAtUtc: backup.createdAtUtc,
    tombstoneDirectory,
  }), { mode: 0o600 });
  return { journalPath, tombstonePath: path.join(value.packageDirectory, tombstoneDirectory) };
}

test('manager starts with no implicit schedule, backups or retention policy', async () => {
  const value = await fixture();
  try {
    assert.deepEqual(await value.manager.listBackups(), []);
    assert.deepEqual(await value.manager.listJobs(), []);
    assert.equal(await value.manager.getSchedule(), null);
    const state = JSON.parse(await readFile(path.join(value.stateDirectory, 'manager-state.json'), 'utf8')) as {
      schedule: unknown;
      backups: unknown[];
    };
    assert.equal(state.schedule, null);
    assert.deepEqual(state.backups, []);
  } finally {
    await value.dispose();
  }
});

test('schedule updates validate inputs and persist outside the database', async () => {
  const value = await fixture();
  try {
    const schedule = await value.manager.updateSchedule({
      enabled: true,
      intervalHours: 24,
      timeZone: 'Asia/Kolkata',
      scope: 'database',
      retention: { enabled: false },
    });
    assert.equal(schedule.enabled, true);
    assert.equal(schedule.intervalHours, 24);
    assert.equal(schedule.timeZone, 'Asia/Kolkata');
    assert.equal(schedule.scope, 'database');

    await assert.rejects(
      value.manager.updateSchedule({
        enabled: true,
        intervalHours: 721,
        timeZone: 'Mars/Olympus',
        scope: 'database',
        retention: { enabled: false },
      }),
      /schedule|interval|timezone/i,
    );
    await assert.rejects(
      value.manager.updateSchedule({
        enabled: true,
        intervalHours: 24,
        timeZone: 'UTC',
        scope: 'recovery-set',
        retention: { enabled: false },
      }),
      /database-only|scope/i,
    );
    const reopened = await createBackupManager({
      stateDirectory: value.stateDirectory,
      packageDirectory: value.packageDirectory,
      createBackup: value.createBackup,
      now: () => new Date(timestamp),
    });
    assert.equal((await reopened.getSchedule())?.timeZone, 'Asia/Kolkata');
  } finally {
    await value.dispose();
  }
});

test('manual backup requests are idempotent and produce truthful unverified recovery records', async () => {
  const value = await fixture();
  try {
    const idempotencyKey = parseIdempotencyKey(randomUUID())!;
    const first = await value.manager.createBackup({ idempotencyKey, scope: 'database' });
    const duplicate = await value.manager.createBackup({ idempotencyKey, scope: 'database' });
    assert.equal(first.id, duplicate.id);
    await value.manager.waitForIdle();
    const jobs = await value.manager.listJobs();
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0]?.state, 'completed');
    const backups = await value.manager.listBackups();
    assert.equal(backups.length, 1);
    assert.equal(backups[0]?.type, 'database');
    assert.equal(backups[0]?.status, 'unverified');
    assert.equal(backups[0]?.integrityState, 'unchecked');
    assert.equal(backups[0]?.sourceProvenance, 'local-job');
    assert.equal(backups[0]?.restoreTest.status, 'not-tested');
    assert.equal(value.calls, 1);
  } finally {
    await value.dispose();
  }
});

test('an authenticated exact-digest receipt verifies a package without changing provenance or restore-test state', async () => {
  const value = await fixture();
  try {
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    const backup = (await value.manager.listBackups())[0]!;
    const packagePath = path.join(value.packageDirectory, backup.id, `folio-database-${backup.id}.folio-backup`);
    const packageBytes = await readFile(packagePath);
    const receipt = {
      backupId: backup.id,
      packageSha256: createHash('sha256').update(packageBytes).digest('hex'),
      manifestSha256: value.lastManifestSha256,
      components: [{
        kind: 'database',
        sizeBytes: 128,
        sha256: 'b'.repeat(64),
        payloadVerified: true,
      }],
      verifierVersion: '1.0.0',
      checkedAtUtc: '2026-12-11T09:00:00.000Z',
      result: 'verified',
      failureCode: null,
    };

    await value.manager.recordVerificationReceipt(backup.id, receipt);
    await value.manager.recordVerificationReceipt(backup.id, receipt);

    const verified = (await value.manager.listBackups())[0]!;
    assert.equal(verified.integrityState, 'verified');
    assert.equal(verified.status, 'verified');
    assert.equal(verified.sourceProvenance, 'local-job');
    assert.deepEqual(verified.restoreTest, {
      status: 'not-tested',
      lastTestedAtUtc: null,
      failureCode: null,
    });
    const details = await value.manager.getBackupDetails(backup.id);
    assert.equal(details?.verification.integrityState, 'verified');
    assert.equal(details?.verification.checkedAtUtc, receipt.checkedAtUtc);
    assert.equal(details?.verification.failureCode, null);

    const reopened = await createBackupManager({
      stateDirectory: value.stateDirectory,
      packageDirectory: value.packageDirectory,
      createBackup: value.createBackup,
      now: () => new Date(timestamp),
    });
    assert.equal((await reopened.listBackups())[0]?.integrityState, 'verified');
    assert.equal((await reopened.getBackupDetails(backup.id))?.verification.checkedAtUtc, receipt.checkedAtUtc);
  } finally {
    await value.dispose();
  }
});


test('a failed exact-digest receipt persists integrity failure without promoting provenance or restore-test evidence', async () => {
  const value = await fixture();
  try {
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    const backup = (await value.manager.listBackups())[0]!;
    const packagePath = path.join(value.packageDirectory, backup.id, `folio-database-${backup.id}.folio-backup`);
    const packageBytes = await readFile(packagePath);
    const receipt = {
      backupId: backup.id,
      packageSha256: createHash('sha256').update(packageBytes).digest('hex'),
      manifestSha256: value.lastManifestSha256,
      components: [{
        kind: 'database',
        sizeBytes: 128,
        sha256: 'b'.repeat(64),
        payloadVerified: false,
      }],
      verifierVersion: '1.0.0',
      checkedAtUtc: '2026-12-11T09:02:00.000Z',
      result: 'failed',
      failureCode: 'integrity-check-failed',
    };

    await value.manager.recordVerificationReceipt(backup.id, receipt);

    const failed = (await value.manager.listBackups())[0]!;
    assert.equal(failed.integrityState, 'failed');
    assert.equal(failed.status, 'failed');
    assert.equal(failed.sourceProvenance, 'local-job');
    assert.deepEqual(failed.restoreTest, {
      status: 'not-tested',
      lastTestedAtUtc: null,
      failureCode: null,
    });
    const details = await value.manager.getBackupDetails(backup.id);
    assert.equal(details?.verification.integrityState, 'failed');
    assert.equal(details?.verification.failureCode, 'integrity-check-failed');

    const reopened = await createBackupManager({
      stateDirectory: value.stateDirectory,
      packageDirectory: value.packageDirectory,
      createBackup: value.createBackup,
      now: () => new Date(timestamp),
    });
    const persisted = (await reopened.listBackups())[0]!;
    assert.equal(persisted.integrityState, 'failed');
    assert.equal(persisted.sourceProvenance, 'local-job');
    assert.deepEqual(persisted.restoreTest, failed.restoreTest);
  } finally {
    await value.dispose();
  }
});

test('verification receipts reject stale package digests and conflicting repeated evidence', async () => {
  const value = await fixture();
  try {
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    const backup = (await value.manager.listBackups())[0]!;
    const packagePath = path.join(value.packageDirectory, backup.id, `folio-database-${backup.id}.folio-backup`);
    const originalBytes = await readFile(packagePath);
    const packageSha256 = createHash('sha256').update(originalBytes).digest('hex');
    const receipt = {
      backupId: backup.id,
      packageSha256,
      manifestSha256: value.lastManifestSha256,
      components: [{
        kind: 'database',
        sizeBytes: 128,
        sha256: 'b'.repeat(64),
        payloadVerified: true,
      }],
      verifierVersion: '1.0.0',
      checkedAtUtc: '2026-12-11T09:00:00.000Z',
      result: 'verified',
      failureCode: null,
    };

    await writeFile(packagePath, 'tampered-package-bytes');
    await assert.rejects(value.manager.recordVerificationReceipt(backup.id, receipt), /changed|digest|package/i);
    assert.equal((await value.manager.listBackups())[0]?.integrityState, 'unchecked');

    await writeFile(packagePath, originalBytes);
    await value.manager.recordVerificationReceipt(backup.id, receipt);
    await assert.rejects(value.manager.recordVerificationReceipt(backup.id, {
      ...receipt,
      checkedAtUtc: '2026-12-11T09:01:00.000Z',
    }), /conflict|receipt|already/i);
    assert.equal((await value.manager.listBackups())[0]?.integrityState, 'verified');
  } finally {
    await value.dispose();
  }
});

test('manager refuses persisted verified state without a matching digest-bound receipt', async () => {
  const value = await fixture();
  try {
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    const statePath = path.join(value.stateDirectory, 'manager-state.json');
    const stored = JSON.parse(await readFile(statePath, 'utf8')) as {
      backups: Array<{ summary: { status: string; integrityState: string }; verificationReceipt?: unknown }>;
    };
    stored.backups[0]!.summary.status = 'verified';
    stored.backups[0]!.summary.integrityState = 'verified';
    delete stored.backups[0]!.verificationReceipt;
    await writeFile(statePath, JSON.stringify(stored));

    await assert.rejects(createBackupManager({
      stateDirectory: value.stateDirectory,
      packageDirectory: value.packageDirectory,
      createBackup: value.createBackup,
      now: () => new Date(timestamp),
    }), /state is invalid/i);
  } finally {
    await value.dispose();
  }
});

test('manager persists completed jobs and backup metadata across restarts without replaying work', async () => {
  const value = await fixture();
  try {
    const job = await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    assert.equal((await value.manager.getJob(job.id))?.state, 'completed');
    const reopened = await createBackupManager({
      stateDirectory: value.stateDirectory,
      packageDirectory: value.packageDirectory,
      createBackup: async () => {
        throw new Error('A persisted completed job must not be replayed.');
      },
      now: () => new Date(timestamp),
    });
    assert.equal((await reopened.getJob(job.id))?.state, 'completed');
    assert.equal((await reopened.listBackups()).length, 1);
  } finally {
    await value.dispose();
  }
});

test('scheduled backups coalesce missed intervals and run only after an explicit schedule is enabled', async () => {
  const value = await fixture();
  try {
    await value.manager.runScheduledBackupIfDue();
    assert.equal(value.calls, 0);
    await value.manager.updateSchedule({
      enabled: true,
      intervalHours: 12,
      timeZone: 'Asia/Kolkata',
      scope: 'database',
      retention: { enabled: false },
    });
    await value.manager.runScheduledBackupIfDue();
    await value.manager.waitForIdle();
    assert.equal(value.calls, 1);
    await value.manager.runScheduledBackupIfDue();
    assert.equal(value.calls, 1);
  } finally {
    await value.dispose();
  }
});

test('scheduled retry deadline and displayed next due time both respect the failed-run cooldown', async () => {
  let currentTime = new Date(timestamp);
  const value = await fixture({ now: () => new Date(currentTime) });
  try {
    await value.manager.updateSchedule({
      enabled: true,
      intervalHours: 12,
      timeZone: 'Asia/Kolkata',
      scope: 'database',
      retention: { enabled: false },
    });
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();

    const statePath = path.join(value.stateDirectory, 'manager-state.json');
    const persisted = JSON.parse(await readFile(statePath, 'utf8')) as {
      jobs: Array<Record<string, unknown>>;
    };
    const failedAt = new Date(Date.parse(timestamp) + 13 * 60 * 60 * 1000);
    const failedAtUtc = failedAt.toISOString();
    persisted.jobs.unshift({
      id: randomUUID(),
      operation: 'backup',
      origin: 'scheduled',
      state: 'failed',
      createdAtUtc: new Date(failedAt.getTime() - 60_000).toISOString(),
      startedAtUtc: new Date(failedAt.getTime() - 30_000).toISOString(),
      finishedAtUtc: failedAtUtc,
      phase: 'Backup creation failed',
      progress: { kind: 'indeterminate', phase: 'Backup creation failed' },
      failureCode: 'backup-failed',
      message: 'The backup could not be created.',
    });
    await writeFile(statePath, JSON.stringify(persisted), { encoding: 'utf8', mode: 0o600 });

    const reopened = await createBackupManager({
      stateDirectory: value.stateDirectory,
      packageDirectory: value.packageDirectory,
      createBackup: value.createBackup,
      now: () => new Date(currentTime),
    });
    const schedule = await reopened.getSchedule();
    const firstBackup = (await reopened.listBackups())[0]!;
    const retryAt = new Date(failedAt.getTime() + 12 * 60 * 60 * 1000);

    assert.equal(schedule?.lastSuccessAtUtc, firstBackup.createdAtUtc);
    assert.equal(
      schedule?.nextDueAtUtc,
      retryAt.toISOString(),
      'the Settings deadline must match the scheduler cooldown after a failed scheduled run',
    );

    currentTime = new Date(retryAt.getTime() - 1);
    assert.equal(await reopened.runScheduledBackupIfDue(), null);
    currentTime = retryAt;
    const retry = await reopened.runScheduledBackupIfDue();
    assert.ok(retry, 'one coalesced retry becomes eligible at the displayed deadline');
    await reopened.waitForIdle();
    assert.equal((await reopened.listJobs())[0]?.state, 'completed');
  } finally {
    await value.dispose();
  }
});

test('retention preview protects every backup until authenticated integrity verification exists', async () => {
  const value = await fixture();
  try {
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    const preview = await value.manager.previewRetention({ enabled: true, maxBackupSets: 1 });
    assert.deepEqual(preview.eligible, []);
    assert.equal(preview.protected.length, 1);
    assert.equal(preview.protected[0]?.reason, 'integrity-not-verified');
    assert.equal(preview.estimatedReclaimedBytes, 0);
  } finally {
    await value.dispose();
  }
});


test('retention preview uses the verified complete inventory and protects the newest known-good package', async () => {
  const value = await fixture();
  try {
    for (let index = 0; index < 3; index += 1) {
      await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
      await value.manager.waitForIdle();
    }
    const created = await value.manager.listBackups();
    assert.equal(created.length, 3);
    for (const backup of created) await markDatabaseBackupVerified(value, backup.id);

    const preview = await value.manager.previewRetention({ enabled: true, maxBackupSets: 1 });
    assert.deepEqual(preview.eligible.map((entry) => entry.backupId), created.slice(1).map((backup) => backup.id).reverse());
    assert.deepEqual(preview.protected, [{
      backupId: created[0]!.id,
      sizeBytes: created[0]!.sizeBytes,
      reason: 'last-known-good',
    }]);
    assert.equal(
      preview.estimatedReclaimedBytes,
      created.slice(1).reduce((total, backup) => total + backup.sizeBytes, 0),
    );
    assert.match(preview.indexRevision, /^revision-[0-9]+$/);
  } finally {
    await value.dispose();
  }
});


test('retention deletion requires a fresh preview revision and revalidates package eligibility', async () => {
  const value = await fixture();
  try {
    for (let index = 0; index < 3; index += 1) {
      await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
      await value.manager.waitForIdle();
    }
    const created = await value.manager.listBackups();
    for (const backup of created) await markDatabaseBackupVerified(value, backup.id);
    const policy = { enabled: true, maxBackupSets: 1 };
    const preview = await value.manager.previewRetention(policy);
    const selected = preview.eligible[0]!;
    const selectedDirectory = path.join(value.packageDirectory, selected.backupId);

    await value.manager.updateSchedule({
      enabled: false,
      intervalHours: 24,
      timeZone: 'UTC',
      scope: 'database',
      retention: { enabled: false },
    });
    await assert.rejects(
      value.manager.deleteBackup(selected.backupId, { policy, indexRevision: preview.indexRevision }),
      /stale|revision/i,
    );
    assert.ok((await readdir(value.packageDirectory)).includes(selected.backupId));
    const freshPreview = await value.manager.previewRetention(policy);
    const freshSelected = freshPreview.eligible.find((entry) => entry.backupId === selected.backupId);
    assert.ok(freshSelected);
    await value.manager.deleteBackup(selected.backupId, {
      policy,
      indexRevision: freshPreview.indexRevision,
    });

    assert.equal((await value.manager.listBackups()).some((backup) => backup.id === selected.backupId), false);
    assert.equal((await readdir(value.packageDirectory)).includes(selected.backupId), false);
    assert.equal(await readdir(selectedDirectory).then(() => true, () => false), false);
    assert.equal((await value.manager.listBackups()).length, 2);
  } finally {
    await value.dispose();
  }
});

test('retention deletion refuses an in-use package even when the earlier preview marked it eligible', async () => {
  const value = await fixture();
  try {
    for (let index = 0; index < 3; index += 1) {
      await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
      await value.manager.waitForIdle();
    }
    const created = await value.manager.listBackups();
    for (const backup of created) await markDatabaseBackupVerified(value, backup.id);
    const policy = { enabled: true, maxBackupSets: 1 };
    const before = await value.manager.previewRetention(policy);
    const selected = before.eligible[0]!;
    const download = await value.manager.getDownload(selected.backupId);

    await assert.rejects(
      value.manager.deleteBackup(selected.backupId, { policy, indexRevision: before.indexRevision }),
      /in.use|eligible|protected/i,
    );
    assert.ok((await readdir(value.packageDirectory)).includes(selected.backupId));
    for await (const _chunk of download.body) { /* consume the package to release its reservation */ }

    const after = await value.manager.previewRetention(policy);
    assert.ok(after.eligible.some((entry) => entry.backupId === selected.backupId));
    await value.manager.deleteBackup(selected.backupId, { policy, indexRevision: after.indexRevision });
    assert.equal((await value.manager.listBackups()).some((backup) => backup.id === selected.backupId), false);
  } finally {
    await value.dispose();
  }
});


test('manager restores a renamed package when restart finds an uncommitted retention journal', async () => {
  const value = await fixture();
  try {
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    const backup = (await value.manager.listBackups())[0]!;
    await markDatabaseBackupVerified(value, backup.id);
    const metadata = value.createdPackages.get(backup.id)!;
    const originalDirectory = path.join(value.packageDirectory, backup.id);
    const journal = await createRetentionJournalFixture(value, backup.id);
    await rename(originalDirectory, journal.tombstonePath);

    const reopened = await createBackupManager({
      stateDirectory: value.stateDirectory,
      packageDirectory: value.packageDirectory,
      maintenanceLockFile: value.maintenanceLockFile,
      createBackup: value.createBackup,
      now: () => new Date(timestamp),
    });

    assert.equal((await reopened.listBackups()).some((entry) => entry.id === backup.id), true);
    assert.ok((await readdir(originalDirectory)).includes(metadata.packageFileName));
    assert.equal(await readdir(journal.tombstonePath).then(() => true, () => false), false);
    assert.equal(await readFile(journal.journalPath, 'utf8').then(() => true, () => false), false);
  } finally {
    await value.dispose();
  }
});

test('manager finishes a committed retention tombstone after restart without re-indexing the deleted package', async () => {
  const value = await fixture();
  try {
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    const backup = (await value.manager.listBackups())[0]!;
    await markDatabaseBackupVerified(value, backup.id);
    const originalDirectory = path.join(value.packageDirectory, backup.id);
    const journal = await createRetentionJournalFixture(value, backup.id);
    await rename(originalDirectory, journal.tombstonePath);

    const statePath = path.join(value.stateDirectory, 'manager-state.json');
    const stored = JSON.parse(await readFile(statePath, 'utf8')) as {
      revision: number;
      backups: Array<{ summary: { id: string } }>;
    };
    stored.backups = stored.backups.filter((record) => record.summary.id !== backup.id);
    stored.revision += 1;
    await writeFile(statePath, JSON.stringify(stored), { mode: 0o600 });

    const reopened = await createBackupManager({
      stateDirectory: value.stateDirectory,
      packageDirectory: value.packageDirectory,
      maintenanceLockFile: value.maintenanceLockFile,
      createBackup: value.createBackup,
      now: () => new Date(timestamp),
    });

    assert.equal((await reopened.listBackups()).some((entry) => entry.id === backup.id), false);
    assert.equal(await readdir(journal.tombstonePath).then(() => true, () => false), false);
    assert.equal(await readFile(journal.journalPath, 'utf8').then(() => true, () => false), false);
  } finally {
    await value.dispose();
  }
});

test('retention deletion fails closed while another process holds the shared maintenance lock', async () => {
  const value = await fixture();
  let release: (() => Promise<void>) | null = null;
  try {
    for (let index = 0; index < 3; index += 1) {
      await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
      await value.manager.waitForIdle();
    }
    const backups = await value.manager.listBackups();
    for (const backup of backups) await markDatabaseBackupVerified(value, backup.id);
    const policy = { enabled: true, maxBackupSets: 1 };
    const preview = await value.manager.previewRetention(policy);
    const selected = preview.eligible[0]!;
    release = await holdExternalMaintenanceLock(value.maintenanceLockFile);

    await assert.rejects(
      value.manager.deleteBackup(selected.backupId, { policy, indexRevision: preview.indexRevision }),
      /another Folio|maintenance operation|lock/i,
    );
    assert.ok((await readdir(value.packageDirectory)).includes(selected.backupId));
  } finally {
    if (release) await release();
    await value.dispose();
  }
});

test('downloads expose a portable stream and details never expose storage paths', async () => {
  const value = await fixture();
  try {
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    const backup = (await value.manager.listBackups())[0]!;
    const details = await value.manager.getBackupDetails(backup.id);
    assert.ok(details);
    assert.equal(JSON.stringify(details).includes(value.root), false);

    const download = await value.manager.getDownload(backup.id);
    assert.match(download.fileName, /^folio-database-[0-9a-f-]+\.folio-backup$/);
    const chunks: Uint8Array[] = [];
    for await (const chunk of download.body) chunks.push(chunk);
    assert.equal(Buffer.concat(chunks).toString('utf8'), 'portable-package-manual-1');
  } finally {
    await value.dispose();
  }
});

test('manager refuses deletion of unverified backups and never offers a live restore operation', async () => {
  const value = await fixture();
  try {
    await value.manager.createBackup({ idempotencyKey: parseIdempotencyKey(randomUUID())!, scope: 'database' });
    await value.manager.waitForIdle();
    const backup = (await value.manager.listBackups())[0]!;
    const policy = { enabled: true, maxBackupSets: 1 };
    const preview = await value.manager.previewRetention(policy);
    await assert.rejects(
      value.manager.deleteBackup(backup.id, { policy, indexRevision: preview.indexRevision }),
      /integrity|verified|protected|eligible/i,
    );
    assert.equal('restoreBackup' in value.manager, false);
  } finally {
    await value.dispose();
  }
});


test('pending automatic verification exposes only unchecked scheduled database packages', async () => {
  const value = await fixture();
  try {
    await value.manager.updateSchedule({
      enabled: true,
      intervalHours: 1,
      timeZone: 'UTC',
      scope: 'database',
      retention: { enabled: false },
    });
    const scheduledJob = await value.manager.runScheduledBackupIfDue();
    assert.ok(scheduledJob);
    await value.manager.waitForIdle();
    const scheduled = (await value.manager.listBackups())[0]!;
    assert.equal(scheduled.origin, 'scheduled');

    await value.manager.createBackup({
      idempotencyKey: parseIdempotencyKey(randomUUID())!,
      scope: 'database',
    });
    await value.manager.waitForIdle();

    assert.deepEqual(await value.manager.listPendingScheduledVerificationIds(), [scheduled.id]);

    const statePath = path.join(value.stateDirectory, 'manager-state.json');
    const state = JSON.parse(await readFile(statePath, 'utf8')) as {
      backups: Array<{ summary: { id: string; sourceProvenance: string } }>;
    };
    const imported = state.backups.find((record) => record.summary.id === scheduled.id);
    assert.ok(imported);
    imported.summary.sourceProvenance = 'unverified-import';
    await writeFile(statePath, JSON.stringify(state));
    const reopened = await createBackupManager({
      stateDirectory: value.stateDirectory,
      packageDirectory: value.packageDirectory,
      createBackup: value.createBackup,
      now: () => new Date(timestamp),
    });
    assert.deepEqual(await reopened.listPendingScheduledVerificationIds(), []);
  } finally {
    await value.dispose();
  }
});


test('manager discovers a locally packaged recovery set and accepts only its complete digest-bound component receipt', async () => {
  const value = await fixture();
  try {
    await value.manager.updateSchedule({
      enabled: true,
      intervalHours: 24,
      timeZone: 'UTC',
      scope: 'database',
      retention: { enabled: false },
    });
    await value.manager.createBackup({
      idempotencyKey: parseIdempotencyKey(randomUUID())!,
      scope: 'database',
    });
    await value.manager.waitForIdle();
    const databaseBackup = (await value.manager.listBackups())[0]!;
    const backupId = randomUUID();
    const createdAtUtc = '2026-12-12T09:00:00.000Z';
    const recipientId = 'age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj';
    const componentPayloads = {
      database: Buffer.from('database-ciphertext'),
      'runtime-config': Buffer.from('runtime-config-ciphertext'),
      'runtime-secrets': Buffer.from('runtime-secrets-ciphertext'),
    };
    const components = Object.entries(componentPayloads).map(([kind, bytes]) => ({
      kind: kind as 'database' | 'runtime-config' | 'runtime-secrets',
      archiveFilename: kind + '.tar.gz.age',
      sizeBytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      encryption: { algorithm: 'age' as const, recipientIds: [recipientId] },
    }));
    const recoveryManifest: RecoveryManifestV2 = {
      ...manifest(backupId, createdAtUtc),
      scope: 'recovery-set',
      sourceLibrary: { mountId: 'primary-library', operatorBackupReference: 'snapshot-ci-001' },
      components,
    };
    const directory = path.join(value.packageDirectory, backupId);
    const source = path.join(value.root, 'recovery-source');
    const packageFileName = 'folio-recovery-set-' + backupId + '.folio-backup';
    const packagePath = path.join(directory, packageFileName);
    await mkdir(path.join(source, 'components'), { recursive: true });
    await mkdir(directory, { recursive: true });
    const manifestBytes = Buffer.from(JSON.stringify(recoveryManifest));
    const manifestSha256 = createHash('sha256').update(manifestBytes).digest('hex');
    await writeFile(path.join(source, 'manifest.json'), manifestBytes);
    await writeFile(path.join(source, 'manifest.sha256'), manifestSha256 + '\n');

    const members = ['manifest.json', 'manifest.sha256'];
    for (const [kind, bytes] of Object.entries(componentPayloads)) {
      const member = 'components/' + kind + '/' + kind + '.tar.gz.age';
      const memberPath = path.join(source, ...member.split('/'));
      await mkdir(path.dirname(memberPath), { recursive: true });
      await writeFile(memberPath, bytes);
      members.push(member);
    }
    const archived = spawnSync('tar', ['--create', '--file', packagePath, '--directory', source, ...members], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(archived.status, 0, archived.stderr || archived.stdout);
    const packageBytes = await readFile(packagePath);
    const packageSha256 = createHash('sha256').update(packageBytes).digest('hex');
    await writeFile(packagePath + '.sha256', packageSha256 + '\n');
    await writeFile(path.join(directory, 'evidence.json'), JSON.stringify({
      schemaVersion: 1,
      backupSetId: backupId,
      createdAtUtc,
      manifestSha256,
      packageFilename: packageFileName,
      packageSizeBytes: packageBytes.length,
      packageSha256,
      sourceProvenance: 'local-job',
      integrityState: 'unchecked',
      restoreTest: { state: 'not-tested', lastTestedAtUtc: null, failureCode: null },
    }));

      const discovered = (await value.manager.listBackups()).find((backup) => backup.id === backupId);
      assert.ok(discovered, 'the recovery-set packager output must enter the durable manager index');
      assert.equal(discovered.type, 'recovery-set');
      assert.equal(discovered.status, 'unverified');
      assert.equal(discovered.integrityState, 'unchecked');
      assert.equal(discovered.sourceProvenance, 'local-job');
      assert.equal(discovered.restoreTest.status, 'not-tested');
      assert.equal(discovered.components.length, 3);
      const schedule = await value.manager.getSchedule();
      assert.equal(schedule?.lastSuccessAtUtc, databaseBackup.createdAtUtc);
      assert.equal(
        schedule?.nextDueAtUtc,
        new Date(Date.parse(databaseBackup.createdAtUtc) + 24 * 60 * 60 * 1000).toISOString(),
        'a newer manual recovery set must not postpone the scheduled database backup deadline',
      );

      const receipt = {
        backupId,
        packageSha256,
        manifestSha256,
        components: components.map((component) => ({
          kind: component.kind,
          sizeBytes: component.sizeBytes,
          sha256: component.sha256,
          payloadVerified: true,
        })),
        verifierVersion: '1.0.0',
        checkedAtUtc: '2026-12-12T09:10:00.000Z',
        result: 'verified' as const,
        failureCode: null,
      };

      await assert.rejects(
        value.manager.recordVerificationReceipt(backupId, {
          ...receipt,
          components: receipt.components.slice(0, 1),
        }),
        /complete|inventory|component/i,
      );
      assert.equal((await value.manager.listBackups()).find((backup) => backup.id === backupId)?.integrityState, 'unchecked');

      await value.manager.recordVerificationReceipt(backupId, receipt);
      const verified = (await value.manager.listBackups()).find((backup) => backup.id === backupId)!;
      assert.equal(verified.integrityState, 'verified');
      assert.equal(verified.status, 'verified');
      assert.equal(verified.sourceProvenance, 'local-job');
      assert.deepEqual(verified.restoreTest, {
        status: 'not-tested',
        lastTestedAtUtc: null,
        failureCode: null,
      });

      const reopened = await createBackupManager({
        stateDirectory: value.stateDirectory,
        packageDirectory: value.packageDirectory,
        createBackup: value.createBackup,
        now: () => new Date(timestamp),
      });
      const persisted = (await reopened.listBackups()).find((backup) => backup.id === backupId);
      assert.equal(persisted?.type, 'recovery-set');
      assert.equal(persisted?.integrityState, 'verified');
      assert.equal(persisted?.sourceProvenance, 'local-job');
      assert.equal(persisted?.restoreTest.status, 'not-tested');
      assert.deepEqual(await readFile(packagePath), packageBytes, 'verification must not mutate portable package bytes');
  } finally {
    await value.dispose();
  }
});
