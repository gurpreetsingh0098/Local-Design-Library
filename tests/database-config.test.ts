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

test('rejects a blank production database password', () => {
  assert.throws(
    () => getDatabaseConnectionConfig({
      NODE_ENV: 'production',
      DB_USER: 'folio_app',
      DB_PASSWORD: '   ',
    }),
    /Set DB_PASSWORD/,
  );
});

test('accepts a dedicated production database account', () => {
  const config = getDatabaseConnectionConfig({
    NODE_ENV: 'production',
    DB_HOST: 'db.example.internal',
    DB_NAME: 'folio',
    DB_USER: 'folio_app',
    DB_PASSWORD: 'a-long-private-password',
    DB_PORT: '3307',
  });

  assert.equal(config.host, 'db.example.internal');
  assert.equal(config.database, 'folio');
  assert.equal(config.user, 'folio_app');
  assert.equal(config.password, 'a-long-private-password');
  assert.equal(config.port, 3307);
});

test('rejects invalid database ports', () => {
  assert.throws(
    () => getDatabaseConnectionConfig({ DB_PORT: '70000' }),
    /DB_PORT must be a valid TCP port/,
  );
});
