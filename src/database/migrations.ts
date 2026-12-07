import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Pool, PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';

interface DatabaseNameRow extends RowDataPacket {
  database_name: string | null;
}

interface LockRow extends RowDataPacket {
  acquired: number | null;
}

interface MigrationRow extends RowDataPacket {
  version: string;
  name: string;
  checksum: string;
  state: 'applying' | 'applied';
  mode: 'fresh' | 'legacy' | 'adopted';
  image_format_rescan_required: number;
  project_order_backfill_required: number;
}

interface TableRow extends RowDataPacket {
  TABLE_NAME: string;
}

interface ColumnRow extends RowDataPacket {
  TABLE_NAME: string;
  COLUMN_NAME: string;
}

interface IndexRow extends RowDataPacket {
  TABLE_NAME: string;
  INDEX_NAME: string;
  COLUMN_NAME: string;
  SEQ_IN_INDEX: number;
  NON_UNIQUE: number;
}

interface ForeignKeyRow extends RowDataPacket {
  TABLE_NAME: string;
  CONSTRAINT_NAME: string;
  COLUMN_NAME: string;
  REFERENCED_TABLE_NAME: string;
  REFERENCED_COLUMN_NAME: string;
}

interface IndexSpec {
  name: string;
  columns: readonly string[];
  unique: boolean;
}

interface TableSpec {
  name: string;
  columns: readonly string[];
  indexes: readonly IndexSpec[];
}

interface ForeignKeySpec {
  table: string;
  name: string;
  column: string;
  referencedTable: string;
  referencedColumn: string;
}

interface SchemaSnapshot {
  tableCount: number;
  tableNames: string[];
  missing: string[];
}

export interface MigrationSummary {
  applied: number;
  adopted: number;
  skipped: number;
}

const MIGRATION_VERSION = '0001';
const MIGRATION_NAME = 'current-schema-baseline';
const LEDGER_TABLE = 'folio_schema_migrations';
const LOCK_TIMEOUT_SECONDS = 30;
const LEGACY_CORE_TABLES = ['sources', 'images', 'projects', 'project_images', 'scan_state'] as const;
const LEGACY_COMPATIBLE_MISSING = new Set([
  'images.mime_type',
  'images.preview_status',
  'images.preview_error',
  'projects.description',
  'projects.is_pinned',
  'projects.is_archived',
  'project_images.sort_order',
  'project_images index project_images_order',
  'scan_state.discovered',
  'scan_state.queue_built',
  'table scan_queue',
  'table image_visual_analysis',
  'table image_palette_colors',
]);

const CURRENT_SCHEMA: readonly TableSpec[] = [
  {
    name: 'sources',
    columns: ['id', 'path', 'path_hash', 'visible', 'created_at'],
    indexes: [
      { name: 'PRIMARY', columns: ['id'], unique: true },
      { name: 'path_hash', columns: ['path_hash'], unique: true },
    ],
  },
  {
    name: 'images',
    columns: [
      'id', 'source_id', 'relative_path', 'relative_path_hash', 'file_name', 'category',
      'extension', 'size_bytes', 'modified_ns', 'scan_id', 'width', 'height', 'mime_type',
      'preview_status', 'preview_error',
    ],
    indexes: [
      { name: 'PRIMARY', columns: ['id'], unique: true },
      { name: 'images_source_path', columns: ['source_id', 'relative_path_hash'], unique: true },
      { name: 'images_category_name', columns: ['category', 'file_name'], unique: false },
      { name: 'images_source_category', columns: ['source_id', 'category', 'file_name'], unique: false },
    ],
  },
  {
    name: 'projects',
    columns: [
      'id', 'name', 'description', 'color', 'is_pinned', 'is_archived',
      'sort_order', 'created_at', 'updated_at',
    ],
    indexes: [
      { name: 'PRIMARY', columns: ['id'], unique: true },
      { name: 'projects_name', columns: ['name'], unique: true },
      { name: 'projects_sort_order', columns: ['sort_order', 'id'], unique: false },
    ],
  },
  {
    name: 'project_images',
    columns: ['project_id', 'image_id', 'sort_order', 'added_at'],
    indexes: [
      { name: 'PRIMARY', columns: ['project_id', 'image_id'], unique: true },
      { name: 'project_images_image', columns: ['image_id'], unique: false },
      { name: 'project_images_order', columns: ['project_id', 'sort_order'], unique: false },
    ],
  },
  {
    name: 'scan_state',
    columns: [
      'source_id', 'scan_id', 'status', 'processed', 'discovered', 'queue_built',
      'warning', 'last_error', 'updated_at',
    ],
    indexes: [
      { name: 'PRIMARY', columns: ['source_id'], unique: true },
      { name: 'scan_status_updated', columns: ['status', 'updated_at'], unique: false },
    ],
  },
  {
    name: 'scan_queue',
    columns: [
      'source_id', 'scan_id', 'relative_path', 'relative_path_hash', 'file_name',
      'category', 'extension', 'size_bytes', 'modified_ns',
    ],
    indexes: [
      { name: 'PRIMARY', columns: ['source_id', 'relative_path_hash'], unique: true },
      { name: 'scan_queue_order', columns: ['source_id', 'scan_id'], unique: false },
    ],
  },
  {
    name: 'image_visual_analysis',
    columns: [
      'image_id', 'source_modified_ns', 'source_size_bytes', 'analysis_version',
      'status', 'analyzed_at', 'last_error', 'updated_at',
    ],
    indexes: [
      { name: 'PRIMARY', columns: ['image_id'], unique: true },
      { name: 'visual_analysis_status', columns: ['status', 'updated_at'], unique: false },
    ],
  },
  {
    name: 'image_palette_colors',
    columns: [
      'image_id', 'color_rank', 'color_hex', 'ok_l', 'ok_a', 'ok_b',
      'coverage_bp', 'bucket_id',
    ],
    indexes: [
      { name: 'PRIMARY', columns: ['image_id', 'color_rank'], unique: true },
      { name: 'palette_bucket_image', columns: ['bucket_id', 'image_id'], unique: false },
    ],
  },
];

const REQUIRED_FOREIGN_KEYS: readonly ForeignKeySpec[] = [
  { table: 'images', name: 'images_source_fk', column: 'source_id', referencedTable: 'sources', referencedColumn: 'id' },
  { table: 'project_images', name: 'project_images_project_fk', column: 'project_id', referencedTable: 'projects', referencedColumn: 'id' },
  { table: 'project_images', name: 'project_images_image_fk', column: 'image_id', referencedTable: 'images', referencedColumn: 'id' },
  { table: 'scan_state', name: 'scan_state_source_fk', column: 'source_id', referencedTable: 'sources', referencedColumn: 'id' },
  { table: 'scan_queue', name: 'scan_queue_source_fk', column: 'source_id', referencedTable: 'sources', referencedColumn: 'id' },
  { table: 'image_visual_analysis', name: 'visual_analysis_image_fk', column: 'image_id', referencedTable: 'images', referencedColumn: 'id' },
];

export function migrationChecksum(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

async function inspectSchema(connection: PoolConnection): Promise<SchemaSnapshot> {
  const [tableRows] = await connection.query<TableRow[]>(
    'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = ? AND TABLE_NAME <> ?',
    ['BASE TABLE', LEDGER_TABLE],
  );
  const tables = new Set(tableRows.map((row) => row.TABLE_NAME));
  const [columnRows] = await connection.query<ColumnRow[]>(
    'SELECT TABLE_NAME, COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()',
  );
  const columnsByTable = new Map<string, Set<string>>();
  for (const row of columnRows) {
    if (row.TABLE_NAME === LEDGER_TABLE) continue;
    const columns = columnsByTable.get(row.TABLE_NAME) ?? new Set<string>();
    columns.add(row.COLUMN_NAME);
    columnsByTable.set(row.TABLE_NAME, columns);
  }

  const [indexRows] = await connection.query<IndexRow[]>(
    'SELECT TABLE_NAME, INDEX_NAME, COLUMN_NAME, SEQ_IN_INDEX, NON_UNIQUE FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE()',
  );
  const indexesByName = new Map<string, IndexRow[]>();
  for (const row of indexRows) {
    if (row.TABLE_NAME === LEDGER_TABLE) continue;
    const key = row.TABLE_NAME + ':' + row.INDEX_NAME;
    const entries = indexesByName.get(key) ?? [];
    entries.push(row);
    indexesByName.set(key, entries);
  }

  const [foreignKeyRows] = await connection.query<ForeignKeyRow[]>(
    'SELECT TABLE_NAME, CONSTRAINT_NAME, COLUMN_NAME, REFERENCED_TABLE_NAME, REFERENCED_COLUMN_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND REFERENCED_TABLE_NAME IS NOT NULL',
  );
  const foreignKeys = new Set(
    foreignKeyRows.map((row) => [
      row.TABLE_NAME,
      row.CONSTRAINT_NAME,
      row.COLUMN_NAME,
      row.REFERENCED_TABLE_NAME,
      row.REFERENCED_COLUMN_NAME,
    ].join(':')),
  );

  const missing: string[] = [];
  for (const spec of CURRENT_SCHEMA) {
    if (!tables.has(spec.name)) {
      missing.push('table ' + spec.name);
      continue;
    }
    const actualColumns = columnsByTable.get(spec.name) ?? new Set<string>();
    for (const column of spec.columns) {
      if (!actualColumns.has(column)) missing.push(spec.name + '.' + column);
    }
    for (const index of spec.indexes) {
      const key = spec.name + ':' + index.name;
      const actual = indexesByName.get(key)?.sort((left, right) => left.SEQ_IN_INDEX - right.SEQ_IN_INDEX) ?? [];
      const actualColumnsForIndex = actual.map((row) => row.COLUMN_NAME);
      const expectedUnique = index.unique ? 0 : 1;
      if (
        actualColumnsForIndex.join(',') !== index.columns.join(',')
        || actual.some((row) => Number(row.NON_UNIQUE) !== expectedUnique)
      ) {
        missing.push(spec.name + ' index ' + index.name);
      }
    }
  }

  for (const foreignKey of REQUIRED_FOREIGN_KEYS) {
    const key = [
      foreignKey.table,
      foreignKey.name,
      foreignKey.column,
      foreignKey.referencedTable,
      foreignKey.referencedColumn,
    ].join(':');
    if (tables.has(foreignKey.table) && !foreignKeys.has(key)) {
      missing.push(foreignKey.table + ' foreign key ' + foreignKey.name);
    }
  }

  return { tableCount: tables.size, tableNames: [...tables].sort(), missing };
}

async function applyStatements(connection: PoolConnection, sql: string): Promise<void> {
  const statements = sql.split(';').map((statement) => statement.trim()).filter(Boolean);
  if (statements.length === 0) throw new Error('The current schema migration contains no SQL statements.');
  for (const statement of statements) {
    await connection.query(statement);
  }
}

function isRecognizedLegacySchema(schema: SchemaSnapshot): boolean {
  const tables = new Set(schema.tableNames);
  if (!LEGACY_CORE_TABLES.every((table) => tables.has(table))) return false;
  return schema.missing.every((entry) => LEGACY_COMPATIBLE_MISSING.has(entry));
}

async function applyKnownLegacyUpgrades(
  connection: PoolConnection,
  schema: SchemaSnapshot,
): Promise<boolean> {
  if (!isRecognizedLegacySchema(schema)) {
    throw new Error(
      'The existing database is not a recognised Folio legacy schema. ' +
      'No automatic changes were made; back up the database and review its schema.',
    );
  }

  const missing = new Set(schema.missing);
  const imageFormatChanged = missing.has('images.mime_type')
    || missing.has('images.preview_status')
    || missing.has('images.preview_error');

  if (missing.has('images.mime_type')) {
    await connection.query(
      "ALTER TABLE images ADD COLUMN mime_type VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream' AFTER height",
    );
  }
  if (missing.has('images.preview_status')) {
    await connection.query(
      "ALTER TABLE images ADD COLUMN preview_status VARCHAR(16) NOT NULL DEFAULT 'pending' AFTER mime_type",
    );
  }
  if (missing.has('images.preview_error')) {
    await connection.query(
      "ALTER TABLE images ADD COLUMN preview_error VARCHAR(500) NOT NULL DEFAULT '' AFTER preview_status",
    );
  }

  if (missing.has('projects.description')) {
    await connection.query("ALTER TABLE projects ADD COLUMN description VARCHAR(1000) NOT NULL DEFAULT '' AFTER name");
  }
  if (missing.has('projects.is_pinned')) {
    await connection.query('ALTER TABLE projects ADD COLUMN is_pinned TINYINT(1) NOT NULL DEFAULT 0 AFTER color');
  }
  if (missing.has('projects.is_archived')) {
    await connection.query('ALTER TABLE projects ADD COLUMN is_archived TINYINT(1) NOT NULL DEFAULT 0 AFTER is_pinned');
  }

  if (missing.has('project_images.sort_order')) {
    await connection.query('ALTER TABLE project_images ADD COLUMN sort_order INT NOT NULL DEFAULT 0 AFTER image_id');
  }
  if (missing.has('project_images index project_images_order')) {
    await connection.query('ALTER TABLE project_images ADD KEY project_images_order (project_id, sort_order)');
  }

  if (missing.has('scan_state.discovered')) {
    await connection.query('ALTER TABLE scan_state ADD COLUMN discovered INT UNSIGNED NOT NULL DEFAULT 0 AFTER processed');
  }
  if (missing.has('scan_state.queue_built')) {
    await connection.query('ALTER TABLE scan_state ADD COLUMN queue_built TINYINT(1) NOT NULL DEFAULT 0 AFTER discovered');
  }

  return imageFormatChanged;
}

async function backfillLegacyProjectImageOrder(connection: PoolConnection): Promise<void> {
  await connection.query(
    'UPDATE project_images pi JOIN (' +
    'SELECT project_id, image_id, ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY added_at DESC, image_id DESC) - 1 AS next_order ' +
    'FROM project_images) ranked ON ranked.project_id = pi.project_id AND ranked.image_id = pi.image_id ' +
    'SET pi.sort_order = ranked.next_order',
  );
}

async function refreshLegacyImageScanState(connection: PoolConnection): Promise<void> {
  await connection.query(
    `UPDATE scan_state st JOIN sources s ON s.id = st.source_id
     SET st.status = 'pending', st.processed = 0, st.discovered = 0, st.queue_built = 0,
         st.warning = 0, st.last_error = ''
     WHERE s.visible = 1`,
  );
}

async function createMigrationLedger(connection: PoolConnection): Promise<void> {
  await connection.query(
    'CREATE TABLE IF NOT EXISTS folio_schema_migrations (' +
    'version VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY, ' +
    'name VARCHAR(128) NOT NULL, ' +
    'checksum CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, ' +
    "mode ENUM('fresh','legacy','adopted') NOT NULL, " +
    "state ENUM('applying','applied') NOT NULL, " +
    'image_format_rescan_required TINYINT(1) NOT NULL DEFAULT 0, ' +
    'project_order_backfill_required TINYINT(1) NOT NULL DEFAULT 0, ' +
    'started_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, ' +
    'applied_at TIMESTAMP NULL DEFAULT NULL' +
    ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
  );
}

async function markMigrationApplied(connection: PoolConnection, checksum: string): Promise<void> {
  const [result] = await connection.execute<ResultSetHeader>(
    "UPDATE folio_schema_migrations SET state = 'applied', image_format_rescan_required = 0, project_order_backfill_required = 0, applied_at = UTC_TIMESTAMP() WHERE version = ? AND checksum = ?",
    [MIGRATION_VERSION, checksum],
  );
  if (result.affectedRows !== 1) {
    throw new Error('The schema migration ledger could not record the applied migration.');
  }
}

export async function runDatabaseMigrations(pool: Pool): Promise<MigrationSummary> {
  const connection = await pool.getConnection();
  let lockAcquired = false;
  let lockName: string | null = null;
  const summary: MigrationSummary = { applied: 0, adopted: 0, skipped: 0 };

  try {
    const [databaseRows] = await connection.query<DatabaseNameRow[]>('SELECT DATABASE() AS database_name');
    const databaseName = databaseRows[0]?.database_name;
    if (!databaseName) throw new Error('Select a Folio database before running schema migrations.');

    lockName = 'folio-schema:' + createHash('sha256').update(databaseName, 'utf8').digest('hex').slice(0, 48);
    const [lockRows] = await connection.query<LockRow[]>('SELECT GET_LOCK(?, ?) AS acquired', [
      lockName,
      LOCK_TIMEOUT_SECONDS,
    ]);
    if (Number(lockRows[0]?.acquired) !== 1) {
      throw new Error('Could not acquire the Folio schema migration lock within 30 seconds.');
    }
    lockAcquired = true;

    await createMigrationLedger(connection);
    const sql = await readFile(new URL('./migrations/0001-current-schema.sql', import.meta.url), 'utf8');
    const checksum = migrationChecksum(sql);
    const [migrationRows] = await connection.execute<MigrationRow[]>(
      'SELECT version, name, checksum, mode, state, image_format_rescan_required, project_order_backfill_required FROM folio_schema_migrations WHERE version = ?',
      [MIGRATION_VERSION],
    );
    const existing = migrationRows[0];

    if (existing) {
      if (existing.name !== MIGRATION_NAME || existing.checksum !== checksum) {
        throw new Error('Schema migration checksum drift detected for version ' + MIGRATION_VERSION + '; restore the reviewed migration file or create a new forward migration.');
      }
      if (existing.state === 'applied') {
        const schema = await inspectSchema(connection);
        if (schema.missing.length > 0) {
          throw new Error('The applied Folio schema is incomplete; refusing startup. Missing: ' + schema.missing.join(', '));
        }
        summary.skipped += 1;
        return summary;
      }
      if (existing.state !== 'applying') {
        throw new Error('The Folio schema ledger has an unknown state for version ' + MIGRATION_VERSION + '.');
      }

      if (existing.mode === 'legacy') {
        const before = await inspectSchema(connection);
        await applyKnownLegacyUpgrades(connection, before);
      } else if (existing.mode !== 'fresh') {
        throw new Error('The Folio schema ledger has an unknown migration mode for version ' + MIGRATION_VERSION + '.');
      }

      await applyStatements(connection, sql);
      const schema = await inspectSchema(connection);
      if (schema.missing.length > 0) {
        throw new Error('The current Folio schema migration did not produce the expected schema. Missing: ' + schema.missing.join(', '));
      }
      if (Number(existing.project_order_backfill_required) === 1) {
        await backfillLegacyProjectImageOrder(connection);
      }
      if (Number(existing.image_format_rescan_required) === 1) {
        await refreshLegacyImageScanState(connection);
      }
      await markMigrationApplied(connection, checksum);
      summary.applied += 1;
      return summary;
    }

    const before = await inspectSchema(connection);
    if (before.tableCount === 0) {
      await connection.execute(
        "INSERT INTO folio_schema_migrations (version, name, checksum, mode, state) VALUES (?, ?, ?, 'fresh', 'applying')",
        [MIGRATION_VERSION, MIGRATION_NAME, checksum],
      );
      await applyStatements(connection, sql);
      const after = await inspectSchema(connection);
      if (after.missing.length > 0) {
        throw new Error('The current Folio schema migration did not produce the expected schema. Missing: ' + after.missing.join(', '));
      }
      await markMigrationApplied(connection, checksum);
      summary.applied += 1;
      return summary;
    }

    if (before.missing.length === 0) {
      await connection.execute(
        "INSERT INTO folio_schema_migrations (version, name, checksum, mode, state, applied_at) VALUES (?, ?, ?, 'adopted', 'applied', UTC_TIMESTAMP())",
        [MIGRATION_VERSION, MIGRATION_NAME, checksum],
      );
      summary.adopted += 1;
      return summary;
    }

    if (isRecognizedLegacySchema(before)) {
      const missing = new Set(before.missing);
      const rescanSources = missing.has('images.mime_type')
        || missing.has('images.preview_status')
        || missing.has('images.preview_error');
      const backfillProjectOrder = missing.has('project_images.sort_order');
      await connection.execute(
        "INSERT INTO folio_schema_migrations (version, name, checksum, mode, state, image_format_rescan_required, project_order_backfill_required) VALUES (?, ?, ?, 'legacy', 'applying', ?, ?)",
        [MIGRATION_VERSION, MIGRATION_NAME, checksum, rescanSources ? 1 : 0, backfillProjectOrder ? 1 : 0],
      );
      await applyKnownLegacyUpgrades(connection, before);
      await applyStatements(connection, sql);
      const after = await inspectSchema(connection);
      if (after.missing.length > 0) {
        throw new Error('The legacy Folio schema upgrade did not produce the expected schema. Missing: ' + after.missing.join(', '));
      }
      if (backfillProjectOrder) await backfillLegacyProjectImageOrder(connection);
      if (rescanSources) await refreshLegacyImageScanState(connection);
      await markMigrationApplied(connection, checksum);
      summary.applied += 1;
      return summary;
    }

    throw new Error(
      'The existing database schema is neither empty, a recognised Folio legacy schema nor the current Folio baseline. ' +
      'No application tables or rows were changed. Back up the database and review its schema before continuing. ' +
      'Missing: ' + before.missing.join(', '),
    );
  } finally {
    try {
      if (lockAcquired && lockName) {
        await connection.query('SELECT RELEASE_LOCK(?)', [lockName]);
      }
    } finally {
      connection.release();
    }
  }
}
