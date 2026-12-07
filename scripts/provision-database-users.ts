import mysql from 'mysql2/promise';
import type { Connection } from 'mysql2/promise';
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
  return '`' + value + '`';
}

function accountName(user: string): string {
  if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(user)) {
    throw new Error('Database account names must contain 1-64 ASCII letters, digits or underscores and begin with a letter.');
  }
  return "'" + user + "'@'%'";
}

async function ensureAccount(
  connection: Connection,
  account: DatabaseRoleAccount,
  database: string,
): Promise<void> {
  const name = accountName(account.user);
  await connection.query('CREATE USER IF NOT EXISTS ' + name + ' IDENTIFIED BY ?', [account.password]);
  await connection.query('ALTER USER ' + name + ' IDENTIFIED BY ?', [account.password]);
  await connection.query('REVOKE ALL PRIVILEGES, GRANT OPTION FROM ' + name);

  const db = safeIdentifier(database, 'DB_NAME');
  const grant = async (privileges: string, table: string): Promise<void> => {
    const target = db + '.' + safeIdentifier(table, 'Table name');
    await connection.query('GRANT ' + privileges + ' ON ' + target + ' TO ' + name);
  };
  const grants = async (privileges: string, tables: readonly string[]): Promise<void> => {
    for (const table of tables) await grant(privileges, table);
  };

  if (account.role === 'app') {
    await grants('SELECT', [
      'sources', 'images', 'projects', 'project_images', 'scan_state', 'image_palette_colors',
    ]);
    await grant('INSERT, UPDATE, DELETE', 'sources');
    await grant('INSERT, UPDATE, DELETE', 'projects');
    await grant('INSERT, UPDATE, DELETE', 'project_images');
    await grant('UPDATE, DELETE', 'images');
    await grant('INSERT, UPDATE', 'scan_state');
    await grant('DELETE', 'scan_queue');
    return;
  }

  if (account.role === 'worker') {
    await grants('SELECT', [
      'sources', 'images', 'scan_state', 'scan_queue', 'image_visual_analysis',
    ]);
    await grant('INSERT, UPDATE, DELETE', 'images');
    await grant('INSERT, UPDATE, DELETE', 'scan_queue');
    await grant('INSERT, UPDATE', 'scan_state');
    await grant('INSERT, UPDATE', 'image_visual_analysis');
    await grant('INSERT, DELETE', 'image_palette_colors');
    return;
  }

  await connection.query(
    'GRANT CREATE, ALTER, INDEX, REFERENCES ON ' + db + '.* TO ' + name,
  );
  await grant('SELECT, INSERT, UPDATE', 'folio_schema_migrations');
  await grant('SELECT, UPDATE', 'scan_state');
  await grant('SELECT, UPDATE', 'project_images');
}

async function main(): Promise<void> {
  const env = process.env;
  const host = env.DB_HOST || 'db';
  const port = Number(env.DB_PORT || 3306);
  const database = env.DB_NAME || 'folio';
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be a valid TCP port between 1 and 65535.');
  }
  const rootPassword = requiredSecret('DB_ROOT_PASSWORD', env);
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

  const connection = await mysql.createConnection({
    host,
    port,
    database,
    user: env.DB_ROOT_USER?.trim() || 'root',
    password: rootPassword,
    charset: 'utf8mb4',
  });

  try {
    for (const account of accounts) {
      await ensureAccount(connection, account, database);
    }
    console.info('Folio application, worker and migration database accounts were reconciled.');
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
