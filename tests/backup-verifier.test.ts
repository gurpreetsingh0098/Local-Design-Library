import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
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

test('verifier fixture writes a real newline after each trusted recipient', async () => {
  const fixture = await makeVerifierFixture();
  try {
    assert.equal(
      await readFile(fixture.recipientsFile, 'utf8'),
      'age1pq1' + 'q'.repeat(32) + '\n',
    );
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

async function makeVerifierFixture(): Promise<{
  root: string;
  backupId: string;
  identityFile: string;
  tokenFile: string;
  recipientsFile: string;
  packageRoot: string;
  env: NodeJS.ProcessEnv;
}> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'folio-verifier-test-'));
  const backupId = randomUUID();
  const identityFile = path.join(root, 'identity.txt');
  const tokenFile = path.join(root, 'verifier-token');
  const recipientsFile = path.join(root, 'recipients.txt');
  const packageRoot = path.join(root, 'packages');
  await Promise.all([
    writeFile(identityFile, 'synthetic one-shot identity', { mode: 0o600 }),
    writeFile(tokenFile, 'v'.repeat(64), { mode: 0o600 }),
    writeFile(recipientsFile, 'age1pq1' + 'q'.repeat(32) + '\\n', { mode: 0o600 }),
    mkdir(packageRoot),
  ]);
  return {
    root,
    backupId,
    identityFile,
    tokenFile,
    recipientsFile,
    packageRoot,
    env: {
      ...process.env,
      FOLIO_RECOVERY_PACKAGE_DIR: packageRoot,
      FOLIO_AGE_IDENTITY_FILE: identityFile,
      FOLIO_AGE_RECIPIENTS_FILE: recipientsFile,
      FOLIO_BACKUP_VERIFIER_TOKEN_FILE: tokenFile,
    },
  };
}

test('one-shot verifier refuses a symlinked package root', async () => {
  const fixture = await makeVerifierFixture();
  const realRoot = path.join(fixture.root, 'real-packages');
  await mkdir(realRoot);
  const linkRoot = path.join(fixture.root, 'linked-packages');
  await symlink(realRoot, linkRoot);
  try {
    const result = spawnSync(process.execPath, [verifier, fixture.backupId], {
      cwd: root,
      encoding: 'utf8',
      timeout: 5_000,
      env: { ...fixture.env, FOLIO_RECOVERY_PACKAGE_DIR: linkRoot },
    });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), safeFailure);
    assert.equal(result.stderr.includes(fixture.backupId), false);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test('one-shot verifier refuses symlinked backup-set directories and package files', async () => {
  const fixture = await makeVerifierFixture();
  const outside = path.join(fixture.root, 'outside');
  await mkdir(outside);
  const backupLink = path.join(fixture.packageRoot, fixture.backupId);
  await symlink(outside, backupLink);
  try {
    const directoryResult = spawnSync(process.execPath, [verifier, fixture.backupId], {
      cwd: root,
      encoding: 'utf8',
      timeout: 5_000,
      env: fixture.env,
    });
    assert.equal(directoryResult.status, 1);
    assert.equal(directoryResult.stderr.trim(), safeFailure);

    await rm(backupLink);
    await mkdir(backupLink);
    const packagePath = path.join(backupLink, 'folio-database-' + fixture.backupId + '.folio-backup');
    const outsidePackage = path.join(outside, 'package.folio-backup');
    await writeFile(outsidePackage, 'synthetic non-empty package');
    await symlink(outsidePackage, packagePath);
    const packageResult = spawnSync(process.execPath, [verifier, fixture.backupId], {
      cwd: root,
      encoding: 'utf8',
      timeout: 5_000,
      env: fixture.env,
    });
    assert.equal(packageResult.status, 1);
    assert.equal(packageResult.stderr.trim(), safeFailure);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});
