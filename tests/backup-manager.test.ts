import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import type { RecoveryManifestV2 } from '../src/backups/recovery-manifest.ts';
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
  await mkdir(stateDirectory);
  await mkdir(packageDirectory);
  let calls = 0;
  const createBackup = async (origin: 'manual' | 'scheduled') => {
    calls += 1;
    const id = randomUUID();
    const createdAtUtc = new Date(Date.parse(timestamp) + calls * 1000).toISOString();
    const packageFileName = `folio-database-${id}.folio-backup`;
    const packagePath = path.join(packageDirectory, id);
    await mkdir(packagePath);
    await writeFile(path.join(packagePath, packageFileName), `portable-package-${origin}-${calls}`, { mode: 0o600 });
    return {
      manifest: { ...manifest(id, createdAtUtc), origin },
      packageFileName,
      packageSizeBytes: Buffer.byteLength(`portable-package-${origin}-${calls}`),
    };
  };
  const manager = await createBackupManager({
    stateDirectory,
    packageDirectory,
    createBackup,
    now: options.now ?? (() => new Date(timestamp)),
  });
  return {
    root,
    stateDirectory,
    packageDirectory,
    manager,
    get calls() { return calls; },
    createBackup,
    async dispose() {
      await rm(root, { recursive: true, force: true });
    },
  };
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
    await assert.rejects(value.manager.deleteBackup(backup.id), /integrity|verified|protected/i);
    assert.equal('restoreBackup' in value.manager, false);
  } finally {
    await value.dispose();
  }
});
