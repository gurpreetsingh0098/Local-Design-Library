import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { pool, relativePathHash } from '../database/database.ts';
import { DISCOVERABLE_EXTENSIONS, inspectForIndex, previewFailureState, mimeTypeForExtension } from './image-formats.ts';
import type {
  ActiveScanRow,
  IndexedImageInsertRow,
  LockAcquisitionRow,
  ScanCheckpointRow,
  ScanQueueInsertRow,
  ScanQueueRow,
  ScanWarningRow,
  SourceIdRow,
  SourcePathRow,
} from '../../types/database.ts';
import type { ImageDimensions } from '../../types/domain.ts';
import type { PreviewStatus } from '../../types/image.ts';

const IMAGE_EXTENSIONS = new Set([...DISCOVERABLE_EXTENSIONS].map((extension) => '.' + extension));
const BATCH_SIZE = Math.min(500, Math.max(25, Number(process.env.SCAN_BATCH_SIZE || 250)));
const SCAN_LOCK = 'local-design-library-indexer';

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function* walkImages(
  root: string,
  onProblem: (error: NodeJS.ErrnoException, path: string) => void,
  shouldStop: () => boolean,
): AsyncGenerator<string, void, void> {
  const pending = [root];
  while (pending.length && !shouldStop()) {
    const current = pending.pop();
    if (!current) continue;
    let entries;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch (error) {
      onProblem(error as NodeJS.ErrnoException, current);
      continue;
    }
    if (shouldStop()) return;
    for (const entry of entries) {
      if (shouldStop()) return;
      const fullPath = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        pending.push(fullPath);
        continue;
      }
      if (!entry.isFile() || !IMAGE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;
      yield fullPath;
    }
  }
}

async function currentScan(connection: PoolConnection, sourceId: number, scanId: string): Promise<SourcePathRow | null> {
  const [rows] = await connection.execute<SourcePathRow[]>(
    'SELECT s.path FROM sources s JOIN scan_state st ON st.source_id = s.id WHERE s.id = ? AND s.visible = 1 AND st.scan_id = ? AND st.status = \'running\'',
    [sourceId, scanId],
  );
  return rows[0] || null;
}

async function addWarning(connection: PoolConnection, sourceId: number, scanId: string): Promise<void> {
  await connection.execute(
    'UPDATE scan_state SET warning = 1, last_error = ? WHERE source_id = ? AND scan_id = ?',
    ['Some folders or images could not be read.', sourceId, scanId],
  );
}

async function buildQueue(
  connection: PoolConnection,
  sourceId: number,
  scanId: string,
  storedRoot: string,
  shouldStop: () => boolean,
): Promise<boolean> {
  if (shouldStop()) return false;
  let root;
  try {
    root = await fs.realpath(storedRoot);
    const rootStat = await fs.stat(root);
    if (!rootStat.isDirectory()) throw new Error('Not a directory');
    if (process.env.NODE_ENV === 'production') {
      const allowedRoot = await fs.realpath(process.env.IMAGE_ROOT || '');
      if (!isInside(allowedRoot, root)) throw new Error('Source is outside IMAGE_ROOT');
    }
  } catch {
    if (shouldStop()) return false;
    await addWarning(connection, sourceId, scanId);
    await connection.execute(
      'UPDATE scan_state SET status = \'complete\' WHERE source_id = ? AND scan_id = ?',
      [sourceId, scanId],
    );
    return true;
  }

  let warned = false;
  let batch: ScanQueueInsertRow[] = [];
  for await (const filePath of walkImages(root, () => { warned = true; }, shouldStop)) {
    if (shouldStop()) return false;
    if (!(await currentScan(connection, sourceId, scanId))) return !shouldStop();
    try {
      const metadata = await fs.stat(filePath, { bigint: true });
      const relativePath = path.relative(root, filePath).split(path.sep).join('/');
      const parts = relativePath.split('/');
      const extension = path.extname(filePath).slice(1).toUpperCase();
      batch.push([
        sourceId,
        scanId,
        relativePath,
        relativePathHash(relativePath),
        path.basename(filePath),
        parts.length > 1 ? parts[0] : 'Unsorted',
        extension,
        metadata.size.toString(),
        metadata.mtimeNs.toString(),
      ]);
    } catch {
      warned = true;
    }
    if (batch.length >= BATCH_SIZE) {
      await insertQueueBatch(connection, batch);
      batch = [];
    }
  }
  if (shouldStop()) return false;
  if (batch.length) await insertQueueBatch(connection, batch);
  if (shouldStop()) return false;
  if (warned) await addWarning(connection, sourceId, scanId);
  return true;
}

async function insertQueueBatch(connection: PoolConnection, rows: ScanQueueInsertRow[]): Promise<void> {
  await connection.query(
    `INSERT INTO scan_queue (source_id, scan_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns)
     VALUES ? ON DUPLICATE KEY UPDATE scan_id=VALUES(scan_id), relative_path=VALUES(relative_path), file_name=VALUES(file_name), category=VALUES(category), extension=VALUES(extension), size_bytes=VALUES(size_bytes), modified_ns=VALUES(modified_ns)`,
    [rows],
  );
  const [sourceId, scanId] = rows[0];
  await connection.execute(
    'UPDATE scan_state SET discovered = discovered + ? WHERE source_id = ? AND scan_id = ?',
    [rows.length, sourceId, scanId],
  );
}

async function imagePathFor(sourceRoot: string, relativePath: string): Promise<string> {
  if (typeof relativePath !== 'string' || !relativePath || relativePath.includes('\\')) throw new Error('Invalid path');
  const parts = relativePath.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) throw new Error('Invalid path');
  const root = await fs.realpath(sourceRoot);
  const target = await fs.realpath(path.join(root, ...parts));
  if (!isInside(root, target)) throw new Error('Path leaves source');
  const stat = await fs.lstat(target);
  if (!stat.isFile() || stat.isSymbolicLink() || !IMAGE_EXTENSIONS.has(path.extname(target).toLowerCase())) throw new Error('Not an image file');
  return target;
}

async function processImageBatch(
  connection: PoolConnection,
  sourceId: number,
  scanId: string,
  sourceRoot: string,
  shouldStop: () => boolean,
): Promise<number> {
  const [rows] = await connection.execute<ScanQueueRow[]>(
    'SELECT relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns FROM scan_queue WHERE source_id = ? AND scan_id = ? ORDER BY relative_path_hash LIMIT ?',
    [sourceId, scanId, BATCH_SIZE],
  );
  if (!rows.length) return 0;

  const indexed: IndexedImageInsertRow[] = [];
  const consumed: string[] = [];
  let warned = false;
  for (const row of rows) {
    if (shouldStop()) break;
    consumed.push(row.relative_path_hash);
    let imagePath;
    try {
      imagePath = await imagePathFor(sourceRoot, row.relative_path);
    } catch {
      warned = true;
      continue;
    }

    let dimensions: ImageDimensions;
    let previewState: { status: PreviewStatus; message: string };
    try {
      const inspection = await inspectForIndex(imagePath, row.extension);
      dimensions = inspection;
      previewState = {
        status: inspection.previewStatus || 'pending',
        message: inspection.previewError || '',
      };
    } catch (error) {
      dimensions = { width: 0, height: 0 };
      previewState = previewFailureState(error, row.extension);
    }

    indexed.push([
      sourceId,
      row.relative_path,
      row.relative_path_hash,
      row.file_name,
      row.category,
      row.extension,
      row.size_bytes,
      row.modified_ns,
      scanId,
      Math.max(0, Math.trunc(dimensions.width || 0)),
      Math.max(0, Math.trunc(dimensions.height || 0)),
      mimeTypeForExtension(row.extension),
      previewState.status,
      String(previewState.message || '').slice(0, 500),
    ]);
  }

  if (indexed.length) {
    await connection.query(
      `INSERT INTO images (source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id, width, height, mime_type, preview_status, preview_error)
       VALUES ? ON DUPLICATE KEY UPDATE relative_path=VALUES(relative_path), file_name=VALUES(file_name), category=VALUES(category), extension=VALUES(extension), size_bytes=VALUES(size_bytes), modified_ns=VALUES(modified_ns), scan_id=VALUES(scan_id), width=VALUES(width), height=VALUES(height), mime_type=VALUES(mime_type), preview_status=VALUES(preview_status), preview_error=VALUES(preview_error)`,
      [indexed],
    );
  }
  if (consumed.length) {
    await connection.query(
      `DELETE FROM scan_queue WHERE source_id = ? AND scan_id = ? AND relative_path_hash IN (${consumed.map(() => '?').join(',')})`,
      [sourceId, scanId, ...consumed],
    );
  }
  if (warned) await addWarning(connection, sourceId, scanId);
  if (consumed.length) {
    await connection.execute(
      'UPDATE scan_state SET processed = processed + ? WHERE source_id = ? AND scan_id = ?',
      [consumed.length, sourceId, scanId],
    );
  }
  return consumed.length;
}

async function finishIfEmpty(connection: PoolConnection, sourceId: number, scanId: string): Promise<boolean> {
  const [queued] = await connection.execute<RowDataPacket[]>(
    'SELECT 1 FROM scan_queue WHERE source_id = ? AND scan_id = ? LIMIT 1',
    [sourceId, scanId],
  );
  if (queued.length) return false;
  const [stateRows] = await connection.execute<ScanWarningRow[]>(
    'SELECT warning FROM scan_state WHERE source_id = ? AND scan_id = ? AND status = \'running\'',
    [sourceId, scanId],
  );
  if (!stateRows.length) return true;
  if (!stateRows[0].warning) {
    await connection.execute('DELETE FROM images WHERE source_id = ? AND scan_id <> ?', [sourceId, scanId]);
  }
  await connection.execute(
    'UPDATE scan_state SET status = \'complete\' WHERE source_id = ? AND scan_id = ?',
    [sourceId, scanId],
  );
  return true;
}

async function hasPendingScans(connection: PoolConnection): Promise<boolean> {
  const [rows] = await connection.query<RowDataPacket[]>("SELECT 1 FROM scan_state WHERE status IN ('pending','running') LIMIT 1");
  return rows.length > 0;
}

async function runOneBatch({ shouldStop = () => false }: { shouldStop?: () => boolean } = {}): Promise<{ worked: boolean; more: boolean }> {
  const connection = await pool.getConnection();
  let locked = false;
  let activeScan: ActiveScanRow | null = null;
  try {
    const [lockRows] = await connection.execute<LockAcquisitionRow[]>('SELECT GET_LOCK(?, 0) AS acquired', [SCAN_LOCK]);
    locked = Number(lockRows[0]?.acquired) === 1;
    if (!locked) return { worked: false, more: true };

    const [states] = await connection.query<ActiveScanRow[]>(
      `SELECT st.source_id, st.scan_id, st.status, s.path
       FROM scan_state st JOIN sources s ON s.id = st.source_id
       WHERE st.status IN ('pending','running') AND s.visible = 1
       ORDER BY st.source_id LIMIT 1`,
    );
    const state = states[0];
    if (!state) return { worked: false, more: false };
    activeScan = state;

    if (state.status === 'pending') {
      await connection.execute(
        'UPDATE scan_state SET status = \'running\', processed = 0, discovered = 0, queue_built = 0, warning = 0, last_error = \'\' WHERE source_id = ? AND scan_id = ?',
        [state.source_id, state.scan_id],
      );
      await connection.execute('DELETE FROM scan_queue WHERE source_id = ?', [state.source_id]);
    }

    const [checkpointRows] = await connection.execute<ScanCheckpointRow[]>('SELECT queue_built FROM scan_state WHERE source_id = ? AND scan_id = ? AND status = \'running\'', [state.source_id, state.scan_id]);
    if (checkpointRows.length && !Number(checkpointRows[0].queue_built)) {
      await connection.execute(
        'UPDATE scan_state SET discovered = 0 WHERE source_id = ? AND scan_id = ? AND status = \'running\'',
        [state.source_id, state.scan_id],
      );
      await connection.execute('DELETE FROM scan_queue WHERE source_id = ?', [state.source_id]);
      const queueBuilt = await buildQueue(connection, state.source_id, state.scan_id, state.path, shouldStop);
      if (!queueBuilt || shouldStop()) return { worked: false, more: true };
      await connection.execute('UPDATE scan_state SET queue_built = 1 WHERE source_id = ? AND scan_id = ? AND status = \'running\'', [state.source_id, state.scan_id]);
    }

    const current = await currentScan(connection, state.source_id, state.scan_id);
    if (current) {
      await processImageBatch(connection, state.source_id, state.scan_id, current.path, shouldStop);
      await finishIfEmpty(connection, state.source_id, state.scan_id);
    }
    return { worked: true, more: await hasPendingScans(connection) };
  } catch (error) {
    if (activeScan) {
      await connection.execute(
        `UPDATE scan_state SET status = 'error', last_error = 'The folder scan stopped. Check that the connected folders are available, then start another scan.'
         WHERE source_id = ? AND scan_id = ?`,
        [activeScan.source_id, activeScan.scan_id],
      ).catch(() => {});
    }
    throw error;
  } finally {
    if (locked) {
      try { await connection.execute('SELECT RELEASE_LOCK(?)', [SCAN_LOCK]); } catch {}
    }
    connection.release();
  }
}

async function requestScan(sourceId: number): Promise<void> {
  await pool.execute('DELETE FROM scan_queue WHERE source_id = ?', [sourceId]);
  await pool.execute(
    `INSERT INTO scan_state (source_id, scan_id, status, processed, discovered, queue_built, warning, last_error)
     VALUES (?, ?, 'pending', 0, 0, 0, 0, '')
     ON DUPLICATE KEY UPDATE scan_id=VALUES(scan_id), status='pending', processed=0, discovered=0, queue_built=0, warning=0, last_error=''`,
    [sourceId, crypto.randomUUID()],
  );
}

async function requestInitialScans({ forceVisible = false }: { forceVisible?: boolean } = {}): Promise<void> {
  await pool.query(
    `INSERT IGNORE INTO scan_state (source_id, scan_id, status)
     SELECT id, UUID(), IF(visible = 1, 'pending', 'hidden') FROM sources`,
  );
  if (!forceVisible) return;
  const [sources] = await pool.query<SourceIdRow[]>('SELECT id FROM sources WHERE visible = 1 ORDER BY id');
  for (const source of sources) await requestScan(source.id);
}

export { runOneBatch, requestScan, requestInitialScans, imagePathFor, BATCH_SIZE };






