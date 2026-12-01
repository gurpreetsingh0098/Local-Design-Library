import 'dotenv/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { PoolConnection } from 'mysql2/promise';
import { pool, initializeDatabase, pathHash, relativePathHash } from '../src/database/database.ts';
import type { CatalogCountsRow } from '../types/database.ts';

interface SqliteSourceRow {
  id: number;
  path: string;
  visible: number;
}

interface SqliteImageRow {
  id: number;
  source_id: number;
  relative_path: string;
  file_name: string;
  category: string;
  extension: string;
  size_bytes: string;
  modified_ns: string;
  scan_id: string;
  width: number;
  height: number;
}

type SqliteImageInsertRow = [
  id: number,
  sourceId: number,
  relativePath: string,
  relativePathHash: string,
  fileName: string,
  category: string,
  extension: string,
  sizeBytes: string,
  modifiedNs: string,
  scanId: string,
  width: number,
  height: number,
];

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.resolve(process.argv[2] || path.join(scriptDirectory, '..', 'data', 'library.sqlite'));
const batchSize = 400;

function sqliteText(value: unknown, column: string): string {
  if (typeof value !== 'string') throw new Error(`SQLite column ${column} must contain text.`);
  return value;
}

function sqliteInteger(value: unknown, column: string): number {
  const parsed = typeof value === 'bigint' ? Number(value) : Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`SQLite column ${column} must contain a safe integer.`);
  return parsed;
}

function sqliteIntegerText(value: unknown, column: string): string {
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'bigint') {
    throw new Error(`SQLite column ${column} must contain an integer value.`);
  }
  return String(value);
}

function readSourceRow(row: Record<string, unknown>): SqliteSourceRow {
  return {
    id: sqliteInteger(row.id, 'sources.id'),
    path: sqliteText(row.path, 'sources.path'),
    visible: sqliteInteger(row.visible, 'sources.visible'),
  };
}

function readImageRow(row: Record<string, unknown>): SqliteImageRow {
  return {
    id: sqliteInteger(row.id, 'images.id'),
    source_id: sqliteInteger(row.source_id, 'images.source_id'),
    relative_path: sqliteText(row.relative_path, 'images.relative_path'),
    file_name: sqliteText(row.file_name, 'images.file_name'),
    category: sqliteText(row.category, 'images.category'),
    extension: sqliteText(row.extension, 'images.extension'),
    size_bytes: sqliteIntegerText(row.size_bytes, 'images.size_bytes'),
    modified_ns: sqliteText(row.modified_ns, 'images.modified_ns'),
    scan_id: sqliteText(row.scan_id, 'images.scan_id'),
    width: sqliteInteger(row.width ?? 0, 'images.width'),
    height: sqliteInteger(row.height ?? 0, 'images.height'),
  };
}

async function importCatalog(): Promise<void> {
  const sqlite = new DatabaseSync(sourcePath, { readOnly: true });
  try {
    await initializeDatabase({ seedDefault: false });
    const [counts] = await pool.query<CatalogCountsRow[]>(
      'SELECT (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM images) AS images',
    );
    if (Number(counts[0].sources) || Number(counts[0].images)) {
      throw new Error('The MySQL catalog is not empty. Import stopped without replacing anything.');
    }

    const sources = sqlite.prepare('SELECT id, path, visible FROM sources ORDER BY id').all().map(readSourceRow);
    const hasDimensions = sqlite.prepare('PRAGMA table_info(images)').all().some((column) => column.name === 'width');
    const imageQuery = hasDimensions
      ? 'SELECT id, source_id, relative_path, file_name, category, extension, size_bytes, CAST(modified_ns AS TEXT) AS modified_ns, scan_id, width, height FROM images ORDER BY id'
      : 'SELECT id, source_id, relative_path, file_name, category, extension, size_bytes, CAST(modified_ns AS TEXT) AS modified_ns, scan_id, 0 AS width, 0 AS height FROM images ORDER BY id';
    const images = sqlite.prepare(imageQuery).iterate();

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      for (const source of sources) {
        await connection.execute(
          'INSERT INTO sources (id, path, path_hash, visible) VALUES (?, ?, ?, ?)',
          [source.id, source.path, pathHash(source.path), Number(source.visible)],
        );
      }

      let batch: SqliteImageInsertRow[] = [];
      let imported = 0;
      for (const sqliteRow of images) {
        const row = readImageRow(sqliteRow);
        batch.push([
          row.id,
          row.source_id,
          row.relative_path,
          relativePathHash(row.relative_path),
          row.file_name,
          row.category,
          row.extension,
          row.size_bytes,
          row.modified_ns,
          row.scan_id,
          row.width,
          row.height,
        ]);
        if (batch.length >= batchSize) {
          await insertBatch(connection, batch);
          imported += batch.length;
          batch = [];
          console.log(`Imported ${imported} images...`);
        }
      }
      if (batch.length) {
        await insertBatch(connection, batch);
        imported += batch.length;
      }
      for (const source of sources) {
        await connection.execute(
          `INSERT INTO scan_state (source_id, scan_id, status) VALUES (?, ?, 'complete')
           ON DUPLICATE KEY UPDATE scan_id=VALUES(scan_id), status='complete', processed=0, warning=0, last_error=''`,
          [source.id, randomUUID()],
        );
      }
      await connection.commit();
      console.log(`Imported ${sources.length} folders and ${imported} images from ${sourcePath}. The SQLite file was opened read-only.`);
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } finally {
    sqlite.close();
  }
}

async function insertBatch(connection: PoolConnection, rows: SqliteImageInsertRow[]): Promise<void> {
  await connection.query(
    `INSERT INTO images (id, source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id, width, height)
     VALUES ?`,
    [rows],
  );
}

importCatalog()
  .catch((error: unknown) => {
    console.error('SQLite import failed:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  })
  .finally(() => pool.end().catch(() => {}));
