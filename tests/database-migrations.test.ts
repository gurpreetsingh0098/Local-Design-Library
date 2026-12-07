import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(relativePath: string): string {
  const file = path.join(root, relativePath);
  assert.ok(existsSync(file), 'expected repository file ' + relativePath);
  return readFileSync(file, 'utf8');
}

test('the baseline records the current Folio schema without destructive DDL', () => {
  const baseline = read('src/database/migrations/0001-current-schema.sql');

  for (const table of [
    'sources',
    'images',
    'projects',
    'project_images',
    'scan_state',
    'scan_queue',
    'image_visual_analysis',
    'image_palette_colors',
  ]) {
    assert.match(baseline, new RegExp('CREATE TABLE IF NOT EXISTS ' + table + '\\b'));
  }

  for (const column of [
    'mime_type',
    'preview_status',
    'preview_error',
    'description',
    'is_pinned',
    'is_archived',
    'sort_order',
    'discovered',
    'queue_built',
    'coverage_bp',
    'bucket_id',
  ]) {
    assert.match(baseline, new RegExp('\\b' + column + '\\b'));
  }

  assert.doesNotMatch(baseline, /^\s*(DROP|TRUNCATE|RENAME)\s+(TABLE|DATABASE)\b/im);
  assert.doesNotMatch(baseline, /^\s*(UPDATE|DELETE\s+FROM|INSERT\s+INTO)\b/im);
});

test('migration runner serializes schema changes and detects migration drift', () => {
  const migrations = read('src/database/migrations.ts');

  assert.match(migrations, /folio_schema_migrations/);
  assert.match(migrations, /GET_LOCK/);
  assert.match(migrations, /RELEASE_LOCK/);
  assert.match(migrations, /checksum/i);
  assert.match(migrations, /applying/);
  assert.match(migrations, /applied/);
  assert.match(migrations, /information_schema/);
  assert.match(migrations, /checksum.{0,80}(?:mismatch|changed|drift)|(?:mismatch|changed|drift).{0,80}checksum/i);
});

test('database startup performs data seeding only after the migration service completes', () => {
  const database = read('src/database/database.ts');
  const server = read('server.ts');
  const runner = read('scripts/migrate-database.ts');

  assert.doesNotMatch(database, /CREATE TABLE|ALTER TABLE|SHOW COLUMNS/i);
  assert.match(database, /export async function seedDefaultSource/);
  assert.ok(server.includes('await seedDefaultSource()'));
  assert.doesNotMatch(server, /initializeDatabase/);
  assert.match(runner, /runDatabaseMigrations/);
});

test('known legacy schema upgrades remain explicit and preserve their historical data behavior', () => {
  const migrations = read('src/database/migrations.ts');

  assert.match(migrations, /LEGACY_CORE_TABLES/);
  assert.match(migrations, /LEGACY_COMPATIBLE_MISSING/);
  assert.match(migrations, /isRecognizedLegacySchema/);
  assert.ok(migrations.includes("mode ENUM('fresh','legacy','adopted')"));
  assert.match(migrations, /image_format_rescan_required/);
  assert.match(migrations, /project_order_backfill_required/);
  assert.ok(migrations.includes('ROW_NUMBER() OVER (PARTITION BY project_id ORDER BY added_at DESC, image_id DESC)'));
  assert.match(migrations, /refreshLegacyImageScanState/);
  assert.match(migrations, /No automatic changes were made/);
});

test('Compose provisions roles, migrates, finalizes grants and only then starts the app and worker', () => {
  const compose = read('compose.yaml');
  const provisionStart = compose.indexOf('  provision-db-users:');
  const migrateStart = compose.indexOf('  migrate:');
  const finalizeStart = compose.indexOf('  grant-db-users:');
  const appStart = compose.indexOf('  app:');
  const workerStart = compose.indexOf('  worker:');
  const provision = provisionStart >= 0 && migrateStart > provisionStart
    ? compose.slice(provisionStart, migrateStart)
    : '';
  const migrate = migrateStart >= 0 && finalizeStart > migrateStart
    ? compose.slice(migrateStart, finalizeStart)
    : '';
  const finalize = finalizeStart >= 0 && appStart > finalizeStart
    ? compose.slice(finalizeStart, appStart)
    : '';
  const app = appStart >= 0 && workerStart > appStart
    ? compose.slice(appStart, workerStart)
    : '';

  assert.ok(provision, 'expected a root-only bootstrap service before migration');
  assert.ok(migrate, 'expected the one-shot schema migrator');
  assert.ok(finalize, 'expected the final grant reconciler after migration');
  assert.ok(app, 'expected app service block after final grants');
  assert.ok(provision.includes('condition: service_healthy'));
  assert.ok(migrate.includes('scripts/migrate-database.ts'));
  assert.ok(migrate.includes('provision-db-users:'));
  assert.ok(migrate.includes('service_completed_successfully'));
  assert.ok(finalize.includes('DB_PROVISION_PHASE: finalize'));
  assert.ok(finalize.includes('migrate:'));
  assert.ok(finalize.includes('service_completed_successfully'));
  assert.ok(app.includes('grant-db-users:'));
  assert.ok(app.includes('service_completed_successfully'));
});

test('Docker operator guide explains automatic schema migration and legacy database adoption', () => {
  const deployment = read('docs/deployment/docker.md');

  assert.match(deployment, /one-shot migration/i);
  assert.match(deployment, /schema baseline/i);
  assert.match(deployment, /existing (?:initialized )?database/i);
  assert.match(deployment, /app.*worker.*migration|migration.*app.*worker/i);

  const readme = read('README.md');
  assert.match(readme, /one-shot schema migrator/i);
  assert.match(readme, /migrator must complete before the app starts/i);
});
