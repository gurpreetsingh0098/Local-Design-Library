import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { readSecret } from '../src/config/secrets.ts';

const SENSITIVE_VALUE = 'folio-secret-value-must-never-appear-in-errors';

function createSecretPath(t: TestContext, contents?: string | Buffer): { directory: string; file: string } {
  const directory = mkdtempSync(path.join(tmpdir(), 'folio-secret-loader-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'secret');
  if (contents !== undefined) writeFileSync(file, contents);
  return { directory, file };
}

function assertSafeFailure(
  operation: () => unknown,
  expectedMessage: RegExp,
  forbiddenValue = SENSITIVE_VALUE,
): void {
  assert.throws(operation, (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, expectedMessage);
    assert.equal(error.message.includes(forbiddenValue), false);
    return true;
  });
}

test('uses direct environment values only outside production', () => {
  assert.equal(
    readSecret('DB_PASSWORD', { NODE_ENV: 'development', DB_PASSWORD: 'development-password' }),
    'development-password',
  );
  assert.equal(readSecret('DB_PASSWORD', { NODE_ENV: 'test' }), undefined);
});

test('rejects direct environment secrets in production', () => {
  assertSafeFailure(
    () => readSecret('DB_PASSWORD', { NODE_ENV: 'production', DB_PASSWORD: SENSITIVE_VALUE }),
    /DB_PASSWORD_FILE/,
  );
});

test('requires a file-backed secret in production', () => {
  assertSafeFailure(
    () => readSecret('DB_PASSWORD', { NODE_ENV: 'production' }),
    /DB_PASSWORD_FILE/,
  );
});

test('reads a file-backed secret without modifying its contents', (t) => {
  const { file } = createSecretPath(t, 'file-backed-password');
  assert.equal(
    readSecret('DB_PASSWORD', { NODE_ENV: 'production', DB_PASSWORD_FILE: file }),
    'file-backed-password',
  );
});

test('removes exactly one trailing LF or CRLF from a secret file', (t) => {
  const lf = createSecretPath(t, 'password-with-lf\n');
  const crlf = createSecretPath(t, 'password-with-crlf\r\n');

  assert.equal(readSecret('DB_PASSWORD', { DB_PASSWORD_FILE: lf.file }), 'password-with-lf');
  assert.equal(readSecret('DB_PASSWORD', { DB_PASSWORD_FILE: crlf.file }), 'password-with-crlf');
});

test('rejects embedded, repeated and non-terminal line breaks', (t) => {
  for (const contents of [
    `first-line\nsecond-line`,
    `first-line\n\n`,
    `first-line\r\nsecond-line`,
    `first-line\r`,
  ]) {
    const { file } = createSecretPath(t, contents);
    assertSafeFailure(
      () => readSecret('DB_PASSWORD', { DB_PASSWORD_FILE: file }),
      /single-line/,
      'first-line',
    );
  }
});

test('rejects malformed UTF-8 without returning file contents in the error', (t) => {
  const { file } = createSecretPath(
    t,
    Buffer.concat([Buffer.from(SENSITIVE_VALUE, 'utf8'), Buffer.from([0xc3, 0x28])]),
  );

  assertSafeFailure(
    () => readSecret('DB_PASSWORD', { DB_PASSWORD_FILE: file }),
    /UTF-8/,
  );
});

test('rejects both secret source forms even when the direct value is empty', (t) => {
  const { file } = createSecretPath(t, 'file-password');

  assertSafeFailure(
    () => readSecret('DB_PASSWORD', {
      NODE_ENV: 'development',
      DB_PASSWORD: '',
      DB_PASSWORD_FILE: file,
    }),
    /both DB_PASSWORD and DB_PASSWORD_FILE/i,
  );
});

test('rejects empty secret files', (t) => {
  const { file } = createSecretPath(t, '');

  assertSafeFailure(
    () => readSecret('DB_PASSWORD', { DB_PASSWORD_FILE: file }),
    /must not be empty/,
  );
});

test('rejects missing, unreadable and empty secret-file paths without leaking path details', (t) => {
  const { directory, file } = createSecretPath(t);

  assertSafeFailure(
    () => readSecret('DB_PASSWORD', { DB_PASSWORD_FILE: file }),
    /readable UTF-8 secret file/,
  );
  assertSafeFailure(
    () => readSecret('DB_PASSWORD', { DB_PASSWORD_FILE: directory }),
    /readable UTF-8 secret file/,
  );
  assertSafeFailure(
    () => readSecret('DB_PASSWORD', { DB_PASSWORD_FILE: '' }),
    /DB_PASSWORD_FILE/,
  );
});
