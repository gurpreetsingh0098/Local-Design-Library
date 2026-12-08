import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_RECOVERY_COMPONENTS,
  MAX_RECOVERY_MANIFEST_BYTES,
  parseRecoveryManifestJson,
  validateRecoveryManifest,
} from '../src/backups/recovery-manifest.ts';

const recipient = 'age1zvkyg2lqzraa2lnjvqej32nkuu0ues2s82hzrye869xeexvn73equnujwj';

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
