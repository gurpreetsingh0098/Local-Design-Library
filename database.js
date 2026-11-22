const mysql = require('mysql2/promise');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || 'local_design_library',
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  waitForConnections: true,
  connectionLimit: Number(process.env.DB_POOL_SIZE || 8),
  queueLimit: 0,
  supportBigNumbers: true,
  bigNumberStrings: true,
  charset: 'utf8mb4',
  timezone: 'Z',
});

function pathHash(value) {
  const normalized = path.normalize(value);
  const key = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
  return createHash('sha256').update(key).digest('hex');
}

function relativePathHash(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function initializeDatabase({ seedDefault = true } = {}) {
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
  const [imageColumns] = await pool.query('SHOW COLUMNS FROM images');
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
  const [projectColumns] = await pool.query('SHOW COLUMNS FROM projects');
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
  const [projectImageColumns] = await pool.query('SHOW COLUMNS FROM project_images');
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

  await pool.query(
    'CREATE TABLE IF NOT EXISTS smart_collections (' +
    'id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, ' +
    'name VARCHAR(80) NOT NULL, ' +
    "description VARCHAR(500) NOT NULL DEFAULT '', " +
    'filters_json LONGTEXT NOT NULL, ' +
    'created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
    'updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, ' +
    'UNIQUE KEY smart_collections_name (name), KEY smart_collections_updated (updated_at, id)' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  );

  await pool.query(
    'CREATE TABLE IF NOT EXISTS image_metadata (' +
    'image_id BIGINT UNSIGNED NOT NULL PRIMARY KEY, ' +
    'rating TINYINT UNSIGNED NOT NULL DEFAULT 0, ' +
    "color_label VARCHAR(16) NOT NULL DEFAULT 'none', " +
    'is_favorite TINYINT(1) NOT NULL DEFAULT 0, ' +
    'updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP, ' +
    'KEY image_metadata_rating (rating), KEY image_metadata_label (color_label), KEY image_metadata_favorite (is_favorite, image_id), ' +
    'CONSTRAINT image_metadata_image_fk FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  );
  const [imageMetadataColumns] = await pool.query('SHOW COLUMNS FROM image_metadata');
  const imageMetadataColumnNames = new Set(imageMetadataColumns.map((column) => column.Field));
  if (!imageMetadataColumnNames.has('is_favorite')) {
    await pool.query('ALTER TABLE image_metadata ADD COLUMN is_favorite TINYINT(1) NOT NULL DEFAULT 0 AFTER color_label');
  }
  const [imageMetadataFavoriteIndex] = await pool.query("SHOW INDEX FROM image_metadata WHERE Key_name = 'image_metadata_favorite'");
  if (!imageMetadataFavoriteIndex.length) {
    await pool.query('ALTER TABLE image_metadata ADD KEY image_metadata_favorite (is_favorite, image_id)');
  }

  await pool.query(
    'CREATE TABLE IF NOT EXISTS tags (' +
    'id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, ' +
    'name VARCHAR(40) NOT NULL, ' +
    'created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
    'UNIQUE KEY tags_name (name)' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  );
  await pool.query(
    'CREATE TABLE IF NOT EXISTS image_tags (' +
    'image_id BIGINT UNSIGNED NOT NULL, ' +
    'tag_id INT UNSIGNED NOT NULL, ' +
    'created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
    'PRIMARY KEY (image_id, tag_id), KEY image_tags_tag (tag_id, image_id), ' +
    'CONSTRAINT image_tags_image_fk FOREIGN KEY (image_id) REFERENCES images(id) ON DELETE CASCADE, ' +
    'CONSTRAINT image_tags_tag_fk FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci'
  );

  await pool.query(`
    CREATE TABLE IF NOT EXISTS scan_state (
      source_id INT UNSIGNED NOT NULL PRIMARY KEY,
      scan_id CHAR(36) NOT NULL,
      status ENUM('pending','running','complete','hidden','error') NOT NULL DEFAULT 'pending',
      processed INT UNSIGNED NOT NULL DEFAULT 0,
      queue_built TINYINT(1) NOT NULL DEFAULT 0,
      warning TINYINT(1) NOT NULL DEFAULT 0,
      last_error VARCHAR(500) NOT NULL DEFAULT '',
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY scan_status_updated (status, updated_at),
      CONSTRAINT scan_state_source_fk FOREIGN KEY (source_id) REFERENCES sources(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  const [scanColumns] = await pool.query("SHOW COLUMNS FROM scan_state LIKE 'queue_built'");
  if (!scanColumns.length) {
    await pool.query('ALTER TABLE scan_state ADD COLUMN queue_built TINYINT(1) NOT NULL DEFAULT 0 AFTER processed');
  }
  if (imageFormatSchemaChanged) {
    // Re-scan existing folders once after this format/preview schema upgrade so
    // new extensions are discovered and legacy rows receive their MIME/status data.
    await pool.query(
      `UPDATE scan_state st JOIN sources s ON s.id = st.source_id
       SET st.status = 'pending', st.processed = 0, st.queue_built = 0,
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

  const [rows] = await pool.query('SELECT COUNT(*) AS count FROM sources');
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

module.exports = { pool, initializeDatabase, pathHash, relativePathHash };


