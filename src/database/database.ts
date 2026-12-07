import mysql from 'mysql2/promise';
import type { SourceCountRow } from '../../types/database.ts';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { getDatabaseConnectionConfig } from './database-config.ts';

const pool = mysql.createPool(getDatabaseConnectionConfig());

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
