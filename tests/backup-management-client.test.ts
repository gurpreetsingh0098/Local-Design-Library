import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { BackupManagementClient } from '../src/backups/backup-management-client.ts';
import { parseIdempotencyKey } from '../src/backups/backup-contracts.ts';

const token = 'folio-manager-client-token-' + 'x'.repeat(32);

test('app client sends the internal token and idempotency key without exposing manager state to the browser', async () => {
  let requestedUrl = '';
  let requestedInit: RequestInit | undefined;
  const fetcher: typeof fetch = async (input, init) => {
    requestedUrl = String(input);
    requestedInit = init;
    return new Response(JSON.stringify({
      id: '4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31',
      operation: 'backup',
      state: 'queued',
      createdAtUtc: '2026-12-10T08:00:00.000Z',
      phase: 'Queued',
      progress: { kind: 'indeterminate', phase: 'Queued' },
    }), { status: 202, headers: { 'Content-Type': 'application/json' } });
  };
  const client = new BackupManagementClient({
    baseUrl: 'http://backup-manager:5058',
    token,
    fetcher,
  });
  const idempotencyKey = parseIdempotencyKey(randomUUID())!;
  await client.createBackup({
    idempotencyKey,
    scope: 'database',
  });
  assert.equal(requestedUrl, 'http://backup-manager:5058/v1/backups');
  const headers = new Headers(requestedInit?.headers);
  assert.equal(headers.get('authorization'), 'Bearer ' + token);
  assert.equal(headers.get('idempotency-key'), idempotencyKey);
  assert.equal(JSON.parse(String(requestedInit?.body)).scope, 'database');
});

test('app client streams a bounded recovery package and rejects an invalid manager response', async () => {
  const fetcher: typeof fetch = async () => new Response(new Uint8Array([1, 2, 3, 4]), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.folio.backup',
      'Content-Length': '4',
      'Content-Disposition': 'attachment; filename="folio-database-4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31.folio-backup"',
    },
  });
  const client = new BackupManagementClient({ baseUrl: 'http://backup-manager:5058', token, fetcher });
  const download = await client.getDownload('4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31');
  assert.equal(download.sizeBytes, 4);
  assert.match(download.fileName, /\.folio-backup$/);
  const chunks: Uint8Array[] = [];
  for await (const chunk of download.body) chunks.push(chunk);
  assert.deepEqual(Array.from(Buffer.concat(chunks)), [1, 2, 3, 4]);

  const invalid = new BackupManagementClient({
    baseUrl: 'http://backup-manager:5058',
    token,
    fetcher: async () => new Response('not a backup package', { status: 200 }),
  });
  await assert.rejects(invalid.getDownload('4c2bde93-0b3d-4c77-9aab-9f3a8c3f5e31'), /invalid/i);
});

test('app client validates internal URL and bearer-token configuration', () => {
  assert.throws(() => new BackupManagementClient({ baseUrl: 'ftp://backup-manager:5058', token }));
  assert.throws(() => new BackupManagementClient({ baseUrl: 'http://backup-manager:5058', token: 'short' }));
});
