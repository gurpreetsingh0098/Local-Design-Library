import mysql from 'mysql2/promise';
import type { Pool } from 'mysql2/promise';
import type { SourceCountRow } from '../../types/database.ts';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { getDatabaseConnectionConfig, type DatabaseRole } from './database-config.ts';

function configuredRole(env: NodeJS.ProcessEnv): DatabaseRole {
  const role = env.FOLIO_DB_ROLE?.trim() || 'app';
  if (role !== 'app' && role !== 'worker' && role !== 'migrator') {
    throw new Error('FOLIO_DB_ROLE must be app, worker or migrator.');
  }
  return role;
}

export function createDatabasePool(
  role: DatabaseRole = configuredRole(process.env),
  env: NodeJS.ProcessEnv = process.env,
): Pool {
  return mysql.createPool(getDatabaseConnectionConfig(env, role));
}

const pool = createDatabasePool();

function pathHash(value: string): string {
  const normalized = path.normalize(value);
  const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
  return createHash('sha256').update(key).digest('hex');
}

function relativePathHash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function seedDefaultSource(): Promise<void> {
  const [rows] = await pool.query<SourceCountRow[]>('SELECT COUNT(*) AS count FROM sources');
  if (Number(rows[0]?.count ?? 0) === 0) {
    const configuredRoot = process.env.IMAGE_ROOT || process.env.LIBRARY_ROOT || '';
    if (configuredRoot) {
      const resolved = path.resolve(configuredRoot);
      const stat = await fs.stat(resolved).catch(() => null);
      if (stat?.isDirectory()) {
        await pool.execute('INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)', [
          resolved,
          pathHash(resolved),
        ]);
      }
    }
  }

  await pool.query(
    "INSERT IGNORE INTO scan_state (source_id, scan_id, status) " +
    "SELECT id, UUID(), IF(visible = 1, 'pending', 'hidden') FROM sources",
  );
}

export { pool, pathHash, relativePathHash };
