import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateBackupVerificationReceipt } from '../src/backups/verification-evidence.ts';

const validReceipt = {
  backupId: '9b2a3d7e-6f12-4d3e-8a90-7b3e9c5a1d42',
  packageSha256: 'a'.repeat(64),
  manifestSha256: 'b'.repeat(64),
  components: [{
    kind: 'database',
    sizeBytes: 2048,
    sha256: 'c'.repeat(64),
    payloadVerified: true,
  }],
  verifierVersion: '1.0.0',
  checkedAtUtc: '2026-12-11T08:00:00.000Z',
  result: 'verified',
  failureCode: null,
};

test('verification receipts accept a complete database payload proof', () => {
  const result = validateBackupVerificationReceipt(validReceipt);

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.backupId, validReceipt.backupId);
    assert.equal(result.value.components[0]?.payloadVerified, true);
    assert.equal(result.value.result, 'verified');
    assert.equal(result.value.failureCode, null);
  }
});

test('verification receipts reject unsafe IDs, malformed digests, dates and unknown fields', () => {
  const invalidReceipts = [
    { ...validReceipt, backupId: '../backup' },
    { ...validReceipt, packageSha256: 'A'.repeat(64) },
    { ...validReceipt, manifestSha256: 'f'.repeat(63) },
    { ...validReceipt, checkedAtUtc: '2026-12-11' },
    { ...validReceipt, verifierVersion: '1.0.0\\nINJECTED' },
    { ...validReceipt, storagePath: '/backups/private' },
  ];

  for (const receipt of invalidReceipts) {
    assert.equal(validateBackupVerificationReceipt(receipt).ok, false, JSON.stringify(receipt));
  }
});

test('verified receipts require every unique component to pass payload validation', () => {
  assert.equal(validateBackupVerificationReceipt({
    ...validReceipt,
    components: [{ ...validReceipt.components[0], payloadVerified: false }],
  }).ok, false);

  assert.equal(validateBackupVerificationReceipt({
    ...validReceipt,
    components: [validReceipt.components[0], validReceipt.components[0]],
  }).ok, false);

  assert.equal(validateBackupVerificationReceipt({
    ...validReceipt,
    components: [],
  }).ok, false);
});

test('failed receipts can describe a package that failed before manifest parsing', () => {
  const result = validateBackupVerificationReceipt({
    ...validReceipt,
    manifestSha256: null,
    components: [],
    result: 'failed',
    failureCode: 'integrity-check-failed',
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.result, 'failed');
    assert.equal(result.value.manifestSha256, null);
    assert.deepEqual(result.value.components, []);
  }
});

test('failed receipts require a stable failure code and never claim verified payloads', () => {
  assert.equal(validateBackupVerificationReceipt({
    ...validReceipt,
    result: 'failed',
    failureCode: null,
  }).ok, false);

  assert.equal(validateBackupVerificationReceipt({
    ...validReceipt,
    result: 'failed',
    failureCode: 'restore-test-failed',
  }).ok, false);

  assert.equal(validateBackupVerificationReceipt({
    ...validReceipt,
    result: 'failed',
    failureCode: 'integrity-check-failed',
    components: [{ ...validReceipt.components[0], payloadVerified: true }],
  }).ok, false);
});
