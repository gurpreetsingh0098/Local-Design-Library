import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const verifier = path.join(root, 'scripts/backup-verifier.ts');
const safeFailure = 'Backup verification did not complete. The package remains unverified unless a valid receipt was accepted.';

test('one-shot verifier accepts only one canonical backup-set UUID and never echoes invalid arguments', () => {
  const cases = [
    [],
    ['../etc/passwd'],
    ['folio-database-9b2a3d7e-6f12-4d3e-8a90-7b3e9c5a1d42.folio-backup'],
    ['9b2a3d7e-6f12-4d3e-8a90-7b3e9c5a1d42', '/host/private/backup'],
  ];
  for (const args of cases) {
    const result = spawnSync(process.execPath, [verifier, ...args], {
      cwd: root,
      encoding: 'utf8',
      timeout: 5_000,
      env: { PATH: process.env.PATH ?? '' },
    });
    assert.equal(result.status, 1, JSON.stringify(args));
    assert.equal(result.stderr.trim(), safeFailure);
    for (const argument of args) assert.equal(result.stderr.includes(argument), false);
  }
});

test('a canonical ID without the one-shot key fails closed and stays unverified', () => {
  const backupId = '9b2a3d7e-6f12-4d3e-8a90-7b3e9c5a1d42';
  const result = spawnSync(process.execPath, [verifier, backupId], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5_000,
    env: { PATH: process.env.PATH ?? '', FOLIO_AGE_IDENTITY_FILE: '' },
  });
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim(), safeFailure);
  assert.equal(result.stderr.includes(backupId), false);
});
