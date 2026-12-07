import mysql from 'mysql2/promise';
import type { Connection, RowDataPacket } from 'mysql2/promise';
import { readSecret } from '../src/config/secrets.ts';

interface DatabaseRoleAccount {
  role: 'app' | 'worker' | 'migrator';
  user: string;
  password: string;
}

function requiredSecret(name: string, env: NodeJS.ProcessEnv): string {
  const value = readSecret(name, env);
  if (!value?.trim()) throw new Error('Set ' + name + '_FILE to a non-empty file-backed secret.');
  return value;
}

function safeIdentifier(value: string, label: string): string {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(value)) {
    throw new Error(label + ' must contain 1-64 ASCII letters, digits or underscores and begin with a letter.');
  }
  return '\u0060' + value + '\u0060';
}

function accountName(user: string): string {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(user)) {
    throw new Error('Database account names must contain 1-64 ASCII letters, digits or underscores and begin with a letter.');
  }
  return "'" + user + "'@'%'";
}

async function ensureAccount(connection: Connection, account: DatabaseRoleAccount): Promise<void> {
  const name = accountName(account.user);
  await connection.query('CREATE USER IF NOT EXISTS ' + name + ' IDENTIFIED BY ?', [account.password]);
  await connection.query('ALTER USER ' + name + ' IDENTIFIED BY ?', [account.password]);
  await connection.query('REVOKE ALL PRIVILEGES, GRANT OPTION FROM ' + name);
}

async function grantTable(
  connection: Connection,
  database: string,
  user: string,
  privileges: string,
  table: string,
): Promise<void> {
  await connection.query(
    'GRANT ' + privileges + ' ON ' + safeIdentifier(database, 'DB_NAME') + '.' +
    safeIdentifier(table, 'Table name') + ' TO ' + accountName(user),
  );
}

async function grantTables(
  connection: Connection,
  database: string,
  user: string,
  privileges: string,
  tables: readonly string[],
): Promise<void> {
  for (const table of tables) await grantTable(connection, database, user, privileges, table);
}

async function grantMigratorDdl(connection: Connection, database: string, user: string): Promise<void> {
  await connection.query(
    'GRANT CREATE, ALTER, INDEX, REFERENCES ON ' + safeIdentifier(database, 'DB_NAME') +
    '.* TO ' + accountName(user),
  );
}

async function ensureMigrationLedger(connection: Connection, database: string): Promise<void> {
  await connection.query(
    'CREATE TABLE IF NOT EXISTS ' + safeIdentifier(database, 'DB_NAME') + '.folio_schema_migrations (' +
    'version VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY, ' +
    'name VARCHAR(128) NOT NULL, ' +
    'checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, ' +
    "mode ENUM('fresh','legacy','adopted') NOT NULL, " +
    "state ENUM('applying','applied') NOT NULL, " +
    'image_format_rescan_required TINYINT(1) NOT NULL DEFAULT 0, ' +
    'project_order_backfill_required TINYINT(1) NOT NULL DEFAULT 0, ' +
    'started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
    'applied_at TIMESTAMP NULL DEFAULT NULL' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
  );
}

async function grantMigratorBootstrap(
  connection: Connection,
  database: string,
  user: string,
): Promise<void> {
  await grantMigratorDdl(connection, database, user);
  await grantTable(connection, database, user, 'SELECT, INSERT, UPDATE', 'folio_schema_migrations');
  const [rows] = await connection.execute<Array<RowDataPacket & { TABLE_NAME: string }>>(
    'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = ? AND TABLE_NAME IN (?, ?, ?)',
    [database, 'BASE TABLE', 'sources', 'scan_state', 'project_images'],
  );
  const existing = new Set(rows.map((row) => row.TABLE_NAME));
  if (existing.has('sources')) await grantTable(connection, database, user, 'SELECT', 'sources');
  if (existing.has('scan_state')) await grantTable(connection, database, user, 'SELECT, UPDATE', 'scan_state');
  if (existing.has('project_images')) await grantTable(connection, database, user, 'SELECT, UPDATE', 'project_images');
}

async function assertMigrationComplete(connection: Connection, database: string): Promise<void> {
  const [rows] = await connection.execute<Array<RowDataPacket & { state: string }>>(
    'SELECT state FROM ' + safeIdentifier(database, 'DB_NAME') +
    '.folio_schema_migrations WHERE version = ?',
    ['0001'],
  );
  if (rows[0]?.state !== 'applied') {
    throw new Error('Refusing to finalize runtime database roles before migration 0001 is applied.');
  }
}

async function grantFinalRoles(
  connection: Connection,
  database: string,
  accounts: readonly DatabaseRoleAccount[],
): Promise<void> {
  const byRole = new Map(accounts.map((account) => [account.role, account]));
  const app = byRole.get('app');
  const worker = byRole.get('worker');
  const migrator = byRole.get('migrator');
  if (!app || !worker || !migrator) throw new Error('All three database role accounts are required.');

  await grantTables(connection, database, app.user, 'SELECT', [
    'sources', 'images', 'projects', 'project_images', 'scan_state', 'image_palette_colors',
  ]);
  await grantTables(connection, database, app.user, 'INSERT, UPDATE, DELETE', [
    'sources', 'projects', 'project_images',
  ]);
  await grantTable(connection, database, app.user, 'UPDATE, DELETE', 'images');
  await grantTable(connection, database, app.user, 'INSERT, UPDATE', 'scan_state');
  await grantTable(connection, database, app.user, 'DELETE', 'scan_queue');

  await grantTables(connection, database, worker.user, 'SELECT', [
    'sources', 'images', 'scan_state', 'scan_queue', 'image_visual_analysis', 'image_palette_colors',
  ]);
  await grantTables(connection, database, worker.user, 'INSERT, UPDATE, DELETE', [
    'images', 'scan_queue',
  ]);
  await grantTable(connection, database, worker.user, 'INSERT, UPDATE', 'scan_state');
  await grantTable(connection, database, worker.user, 'INSERT, UPDATE', 'image_visual_analysis');
  await grantTable(connection, database, worker.user, 'INSERT, DELETE', 'image_palette_colors');

  await grantMigratorDdl(connection, database, migrator.user);
  await grantTable(connection, database, migrator.user, 'SELECT, INSERT, UPDATE', 'folio_schema_migrations');
}

function assertDistinctRoleAccounts(accounts: readonly DatabaseRoleAccount[]): void {
  const owners = new Map<string, DatabaseRoleAccount['role']>();
  for (const account of accounts) {
    const normalized = account.user.toLowerCase();
    if (normalized === 'root') {
      throw new Error('DB_' + account.role.toUpperCase() + '_USER must not be root.');
    }
    const previous = owners.get(normalized);
    if (previous) {
      throw new Error('DB_' + account.role.toUpperCase() + '_USER must be distinct from DB_' + previous.toUpperCase() + '_USER.');
    }
    owners.set(normalized, account.role);
  }
}

async function main(): Promise<void> {
  const env = process.env;
  const host = env.DB_HOST || 'db';
  const port = Number(env.DB_PORT || 3306);
  const database = env.DB_NAME || 'folio';
  const phase = env.DB_PROVISION_PHASE || 'bootstrap';
  if (phase !== 'bootstrap' && phase !== 'finalize') {
    throw new Error('DB_PROVISION_PHASE must be bootstrap or finalize.');
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be a valid TCP port between 1 and 65535.');
  }

  const accounts: DatabaseRoleAccount[] = [
    {
      role: 'app',
      user: env.DB_APP_USER?.trim() || env.DB_USER?.trim() || 'folio',
      password: readSecret('DB_APP_PASSWORD', env) || readSecret('DB_PASSWORD', env) || requiredSecret('DB_APP_PASSWORD', env),
    },
    {
      role: 'worker',
      user: env.DB_WORKER_USER?.trim() || 'folio_worker',
      password: requiredSecret('DB_WORKER_PASSWORD', env),
    },
    {
      role: 'migrator',
      user: env.DB_MIGRATOR_USER?.trim() || 'folio_migrator',
      password: requiredSecret('DB_MIGRATOR_PASSWORD', env),
    },
  ];

  assertDistinctRoleAccounts(accounts);

  const connection = await mysql.createConnection({
    host,
    port,
    database,
    user: env.DB_ROOT_USER?.trim() || 'root',
    password: requiredSecret('DB_ROOT_PASSWORD', env),
    charset: 'utf8mb4',
  });

  try {
    for (const account of accounts) await ensureAccount(connection, account);
    const migrator = accounts.find((account) => account.role === 'migrator');
    if (!migrator) throw new Error('The migrator database account is required.');

    if (phase === 'bootstrap') {
      await ensureMigrationLedger(connection, database);
      await grantMigratorBootstrap(connection, database, migrator.user);
      console.info('Folio database role bootstrap completed; the migrator can now apply the schema.');
    } else {
      await assertMigrationComplete(connection, database);
      await grantFinalRoles(connection, database, accounts);
      console.info('Folio app, worker and migrator table-level grants were reconciled.');
    }
  } finally {
    await connection.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    'Folio database role provisioning failed:',
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});
