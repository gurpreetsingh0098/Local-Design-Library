import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createConnection, createPool } from 'mysql2/promise';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { chromium } from 'playwright';
import { test } from 'node:test';
import {
  databaseName,
  childEnvironment,
  spawnCaptured,
  waitForExit,
  waitForListeningPort,
  waitForHealth,
  waitForIndexedPalette,
  runCommand,
} from './runtime-smoke/environment.ts';
import { verifyInspectorKeysetNavigation } from './runtime-smoke/navigation.ts';
import { verifySearchSuggestionsRuntime } from './runtime-smoke/search.ts';
import {
  verifyScanNotificationInteractions,
  verifySourceActionConfirmationPulse,
} from './runtime-smoke/notifications.ts';
import {
  verifyMobileSidebarInteractions,
  verifyGlobalSearchShortcuts,
  verifySearchSubmitButtonContract,
  verifyWorkspaceToolbar,
  verifyAccountMenuInteractions,
  verifyDesktopShell,
  verifyDensityControlInteractions,
  verifyGalleryFilterSubmission,
} from './runtime-smoke/gallery.ts';
import {
  verifyInspectorDialogFadeTransition,
  verifyResponsiveLayoutMatrix,
  verifyInspectorProjectPickerInteractions,
  verifyInspectorPreviewFailureAndZoomRecovery,
  verifyInspectorThemeColors,
  verifyThumbnailRevealLifecycle,
} from './runtime-smoke/inspector.ts';
import { verifyProjectPinLayoutAnimation, verifyProjectRowIdentity } from './runtime-smoke/projects.ts';
import { captureCrossSurfaceVisualEvidence } from './runtime-smoke/visual-evidence.ts';

interface ScanProgressSmokeRow extends RowDataPacket {
  processed: number;
  discovered: number;
  queue_built: number;
}

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const runWithMariaDb = process.env.FOLIO_RUNTIME_SMOKE === '1';

test('MariaDB runtime starts the app, indexes a source image and analyses its palette', {
  skip: !runWithMariaDb,
  timeout: 240_000,
}, async () => {
  const host = process.env.DB_HOST || '127.0.0.1';
  const dbPort = Number(process.env.DB_PORT || 3306);
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const admin = await createConnection({ host, port: dbPort, user, password });
  const runtimeDatabase = databaseName('runtime');
  const additionalMigrationDatabases: string[] = [];
  const temporaryRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'folio-runtime-smoke-'));
  let server: ReturnType<typeof spawnCaptured> | null = null;
  const pools: Pool[] = [];

  try {
    await admin.query(`CREATE DATABASE \`${runtimeDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const roleDatabase = databaseName('roles');
    additionalMigrationDatabases.push(roleDatabase);
    await admin.query(`CREATE DATABASE \`${roleDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

    const rootSecretFile = path.join(temporaryRoot, 'db_root_password');
    const appSecretFile = path.join(temporaryRoot, 'db_password');
    const workerSecretFile = path.join(temporaryRoot, 'db_worker_password');
    const migratorSecretFile = path.join(temporaryRoot, 'db_migrator_password');
    const appRolePassword = 'folio-runtime-app-password';
    const workerRolePassword = 'folio-runtime-worker-password';
    const migratorRolePassword = 'folio-runtime-migrator-password';
    await fs.writeFile(rootSecretFile, password, { mode: 0o600 });
    await fs.writeFile(appSecretFile, appRolePassword, { mode: 0o600 });
    await fs.writeFile(workerSecretFile, workerRolePassword, { mode: 0o600 });
    await fs.writeFile(migratorSecretFile, migratorRolePassword, { mode: 0o600 });
    const roleUsers = { app: 'folio_app_runtime', worker: 'folio_worker_runtime', migrator: 'folio_migrator_runtime' };
    const provisionEnvironment = childEnvironment(roleDatabase, {
      NODE_ENV: 'production',
      DB_ROOT_PASSWORD_FILE: rootSecretFile,
      DB_PROVISION_PHASE: 'bootstrap',
      DB_APP_USER: roleUsers.app,
      DB_APP_PASSWORD_FILE: appSecretFile,
      DB_WORKER_USER: roleUsers.worker,
      DB_WORKER_PASSWORD_FILE: workerSecretFile,
      DB_MIGRATOR_USER: roleUsers.migrator,
      DB_MIGRATOR_PASSWORD_FILE: migratorSecretFile,
    });
    delete provisionEnvironment.DB_USER;
    delete provisionEnvironment.DB_PASSWORD;

    const rootRoleResult = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      { ...provisionEnvironment, DB_HOST: '127.0.0.1', DB_PORT: '1', DB_APP_USER: 'root' },
    );
    assert.equal(rootRoleResult.code, 1);
    assert.match(rootRoleResult.stderr + rootRoleResult.stdout, /DB_APP_USER must not be root/);

    const duplicateRoleResult = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      {
        ...provisionEnvironment,
        DB_HOST: '127.0.0.1',
        DB_PORT: '1',
        DB_APP_USER: 'folio_duplicate_runtime',
        DB_WORKER_USER: 'folio_duplicate_runtime',
      },
    );
    assert.equal(duplicateRoleResult.code, 1);
    assert.match(duplicateRoleResult.stderr + duplicateRoleResult.stdout, /DB_WORKER_USER must be distinct from DB_APP_USER/);

    const provisionResult = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      provisionEnvironment,
    );
    assert.equal(provisionResult.code, 0, provisionResult.stderr + provisionResult.stdout);

    const migratorEnvironment = childEnvironment(roleDatabase, {
      NODE_ENV: 'production',
      FOLIO_DB_ROLE: 'migrator',
      DB_MIGRATOR_USER: roleUsers.migrator,
      DB_MIGRATOR_PASSWORD_FILE: migratorSecretFile,
    });
    delete migratorEnvironment.DB_USER;
    delete migratorEnvironment.DB_PASSWORD;
    const roleMigration = await runCommand(process.execPath, ['scripts/migrate-database.ts'], migratorEnvironment);
    assert.equal(roleMigration.code, 0, roleMigration.stderr + roleMigration.stdout);

    const appBeforeFinalize = createPool({
      host,
      port: dbPort,
      user: roleUsers.app,
      password: appRolePassword,
      database: roleDatabase,
    });
    await assert.rejects(
      appBeforeFinalize.query('SELECT 1 FROM sources'),
      (error: unknown) => error instanceof Error && /denied|access denied/i.test(error.message),
      'app role must remain unprivileged until the final grant phase',
    );
    await appBeforeFinalize.end();

    const finalizeResult = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      { ...provisionEnvironment, DB_PROVISION_PHASE: 'finalize' },
    );
    assert.equal(finalizeResult.code, 0, finalizeResult.stderr + finalizeResult.stdout);

    const appRolePool = createPool({
      host,
      port: dbPort,
      user: roleUsers.app,
      password: appRolePassword,
      database: roleDatabase,
    });
    const workerRolePool = createPool({
      host,
      port: dbPort,
      user: roleUsers.worker,
      password: workerRolePassword,
      database: roleDatabase,
    });
    const migratorRolePool = createPool({
      host,
      port: dbPort,
      user: roleUsers.migrator,
      password: migratorRolePassword,
      database: roleDatabase,
    });
    pools.push(appRolePool, workerRolePool, migratorRolePool);

    const roleSourcePath = '/folio-role-boundary-source';
    const roleSourceHash = createHash('sha256').update(roleSourcePath).digest('hex');
    const [roleSource] = await appRolePool.execute<ResultSetHeader>(
      'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)',
      [roleSourcePath, roleSourceHash],
    );
    const [roleProject] = await appRolePool.execute<ResultSetHeader>(
      'INSERT INTO projects (name, description, color, sort_order) VALUES (?, ?, ?, ?)',
      ['Role boundary project', '', '#aabbcc', 0],
    );
    await appRolePool.execute(
      'INSERT INTO scan_state (source_id, scan_id, status) VALUES (?, ?, ?)',
      [roleSource.insertId, randomUUID(), 'pending'],
    );
    await workerRolePool.execute(
      "UPDATE scan_state SET status = 'running' WHERE source_id = ?",
      [roleSource.insertId],
    );
    const [roleImage] = await workerRolePool.execute<ResultSetHeader>(
      'INSERT INTO images (source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [
        roleSource.insertId,
        'role-boundary.png',
        createHash('sha256').update('role-boundary.png').digest('hex'),
        'role-boundary.png',
        'role-boundary',
        'png',
        128,
        '1700000000000000000',
        randomUUID(),
      ],
    );
    await appRolePool.execute(
      'INSERT INTO project_images (project_id, image_id) VALUES (?, ?)',
      [roleProject.insertId, roleImage.insertId],
    );
    await workerRolePool.execute(
      'INSERT INTO image_visual_analysis (image_id, source_modified_ns, source_size_bytes, analysis_version, status) VALUES (?, ?, ?, ?, ?)',
      [roleImage.insertId, '1700000000000000000', 128, 1, 'running'],
    );
    await workerRolePool.execute(
      'INSERT INTO image_palette_colors (image_id, color_rank, color_hex, ok_l, ok_a, ok_b, coverage_bp, bucket_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [roleImage.insertId, 0, '#aabbcc', 0.5, 0, 0, 10000, 1],
    );
    const [visibleRows] = await appRolePool.execute<Array<RowDataPacket & { id: number }>>(
      'SELECT id FROM images WHERE id = ?',
      [roleImage.insertId],
    );
    assert.equal(visibleRows.length, 1, 'app role retains gallery reads');

    await assert.rejects(
      appRolePool.query('SELECT * FROM scan_queue'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'app role must not read the worker queue',
    );
    await assert.rejects(
      appRolePool.query('CREATE TABLE app_role_forbidden (id INT)'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'app role must not execute DDL',
    );
    await assert.rejects(
      workerRolePool.query('SELECT * FROM projects'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'worker role must not read project data',
    );
    await assert.rejects(
      workerRolePool.query("INSERT INTO projects (name, color) VALUES ('worker-forbidden', '#aabbcc')"),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'worker role must not create or modify projects',
    );
    await assert.rejects(
      workerRolePool.query('CREATE TABLE worker_role_forbidden (id INT)'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'worker role must not execute DDL',
    );
    await migratorRolePool.query('CREATE TABLE migrator_role_probe (id INT NOT NULL PRIMARY KEY) ENGINE=InnoDB');
    await assert.rejects(
      migratorRolePool.query('DROP TABLE migrator_role_probe'),
      (error: unknown) => error instanceof Error && /denied|command denied/i.test(error.message),
      'migrator role must not receive DROP privilege',
    );
    const [appGrants] = await admin.query<Array<RowDataPacket & { Privilege: string }>>(
      "SHOW GRANTS FOR '" + roleUsers.app + "'@'%'",
    );
    const [workerGrants] = await admin.query<Array<RowDataPacket & { Privilege: string }>>(
      "SHOW GRANTS FOR '" + roleUsers.worker + "'@'%'",
    );
    const [migratorGrants] = await admin.query<Array<RowDataPacket & { Privilege: string }>>(
      "SHOW GRANTS FOR '" + roleUsers.migrator + "'@'%'",
    );
    const grantText = [...appGrants, ...workerGrants, ...migratorGrants].map((row) => JSON.stringify(row)).join('\n');
    assert.doesNotMatch(grantText, /WITH GRANT OPTION|ALL PRIVILEGES ON \\*\\.\\*/i);
    await admin.query('DROP TABLE `' + roleDatabase + '`.migrator_role_probe');

    await admin.execute(
      'UPDATE `' + roleDatabase + '`.scan_state SET status = ?, processed = ?, discovered = ?, queue_built = ?, warning = ?, last_error = ? WHERE source_id = ?',
      ['complete', 12, 12, 1, 1, 'legacy role upgrade', roleSource.insertId],
    );
    await admin.query('ALTER TABLE `' + roleDatabase + '`.images DROP COLUMN preview_error');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.images DROP COLUMN preview_status');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.images DROP COLUMN mime_type');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.projects DROP COLUMN is_archived');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.projects DROP COLUMN is_pinned');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.projects DROP COLUMN description');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.project_images DROP INDEX project_images_order');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.project_images DROP COLUMN sort_order');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.scan_state DROP COLUMN queue_built');
    await admin.query('ALTER TABLE `' + roleDatabase + '`.scan_state DROP COLUMN discovered');
    await admin.query('DROP TABLE `' + roleDatabase + '`.image_palette_colors');
    await admin.query('DROP TABLE `' + roleDatabase + '`.image_visual_analysis');
    await admin.query('DROP TABLE `' + roleDatabase + '`.scan_queue');
    await admin.query('DROP TABLE `' + roleDatabase + '`.folio_schema_migrations');

    const legacyBootstrap = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      { ...provisionEnvironment, DB_PROVISION_PHASE: 'bootstrap' },
    );
    assert.equal(legacyBootstrap.code, 0, legacyBootstrap.stderr + legacyBootstrap.stdout);
    await assert.rejects(
      appRolePool.query('SELECT 1 FROM sources'),
      (error: unknown) => error instanceof Error && /denied|access denied/i.test(error.message),
      'runtime roles must lose their grants while the legacy schema is being upgraded',
    );

    const legacyRoleMigration = await runCommand(
      process.execPath,
      ['scripts/migrate-database.ts'],
      migratorEnvironment,
    );
    assert.equal(legacyRoleMigration.code, 0, legacyRoleMigration.stderr + legacyRoleMigration.stdout);

    const legacyFinalize = await runCommand(
      process.execPath,
      ['scripts/provision-database-users.ts'],
      { ...provisionEnvironment, DB_PROVISION_PHASE: 'finalize' },
    );
    assert.equal(legacyFinalize.code, 0, legacyFinalize.stderr + legacyFinalize.stdout);

    const [restoredLegacyState] = await appRolePool.execute<Array<RowDataPacket & {
      status: string;
      processed: number;
      discovered: number;
      queue_built: number;
      warning: number;
      last_error: string;
    }>>(
      'SELECT status, processed, discovered, queue_built, warning, last_error FROM scan_state WHERE source_id = ?',
      [roleSource.insertId],
    );
    assert.deepEqual(
      {
        status: restoredLegacyState[0]?.status,
        processed: Number(restoredLegacyState[0]?.processed),
        discovered: Number(restoredLegacyState[0]?.discovered),
        queueBuilt: Number(restoredLegacyState[0]?.queue_built),
        warning: Number(restoredLegacyState[0]?.warning),
        lastError: restoredLegacyState[0]?.last_error,
      },
      { status: 'pending', processed: 0, discovered: 0, queueBuilt: 0, warning: 0, lastError: '' },
      'migrator role retains only the temporary legacy backfill privileges it needs',
    );
    await assert.rejects(
      migratorRolePool.query('SELECT id FROM sources'),
      (error: unknown) => error instanceof Error && /denied|access denied/i.test(error.message),
      'final migrator role must not retain temporary source/backfill access',
    );


    const migrationEnv = childEnvironment(runtimeDatabase, { NODE_ENV: 'development' });
    const concurrentMigrations = await Promise.all([
      runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv),
      runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv),
    ]);
    for (const result of concurrentMigrations) {
      assert.equal(result.code, 0, result.stderr + result.stdout);
    }

    const migrationPool = createPool({
      host,
      port: dbPort,
      user,
      password,
      database: runtimeDatabase,
      supportBigNumbers: true,
      bigNumberStrings: true,
    });
    pools.push(migrationPool);
    const [initialLedger] = await migrationPool.execute<Array<RowDataPacket & {
      version: string;
      name: string;
      checksum: string;
      state: string;
    }>>(
      'SELECT version, name, checksum, state FROM folio_schema_migrations WHERE version = ?',
      ['0001'],
    );
    assert.equal(initialLedger.length, 1, 'concurrent starts must apply one schema baseline');
    assert.equal(initialLedger[0].name, 'current-schema-baseline');
    assert.match(initialLedger[0].checksum, /^[a-f0-9]{64}$/);
    assert.equal(initialLedger[0].state, 'applied');

    const adoptionPath = '/folio-migration-adoption-sentinel';
    const adoptionHash = createHash('sha256').update(adoptionPath).digest('hex');
    const [adoptionInsert] = await migrationPool.execute<ResultSetHeader>(
      'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 0)',
      [adoptionPath, adoptionHash],
    );
    await migrationPool.query('DROP TABLE folio_schema_migrations');
    const adoptionRun = await runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv);
    assert.equal(adoptionRun.code, 0, adoptionRun.stderr + adoptionRun.stdout);
    const [adoptedSourceRows] = await migrationPool.execute<Array<RowDataPacket & { id: number }>>(
      'SELECT id FROM sources WHERE id = ? AND path_hash = ?',
      [adoptionInsert.insertId, adoptionHash],
    );
    assert.equal(adoptedSourceRows.length, 1, 'schema adoption must preserve existing catalog rows');
    const [adoptedLedger] = await migrationPool.execute<Array<RowDataPacket & { state: string }>>(
      'SELECT state FROM folio_schema_migrations WHERE version = ?',
      ['0001'],
    );
    assert.equal(adoptedLedger[0]?.state, 'applied');

    await migrationPool.execute('UPDATE folio_schema_migrations SET checksum = ? WHERE version = ?', [
      '0'.repeat(64),
      '0001',
    ]);
    const driftRun = await runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv);
    assert.notEqual(driftRun.code, 0, 'modified migration checksum must stop startup');
    await migrationPool.execute('UPDATE folio_schema_migrations SET checksum = ? WHERE version = ?', [
      initialLedger[0].checksum,
      '0001',
    ]);

    await migrationPool.execute("UPDATE folio_schema_migrations SET mode = 'fresh', state = 'applying', applied_at = NULL WHERE version = ?", ['0001']);
    const resumedRun = await runCommand(process.execPath, ['scripts/migrate-database.ts'], migrationEnv);
    assert.equal(resumedRun.code, 0, resumedRun.stderr + resumedRun.stdout);
    const [resumedLedger] = await migrationPool.execute<Array<RowDataPacket & { state: string }>>(
      'SELECT state FROM folio_schema_migrations WHERE version = ?',
      ['0001'],
    );
    assert.equal(resumedLedger[0]?.state, 'applied', 'an interrupted applying record must resume idempotently');
    await migrationPool.execute('DELETE FROM sources WHERE id = ?', [adoptionInsert.insertId]);

    const partialDatabase = databaseName('partial_schema');
    additionalMigrationDatabases.push(partialDatabase);
    await admin.query(`CREATE DATABASE \`${partialDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await admin.query('CREATE TABLE `' + partialDatabase + '`.sources (id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY) ENGINE=InnoDB');
    const partialRun = await runCommand(
      process.execPath,
      ['scripts/migrate-database.ts'],
      childEnvironment(partialDatabase, { NODE_ENV: 'development' }),
    );
    assert.notEqual(partialRun.code, 0, 'partial legacy schemas must fail closed');
    const [partialTables] = await admin.query<Array<RowDataPacket & { TABLE_NAME: string }>>(
      'SELECT TABLE_NAME FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = ?',
      [partialDatabase, 'BASE TABLE'],
    );
    assert.deepEqual(
      partialTables.map((row) => row.TABLE_NAME).sort(),
      ['folio_schema_migrations', 'sources'],
      'partial schemas must not receive new application tables',
    );


    const legacyDatabase = databaseName('legacy_schema');
    additionalMigrationDatabases.push(legacyDatabase);
    await admin.query(`CREATE DATABASE \`${legacyDatabase}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    const legacyEnvironment = childEnvironment(legacyDatabase, { NODE_ENV: 'development' });
    const initialLegacyBootstrap = await runCommand(process.execPath, ['scripts/migrate-database.ts'], legacyEnvironment);
    assert.equal(initialLegacyBootstrap.code, 0, initialLegacyBootstrap.stderr + initialLegacyBootstrap.stdout);
    const legacyPool = createPool({
      host,
      port: dbPort,
      user,
      password,
      database: legacyDatabase,
      supportBigNumbers: true,
      bigNumberStrings: true,
    });
    pools.push(legacyPool);
    const legacyPath = '/folio-known-legacy-source';
    const legacyPathHash = createHash('sha256').update(legacyPath).digest('hex');
    const [legacySource] = await legacyPool.execute<ResultSetHeader>(
      'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)',
      [legacyPath, legacyPathHash],
    );
    const legacyImageIds: number[] = [];
    for (const fileName of ['older.png', 'newer.png']) {
      const [image] = await legacyPool.execute<ResultSetHeader>(
        'INSERT INTO images (source_id, relative_path, relative_path_hash, file_name, category, extension, size_bytes, modified_ns, scan_id, width, height) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [
          legacySource.insertId,
          fileName,
          createHash('sha256').update(fileName).digest('hex'),
          fileName,
          'legacy',
          'png',
          128,
          '1700000000000000000',
          'legacy-scan',
          10,
          10,
        ],
      );
      legacyImageIds.push(Number(image.insertId));
    }
    const [legacyProject] = await legacyPool.execute<ResultSetHeader>(
      'INSERT INTO projects (name, color, sort_order) VALUES (?, ?, ?)',
      ['Legacy project', '#aabbcc', 0],
    );
    await legacyPool.execute(
      'INSERT INTO project_images (project_id, image_id, added_at) VALUES (?, ?, ?), (?, ?, ?)',
      [
        legacyProject.insertId,
        legacyImageIds[0],
        '2026-01-01 00:00:00',
        legacyProject.insertId,
        legacyImageIds[1],
        '2026-01-02 00:00:00',
      ],
    );
    await legacyPool.execute(
      'INSERT INTO scan_state (source_id, scan_id, status, processed, warning, last_error) VALUES (?, ?, ?, ?, ?, ?)',
      [legacySource.insertId, 'legacy-scan', 'complete', 12, 1, 'legacy preview state'],
    );
    await legacyPool.query('ALTER TABLE images DROP COLUMN preview_error');
    await legacyPool.query('ALTER TABLE images DROP COLUMN preview_status');
    await legacyPool.query('ALTER TABLE images DROP COLUMN mime_type');
    await legacyPool.query('ALTER TABLE projects DROP COLUMN is_archived');
    await legacyPool.query('ALTER TABLE projects DROP COLUMN is_pinned');
    await legacyPool.query('ALTER TABLE projects DROP COLUMN description');
    await legacyPool.query('ALTER TABLE project_images DROP INDEX project_images_order');
    await legacyPool.query('ALTER TABLE project_images DROP COLUMN sort_order');
    await legacyPool.query('ALTER TABLE scan_state DROP COLUMN queue_built');
    await legacyPool.query('ALTER TABLE scan_state DROP COLUMN discovered');
    await legacyPool.query('DROP TABLE image_palette_colors');
    await legacyPool.query('DROP TABLE image_visual_analysis');
    await legacyPool.query('DROP TABLE scan_queue');
    await legacyPool.query('DROP TABLE folio_schema_migrations');

    const legacyUpgrade = await runCommand(process.execPath, ['scripts/migrate-database.ts'], legacyEnvironment);
    assert.equal(legacyUpgrade.code, 0, legacyUpgrade.stderr + legacyUpgrade.stdout);
    const [restoredMembership] = await legacyPool.execute<Array<RowDataPacket & { image_id: string; sort_order: number }>>(
      'SELECT image_id, sort_order FROM project_images WHERE project_id = ? ORDER BY sort_order',
      [legacyProject.insertId],
    );
    assert.deepEqual(
      restoredMembership.map((row) => [Number(row.image_id), Number(row.sort_order)]),
      [[legacyImageIds[1], 0], [legacyImageIds[0], 1]],
      'the known legacy project membership order is backfilled without losing rows',
    );
    const [restoredScanState] = await legacyPool.execute<Array<RowDataPacket & {
      status: string;
      processed: number;
      discovered: number;
      queue_built: number;
      warning: number;
      last_error: string;
    }>>(
      'SELECT status, processed, discovered, queue_built, warning, last_error FROM scan_state WHERE source_id = ?',
      [legacySource.insertId],
    );
    assert.deepEqual(
      {
        status: restoredScanState[0]?.status,
        processed: Number(restoredScanState[0]?.processed),
        discovered: Number(restoredScanState[0]?.discovered),
        queueBuilt: Number(restoredScanState[0]?.queue_built),
        warning: Number(restoredScanState[0]?.warning),
        lastError: restoredScanState[0]?.last_error,
      },
      { status: 'pending', processed: 0, discovered: 0, queueBuilt: 0, warning: 0, lastError: '' },
      'legacy image-format metadata upgrades requeue visible sources as before',
    );
    const [legacyLedger] = await legacyPool.execute<Array<RowDataPacket & { state: string }>>(
      'SELECT state FROM folio_schema_migrations WHERE version = ?',
      ['0001'],
    );
    assert.equal(legacyLedger[0]?.state, 'applied');

    const sourceRoot = path.join(temporaryRoot, 'library');
    const appData = path.join(temporaryRoot, 'app-data');
    const imageName = 'runtime-smoke-image.png';
    await fs.mkdir(sourceRoot, { recursive: true });
    const imagePath = path.join(sourceRoot, imageName);
    await sharp({
      create: {
        width: 32,
        height: 24,
        channels: 3,
        background: { r: 226, g: 75, b: 48 },
      },
    }).png().toFile(imagePath);
    const originalImage = await fs.readFile(imagePath);

    server = spawnCaptured(process.execPath, ['server.ts'], {
      cwd: projectRoot,
      env: childEnvironment(runtimeDatabase, {
        NODE_ENV: 'development',
        PORT: '0',
        LIBRARY_ROOT: sourceRoot,
        APP_DATA_DIR: appData,
        OPEN_BROWSER: 'false',
        AUTH_REQUIRED: 'false',
        SCAN_BATCH_SIZE: '25',
        VISUAL_ANALYSIS_BATCH_SIZE: '5',
      }),
    });
    const httpPort = await waitForListeningPort(server.child, () => server?.output() + server?.errors());
    const baseUrl = `http://127.0.0.1:${httpPort}`;
    await waitForHealth(server.child, `${baseUrl}/health`, () => server?.output() + server?.errors());

    const removedServerSettings = await fetch(`${baseUrl}/settings/server`);
    assert.equal(removedServerSettings.status, 404, "the native/hosted Server settings page is retired");
    const removedBrowseEndpoint = await fetch(`${baseUrl}/sources/browse`, { method: "POST" });
    assert.equal(removedBrowseEndpoint.status, 404, "the Windows folder-picker endpoint is retired");
    const removedRestartEndpoint = await fetch(`${baseUrl}/settings/restart`, { method: "POST" });
    assert.equal(removedRestartEndpoint.status, 404, "the supervised host restart endpoint is retired");
    const settingsPage = await fetch(`${baseUrl}/settings`);
    assert.equal(settingsPage.status, 200);
    const settingsHtml = await settingsPage.text();
    assert.doesNotMatch(settingsHtml, /Browse this PC|Restart server|hosting control panel|>\s*Server\s*</i);
    assert.match(settingsHtml, /\/library\/design-references/);

    await verifyMobileSidebarInteractions(baseUrl);
    await verifyGlobalSearchShortcuts(baseUrl);
    await verifySearchSubmitButtonContract(baseUrl);
    await verifyWorkspaceToolbar(baseUrl);
    await verifyDesktopShell(baseUrl);
    await verifyAccountMenuInteractions(baseUrl);

    const home = await fetch(baseUrl + '/');
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    const appScriptPath = homeHtml.match(/src="([^"]*app\.js[^"]*)"/)?.[1];
    assert.ok(appScriptPath, 'the application shell exposes its module entrypoint');
    const appScriptUrl = new URL(appScriptPath, baseUrl);
    const appScriptResponse = await fetch(appScriptUrl);
    const popoverModuleResponse = await fetch(new URL('./popover-motion.js', appScriptUrl));
    assert.equal(appScriptResponse.status, 200, 'the application module is served');
    assert.equal(popoverModuleResponse.status, 200, 'the imported popover module is served');
    for (const [label, response] of [
      ['app.js', appScriptResponse],
      ['popover-motion.js', popoverModuleResponse],
    ] as const) {
      const cacheControl = response.headers.get('cache-control') || '';
      assert.match(cacheControl, /max-age=0/i, label + ' must be revalidated after a deployment');
      assert.match(cacheControl, /must-revalidate/i, label + ' must not execute an older cached module graph');
    }
    const runtimePool = createPool({ host, port: dbPort, user, password, database: runtimeDatabase, supportBigNumbers: true, bigNumberStrings: true });
    pools.push(runtimePool);
    const indexedImage = await waitForIndexedPalette(runtimePool, imageName);
    assert.ok(Number(indexedImage.id) > 0);
    await verifyThumbnailRevealLifecycle(baseUrl, String(indexedImage.id));
    const projectName = 'Folio runtime smoke picker project with a deliberately long title for wrapping';
    const [projectInsert] = await runtimePool.execute<ResultSetHeader>(
      'INSERT INTO projects (name, color) VALUES (?, ?)',
      [projectName, '#ff00aa'],
    );
    const projectId = String(projectInsert.insertId);
    await verifyProjectRowIdentity(baseUrl, projectId, projectName);
    await verifyInspectorProjectPickerInteractions(baseUrl, indexedImage.id, projectName);
    await runtimePool.execute('UPDATE projects SET is_pinned = 0 WHERE is_archived = 0');
    await verifyProjectPinLayoutAnimation(baseUrl, projectId);
    await verifyScanNotificationInteractions(baseUrl, runtimePool, sourceRoot);
    await verifyGalleryFilterSubmission(baseUrl);
    await verifyResponsiveLayoutMatrix(baseUrl, indexedImage.id);
    await verifyDensityControlInteractions(baseUrl);
    await verifyInspectorThemeColors(baseUrl, indexedImage.id);
    await verifyInspectorPreviewFailureAndZoomRecovery(baseUrl, indexedImage.id);
    const [scanProgressRows] = await runtimePool.query<ScanProgressSmokeRow[]>(
      "SELECT processed, discovered, queue_built FROM scan_state WHERE status = 'complete' ORDER BY updated_at DESC LIMIT 1",
    );
    assert.equal(scanProgressRows.length, 1);
    assert.equal(scanProgressRows[0].discovered, 1);
    assert.equal(scanProgressRows[0].processed, 1);
    assert.equal(scanProgressRows[0].queue_built, 1);
    await verifySourceActionConfirmationPulse(baseUrl, sourceRoot);
    await verifyInspectorKeysetNavigation(baseUrl, runtimePool, sourceRoot, projectId);
    await verifySearchSuggestionsRuntime(baseUrl, runtimePool);

    const evidenceDirectory = process.env.FOLIO_VISUAL_EVIDENCE_DIR;
    if (evidenceDirectory) {
      const suggestionRoot = path.join(temporaryRoot, 'visual-evidence-library');
      const suggestionFileName = 'runtime-smoke-suggestion.png';
      await fs.mkdir(suggestionRoot, { recursive: true });
      await fs.copyFile(imagePath, path.join(suggestionRoot, suggestionFileName));

      const sourceBrowser = await chromium.launch({ headless: true });
      try {
        const sourcePage = await sourceBrowser.newPage({ viewport: { width: 1280, height: 800 } });
        await sourcePage.goto(baseUrl + '/settings', { waitUntil: 'load' });
        const csrfToken = await sourcePage.locator('#add-folder-dialog input[name="_csrf"]').inputValue();
        const addSource = await sourcePage.request.post(baseUrl + '/sources', {
          form: { _csrf: csrfToken, path: suggestionRoot },
        });
        assert.equal(addSource.status(), 200, await addSource.text());
      } finally {
        await sourceBrowser.close();
      }

      const suggestionImage = await waitForIndexedPalette(runtimePool, suggestionFileName);
      const [primaryCategoryRows] = await runtimePool.execute<Array<RowDataPacket & { category: string }>>(
        'SELECT category FROM images WHERE id = ?',
        [indexedImage.id],
      );
      assert.equal(primaryCategoryRows.length, 1);
      await runtimePool.execute('UPDATE images SET category = ? WHERE id = ?', [
        primaryCategoryRows[0].category,
        suggestionImage.id,
      ]);

      const [visualProjectInsert] = await runtimePool.execute<ResultSetHeader>(
        'INSERT INTO projects (name, color) VALUES (?, ?)',
        ['Folio cross-surface visual evidence', '#4856df'],
      );
      const visualProjectId = String(visualProjectInsert.insertId);
      await runtimePool.execute(
        'INSERT INTO project_images (project_id, image_id) VALUES (?, ?)',
        [visualProjectId, indexedImage.id],
      );
      await captureCrossSurfaceVisualEvidence(
        baseUrl,
        String(indexedImage.id),
        visualProjectId,
        String(suggestionImage.id),
        evidenceDirectory,
      );
    }

    const inspector = await fetch(`${baseUrl}/images/${indexedImage.id}`);
    assert.equal(inspector.status, 200);
    const inspectorHtml = await inspector.text();
    assert.match(inspectorHtml, /runtime-smoke-image\.png/);
    assert.doesNotMatch(inspectorHtml, /data-open-file-location|open-location|File Explorer/i);
    const removedExplorerEndpoint = await fetch(`${baseUrl}/images/${indexedImage.id}/open-location`, { method: 'POST' });
    assert.equal(removedExplorerEndpoint.status, 404, 'the Windows Explorer endpoint is no longer registered');

    const thumbnail = await fetch(`${baseUrl}/thumbnails/${indexedImage.id}`);
    assert.equal(thumbnail.status, 200);
    assert.match(thumbnail.headers.get('content-type') || '', /image\/webp/);
    assert.ok((await thumbnail.arrayBuffer()).byteLength > 0);

    const media = await fetch(`${baseUrl}/media/${indexedImage.id}`);
    assert.equal(media.status, 200);
    assert.match(media.headers.get('content-type') || '', /image\/png/);
    assert.deepEqual(Buffer.from(await media.arrayBuffer()), originalImage);
    assert.deepEqual(await fs.readFile(imagePath), originalImage);

    server.child.kill('SIGTERM');
    const stopped = await waitForExit(server.child, 15_000);
    assert.equal(stopped.code, 0, server.errors() + server.output());

    const [thumbnailRows] = await runtimePool.execute<Array<RowDataPacket & {
      source_id: string | number;
      modified_ns: string;
      size_bytes: string;
    }>>(
      'SELECT source_id, modified_ns, size_bytes FROM images WHERE id = ?',
      [indexedImage.id],
    );
    assert.equal(thumbnailRows.length, 1);
    const thumbnailSuffix = `${thumbnailRows[0].source_id}-${indexedImage.id}-${thumbnailRows[0].modified_ns}-${thumbnailRows[0].size_bytes}-preview-v2`;
    await fs.rm(path.join(appData, 'thumbnails', thumbnailSuffix + '.webp'), { force: true });

    server = spawnCaptured(process.execPath, ['server.ts'], {
      cwd: projectRoot,
      env: childEnvironment(runtimeDatabase, {
        NODE_ENV: 'development',
        PORT: '0',
        LIBRARY_ROOT: sourceRoot,
        APP_DATA_DIR: appData,
        OPEN_BROWSER: 'false',
        AUTH_REQUIRED: 'true',
        AUTH_PASSWORD: 'folio-runtime-smoke-password',
      }),
    });
    const authenticatedPort = await waitForListeningPort(server.child, () => server?.output() + server?.errors());
    const authenticatedBaseUrl = `http://127.0.0.1:${authenticatedPort}`;
    await verifyInspectorDialogFadeTransition(authenticatedBaseUrl, String(indexedImage.id));
    const healthResponse = await fetch(`${authenticatedBaseUrl}/health`);
    assert.equal(healthResponse.status, 200);
    assert.equal(await healthResponse.text(), 'ok');
    assert.equal(healthResponse.headers.get('cache-control'), 'no-store');

    const protectedHome = await fetch(authenticatedBaseUrl + '/', { redirect: 'manual' });
    assert.equal(protectedHome.status, 302);
    assert.equal(protectedHome.headers.get('location'), '/login');

    const thumbnailUrl = `${authenticatedBaseUrl}/thumbnails/${indexedImage.id}`;
    const anonymousThumbnail = await fetch(thumbnailUrl, { redirect: 'manual' });
    assert.equal(anonymousThumbnail.status, 302);
    assert.equal(anonymousThumbnail.headers.get('location'), '/login');

    const authBrowser = await chromium.launch({ headless: true });
    try {
      const authContext = await authBrowser.newContext();
      const authPage = await authContext.newPage();
      await authPage.goto(`${authenticatedBaseUrl}/login`, { waitUntil: 'domcontentloaded' });
      const loginCsrf = await authPage.locator('input[name="_csrf"]').inputValue();
      const loginResponse = await authContext.request.post(`${authenticatedBaseUrl}/login`, {
        form: { _csrf: loginCsrf, password: 'folio-runtime-smoke-password' },
      });
      assert.equal(loginResponse.status(), 200, await loginResponse.text());

      const anonymousSuggestions = await fetch(
        `${authenticatedBaseUrl}/search/suggestions?q=runtime-smoke-image`,
        { redirect: 'manual' },
      );
      assert.equal(anonymousSuggestions.status, 302);
      assert.equal(anonymousSuggestions.headers.get('location'), '/login');

      const authenticatedSuggestions = await authContext.request.get(
        authenticatedBaseUrl + '/search/suggestions?q=runtime-smoke-image',
      );
      assert.equal(authenticatedSuggestions.status(), 200);
      assert.equal(authenticatedSuggestions.headers()['cache-control'], 'no-store');
      assert.deepEqual(await authenticatedSuggestions.json(), {
        suggestions: [{ fileName: 'runtime-smoke-image.png', relativeFolder: '' }],
      }, 'the actual auth middleware protects the filename suggestions endpoint');

      const expectedThumbnailCachePolicy = 'private, max-age=31536000, immutable';
      const freshThumbnail = await authContext.request.get(thumbnailUrl);
      assert.equal(freshThumbnail.status(), 200);
      assert.match(freshThumbnail.headers()['content-type'] || '', /image\/webp/);
      assert.equal(freshThumbnail.headers()['cache-control'], expectedThumbnailCachePolicy);
      const thumbnailEtag = freshThumbnail.headers().etag;
      assert.ok(thumbnailEtag, 'the thumbnail must retain its ETag validator');
      const freshThumbnailBody = await freshThumbnail.body();
      assert.ok(freshThumbnailBody.byteLength > 0);

      const cachedThumbnail = await authContext.request.get(thumbnailUrl);
      assert.equal(cachedThumbnail.status(), 200);
      assert.equal(cachedThumbnail.headers()['cache-control'], expectedThumbnailCachePolicy);
      assert.equal(cachedThumbnail.headers().etag, thumbnailEtag);
      assert.equal((await cachedThumbnail.body()).byteLength, freshThumbnailBody.byteLength);

      const conditionalThumbnail = await authContext.request.get(thumbnailUrl, {
        headers: { 'If-None-Match': thumbnailEtag },
      });
      assert.equal(conditionalThumbnail.status(), 304);
      assert.equal(conditionalThumbnail.headers()['cache-control'], expectedThumbnailCachePolicy);

      await authPage.goto(authenticatedBaseUrl + '/', { waitUntil: 'domcontentloaded' });
      const accountTrigger = authPage.locator('[data-account-trigger]');
      await accountTrigger.click();
      const accountPopover = authPage.locator('[data-account-popover]');
      await authPage.waitForFunction(() => document.querySelector('#account-menu')?.matches(':popover-open'));
      const signOut = accountPopover.locator('[data-account-signout]');
      assert.equal(await signOut.count(), 1, 'authenticated sessions expose Sign out in Account');
      const csrf = await accountPopover.locator('input[name="_csrf"]').inputValue();
      assert.match(csrf, /^[a-f0-9]{64}$/, 'Sign out retains the session CSRF token');
      await signOut.click();
      await authPage.waitForURL((url) => url.pathname === '/login');
      assert.equal(await authPage.locator('input[type="password"]').count(), 1,
        'the existing login screen is shown after signing out');
    } finally {
      await authBrowser.close();
    }

    server.child.kill('SIGTERM');
    const authenticatedCacheStopped = await waitForExit(server.child, 15_000);
    assert.equal(authenticatedCacheStopped.code, 0, server.errors() + server.output());
    server = null;

    const cancellationRoot = path.join(sourceRoot, 'shutdown-cancellation');
    await fs.mkdir(cancellationRoot, { recursive: true });
    await Promise.all(Array.from({ length: 50 }, async (_, index) => {
      const name = `shutdown-fixture-${String(index).padStart(2, '0')}.png`;
      await fs.writeFile(path.join(cancellationRoot, name), originalImage);
    }));
    const normalizedCancellationRoot = path.normalize(path.resolve(cancellationRoot));
    const cancellationPathHash = createHash('sha256')
      .update(process.platform === 'win32' ? normalizedCancellationRoot.toLowerCase() : normalizedCancellationRoot)
      .digest('hex');
    const [cancellationSource] = await runtimePool.execute<ResultSetHeader>(
      'INSERT INTO sources (path, path_hash, visible) VALUES (?, ?, 1)',
      [normalizedCancellationRoot, cancellationPathHash],
    );
    const cancellationSourceId = cancellationSource.insertId;
    // runOneBatch selects the first pending source globally; keep earlier startup fixtures from stealing this cancellation batch.
    await runtimePool.execute(
      "UPDATE scan_state SET status = 'complete' WHERE source_id <> ? AND status IN ('pending','running')",
      [cancellationSourceId],
    );
    await runtimePool.execute(
      "INSERT INTO scan_state (source_id, scan_id, status) VALUES (?, ?, 'pending')",
      [cancellationSourceId, randomUUID()],
    );

    const scannerUrl = pathToFileURL(path.join(projectRoot, 'src/catalog/scanner.ts')).href;
    const databaseUrl = pathToFileURL(path.join(projectRoot, 'src/database/database.ts')).href;
    const cancellationScript = [
      `const scanner = await import(${JSON.stringify(scannerUrl)});`,
      `const { pool } = await import(${JSON.stringify(databaseUrl)});`,
      `const sourceId = ${cancellationSourceId};`,
      'try {',
      '  let checks = 0;',
      '  await scanner.runOneBatch({ shouldStop: () => ++checks >= 55 });',
      "  const [interruptedRows] = await pool.execute('SELECT status, queue_built, discovered FROM scan_state WHERE source_id = ?', [sourceId]);",
      "  const [queuedRows] = await pool.execute('SELECT COUNT(*) AS count FROM scan_queue WHERE source_id = ?', [sourceId]);",
      "  if (interruptedRows[0]?.status !== 'running' || Number(interruptedRows[0]?.queue_built) !== 0 || Number(queuedRows[0]?.count) !== 25) throw new Error('Unexpected interrupted scan checkpoint: ' + JSON.stringify({ checks, state: interruptedRows[0], queued: Number(queuedRows[0]?.count) }));",
      "  console.log('INTERRUPTED_SCAN=' + JSON.stringify({ checks, state: interruptedRows[0], queued: Number(queuedRows[0].count) }));",
      '  for (let attempt = 0; attempt < 8; attempt += 1) {',
      '    await scanner.runOneBatch();',
      "    const [states] = await pool.execute('SELECT status FROM scan_state WHERE source_id = ?', [sourceId]);",
      "    if (states[0]?.status === 'complete') break;",
      '  }',
      "  const [finalStates] = await pool.execute('SELECT status, queue_built FROM scan_state WHERE source_id = ?', [sourceId]);",
      "  const [imageCounts] = await pool.execute('SELECT COUNT(*) AS count FROM images WHERE source_id = ?', [sourceId]);",
      "  if (finalStates[0]?.status !== 'complete' || Number(imageCounts[0]?.count) !== 50) throw new Error('The interrupted scan did not resume and index all fixture images.');",
      "  console.log('RESUMED_SCAN=' + JSON.stringify({ state: finalStates[0], imageCount: Number(imageCounts[0].count) }));",
      '} finally {',
      '  await pool.end();',
      '}',
    ].join('\n');
    const cancellationResult = await runCommand(
      process.execPath,
      ['--input-type=module', '-e', cancellationScript],
      childEnvironment(runtimeDatabase, { NODE_ENV: 'development', SCAN_BATCH_SIZE: '25' }),
    );
    assert.equal(cancellationResult.code, 0, cancellationResult.stderr + cancellationResult.stdout);
    assert.match(cancellationResult.stdout, /INTERRUPTED_SCAN=.*"queued":25/);
    assert.match(cancellationResult.stdout, /RESUMED_SCAN=.*"imageCount":50/);

  } finally {
    if (server && server.child.exitCode === null && server.child.signalCode === null) {
      server.child.kill('SIGTERM');
      await waitForExit(server.child).catch(() => server?.child.kill('SIGKILL'));
    }
    await Promise.all(pools.map((pool) => pool.end().catch(() => {})));
    await fs.rm(temporaryRoot, { recursive: true, force: true }).catch(() => {});
    for (const database of [runtimeDatabase, ...additionalMigrationDatabases]) {
      await admin.query('DROP DATABASE IF EXISTS `' + database + '`').catch(() => {});
    }
    await admin.end();
  }
});
