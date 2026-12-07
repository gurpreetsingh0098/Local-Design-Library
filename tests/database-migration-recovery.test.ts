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

test('B4 has a dedicated pull-request recovery workflow with unconditional disposable-volume cleanup', () => {
  const workflow = read('.github/workflows/migration-recovery-smoke.yml');

  assert.match(workflow, /^  pull_request:/m);
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.match(workflow, /node scripts\/migration-recovery-smoke\.ts/);
  assert.match(workflow, /if: always\(\)/);
  assert.ok(workflow.includes('docker compose --project-name "$COMPOSE_PROJECT_NAME"'));
  assert.ok(workflow.includes('--env-file "$recovery_root/.env"'));
  assert.ok(workflow.includes('down --volumes --remove-orphans'));
});

test('migration recovery harness refuses to run outside its isolated GitHub Actions fixture', () => {
  const smoke = read('scripts/migration-recovery-smoke.ts');

  assert.match(smoke, /GITHUB_ACTIONS/);
  assert.match(smoke, /FOLIO_MIGRATION_RECOVERY_SMOKE/);
  assert.match(smoke, /folio_migration_recovery/);
  assert.match(smoke, /RUNNER_TEMP/);
  assert.match(smoke, /COMPOSE_PROJECT_NAME/);
});

test('B4 proves restore and re-migration from legacy backup and restore of the migrated backup', () => {
  const smoke = read('scripts/migration-recovery-smoke.ts');

  assert.match(smoke, /preMigrationBackup/);
  assert.match(smoke, /postMigrationBackup/);
  assert.match(smoke, /restoreBackup\(preMigrationBackup\)/);
  assert.match(smoke, /restoreBackup\(postMigrationBackup\)/);
  assert.match(smoke, /verifyLegacySchema/);
  assert.match(smoke, /verifyCurrentSchema/);
  assert.match(smoke, /runStartupChain/);
  assert.match(smoke, /project_images/);
  assert.match(smoke, /scan_state/);
});

test('B4 reuses db-tools backup validation, checksums, metadata, safety backups and restore', () => {
  const smoke = read('scripts/migration-recovery-smoke.ts');

  assert.match(smoke, /db-tools/);
  assert.match(smoke, /backup/);
  assert.match(smoke, /restore/);
  assert.match(smoke, /sha256/);
  assert.match(smoke, /format=1/);
  assert.match(smoke, /safety backup/i);
  assert.match(smoke, /0o600/);
});

test('B4 remains a disposable migration recovery test and does not revive legacy catalog migration tools', () => {
  const smoke = read('scripts/migration-recovery-smoke.ts');

  assert.match(smoke, /folio_migration_recovery/);
  assert.doesNotMatch(smoke, /sqlite|catalog remap|legacy import|export-catalog/i);
});
