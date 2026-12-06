import { readSecret } from '../config/secrets.ts';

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

export function getDatabaseConnectionConfig(env: NodeJS.ProcessEnv = process.env): DatabaseConnectionConfig {
  const user = env.DB_USER?.trim() || 'root';

  if (env.NODE_ENV === 'production' && user.toLowerCase() === 'root') {
    throw new Error('Set DB_USER to a dedicated, least-privilege database account before production startup.');
  }

  const password = readSecret('DB_PASSWORD', env) || '';
  if (env.NODE_ENV === 'production' && !password.trim()) {
    throw new Error('Set DB_PASSWORD_FILE to a non-empty file-backed secret before production startup.');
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
    password,
    waitForConnections: true,
    connectionLimit: Number(env.DB_POOL_SIZE || 8),
    queueLimit: 0,
    supportBigNumbers: true,
    bigNumberStrings: true,
    charset: 'utf8mb4',
    timezone: 'Z',
  };
}
