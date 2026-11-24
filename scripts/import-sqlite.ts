import 'dotenv/config';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { pool, initializeDatabase, pathHash, relativePathHash } from '../database.ts';

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const sourcePath = path.resolve(process.argv[2] || path.join(scriptDirectory, '..', 'data', 'library.sqlite'));
const batchSize = 400;

async function importCatalog() {
  const sqlite = new DatabaseSync(sourcePath, { readOnly: true });
  try {
    await initializeDatabase({ seedDefault: false });
    const [counts] = await pool.query('SELECT (SELECT COUNT(*) FROM sources) AS sources, (SELECT COUNT(*) FROM images) AS images');
    if (Number(counts[0].sources) || Number(counts[0].images)) {
      throw new Error('The MySQL catalog is not empty. Import stopped without replacing anything.');
    }

    const sources = sqlite.prepare('SELECT id, path, visible FROM sources ORDER BY id').all();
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
          [source.id, source.path, pathHash(String(source.path)), Number(source.visible)],
        );
      }

      let batch = [];
      let imported = 0;
      for (const row of images) {
        batch.push([
          row.id,
          row.source_id,
          row.relative_path,
          relativePathHash(String(row.relative_path)),
          row.file_name,
          row.category,
          row.extension,
          String(row.size_bytes),
          String(row.modified_ns),
          row.scan_id,
          Number(row.width || 0),
          Number(row.height || 0),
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

async function insertBatch(connection, rows) {
  await connection.query(
    `INSERT INTO images (id, source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id, width, height)
     VALUES ?`,
    [rows],
  );
}

importCatalog()
  .catch((error) => {
    console.error('SQLite import failed:', error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end().catch(() => {}));

