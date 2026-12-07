import { readSecret } from '../config/secrets.ts';

export type DatabaseRole = 'app' | 'worker' | 'migrator';

export interface DatabaseConnectionConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  waitForConnections: true;
  connectionLimit: number;
  queueLimit: 0;
  supportBigNumbers: true;
  bigNumberStrings: true;
  charset: 'utf8mb4';
  timezone: 'Z';
}

function requiredRoleValue(value: string | undefined, role: DatabaseRole, production: boolean): string {
  const resolved = value?.trim();
  if (resolved) return resolved;
  if (!production) return '';
  if (role === 'app') {
    throw new Error('Set DB_APP_USER to a dedicated, least-privilege database account before production startup.');
  }
  throw new Error('Set DB_' + role.toUpperCase() + '_USER to the dedicated database account before production startup.');
}

export function getDatabaseConnectionConfig(
  env: NodeJS.ProcessEnv = process.env,
  role: DatabaseRole = 'app',
): DatabaseConnectionConfig {
  const production = env.NODE_ENV === 'production';
  let user: string;
  let password: string | undefined;

  if (role === 'app') {
    user = requiredRoleValue(env.DB_APP_USER || env.DB_USER, role, production);
    if (!user && !production) user = 'root';
    if (production && user.toLowerCase() === 'root') {
      throw new Error('Set a dedicated, least-privilege database account before production startup.');
    }
    password = env.DB_APP_PASSWORD_FILE || env.DB_APP_PASSWORD !== undefined
      ? readSecret('DB_APP_PASSWORD', env)
      : readSecret('DB_PASSWORD', env);
  } else if (role === 'worker') {
    user = requiredRoleValue(env.DB_WORKER_USER || (production ? undefined : env.DB_USER), role, production);
    if (!user && !production) user = 'root';
    password = readSecret('DB_WORKER_PASSWORD', env);
    if (!production && password === undefined) password = readSecret('DB_PASSWORD', env);
  } else {
    user = requiredRoleValue(env.DB_MIGRATOR_USER || (production ? undefined : env.DB_USER), role, production);
    if (!user && !production) user = 'root';
    password = readSecret('DB_MIGRATOR_PASSWORD', env);
    if (!production && password === undefined) password = readSecret('DB_PASSWORD', env);
  }

  if (production && user.toLowerCase() === 'root') {
    throw new Error('Set a dedicated, least-privilege database account before production startup.');
  }
  if (production && !password?.trim()) {
    const fileSetting = role === 'app'
      ? 'DB_APP_PASSWORD_FILE (or legacy DB_PASSWORD_FILE)'
      : 'DB_' + role.toUpperCase() + '_PASSWORD_FILE';
    throw new Error('Set ' + fileSetting + ' to a non-empty file-backed secret before production startup.');
  }

  const port = Number(env.DB_PORT || 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('DB_PORT must be a valid TCP port between 1 and 65535.');
  }

  return {
    host: env.DB_HOST || '127.0.0.1',
    port,
    database: env.DB_NAME || 'local_design_library',
    user,
    password: password || '',
    waitForConnections: true,
    connectionLimit: Number(env.DB_POOL_SIZE || 8),
    queueLimit: 0,
    supportBigNumbers: true,
    bigNumberStrings: true,
    charset: 'utf8mb4',
    timezone: 'Z',
  };
}
