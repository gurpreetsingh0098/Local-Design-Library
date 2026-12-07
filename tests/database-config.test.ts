import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDatabaseConnectionConfig } from '../src/database/database-config.ts';

test('keeps local development defaults available', () => {
  const config = getDatabaseConnectionConfig({ NODE_ENV: 'development' });

  assert.equal(config.host, '127.0.0.1');
  assert.equal(config.port, 3306);
  assert.equal(config.user, 'root');
  assert.equal(config.password, '');
});

test('rejects a root database account in production', () => {
  assert.throws(
    () => getDatabaseConnectionConfig({
      NODE_ENV: 'production',
      DB_USER: 'root',
      DB_PASSWORD: 'configured-password',
    }),
    /dedicated, least-privilege database account/,
  );
});

test('rejects a blank production database password file', (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'folio-db-secret-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'db_password');
  writeFileSync(file, '   ');

  assert.throws(
    () => getDatabaseConnectionConfig({
      NODE_ENV: 'production',
      DB_USER: 'folio_app',
      DB_PASSWORD_FILE: file,
    }),
    /DB_APP_PASSWORD_FILE.*legacy DB_PASSWORD_FILE/,
  );
});

test('accepts a dedicated production database account with a file-backed password', (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'folio-db-secret-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'db_password');
  writeFileSync(file, 'a-long-private-password\n');

  const config = getDatabaseConnectionConfig({
    NODE_ENV: 'production',
    DB_HOST: 'db.example.internal',
    DB_NAME: 'folio',
    DB_USER: 'folio_app',
    DB_PASSWORD_FILE: file,
    DB_PORT: '3307',
  });

  assert.equal(config.host, 'db.example.internal');
  assert.equal(config.database, 'folio');
  assert.equal(config.user, 'folio_app');
  assert.equal(config.password, 'a-long-private-password');
  assert.equal(config.port, 3307);
});

test('rejects a direct database password in production', () => {
  assert.throws(
    () => getDatabaseConnectionConfig({
      NODE_ENV: 'production',
      DB_USER: 'folio_app',
      DB_PASSWORD: 'plain-production-password',
    }),
    /DB_PASSWORD_FILE/,
  );
});

test('rejects invalid database ports', () => {
  assert.throws(
    () => getDatabaseConnectionConfig({ DB_PORT: '70000' }),
    /DB_PORT must be a valid TCP port/,
  );
});


test('production app connections use the dedicated app account while retaining the existing app password file', (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'folio-db-app-role-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'db_password');
  writeFileSync(file, 'app-private-password\n');

  const config = getDatabaseConnectionConfig({
    NODE_ENV: 'production',
    DB_NAME: 'folio',
    DB_APP_USER: 'folio_app',
    DB_APP_PASSWORD_FILE: file,
  }, 'app');

  assert.equal(config.user, 'folio_app');
  assert.equal(config.password, 'app-private-password');
});

test('production worker and migrator connections require their own role-specific file-backed credentials', (t) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'folio-db-service-roles-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const workerFile = path.join(directory, 'db_worker_password');
  const migratorFile = path.join(directory, 'db_migrator_password');
  writeFileSync(workerFile, 'worker-private-password\n');
  writeFileSync(migratorFile, 'migrator-private-password\n');
  const shared = {
    NODE_ENV: 'production',
    DB_NAME: 'folio',
    DB_USER: 'legacy-shared-user',
    DB_PASSWORD_FILE: path.join(directory, 'legacy-password'),
  };

  const worker = getDatabaseConnectionConfig({
    ...shared,
    DB_WORKER_USER: 'folio_worker',
    DB_WORKER_PASSWORD_FILE: workerFile,
  }, 'worker');
  const migrator = getDatabaseConnectionConfig({
    ...shared,
    DB_MIGRATOR_USER: 'folio_migrator',
    DB_MIGRATOR_PASSWORD_FILE: migratorFile,
  }, 'migrator');

  assert.equal(worker.user, 'folio_worker');
  assert.equal(worker.password, 'worker-private-password');
  assert.equal(migrator.user, 'folio_migrator');
  assert.equal(migrator.password, 'migrator-private-password');
});

test('production service roles do not silently fall back to the legacy shared database account', () => {
  const shared = {
    NODE_ENV: 'production',
    DB_NAME: 'folio',
    DB_USER: 'legacy-shared-user',
    DB_PASSWORD_FILE: '/does/not/need/to/exist',
  };

  assert.throws(
    () => getDatabaseConnectionConfig(shared, 'worker'),
    /DB_WORKER_USER|DB_WORKER_PASSWORD_FILE/,
  );
  assert.throws(
    () => getDatabaseConnectionConfig(shared, 'migrator'),
    /DB_MIGRATOR_USER|DB_MIGRATOR_PASSWORD_FILE/,
  );
});

test('production app role rejects a root account even when the legacy DB_USER alias is configured', () => {
  assert.throws(
    () => getDatabaseConnectionConfig({
      NODE_ENV: 'production',
      DB_USER: 'root',
      DB_APP_PASSWORD_FILE: '/does/not/need/to/exist',
    }, 'app'),
    /dedicated, least-privilege database account/,
  );
});
