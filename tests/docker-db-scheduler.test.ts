import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const exists = (file: string) => existsSync(path.join(root, file));

function composeService(compose: string, name: string): string {
  const marker = '  ' + name + ':\n';
  const start = compose.indexOf(marker);
  assert.notEqual(start, -1, 'Compose service ' + name + ' must exist');
  const rest = compose.slice(start + marker.length);
  const boundaries = [rest.search(/^  [a-z][a-z0-9_-]*:\s*$/m), rest.search(/^[a-z][a-z0-9_-]*:\s*$/m)]
    .filter((index) => index >= 0)
    .sort((left, right) => left - right);
  return rest.slice(0, boundaries[0] ?? rest.length);
}

test('scheduled database backups are an explicit, restartable Compose opt-in', () => {
  assert.ok(exists('scripts/docker-db-scheduler.sh'), 'scheduler entrypoint must exist');
  const compose = read('compose.recovery.yaml');
  const service = composeService(compose, 'db-backup-scheduler');

  assert.match(service, /profiles:\s*\["backup"\]/);
  assert.match(service, /restart:\s*unless-stopped/);
  assert.match(service, /image:\s*folio-maintenance:local/);
  assert.match(service, /target:\s*maintenance/);
  assert.match(service, /FOLIO_BACKUP_INTERVAL_HOURS:/);
  assert.match(service, /FOLIO_AGE_RECIPIENTS_FILE:/);
  assert.match(service, /db_root_password/);
  assert.match(service, /age_recipients/);
  assert.doesNotMatch(service, /age_identity|AGE_IDENTITY_FILE|docker\.sock|pid:\s*host|network_mode:\s*host/);
  assert.doesNotMatch(service, /\/library|folio-app-data|ports:/);
  assert.match(service, /read_only:\s*true/);
  assert.match(service, /cap_drop:\s*\n\s+- ALL/);
  assert.match(service, /no-new-privileges:true/);
  assert.match(service, /networks:\s*\n\s+- folio/);
  assert.match(compose, /db-backup-scheduler:/);
});

test('scheduler requires an explicit bounded interval and stores state outside MariaDB in UTC', () => {
  const script = read('scripts/docker-db-scheduler.sh');

  assert.match(script, /FOLIO_BACKUP_INTERVAL_HOURS/);
  assert.match(script, /interval_hours < 1/);
  assert.match(script, /interval_hours > 720/);
  assert.match(script, /date -u/);
  assert.match(script, /\.folio-state/);
  assert.match(script, /scheduler\.state/);
  assert.match(script, /scheduler-status\.json/);
  assert.match(script, /last-success/);
  assert.match(script, /nextDueAtUtc/);
  assert.match(script, /retryAfterAtUtc/);
  assert.match(script, /retentionEnabled.*false|false.*retentionEnabled/);
});

test('manual, scheduled and restore operations share one exclusive maintenance lock', () => {
  const maintenance = read('scripts/docker-db-maintenance.sh');
  const scheduler = read('scripts/docker-db-scheduler.sh');

  assert.match(maintenance, /flock\s+-n/);
  assert.match(maintenance, /maintenance\.lock/);
  assert.match(maintenance, /FOLIO_BACKUP_OPERATION_LOCK_HELD/);
  assert.match(maintenance, /last-success/);
  assert.match(scheduler, /flock\s+-n/);
  assert.match(scheduler, /maintenance\.lock/);
  assert.match(scheduler, /scheduler\.lock/);
  assert.match(scheduler, /FOLIO_BACKUP_OPERATION_LOCK_HELD=1/);
});

test('scheduler configuration has no invented interval or retention default', () => {
  const compose = read('compose.recovery.yaml');
  const envExample = read('.env.example');
  const dockerfile = read('Dockerfile');

  assert.match(compose, /FOLIO_BACKUP_INTERVAL_HOURS:\s*"\$\{FOLIO_BACKUP_INTERVAL_HOURS:-\}"/);
  assert.match(envExample, /^FOLIO_BACKUP_INTERVAL_HOURS=$/m);
  assert.match(envExample, /1 through 720|1-720/);
  assert.match(dockerfile, /command -v flock/);
  assert.doesNotMatch(read('scripts/docker-db-scheduler.sh'), /rm\s+-f.*folio-db-/);
});

test('operator documentation explains opt-in enablement, UTC cadence, failure retry and no pruning', () => {
  const guide = read('docs/deployment/docker.md');

  assert.match(guide, /FOLIO_BACKUP_INTERVAL_HOURS/);
  assert.match(guide, /--profile backup/);
  assert.match(guide, /UTC/);
  assert.match(guide, /retention.*disabled|disabled.*retention/i);
  assert.match(guide, /private age identity/i);
  assert.match(guide, /last successful backup/i);
});
