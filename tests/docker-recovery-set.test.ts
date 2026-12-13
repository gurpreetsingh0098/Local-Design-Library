import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  mkdirSync,
  renameSync,
  symlinkSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { validateRecoveryManifest } from '../src/backups/recovery-manifest.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts/docker-recovery-set.sh');
const recoveryCompose = readFileSync(path.join(root, 'compose.recovery.yaml'), 'utf8');
const backupManagementCompose = readFileSync(path.join(root, 'compose.backup-management.yaml'), 'utf8');
const backupVerifierScript = readFileSync(path.join(root, 'scripts/backup-verifier.ts'), 'utf8');
const dockerfile = readFileSync(path.join(root, 'Dockerfile'), 'utf8');

// Official MLKEM768-X25519 (X-Wing) test vector used by the recovery-manifest contract.
const recipient = [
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

type Fixture = {
  directory: string;
  databaseDirectory: string;
  componentRoot: string;
  packageDirectory: string;
  lockFile: string;
  databaseArchive: string;
  componentArchives: Record<string, string>;
  environment: NodeJS.ProcessEnv;
};

function digest(bytes: Buffer | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function canonicalManifestArchiveFilename(filename: string): string {
  // The existing manifest contract accepts lowercase filename characters only.
  // Preserve the producer's timestamped source filename, but use a canonical
  // lowercase-safe member name inside the portable recovery package.
  return filename.replace(/T(?=[0-9]{15}\.)/, '-');
}

function writeArchive(directory: string, filename: string, kind: string, payload: string): string {
  const bytes = Buffer.from(payload);
  const archivePath = path.join(directory, filename);
  writeFileSync(archivePath, bytes, { mode: 0o600 });
  writeFileSync(archivePath + '.sha256', digest(bytes) + '\n', { mode: 0o600 });

  if (kind === 'database') {
    writeFileSync(archivePath + '.meta', [
      'format=2',
      'database=folio',
      'created_at_utc=2026-12-09T00:00:00Z',
      'server_version=11.4.14-MariaDB',
      'schema_version=0001',
      'compression=gzip',
      'encryption=age',
      'archive_size_bytes=' + bytes.length,
      'recipient_ids=' + recipient,
      '',
    ].join('\n'), { mode: 0o600 });
  } else {
    writeFileSync(archivePath + '.meta', [
      'format=1',
      'component=' + kind,
      'origin=manual',
      'created_at_utc=2026-12-09T00:00:00Z',
      'archive_size_bytes=' + bytes.length,
      'recipient_ids=' + recipient,
      '',
    ].join('\n'), { mode: 0o600 });
  }

  return filename;
}

function fixture(ingressEnabled = false): Fixture {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'folio-recovery-set-'));
  const databaseDirectory = path.join(directory, 'database');
  const componentRoot = path.join(directory, 'components');
  const packageDirectory = path.join(directory, 'recovery-sets');
  const lockFile = path.join(directory, 'maintenance.lock');
  mkdirSync(databaseDirectory);
  mkdirSync(packageDirectory);
  writeFileSync(lockFile, '');
  for (const kind of ['runtime-config', 'runtime-secrets', 'caddy-data', 'caddy-config']) {
    mkdirSync(path.join(componentRoot, kind), { recursive: true });
  }

  const databaseArchive = writeArchive(
    databaseDirectory,
    'folio-db-20261209T000000000000000.sql.gz.age',
    'database',
    'age-encryption.org/v1\ndatabase-ciphertext-fixture',
  );
  const componentArchives: Record<string, string> = {};
  for (const kind of ['runtime-config', 'runtime-secrets']) {
    componentArchives[kind] = writeArchive(
      path.join(componentRoot, kind),
      'folio-' + kind + '-manual-20261209T000000000000000.tar.age',
      kind,
      'age-encryption.org/v1\n' + kind + '-ciphertext-fixture',
    );
  }
  if (ingressEnabled) {
    for (const kind of ['caddy-data', 'caddy-config']) {
      componentArchives[kind] = writeArchive(
        path.join(componentRoot, kind),
        'folio-' + kind + '-manual-20261209T000000000000000.tar.age',
        kind,
        'age-encryption.org/v1\n' + kind + '-ciphertext-fixture',
      );
    }
  }

  return {
    directory,
    databaseDirectory,
    componentRoot,
    packageDirectory,
    lockFile,
    databaseArchive,
    componentArchives,
    environment: {
      ...process.env,
      FOLIO_RECOVERY_DATABASE_DIR: databaseDirectory,
      FOLIO_RECOVERY_COMPONENT_ROOT: componentRoot,
      FOLIO_RECOVERY_PACKAGE_DIR: packageDirectory,
      FOLIO_MAINTENANCE_LOCK_FILE: lockFile,
      FOLIO_SOURCE_REVISION: 'a'.repeat(40),
      FOLIO_VERSION: '0.1.0',
      FOLIO_DATABASE_NAME: 'folio',
      FOLIO_LIBRARY_MOUNT_ID: 'primary-library',
      FOLIO_LIBRARY_BACKUP_REFERENCE: 'snapshot-2026-12-09-001',
      FOLIO_INGRESS_ENABLED: String(ingressEnabled),
      FOLIO_IMAGE_DIGEST: 'sha256:' + 'b'.repeat(64),
    },
  };
}

function publishedPackageDirectories(value: Fixture): string[] {
  return readdirSync(value.packageDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name);
}

function onlyPublishedPackageDirectory(value: Fixture): string {
  const directories = publishedPackageDirectories(value);
  assert.equal(directories.length, 1, 'exactly one complete package directory must be visible');
  return path.join(value.packageDirectory, directories[0]!);
}

function assertNoPublishedPackages(value: Fixture): void {
  assert.deepEqual(publishedPackageDirectories(value), []);
  assert.deepEqual(readdirSync(value.packageDirectory), [], 'failed publication must remove its hidden staging directory');
}

function runPackage(
  value: Fixture,
  scope: 'database' | 'recovery-set',
  additionalArguments: string[] = [],
  environment: NodeJS.ProcessEnv = value.environment,
): SpawnSyncReturns<string> {
  const args = [
    script,
    'create',
    '--scope',
    scope,
    '--database',
    value.databaseArchive,
  ];
  if (scope === 'recovery-set') {
    for (const [kind, filename] of Object.entries(value.componentArchives)) {
      args.push('--' + kind, filename);
    }
  }
  args.push(...additionalArguments);
  return spawnSync('bash', args, {
    cwd: root,
    env: environment,
    encoding: 'utf8' as const,
  });
}

test('packager script is valid Bash and rejects duplicate component arguments', () => {
  const syntax = spawnSync('bash', ['-n', script], { encoding: 'utf8' as const });
  assert.equal(syntax.status, 0, syntax.stderr);
  const value = fixture();
  try {
    const duplicate = runPackage(value, 'database', ['--database', value.databaseArchive]);
    assert.notEqual(duplicate.status, 0);
    assert.match(duplicate.stderr, /may be provided only once/);
    assertNoPublishedPackages(value);
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('the packager resolves the deployed Folio version from read-only package metadata', () => {
  const value = fixture();
  try {
    const environment = {
      ...value.environment,
      FOLIO_VERSION: '',
      FOLIO_PACKAGE_JSON: path.join(root, 'package.json'),
    };
    const result = runPackage(value, 'database', [], environment);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const packageDirectory = onlyPublishedPackageDirectory(value);
    const packageName = readdirSync(packageDirectory).find((name) => name.endsWith('.folio-backup'));
    assert.ok(packageName);
    const manifestText = spawnSync('tar', ['-xOf', path.join(packageDirectory, packageName!), 'manifest.json'], { encoding: 'utf8' as const });
    assert.equal(manifestText.status, 0);
    const manifest = JSON.parse(manifestText.stdout) as { folio: { version: string } };
    const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string };
    assert.equal(manifest.folio.version, packageJson.version);
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('the packager rejects symbolic-link archive inputs before publication', () => {
  const value = fixture();
  try {
    const archivePath = path.join(value.databaseDirectory, value.databaseArchive);
    const targetPath = archivePath + '.target';
    renameSync(archivePath, targetPath);
    symlinkSync(targetPath, archivePath);
    const result = runPackage(value, 'database');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /regular file|symbolic/i);
    assertNoPublishedPackages(value);
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('packaging refuses to overlap another maintenance operation holding the shared lock', () => {
  const value = fixture();
  try {
    const args = [
      script,
      'create',
      '--scope',
      'database',
      '--database',
      value.databaseArchive,
    ];
    const result = spawnSync('flock', ['-n', value.lockFile, 'bash', ...args], {
      cwd: root,
      env: value.environment,
      encoding: 'utf8' as const,
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Another backup.*operation is running/);
    assertNoPublishedPackages(value);
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('database-only package contains exactly one encrypted database component', () => {
  const value = fixture();
  try {
    const result = runPackage(value, 'database');
    assert.equal(result.status, 0, result.stderr || result.stdout);

    const packageDirectory = onlyPublishedPackageDirectory(value);
    const packageFiles = readdirSync(packageDirectory).sort();
    const packageName = packageFiles.find((name) => name.endsWith('.folio-backup'));
    assert.ok(packageName);
    assert.deepEqual(packageFiles, ['evidence.json', packageName, packageName + '.sha256'].sort());
    const packagePath = path.join(packageDirectory, packageName!);
    const packageBytes = readFileSync(packagePath);
    assert.equal(digest(packageBytes), readFileSync(packagePath + '.sha256', 'utf8').trim());
    const manifestText = spawnSync('tar', ['-xOf', packagePath, 'manifest.json'], { encoding: 'utf8' as const });
    assert.equal(manifestText.status, 0, manifestText.stderr);
    const manifest = JSON.parse(manifestText.stdout) as unknown;
    const manifestDigest = digest(manifestText.stdout);
    const extractedManifestDigest = spawnSync('tar', ['-xOf', packagePath, 'manifest.sha256'], { encoding: 'utf8' as const });
    assert.equal(extractedManifestDigest.status, 0);
    assert.equal(extractedManifestDigest.stdout.trim(), manifestDigest);
    const validation = validateRecoveryManifest(manifest);
    assert.equal(validation.ok, true, JSON.stringify(validation));
    if (validation.ok) {
      assert.equal(validation.manifest.scope, 'database');
      assert.equal(validation.manifest.components.length, 1);
      assert.equal(validation.manifest.components[0]?.kind, 'database');
      assert.equal(validation.manifest.folio.sourceRevision, 'a'.repeat(40));
    }
    const members = spawnSync('tar', ['-tf', packagePath], { encoding: 'utf8' as const });
    assert.equal(members.status, 0);
      assert.deepEqual(members.stdout.trim().split(String.fromCharCode(10)).sort(), [
      'components/database/' + canonicalManifestArchiveFilename(value.databaseArchive),
      'manifest.json',
      'manifest.sha256',
    ].sort());
    if (validation.ok) {
      assert.equal(
        validation.manifest.components[0]?.archiveFilename,
        canonicalManifestArchiveFilename(value.databaseArchive),
      );
    }
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('database-only package preserves scheduled origin as a scheduled recovery manifest', () => {
  const value = fixture();
  try {
    const result = runPackage(value, 'database', [], {
      ...value.environment,
      FOLIO_RECOVERY_ORIGIN: 'scheduled',
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const packageDirectory = onlyPublishedPackageDirectory(value);
    const packageName = readdirSync(packageDirectory).find((name) => name.endsWith('.folio-backup'));
    assert.ok(packageName);
    const manifestText = spawnSync('tar', ['-xOf', path.join(packageDirectory, packageName!), 'manifest.json'], {
      encoding: 'utf8' as const,
    });
    assert.equal(manifestText.status, 0, manifestText.stderr);
    assert.equal((JSON.parse(manifestText.stdout) as { origin: string }).origin, 'scheduled');
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('complete recovery set packages required runtime components and both Caddy volumes when ingress is enabled', () => {
  const value = fixture(true);
  try {
    const result = runPackage(value, 'recovery-set');
    assert.equal(result.status, 0, result.stderr || result.stdout);

    const packageDirectory = onlyPublishedPackageDirectory(value);
    const packageFiles = readdirSync(packageDirectory).sort();
    const packageName = packageFiles.find((name) => name.endsWith('.folio-backup'));
    assert.ok(packageName);
    assert.deepEqual(packageFiles, ['evidence.json', packageName, packageName + '.sha256'].sort());
    const packagePath = path.join(packageDirectory, packageName!);
    assert.equal(digest(readFileSync(packagePath)), readFileSync(packagePath + '.sha256', 'utf8').trim());
    const manifestText = spawnSync('tar', ['-xOf', packagePath, 'manifest.json'], { encoding: 'utf8' as const });
    assert.equal(manifestText.status, 0, manifestText.stderr);
    const manifest = JSON.parse(manifestText.stdout) as unknown;
    const validation = validateRecoveryManifest(manifest);
    assert.equal(validation.ok, true, JSON.stringify(validation));
    if (validation.ok) {
      assert.equal(validation.manifest.scope, 'recovery-set');
      assert.equal(validation.manifest.ingress.enabled, true);
      assert.equal(validation.manifest.sourceLibrary.operatorBackupReference, 'snapshot-2026-12-09-001');
      assert.deepEqual(
        validation.manifest.components.map((component) => component.kind).sort(),
        ['caddy-config', 'caddy-data', 'database', 'runtime-config', 'runtime-secrets'].sort(),
      );
      const members = spawnSync('tar', ['-tf', packagePath], { encoding: 'utf8' as const });
      assert.equal(members.status, 0);
      assert.deepEqual(members.stdout.trim().split(String.fromCharCode(10)).sort(), [
        'manifest.json',
        'manifest.sha256',
        ...validation.manifest.components.map((component) => (
          'components/' + component.kind + '/' + component.archiveFilename
        )),
      ].sort());
      for (const component of validation.manifest.components) {
        assert.match(component.archiveFilename, /^[a-z0-9][a-z0-9._-]{0,123}\.age$/);
      }
    }

    const serialized = manifestText.stdout;
    assert.equal(serialized.includes(value.directory), false, 'manifest must never expose raw host paths');
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('recovery-set package records local provenance separately from unchecked integrity and restore-test state', () => {
  const value = fixture();
  try {
    const result = runPackage(value, 'recovery-set');
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const packageDirectory = onlyPublishedPackageDirectory(value);
    const evidence = JSON.parse(readFileSync(path.join(packageDirectory, 'evidence.json'), 'utf8')) as {
      sourceProvenance: string;
      integrityState: string;
      restoreTest: { state: string };
      manifestSha256: string;
      packageFilename: string;
    };
    assert.equal(evidence.sourceProvenance, 'local-job');
    assert.equal(evidence.integrityState, 'unchecked');
    assert.equal(evidence.restoreTest.state, 'not-tested');
    assert.match(evidence.manifestSha256, /^[a-f0-9]{64}$/);
    const packageName = readdirSync(packageDirectory).find((name) => name.endsWith('.folio-backup'));
    assert.ok(packageName);
    const manifestText = spawnSync('tar', ['-xOf', path.join(packageDirectory, packageName!), 'manifest.json'], { encoding: 'utf8' as const });
    assert.equal(manifestText.status, 0);
    assert.equal(evidence.manifestSha256, digest(manifestText.stdout));
    assert.equal(evidence.packageFilename, packageName);
    assert.match(evidence.packageFilename, /^folio-recovery-set-[0-9a-f-]+\.folio-backup$/);
    const validation = validateRecoveryManifest(JSON.parse(manifestText.stdout) as unknown);
    assert.equal(validation.ok, true, JSON.stringify(validation));
    if (validation.ok) {
      assert.equal(validation.manifest.ingress.enabled, false);
      assert.deepEqual(validation.manifest.components.map((component) => component.kind).sort(),
        ['database', 'runtime-config', 'runtime-secrets']);
    }
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('missing components and invalid component sidecars fail without publishing partial packages', () => {
  const missingValue = fixture();
  try {
    const missingArchive = path.join(
      missingValue.componentRoot,
      'runtime-config',
      missingValue.componentArchives['runtime-config']!,
    );
    rmSync(missingArchive);
    const missing = runPackage(missingValue, 'recovery-set');
    assert.notEqual(missing.status, 0);
    assertNoPublishedPackages(missingValue);
  } finally {
    rmSync(missingValue.directory, { recursive: true, force: true });
  }

  const tamperedValue = fixture();
  try {
    const sidecar = path.join(
      tamperedValue.componentRoot,
      'runtime-config',
      tamperedValue.componentArchives['runtime-config']! + '.sha256',
    );
    writeFileSync(sidecar, '0'.repeat(64) + '\n');
    const tampered = runPackage(tamperedValue, 'recovery-set');
    assert.notEqual(tampered.status, 0);
    assertNoPublishedPackages(tamperedValue);
  } finally {
    rmSync(tamperedValue.directory, { recursive: true, force: true });
  }
});

test('ingress-enabled recovery set requires both Caddy components', () => {
  const value = fixture();
  value.environment.FOLIO_INGRESS_ENABLED = 'true';
  try {
    const result = runPackage(value, 'recovery-set');
    assert.notEqual(result.status, 0);
    assertNoPublishedPackages(value);
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('interrupted final publication leaves no visible or hidden recovery-set directory', () => {
  const value = fixture();
  const fakeBin = path.join(value.directory, 'bin');
  mkdirSync(fakeBin);
  writeFileSync(path.join(fakeBin, 'mv'), '#!/bin/sh\nexit 73\n', { mode: 0o755 });
  try {
    const environment = {
      ...value.environment,
      PATH: fakeBin + path.delimiter + (process.env.PATH ?? ''),
    };
    const result = runPackage(value, 'database', [], environment);
    assert.notEqual(result.status, 0);
    assertNoPublishedPackages(value);
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});

test('package service is isolated, read-only except for its output and shared lock, and has no secret or Docker access', () => {
  const serviceStart = recoveryCompose.indexOf('  recovery-set-tools:\n');
  assert.notEqual(serviceStart, -1);
  const serviceBody = recoveryCompose.slice(serviceStart + '  recovery-set-tools:\n'.length);
  const boundary = serviceBody.search(/^  [a-z][a-z0-9_-]*:\s*$/m);
  const service = serviceBody.slice(0, boundary < 0 ? serviceBody.length : boundary);

  assert.match(service, /profiles:\s*\["recovery-set"\]/);
  assert.match(service, /network_mode: none/);
  assert.match(service, /read_only: true/);
  assert.match(service, /cap_drop:\s*\n\s+- ALL/);
  assert.match(service, /no-new-privileges:true/);
  assert.match(service, /user: "\$\{FOLIO_BACKUP_UID:-1000\}:\$\{FOLIO_BACKUP_GID:-1000\}"/);
  assert.match(service, /FOLIO_MAINTENANCE_LOCK_FILE: \/maintenance\.lock/);
  assert.match(service, /FOLIO_RECOVERY_PACKAGE_DIR: \/recovery-sets/);
  assert.ok(service.includes('source: "${FOLIO_BACKUP_PATH:-./backups}/recovery-sets"'));
  assert.match(service, /target: \/database/);
  assert.match(service, /target: \/components/);
  assert.match(service, /read_only: true/);
  assert.doesNotMatch(service, /db_root_password|auth_password|session_secret|age_identity|docker\.sock|\/library|folio-db-data|folio-app-data|network_mode: host|pid: host|privileged: true/);
});

test('one-shot verifier is isolated from database credentials and receives read-only recovery/key inputs', () => {
  const serviceStart = recoveryCompose.indexOf('  backup-verifier:\n');
  assert.notEqual(serviceStart, -1);
  const serviceBody = recoveryCompose.slice(serviceStart + '  backup-verifier:\n'.length);
  const boundary = serviceBody.search(/^  [a-z][a-z0-9_-]*:\s*$/m);
  const service = serviceBody.slice(0, boundary < 0 ? serviceBody.length : boundary);

  assert.match(service, /profiles:\s*\["backup-verification"\]/);
  assert.match(service, /folio-backup-verifier:local/);
  assert.match(service, /target: backup-verifier/);
  assert.match(service, /flock[\s\S]*?-n[\s\S]*?\/maintenance\.lock/);
  assert.match(service, /network[s]?:\s*\n\s+- backup-verification/);
  assert.match(service, /target: \/recovery-sets[\s\S]*?read_only: true/);
  assert.match(service, /target: \/maintenance\.lock/);
  assert.match(service, /FOLIO_AGE_IDENTITY_FILE: \/run\/secrets\/age_identity/);
  assert.match(service, /FOLIO_BACKUP_VERIFIER_TOKEN_FILE: \/run\/secrets\/backup_verifier_token/);
  assert.match(service, /command: \[\]/);
  assert.match(service, /read_only: true/);
  assert.doesNotMatch(service, /db_root_password|MARIADB_ROOT_PASSWORD_FILE|DB_HOST|folio:|docker\.sock|\/library|network_mode: host|pid: host|privileged: true/);

  const appStart = backupManagementCompose.indexOf('  app:\n');
  const managerStart = backupManagementCompose.indexOf('  backup-manager:\n');
  const appService = backupManagementCompose.slice(appStart, managerStart);
  const managerService = backupManagementCompose.slice(managerStart);
  assert.doesNotMatch(appService, /backup_verifier_token|backup-verification/);
  assert.match(managerService, /FOLIO_BACKUP_VERIFIER_TOKEN_FILE: \/run\/secrets\/backup_verifier_token/);
  assert.match(managerService, /backup-verification/);
  assert.match(backupManagementCompose, /backup-verification:\s*\n\s+internal: true/);
  assert.doesNotMatch(managerService, /AGE_IDENTITY_FILE|FOLIO_AGE_IDENTITY_FILE|age_identity:/);
  assert.match(managerService, /FOLIO_RECOVERY_PACKAGE_DIR: \/backups\/recovery-sets/);
  assert.ok(managerService.includes('source: "${FOLIO_BACKUP_PATH:-./backups}"'));
  assert.ok(managerService.includes('target: /backups'));
  assert.ok(verifier.includes('source: "${FOLIO_BACKUP_PATH:-./backups}/recovery-sets"'));

  assert.match(dockerfile, /AS backup-verifier/);
  assert.match(dockerfile, /COPY --from=age-verification \/out\/age \/usr\/local\/bin\/age/);
  assert.match(backupVerifierScript, /validateAuthenticatedPayload/);
  assert.match(backupVerifierScript, /validateAuthenticatedComponentPayload/);
  assert.match(backupVerifierScript, /parseRecoveryManifestJson/);
  assert.match(backupVerifierScript, /verification-receipts/);
  assert.doesNotMatch(backupVerifierScript, /mariadb|MARIADB_ROOT_PASSWORD_FILE|docker\.sock|writeFile|createWriteStream/);
});

test('the packager rejects MariaDB version metadata outside the canonical manifest contract', () => {
  const value = fixture();
  try {
    const metadataPath = path.join(value.databaseDirectory, value.databaseArchive + '.meta');
    const original = readFileSync(metadataPath, 'utf8');
    writeFileSync(metadataPath, original.replace(
      'server_version=11.4.14-MariaDB',
      'server_version=11.4.14-MariaDB~ubuntu',
    ), { mode: 0o600 });

    const result = runPackage(value, 'database');
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /server-version metadata is invalid/);
    assertNoPublishedPackages(value);
  } finally {
    rmSync(value.directory, { recursive: true, force: true });
  }
});
