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


const postQuantumRecipient = [
  'age1pq1x34nzsvr0rxjsgdn8zgyhfe8j7ceq5r9rdelkjuh3y235jzxshfg87pzf5zrqtzdxz95paef6caq5aapdmwjjqpjfdyxnzr2zampc3uxy0dg4z2n2',
  'gm9su72p0pc3u0jvev55l694v78snxg3yzvcl7yda0eyytqj6a0ec477lnhcy5hzpz4zq3pxanve4cn62gqj3pjy5lqj9c6kyj4v2z8alktn8zh99970x79g',
  'jkv7522hv9kfz35zsnxhsx8wwtmu9cy3ftzjgwcp4sshn3llnylnpdsyz5jm72vefv4x5vfwytrefxg4wq3mv42wcrvkj742479zrxzpvp2p3e9fed9f0739',
  'vcu80r7ma28qfhnvlv4gfzel9q654dj3zmuvvz893azhxdvs9fxd0r7jzchzcfcs5mkyyjxhw0n2z6dvp9yn9qfdp29h0azxqyjw6v7fhyuzj7zel0uq6j9r',
  'd7wgrpz7mf5dnj43jwsgvrc8qcnhy7tu6dkdujuxzkp9xj43xe8h92ktre2a3u3s8mm5mrp9nr9pwkgtz4mdlq9hgn4fps4k57ff6wddn2fy23t47sm20r8k',
  'm8sd2pcyyafnet8f0dajsrlyjeah4n3mssr6aseevuuskdvq5lzguyvpgwpta742c6698vgutzqgny8usfg0w2he7kq5vyxjd0f9hqg8xk26y9e4th0gezq9',
  '2q4cpp5p2y9hf5f2cje5l0c3sa3a2qxmm38pxxvhxh99yzmfz0zk7r2s64nnwjhkfgfr3gf8xnmppcgmaykvh5sh6g7vk9790rf8ws0axmr2t7z8aae5fq20',
  '29uvcn2ghgt4fu4wgwdc0k0cz52qkvwmuzj8p8k5jgf3xzk5zmrkavjekjrpeq408xz3zxazwkc6tyfmhayrkfpjhwtz5mp8j8guqe43k2q6m2kte03vrw27',
  'y3wmqyu5etmt9dnkwcnnpmu9gz9dekfhdevf42ucshphnrk38ra6hx8w5f8q5ru0xdhrjxmwqf6cused7zc5xvq43r0zscjglpwlptpwydhqw64xz7ptjdye',
  'yzpq2zkxtmzg29gzjpvzva4d3l0cenn9xs297wf4y4ukwrunf57xj6pm7nvrkwvtrt8hwcmgv8x7ajw7258ugf9wvkmk4052ekg87tw5vnx8nq2swyzv77v8',
  'yqlwsenvamr0zssknwts8rrhfuwj7ykysnq9jxy0uv3kuyt22djszjdtvpz6d0s0kwh8ryynddzud92emeyvvyqktd0jtj7rvvg5gch25v8smlvny3kvn5ga',
  'gyz475ze2y6q466xqmz2n3hs77lddeqyta2nch5k2u5yacuk9ywnwfdzvyejnucz724hj77hrrmakm7pr3kxsrxq22ejexlud9fy2kdqmkg5yncz7jm5wv2q',
  'jk5w5kvcpqsry2yqffh2la52dxfjkjq5rzhjzeyn6dupn0qwtyv7s4lwg3xdarsdlwe2y3tujy480y7z39q259fzx6jhd2j0f5hagqpcpees7hzc2yrk5cy7',
  '88uk3s7qvp5cpepx24gvws3m2g433exgwppnkjscec8qu4y9z9r7vccexjcjaen42245lmgmxmuavg9alej92322gvvyy2t6267v09ch64y0m53jff0vjj96',
  's0ypk60hr3jw4myd6m5hpn3xjstx7tl2szhpr5qe8jj08ydjc4wy2rch2fhuy3pdfjax5awe9j99ly5hkntzz9fe5zatgjvzdd0kgtxs25njnajyf6ssekp7',
  'gelxquusn4pt25czh3scj68kq79wdn5tgm6yvm9nzavrg043x3msnygf8dweknw5jmqd0uvny6ttsn09508k0c55zfnegrm9efhxpfqdkmhh6gjtqmwze9py',
  'yzk3tlhl53k2ykx3qheyty7saeq0d3fzv49zc0k',
].join('');

type ValidPackageFixtureOptions = {
  scope?: 'database' | 'recovery-set';
  packageSidecarMismatch?: boolean;
  manifestSidecarMismatch?: boolean;
  componentDigestMismatch?: boolean;
};

async function createValidPackageFixture(
  fixture: Awaited<ReturnType<typeof makeVerifierFixture>>,
  options: ValidPackageFixtureOptions = {},
): Promise<string> {
  const scope = options.scope ?? 'database';
  const backupDirectory = path.join(fixture.packageRoot, fixture.backupId);
  const sourceDirectory = path.join(fixture.root, 'valid-archive-source');
  const databaseDirectory = path.join(sourceDirectory, 'components', 'database');
  const packagePath = path.join(backupDirectory, 'folio-database-' + fixture.backupId + '.folio-backup');
  await Promise.all([
    mkdir(databaseDirectory, { recursive: true }),
    mkdir(backupDirectory, { recursive: true }),
  ]);

  const payload = Buffer.from('synthetic encrypted database component');
  const payloadDigest = createHash('sha256').update(payload).digest('hex');
  const databaseComponent = {
    kind: 'database',
    archiveFilename: 'payload.age',
    sizeBytes: payload.length,
    sha256: options.componentDigestMismatch ? 'f'.repeat(64) : payloadDigest,
    encryption: { algorithm: 'age', recipientIds: [postQuantumRecipient] },
  };
  const components = scope === 'database'
    ? [databaseComponent]
    : [
      databaseComponent,
      {
        kind: 'runtime-config',
        archiveFilename: 'runtime-config.tar.gz.age',
        sizeBytes: 64,
        sha256: 'a'.repeat(64),
        encryption: { algorithm: 'age', recipientIds: [postQuantumRecipient] },
      },
      {
        kind: 'runtime-secrets',
        archiveFilename: 'runtime-secrets.tar.gz.age',
        sizeBytes: 64,
        sha256: 'b'.repeat(64),
        encryption: { algorithm: 'age', recipientIds: [postQuantumRecipient] },
      },
    ];

  const manifest = {
    manifestVersion: 1,
    archiveFormatVersion: 2,
    backupSetId: fixture.backupId,
    createdAtUtc: '2026-12-11T09:00:00.000Z',
    origin: 'manual',
    scope,
    folio: { version: '0.1.0', sourceRevision: 'a'.repeat(40) },
    database: { name: 'folio', serverVersion: '11.4.5-MariaDB', schemaVersion: '20261211' },
    sourceLibrary: {
      mountId: 'primary-library',
      ...(scope === 'recovery-set' ? { operatorBackupReference: 'snapshot-2026-12-11-001' } : {}),
    },
    ingress: { enabled: false },
    components,
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  const manifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
  await Promise.all([
    writeFile(path.join(databaseDirectory, 'payload.age'), payload),
    writeFile(path.join(sourceDirectory, 'manifest.json'), manifestBytes),
    writeFile(
      path.join(sourceDirectory, 'manifest.sha256'),
      (options.manifestSidecarMismatch ? '0'.repeat(64) : manifestDigest) + '\n',
    ),
    writeFile(fixture.recipientsFile, postQuantumRecipient + '\n'),
  ]);

  const created = spawnSync('tar', [
    '-cf', packagePath,
    '-C', sourceDirectory,
    'manifest.json',
    'manifest.sha256',
    'components/database/payload.age',
  ], { encoding: 'utf8', timeout: 5_000 });
  assert.equal(created.status, 0, created.stderr || created.stdout);

  const packageDigest = createHash('sha256').update(await readFile(packagePath)).digest('hex');
  await writeFile(
    packagePath + '.sha256',
    (options.packageSidecarMismatch ? '0'.repeat(64) : packageDigest) + '\n',
    { mode: 0o600 },
  );
  return packagePath;
}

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
    writeFile(path.join(sourceDirectory, 'manifest.sha256'), '0'.repeat(64) + '\n'),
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
  await writeFile(packagePath + '.sha256', packageDigest + '\n', { mode: 0o600 });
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

test('one-shot verifier rejects a mismatched external package checksum sidecar', async () => {
  const fixture = await makeVerifierFixture();
  try {
    await createValidPackageFixture(fixture, { packageSidecarMismatch: true });
    const result = runVerifierFixture(fixture);
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), safeFailure);
    assert.equal(result.stderr.includes(fixture.backupId), false);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test('one-shot verifier rejects a mismatched manifest checksum sidecar', async () => {
  const fixture = await makeVerifierFixture();
  try {
    await createValidPackageFixture(fixture, { manifestSidecarMismatch: true });
    const result = runVerifierFixture(fixture);
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), safeFailure);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test('one-shot verifier rejects an encrypted component digest that differs from the manifest', async () => {
  const fixture = await makeVerifierFixture();
  try {
    await createValidPackageFixture(fixture, { componentDigestMismatch: true });
    const result = runVerifierFixture(fixture);
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), safeFailure);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test('one-shot verifier refuses a valid recovery-set manifest until every component validator is supported', async () => {
  const fixture = await makeVerifierFixture();
  try {
    await createValidPackageFixture(fixture, { scope: 'recovery-set' });
    const result = runVerifierFixture(fixture);
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), safeFailure);
    assert.equal(result.stderr.includes(fixture.backupId), false);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test('complete Database only inventory reaches authenticated payload verification', async () => {
  const fixture = await makeVerifierFixture();
  try {
    const packagePath = await createValidPackageFixture(fixture);
    const packageListing = spawnSync('tar', ['-tf', packagePath], { encoding: 'utf8', timeout: 5_000 });
    assert.equal(packageListing.status, 0);
    assert.deepEqual(packageListing.stdout.trim().split('\n').sort(), [
      'components/database/payload.age',
      'manifest.json',
      'manifest.sha256',
    ]);

    const fakeBin = path.join(fixture.root, 'bin');
    await mkdir(fakeBin);
    const ageMarker = path.join(fixture.root, 'age-invoked');
    const fakeAge = path.join(fakeBin, 'age');
    await writeFile(fakeAge, '#!/bin/sh\nprintf invoked > "$FOLIO_VERIFIER_TEST_AGE_MARKER"\ncat >/dev/null\nexit 1\n', { mode: 0o755 });
    const result = spawnSync(process.execPath, [verifier, fixture.backupId], {
      cwd: root,
      encoding: 'utf8',
      timeout: 5_000,
      env: {
        ...fixture.env,
        PATH: fakeBin + path.delimiter + (process.env.PATH ?? ''),
        FOLIO_VERIFIER_TEST_AGE_MARKER: ageMarker,
        BACKUP_MANAGER_URL: 'http://backup-manager:5058/not-root',
      },
    });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), safeFailure);
    assert.equal(await readFile(ageMarker, 'utf8'), 'invoked');
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});


test('pending verifier mode rejects an unexpected manager endpoint before contacting it', async () => {
  const fixture = await makeVerifierFixture();
  try {
    const result = spawnSync(process.execPath, [verifier, '--pending'], {
      cwd: root,
      encoding: 'utf8',
      timeout: 5_000,
      env: {
        ...fixture.env,
        BACKUP_MANAGER_URL: 'http://backup-manager:5058/unexpected-path',
      },
    });
    assert.equal(result.status, 1);
    assert.equal(result.stderr.trim(), safeFailure);
    assert.equal(result.stderr.includes(fixture.backupId), false);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test('host verification wrappers invoke only the disposable verifier pending queue', async () => {
  const shell = await readFile(path.join(root, 'scripts/verify-pending-backups.sh'), 'utf8');
  const powershell = await readFile(path.join(root, 'scripts/verify-pending-backups.ps1'), 'utf8');
  for (const script of [shell, powershell]) {
    assert.match(script, /compose\.yaml/);
    assert.match(script, /compose\.backup-management\.yaml/);
    assert.match(script, /compose\.recovery\.yaml/);
    assert.match(script, /backup-management/);
    assert.match(script, /backup-verification/);
    assert.match(script, /--rm/);\n    assert.match(script, /backup-verifier/);\n    assert.match(script, /--pending/);
    assert.doesNotMatch(script, /docker\.sock|privileged:|--privileged/);
  }
});
