import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type {
  BackupDownload,
  BackupJob,
  BackupManagementPort,
  BackupSchedule,
  BackupScheduleInput,
  BackupSummary,
  RetentionPolicy,
  RetentionPreview,
} from '../src/backups/backup-contracts.ts';
import { createBackupManagerHttpServer } from '../src/backups/backup-manager-http.ts';
import type { BackupVerificationReceipt } from '../src/backups/verification-evidence.ts';

const token = 'folio-backup-manager-internal-token-' + 'x'.repeat(32);

function mockManager(overrides: Partial<BackupManagementPort> = {}): BackupManagementPort {
  const schedule: BackupSchedule = {
    enabled: true,
    intervalHours: 24,
    timeZone: 'Asia/Kolkata',
    scope: 'database',
    retention: { enabled: false },
    lastSuccessAtUtc: null,
    nextDueAtUtc: null,
  };
  const emptyPreview: RetentionPreview = {
    generatedAtUtc: '2026-12-10T08:00:00.000Z',
    indexRevision: 'revision-1',
    eligible: [],
    protected: [],
    estimatedReclaimedBytes: 0,
  };
  return {
    listBackups: async () => [] as BackupSummary[],
    getSchedule: async () => schedule,
    listJobs: async () => [],
    updateSchedule: async (input: BackupScheduleInput) => ({ ...input, lastSuccessAtUtc: null, nextDueAtUtc: null }),
    createBackup: async () => ({
      id: '4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31',
      operation: 'backup',
      state: 'queued',
      createdAtUtc: '2026-12-10T08:00:00.000Z',
      phase: 'Queued',
      progress: { kind: 'indeterminate', phase: 'Queued' },
    }) as BackupJob,
    getJob: async () => null,
    getBackupDetails: async () => null,
    stageUpload: async () => { throw new Error('Uploads are not enabled.'); },
    getStagedUpload: async () => null,
    deleteBackup: async () => {},
    getDownload: async () => ({
      fileName: 'folio-database-4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31.folio-backup',
      contentType: 'application/vnd.folio.backup',
      sizeBytes: 4,
      body: (async function* () { yield new TextEncoder().encode('test'); })(),
    }) satisfies BackupDownload,
    previewRetention: async (_policy: RetentionPolicy) => emptyPreview,
    ...overrides,
  };
}

async function startServer(
  manager: BackupManagementPort,
  verifier?: {
    token: string;
    listPendingBackupIds?: () => Promise<string[]>;
    recordReceipt: (backupId: string, receipt: BackupVerificationReceipt) => Promise<void>;
  },
) {
  const server = createBackupManagerHttpServer({
    manager,
    token,
    ...(verifier ? {
      verifier: {
        ...verifier,
        listPendingBackupIds: verifier.listPendingBackupIds ?? (async () => []),
      },
    } : {}),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

test('manager HTTP health is local-only while all management endpoints require the shared bearer token', async (t) => {
  const { server, baseUrl } = await startServer(mockManager());
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

  const health = await fetch(baseUrl + '/health');
  assert.equal(health.status, 200);
  const unauthorized = await fetch(baseUrl + '/v1/backups');
  assert.equal(unauthorized.status, 401);
  const wrongToken = await fetch(baseUrl + '/v1/backups', {
    headers: { Authorization: 'Bearer wrong-token' },
  });
  assert.equal(wrongToken.status, 401);
  assert.match(await wrongToken.text(), /unauthorized/i);
});

test('authenticated schedule and manual-backup requests are validated and forwarded to the manager port', async (t) => {
  let updated: BackupScheduleInput | null = null;
  let created: { idempotencyKey: string; scope: string } | null = null;
  const manager = mockManager({
    updateSchedule: async (input) => {
      updated = input;
      return { ...input, lastSuccessAtUtc: null, nextDueAtUtc: null };
    },
    createBackup: async (input) => {
      created = { idempotencyKey: input.idempotencyKey, scope: input.scope ?? 'database' };
      return {
        id: '4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31',
        operation: 'backup',
        state: 'queued',
        createdAtUtc: '2026-12-10T08:00:00.000Z',
        phase: 'Queued',
        progress: { kind: 'indeterminate', phase: 'Queued' },
      } as BackupJob;
    },
  });
  const { server, baseUrl } = await startServer(manager);
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const headers = {
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json',
  };
  const idempotencyKey = randomUUID();

  const scheduleResponse = await fetch(baseUrl + '/v1/schedule', {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      enabled: true,
      intervalHours: 24,
      timeZone: 'Asia/Kolkata',
      scope: 'database',
      retention: { enabled: false },
    }),
  });
  assert.equal(scheduleResponse.status, 200);
  assert.equal(updated?.timeZone, 'Asia/Kolkata');

  const backupResponse = await fetch(baseUrl + '/v1/backups', {
    method: 'POST',
    headers: { ...headers, 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify({ scope: 'database' }),
  });
  assert.equal(backupResponse.status, 202);
  assert.equal(created?.idempotencyKey, idempotencyKey);

  const invalidBody = await fetch(baseUrl + '/v1/backups', {
    method: 'POST',
    headers,
    body: JSON.stringify({ scope: 'recovery-set', idempotencyKey: '../bad' }),
  });
  assert.equal(invalidBody.status, 400);
});


test('only the verifier credential can submit a well-formed receipt and it cannot use manager operations', async (t) => {
  const verifierToken = 'folio-backup-verifier-token-' + 'v'.repeat(32);
  const backupId = '9b2a3d7e-6f12-4d3e-8a90-7b3e9c5a1d42';
  const receipt: BackupVerificationReceipt = {
    backupId,
    packageSha256: 'a'.repeat(64),
    manifestSha256: 'b'.repeat(64),
    components: [{
      kind: 'database',
      sizeBytes: 2048,
      sha256: 'c'.repeat(64),
      payloadVerified: true,
    }],
    verifierVersion: '1.0.0',
    checkedAtUtc: '2026-12-11T09:00:00.000Z',
    result: 'verified',
    failureCode: null,
  };
  let received: { backupId: string; receipt: BackupVerificationReceipt } | null = null;
  const pendingIds = [backupId, '8a2b3c4d-5e6f-4789-8abc-123456789012'];
  const { server, baseUrl } = await startServer(mockManager(), {
    token: verifierToken,
    listPendingBackupIds: async () => pendingIds,
    recordReceipt: async (id, value) => { received = { backupId: id, receipt: value }; },
  });
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

  const route = baseUrl + '/v1/verification-receipts/' + backupId;
  const pendingResponse = await fetch(baseUrl + '/v1/verification-pending', {
    headers: { Authorization: 'Bearer ' + verifierToken },
  });
  assert.equal(pendingResponse.status, 200);
  assert.deepEqual(await pendingResponse.json(), pendingIds);

  const appPendingResponse = await fetch(baseUrl + '/v1/verification-pending', {
    headers: { Authorization: 'Bearer ' + token },
  });
  assert.equal(appPendingResponse.status, 401);
  const verifierPost = await fetch(route, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + verifierToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(receipt),
  });
  assert.equal(verifierPost.status, 204);
  assert.equal(received?.backupId, backupId);
  assert.deepEqual(received?.receipt, receipt);

  const appTokenPost = await fetch(route, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(receipt),
  });
  assert.equal(appTokenPost.status, 401);

  const verifierList = await fetch(baseUrl + '/v1/backups', {
    headers: { Authorization: 'Bearer ' + verifierToken },
  });
  assert.equal(verifierList.status, 401);

  const mismatchedId = await fetch(route, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + verifierToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ ...receipt, backupId: '8a2b3c4d-5e6f-4789-8abc-123456789012' }),
  });
  assert.equal(mismatchedId.status, 400);
});


test('retention delete forwards the reviewed policy and exact preview revision to the manager', async (t) => {
  let received: { backupId: string; policy: RetentionPolicy; indexRevision: string } | null = null;
  const manager = mockManager({
    deleteBackup: async (backupId, request) => {
      received = { backupId, policy: request.policy, indexRevision: request.indexRevision };
    },
  });
  const { server, baseUrl } = await startServer(manager);
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));

  const request = {
    policy: { enabled: true, maxBackupSets: 2 },
    indexRevision: 'revision-42',
  };
  const response = await fetch(baseUrl + '/v1/backups/4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31/delete', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(request),
  });
  assert.equal(response.status, 204);
  assert.deepEqual(received, {
    backupId: '4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31',
    ...request,
  });
});

test('download streams bytes with a safe filename and the manager exposes no restore endpoint', async (t) => {
  const { server, baseUrl } = await startServer(mockManager());
  t.after(() => new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
  const headers = { Authorization: 'Bearer ' + token };
  const id = '4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31';

  const download = await fetch(baseUrl + '/v1/backups/' + id + '/download', { headers });
  assert.equal(download.status, 200);
  assert.equal(download.headers.get('content-type'), 'application/vnd.folio.backup');
  assert.equal(download.headers.get('content-length'), '4');
  assert.match(download.headers.get('content-disposition') ?? '', /folio-database-.*\.folio-backup/);
  assert.equal(await download.text(), 'test');

  const restore = await fetch(baseUrl + '/v1/backups/' + id + '/restore', {
    method: 'POST',
    headers,
  });
  assert.equal(restore.status, 404);
});
