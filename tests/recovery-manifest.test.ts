import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_RECOVERY_COMPONENTS,
  MAX_RECOVERY_MANIFEST_BYTES,
  parseRecoveryManifestJson,
  validateRecoveryManifest,
} from '../src/backups/recovery-manifest.ts';

const recipient = 'age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj';

// Official MLKEM768-X25519 (X-Wing) vector from the C2SP age format specification.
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

function component(kind: string, archiveFilename?: string) {
  return {
    kind,
    archiveFilename: archiveFilename ?? (kind === 'database' ? 'database.sql.gz.age' : `${kind}.tar.gz.age`),
    sizeBytes: 1024,
    sha256: 'a'.repeat(64),
    encryption: {
      algorithm: 'age',
      recipientIds: [recipient],
    },
  };
}

function manifest(scope: 'database' | 'recovery-set' = 'database') {
  const components = [component('database')];
  if (scope === 'recovery-set') {
    components.push(
      component('runtime-config'),
      component('runtime-secrets'),
    );
  }

  return {
    manifestVersion: 1,
    archiveFormatVersion: 2,
    backupSetId: '9b2a3d7e-6f12-4d3e-8a90-7b3e9c5a1d42',
    createdAtUtc: '2026-12-08T12:00:00.000Z',
    origin: 'manual',
    scope,
    folio: {
      version: '0.1.0',
      sourceRevision: 'a'.repeat(40),
      imageDigest: 'sha256:' + 'b'.repeat(64),
    },
    database: {
      name: 'folio',
      serverVersion: '11.4.5-MariaDB',
      schemaVersion: '20261208',
    },
    sourceLibrary: {
      mountId: 'primary-library',
      ...(scope === 'recovery-set' ? { operatorBackupReference: 'snapshot-2026-12-08-001' } : {}),
    },
    ingress: {
      enabled: false,
    },
    components,
  };
}

function assertInvalid(value: unknown, expectedPath?: string) {
  const result = validateRecoveryManifest(value);
  assert.equal(result.ok, false);
  if (!result.ok && expectedPath) {
    assert.ok(result.issues.some((issue) => issue.path === expectedPath), JSON.stringify(result.issues));
  }
  return result;
}

test('accepts a canonical database-only format-2 recovery manifest', () => {
  const result = validateRecoveryManifest(manifest());
  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.manifest.archiveFormatVersion, 2);
    assert.equal(result.manifest.components.length, 1);
  }
});

test('accepts a complete recovery set with an operator-owned source-library reference', () => {
  const result = validateRecoveryManifest(manifest('recovery-set'));
  assert.equal(result.ok, true);
});

test('accepts a one-character opaque mount ID and Caddy components when ingress is enabled', () => {
  const value = manifest('recovery-set');
  value.sourceLibrary.mountId = 'x';
  value.ingress.enabled = true;
  value.components.push(component('caddy-data'), component('caddy-config'));
  assert.equal(validateRecoveryManifest(value).ok, true);
});

test('requires encrypted database and runtime recovery components with public age recipient IDs', () => {
  const value = manifest('recovery-set') as ReturnType<typeof manifest> & { components: Array<Record<string, unknown>> };
  value.components[0]!.encryption = { algorithm: 'none', recipientIds: [] };
  const result = assertInvalid(value, '$.components[0].encryption.algorithm');
  assert.ok(!result.ok && result.issues.some((issue) => issue.path === '$.components[0].encryption.recipientIds'));
  assert.ok(!JSON.stringify(result).includes(recipient));
});

test('rejects path traversal, absolute paths and non-bundle archive filenames', () => {
  for (const unsafeName of ['../database.sql.gz.age', '/tmp/database.sql.gz.age', 'C:\\temp\\database.sql.gz.age', 'database..sql.gz.age', 'database.sql.gz']) {
    const value = manifest();
    value.components[0]!.archiveFilename = unsafeName;
    assertInvalid(value, '$.components[0].archiveFilename');
  }
});

test('rejects a component list above the format limit', () => {
  const value = manifest();
  value.components = Array.from({ length: MAX_RECOVERY_COMPONENTS + 1 }, (_, index) => (
    component('database', `database-${index}.sql.gz.age`)
  ));
  assertInvalid(value, '$.components');
});

test('rejects duplicate component kinds and archive filenames', () => {
  const duplicateKind = manifest();
  duplicateKind.components.push(component('database', 'database-copy.sql.gz.age'));
  assertInvalid(duplicateKind, '$.components');

  const duplicateName = manifest('recovery-set');
  duplicateName.components[2]!.archiveFilename = duplicateName.components[1]!.archiveFilename;
  assertInvalid(duplicateName, '$.components');
});

test('rejects an incomplete recovery set and requires both Caddy volumes when ingress is enabled', () => {
  const missingReference = manifest('recovery-set');
  delete (missingReference.sourceLibrary as { operatorBackupReference?: string }).operatorBackupReference;
  assertInvalid(missingReference, '$.sourceLibrary.operatorBackupReference');

  const missingCaddy = manifest('recovery-set');
  missingCaddy.ingress.enabled = true;
  assertInvalid(missingCaddy, '$.components');
});

test('rejects a non-UTC or impossible creation timestamp', () => {
  for (const createdAtUtc of ['2026-12-08T12:00:00+05:30', '2026-13-08T12:00:00.000Z', 'not-a-date']) {
    const value = manifest();
    value.createdAtUtc = createdAtUtc;
    assertInvalid(value, '$.createdAtUtc');
  }
});

test('rejects unsafe or non-canonical component metadata', () => {
  const badDigest = manifest();
  badDigest.components[0]!.sha256 = 'A'.repeat(64);
  assertInvalid(badDigest, '$.components[0].sha256');

  const badSize = manifest();
  badSize.components[0]!.sizeBytes = Number.MAX_SAFE_INTEGER + 1;
  assertInvalid(badSize, '$.components[0].sizeBytes');

  const badRecipient = manifest();
  badRecipient.components[0]!.encryption.recipientIds = ['age1not-a-valid-recipient'];
  assertInvalid(badRecipient, '$.components[0].encryption.recipientIds');

  const duplicateRecipients = manifest();
  duplicateRecipients.components[0]!.encryption.recipientIds = [recipient, recipient];
  assertInvalid(duplicateRecipients, '$.components[0].encryption.recipientIds');
});

test('rejects unknown fields rather than accepting secret-bearing metadata extensions', () => {
  const value = manifest() as ReturnType<typeof manifest> & { databasePassword: string };
  value.databasePassword = 'never-echo-this-secret';
  const result = assertInvalid(value, '$');
  assert.ok(!JSON.stringify(result).includes(value.databasePassword));
});

test('rejects age recipients with an invalid Bech32 checksum or non-canonical length', () => {
  const badChecksum = recipient.slice(0, -1) + (recipient.endsWith('q') ? 'p' : 'q');
  const candidates = [badChecksum, recipient.slice(0, -1)];

  for (const candidate of candidates) {
    const value = manifest();
    value.components[0]!.encryption.recipientIds = [candidate];
    assertInvalid(value, '$.components[0].encryption.recipientIds');
  }
});

test('parses bounded JSON and returns sanitized errors for malformed or oversized input', () => {
  const valid = JSON.stringify(manifest());
  assert.equal(parseRecoveryManifestJson(valid).ok, true);
  assert.equal(parseRecoveryManifestJson('{broken').ok, false);
  assert.equal(parseRecoveryManifestJson(' '.repeat(MAX_RECOVERY_MANIFEST_BYTES + 1)).ok, false);
});

test('rejects trailing line terminators in identifiers and archive filenames', () => {
  const unsafeFilename = manifest();
  unsafeFilename.components[0]!.archiveFilename = ['database.sql.gz.age', ''].join(String.fromCharCode(10));
  assertInvalid(unsafeFilename, '$.components[0].archiveFilename');

  const unsafeDatabaseName = manifest();
  unsafeDatabaseName.database.name = ['folio', ''].join(String.fromCharCode(10));
  assertInvalid(unsafeDatabaseName, '$.database.name');

  const unsafeVersion = manifest();
  unsafeVersion.folio.version = ['0.1.0', ''].join(String.fromCharCode(10));
  assertInvalid(unsafeVersion, '$.folio.version');

  const unsafeReference = manifest('recovery-set');
  unsafeReference.sourceLibrary.operatorBackupReference = ['snapshot-2026-12-08-001', ''].join(String.fromCharCode(10));
  assertInvalid(unsafeReference, '$.sourceLibrary.operatorBackupReference');
});

test('rejects the same Bech32 age recipient expressed with different casing', () => {
  const value = manifest();
  value.components[0]!.encryption.recipientIds = [recipient, recipient.toUpperCase()];
  assertInvalid(value, '$.components[0].encryption.recipientIds');
});

test('accepts the native post-quantum MLKEM768-X25519 age recipient format', () => {
  const value = manifest();
  value.components[0]!.encryption.recipientIds = [postQuantumRecipient];
  assert.equal(validateRecoveryManifest(value).ok, true);
});

test('rejects post-quantum age recipients with invalid checksum or non-canonical length', () => {
  const badChecksum = postQuantumRecipient.slice(0, -1) + (postQuantumRecipient.endsWith('q') ? 'p' : 'q');

  for (const candidate of [badChecksum, postQuantumRecipient.slice(0, -1)]) {
    const value = manifest();
    value.components[0]!.encryption.recipientIds = [candidate];
    assertInvalid(value, '$.components[0].encryption.recipientIds');
  }
});

test('rejects a recipient set mixing post-quantum and classic age keys', () => {
  const value = manifest();
  value.components[0]!.encryption.recipientIds = [postQuantumRecipient, recipient];
  assertInvalid(value, '$.components[0].encryption.recipientIds');
});

test('rejects duplicate post-quantum age recipients regardless of letter casing', () => {
  const value = manifest();
  value.components[0]!.encryption.recipientIds = [postQuantumRecipient, postQuantumRecipient.toUpperCase()];
  assertInvalid(value, '$.components[0].encryption.recipientIds');
});

test('accepts valid manifest JSON above the former 64 KiB cap within the new bounded ceiling', () => {
  const paddedManifest = JSON.stringify(manifest()) + ' '.repeat(70 * 1024);
  assert.equal(parseRecoveryManifestJson(paddedManifest).ok, true);
});

test('server version validation matches the database archive producer contract', () => {
  const valid = manifest();
  valid.database.serverVersion = '11.4.14-MariaDB';
  assert.equal(validateRecoveryManifest(valid).ok, true);

  for (const serverVersion of [
    '11.4.14-MariaDB~ubuntu',
    '11.4.14:MariaDB',
    'x'.repeat(65),
    ['11.4.14-MariaDB', ''].join(String.fromCharCode(10)),
  ]) {
    const value = manifest();
    value.database.serverVersion = serverVersion;
    assertInvalid(value, '$.database.serverVersion');
  }
});
