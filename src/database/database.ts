import mysql from 'mysql2/promise';
import type { ColumnDefinitionRow, SourceCountRow } from '../../types/database.ts';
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

async function initializeDatabase({ seedDefault = true }: { seedDefault?: boolean } = {}): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sources (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      path VARCHAR(4096) NOT NULL,
      path_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
      visible TINYINT(1) NOT NULL DEFAULT 1,
      created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS images (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      source_id INT UNSIGNED NOT NULL,
      relative_path TEXT NOT NULL,
      relative_path_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      file_name VARCHAR(1024) NOT NULL,
      category VARCHAR(255) NOT NULL,
      extension VARCHAR(12) NOT NULL,
      size_bytes BIGINT UNSIGNED NOT NULL,
      modified_ns BIGINT UNSIGNED NOT NULL,
      scan_id CHAR(36) NOT NULL,
      width INT UNSIGNED NOT NULL DEFAULT 0,
      height INT UNSIGNED NOT NULL DEFAULT 0,
      mime_type VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
      preview_status VARCHAR(16) NOT NULL DEFAULT 'pending',
      preview_error VARCHAR(500) NOT NULL DEFAULT '',
      UNIQUE KEY images_source_path (source_id, relative_path_hash),
      KEY images_category_name (category, file_name(160)),
      KEY images_source_category (source_id, category, file_name(160)),
      CONSTRAINT images_source_fk FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  const [imageColumns] = await pool.query<ColumnDefinitionRow[]>('SHOW COLUMNS FROM images');
  const imageColumnNames = new Set(imageColumns.map((column) => column.Field));
  const imageFormatSchemaChanged = !imageColumnNames.has('mime_type')
    || !imageColumnNames.has('preview_status')
    || !imageColumnNames.has('preview_error');
  if (!imageColumnNames.has('mime_type')) {
    await pool.query("ALTER TABLE images ADD COLUMN mime_type VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream' AFTER height");
  }
  if (!imageColumnNames.has('preview_status')) {
    await pool.query("ALTER TABLE images ADD COLUMN preview_status VARCHAR(16) NOT NULL DEFAULT 'pending' AFTER mime_type");
  }
  if (!imageColumnNames.has('preview_error')) {
    await pool.query("ALTER TABLE images ADD COLUMN preview_error VARCHAR(500) NOT NULL DEFAULT '' AFTER preview_status");
  }

  await pool.query(
    'CREATE TABLE IF NOT EXISTS projects (' +
    'id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, ' +
    'name VARCHAR(100) NOT NULL, ' +
    'description VARCHAR(1000) NOT NULL DEFAULT \'\', ' +
    'color CHAR(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, ' +
    'is_pinned TINYINT(1) NOT NULL DEFAULT 0, ' +
    'is_archived TINYINT(1) NOT NULL DEFAULT 0, ' +
    'sort_order INT NOT NULL DEFAULT 0, ' +
    'created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
    'updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, ' +
    'UNIQUE KEY projects_name (name), KEY projects_sort_order (sort_order, id)' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  );
  const [projectColumns] = await pool.query<ColumnDefinitionRow[]>('SHOW COLUMNS FROM projects');
  const projectColumnNames = new Set(projectColumns.map((column) => column.Field));
  if (!projectColumnNames.has('description')) {
    await pool.query("ALTER TABLE projects ADD COLUMN description VARCHAR(1000) NOT NULL DEFAULT '' AFTER name");
  }
  if (!projectColumnNames.has('is_pinned')) {
    await pool.query('ALTER TABLE projects ADD COLUMN is_pinned TINYINT(1) NOT NULL DEFAULT 0 AFTER color');
  }
  if (!projectColumnNames.has('is_archived')) {
    await pool.query('ALTER TABLE projects ADD COLUMN is_archived TINYINT(1) NOT NULL DEFAULT 0 AFTER is_pinned');
  }
  await pool.query(
    'CREATE TABLE IF NOT EXISTS project_images (' +
    'project_id INT UNSIGNED NOT NULL, ' +
    'image_id BIGINT UNSIGNED NOT NULL, ' +
    'sort_order INT NOT NULL DEFAULT 0, ' +
    'added_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
    'PRIMARY KEY (project_id, image_id), KEY project_images_image (image_id), KEY project_images_order (project_id, sort_order), ' +
    'CONSTRAINT project_images_project_fk FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE, ' +
    'CONSTRAINT project_images_image_fk FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  );
  const [projectImageColumns] = await pool.query<ColumnDefinitionRow[]>('SHOW COLUMNS FROM project_images');
  const projectImageColumnNames = new Set(projectImageColumns.map((column) => column.Field));
  if (!projectImageColumnNames.has('sort_order')) {
    await pool.query('ALTER TABLE project_images ADD COLUMN sort_order INT NOT NULL DEFAULT 0 AFTER image_id');
    await pool.query('ALTER TABLE project_images ADD KEY project_images_order (project_id, sort_order)');
    await pool.query(
      'UPDATE project_images pi JOIN (' +
      'SELECT project_id, image_id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY added_at DESC, image_id DESC) - 1 AS next_order ' +
      'FROM project_images) ranked ON ranked.project_id = pi.project_id AND ranked.image_id = pi.image_id ' +
      'SET pi.sort_order = ranked.next_order',
    );
  }


  await pool.query(`
    CREATE TABLE IF NOT EXISTS captures (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      provider ENUM('instagram','threads','youtube') NOT NULL,
      canonical_id VARCHAR(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      canonical_url VARCHAR(2048) NOT NULL,
      status ENUM('pending','ready','unavailable','error') NOT NULL DEFAULT 'pending',
      captured_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      published_at DATETIME(3) NULL,
      last_attempt_at DATETIME(3) NULL,
      next_attempt_at DATETIME(3) NULL,
      retry_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
      last_error VARCHAR(500) NOT NULL DEFAULT '',
      UNIQUE KEY captures_provider_identity (provider, canonical_id),
      KEY captures_timeline (captured_at, id),
      KEY captures_resolution_queue (status, next_attempt_at, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scan_state (
      source_id INT UNSIGNED NOT NULL PRIMARY KEY,
      scan_id CHAR(36) NOT NULL,
      status ENUM('pending','running','complete','hidden','error') NOT NULL DEFAULT 'pending',
      processed INT UNSIGNED NOT NULL DEFAULT 0,
      discovered INT UNSIGNED NOT NULL DEFAULT 0,
      queue_built TINYINT(1) NOT NULL DEFAULT 0,
      warning TINYINT(1) NOT NULL DEFAULT 0,
      last_error VARCHAR(500) NOT NULL DEFAULT '',
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY scan_status_updated (status, updated_at),
      CONSTRAINT scan_state_source_fk FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  const [scanColumns] = await pool.query<ColumnDefinitionRow[]>("SHOW COLUMNS FROM scan_state LIKE 'queue_built'");
  if (!scanColumns.length) {
    await pool.query('ALTER TABLE scan_state ADD COLUMN queue_built TINYINT(1) NOT NULL DEFAULT 0 AFTER processed');
  }
  const [discoveredColumns] = await pool.query<ColumnDefinitionRow[]>("SHOW COLUMNS FROM scan_state LIKE 'discovered'");
  if (!discoveredColumns.length) {
    await pool.query('ALTER TABLE scan_state ADD COLUMN discovered INT UNSIGNED NOT NULL DEFAULT 0 AFTER processed');
  }
  if (imageFormatSchemaChanged) {
    // Re-scan existing folders once after this format/preview schema upgrade so
    // new extensions are discovered and legacy rows receive their MIME/status data.
    await pool.query(
      `UPDATE scan_state st JOIN sources s ON s.id = st.source_id
       SET st.status = 'pending', st.processed = 0, st.discovered = 0, st.queue_built = 0,
           st.warning = 0, st.last_error = ''
       WHERE s.visible = 1`,
    );
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS scan_queue (
      source_id INT UNSIGNED NOT NULL,
      scan_id CHAR(36) NOT NULL,
      relative_path TEXT NOT NULL,
      relative_path_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
      file_name VARCHAR(1024) NOT NULL,
      category VARCHAR(255) NOT NULL,
      extension VARCHAR(12) NOT NULL,
      size_bytes BIGINT UNSIGNED NOT NULL,
      modified_ns BIGINT UNSIGNED NOT NULL,
      PRIMARY KEY (source_id, relative_path_hash),
      KEY scan_queue_order (source_id, scan_id),
      CONSTRAINT scan_queue_source_fk FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query('CREATE TABLE IF NOT EXISTS image_visual_analysis (' +
    'image_id BIGINT UNSIGNED NOT NULL PRIMARY KEY, ' +
    'source_modified_ns BIGINT UNSIGNED NOT NULL, ' +
    'source_size_bytes BIGINT UNSIGNED NOT NULL, ' +
    'analysis_version SMALLINT UNSIGNED NOT NULL, ' +
    'status ENUM(\'pending\',\'running\',\'complete\',\'failed\') NOT NULL DEFAULT \'pending\', ' +
    'analyzed_at DATETIME NULL, last_error VARCHAR(500) NOT NULL DEFAULT \'\', ' +
    'updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, ' +
    'KEY visual_analysis_status (status, updated_at), ' +
    'CONSTRAINT visual_analysis_image_fk FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
  await pool.query('CREATE TABLE IF NOT EXISTS image_palette_colors (' +
    'image_id BIGINT UNSIGNED NOT NULL, color_rank TINYINT UNSIGNED NOT NULL, ' +
    'color_hex CHAR(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, ' +
    'ok_l DECIMAL(8,6) NOT NULL, ok_a DECIMAL(8,6) NOT NULL, ok_b DECIMAL(8,6) NOT NULL, ' +
    'coverage_bp SMALLINT UNSIGNED NOT NULL, bucket_id SMALLINT UNSIGNED NOT NULL, ' +
    'PRIMARY KEY (image_id, color_rank), KEY palette_bucket_image (bucket_id, image_id), ' +
    'CONSTRAINT palette_color_image_fk FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci');
  const [rows] = await pool.query<SourceCountRow[]>('SELECT COUNT(*) AS count FROM sources');
  if (seedDefault && Number(rows[0].count) === 0) {
    const configuredRoot = process.env.IMAGE_ROOT || process.env.LIBRARY_ROOT || (process.env.NODE_ENV === 'production' ? '' : String.raw`D:\D Drive`);
    if (configuredRoot) {
      const resolved = path.resolve(configuredRoot);
      const [stat] = await Promise.all([fs.stat(resolved).catch(() => null)]);
      if (stat?.isDirectory()) {
        await pool.execute('INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)', [resolved, pathHash(resolved)]);
      }
    }
  }

  await pool.query(`
    INSERT IGNORE INTO scan_state (source_id, scan_id, status)
    SELECT id, UUID(), IF(visible = 1, 'pending', 'hidden') FROM sources
  `);
}

export { pool, initializeDatabase, pathHash, relativePathHash };


