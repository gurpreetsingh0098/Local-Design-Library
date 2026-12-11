import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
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
    writeFile(recipientsFile, 'age1pq1' + 'q'.repeat(32) + '\n', { mode: 0o600 }),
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

type VerifierArchiveOptions = {
  additionalMembers?: string[];
  componentEntry?: 'regular' | 'symlink' | 'hardlink';
  duplicateManifest?: boolean;
  unsafePath?: 'absolute' | 'traversal';
  malformedArchive?: boolean;
};

async function createVerifierArchiveFixture(
  fixture: Awaited<ReturnType<typeof makeVerifierFixture>>,
  options: VerifierArchiveOptions = {},
): Promise<string> {
  const backupDirectory = path.join(fixture.packageRoot, fixture.backupId);
  const sourceDirectory = path.join(fixture.root, 'archive-source');
  const databaseDirectory = path.join(sourceDirectory, 'components', 'database');
  const manifestPath = path.join(sourceDirectory, 'manifest.json');
  const payloadPath = path.join(databaseDirectory, 'payload.age');
  const packagePath = path.join(backupDirectory, 'folio-database-' + fixture.backupId + '.folio-backup');
  await Promise.all([
    mkdir(databaseDirectory, { recursive: true }),
    mkdir(backupDirectory, { recursive: true }),
  ]);
  await Promise.all([
    writeFile(manifestPath, '{}'),
    writeFile(path.join(sourceDirectory, 'manifest.sha256'), '0'.repeat(64) + '\\n'),
    writeFile(payloadPath, 'synthetic encrypted payload'),
  ]);

  for (const member of options.additionalMembers ?? []) {
    const memberPath = path.join(sourceDirectory, ...member.split('/'));
    await mkdir(path.dirname(memberPath), { recursive: true });
    await writeFile(memberPath, 'unexpected member');
  }

  if (options.componentEntry === 'symlink') {
    await rm(payloadPath);
    await symlink('/etc/passwd', payloadPath);
  } else if (options.componentEntry === 'hardlink') {
    await rm(payloadPath);
    await link(manifestPath, payloadPath);
  }

  if (options.malformedArchive) {
    await writeFile(packagePath, 'not a tar archive');
  } else {
    const transform = options.unsafePath === 'absolute'
      ? 's|^components/database/payload.age$|/tmp/folio-verifier-payload.age|'
      : options.unsafePath === 'traversal'
        ? 's|^components/database/payload.age$|../payload.age|'
        : null;
    const entries = [
      'manifest.json',
      'manifest.sha256',
      'components/database/payload.age',
      ...(options.additionalMembers ?? []),
    ];
    const created = spawnSync('tar', [
      ...(transform ? ['-P'] : []),
      '-cf',
      packagePath,
      ...(transform ? ['--transform=' + transform] : []),
      '-C',
      sourceDirectory,
      ...entries,
    ], { encoding: 'utf8', timeout: 5_000 });
    assert.equal(created.status, 0, created.stderr || created.stdout);

    if (options.duplicateManifest) {
      const duplicate = spawnSync('tar', ['-rf', packagePath, '-C', sourceDirectory, 'manifest.json'], {
        encoding: 'utf8',
        timeout: 5_000,
      });
      assert.equal(duplicate.status, 0, duplicate.stderr || duplicate.stdout);
    }
  }

  const packageBytes = await readFile(packagePath);
  const packageDigest = createHash('sha256').update(packageBytes).digest('hex');
  await writeFile(packagePath + '.sha256', packageDigest + '\\n', { mode: 0o600 });
  return packagePath;
}

function runVerifierFixture(fixture: Awaited<ReturnType<typeof makeVerifierFixture>>) {
  return spawnSync(process.execPath, [verifier, fixture.backupId], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5_000,
    env: fixture.env,
  });
}

test('one-shot verifier rejects malformed tar containers before package parsing', async () => {
  const fixture = await makeVerifierFixture();
  try {
    await createVerifierArchiveFixture(fixture, { malformedArchive: true });
    const result = runVerifierFixture(fixture);
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), safeFailure);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test('one-shot verifier rejects duplicate and unexpected regular archive members', async () => {
  for (const options of [{ duplicateManifest: true }, { additionalMembers: ['unexpected.txt'] }]) {
    const fixture = await makeVerifierFixture();
    try {
      await createVerifierArchiveFixture(fixture, options);
      const result = runVerifierFixture(fixture);
      assert.equal(result.status, 1);
      assert.equal(result.stderr.trim(), safeFailure);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  }
});

test('one-shot verifier rejects symbolic and hard-linked database component members', async () => {
  for (const componentEntry of ['symlink', 'hardlink'] as const) {
    const fixture = await makeVerifierFixture();
    try {
      await createVerifierArchiveFixture(fixture, { componentEntry });
      const result = runVerifierFixture(fixture);
      assert.equal(result.status, 1);
      assert.equal(result.stderr.trim(), safeFailure);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  }
});

test('one-shot verifier rejects absolute and parent-traversal archive member paths', async () => {
  for (const unsafePath of ['absolute', 'traversal'] as const) {
    const fixture = await makeVerifierFixture();
    try {
      await createVerifierArchiveFixture(fixture, { unsafePath });
      const result = runVerifierFixture(fixture);
      assert.equal(result.status, 1);
      assert.equal(result.stderr.trim(), safeFailure);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  }
});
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
