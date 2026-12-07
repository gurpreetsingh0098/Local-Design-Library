import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const compose = read('compose.yaml');

function service(name: string): string {
  const marker = '  ' + name + ':\n';
  const start = compose.indexOf(marker);
  assert.notEqual(start, -1, 'Compose service ' + name + ' must exist');
  const rest = compose.slice(start + marker.length);
  const boundaries = [
    rest.search(/^  [a-z][a-z0-9_-]*:\s*$/m),
    rest.search(/^[a-z][a-z0-9_-]*:\s*$/m),
  ].filter((index) => index >= 0).sort((left, right) => left - right);
  return rest.slice(0, boundaries[0] ?? rest.length);
}

function secrets(block: string): string[] {
  const match = block.match(/^    secrets:\n((?:      - [a-z][a-z0-9_-]*\n?)+)/m);
  assert.ok(match, 'expected scoped secret list');
  return match[1].match(/^      - ([a-z][a-z0-9_-]*)$/gm)?.map((line) => line.trim().slice(2)) ?? [];
}

test('production app, worker and migrator use distinct DB roles and file-backed credentials', () => {
  const app = service('app');
  const worker = service('worker');
  const migrate = service('migrate');

  assert.match(app, /^      FOLIO_DB_ROLE: app$/m);
  assert.match(app, /^      DB_APP_USER:/m);
  assert.match(app, /^      DB_APP_PASSWORD_FILE: \/run\/secrets\/db_password$/m);
  assert.deepEqual(secrets(app), ['db_password', 'auth_password', 'session_secret']);

  assert.match(worker, /^      FOLIO_DB_ROLE: worker$/m);
  assert.match(worker, /^      DB_WORKER_USER:/m);
  assert.match(worker, /^      DB_WORKER_PASSWORD_FILE: \/run\/secrets\/db_worker_password$/m);
  assert.deepEqual(secrets(worker), ['db_worker_password']);

  assert.match(migrate, /^      FOLIO_DB_ROLE: migrator$/m);
  assert.match(migrate, /^      DB_MIGRATOR_USER:/m);
  assert.match(migrate, /^      DB_MIGRATOR_PASSWORD_FILE: \/run\/secrets\/db_migrator_password$/m);
  assert.deepEqual(secrets(migrate), ['db_migrator_password']);
  for (const block of [app, worker, migrate]) {
    assert.doesNotMatch(block, /DB_ROOT_PASSWORD_FILE|db_root_password/);
    assert.doesNotMatch(block, /^      DB_PASSWORD:/m);
  }
});

test('a root-only one-shot provisioner completes before migrations and app startup', () => {
  const provision = service('provision-db-users');
  const migrate = service('migrate');
  const finalize = service('grant-db-users');
  const app = service('app');

  assert.match(provision, /scripts\/provision-database-users\.ts/);
  assert.match(provision, /^      DB_ROOT_PASSWORD_FILE: \/run\/secrets\/db_root_password$/m);
  assert.match(provision, /^      DB_APP_PASSWORD_FILE: \/run\/secrets\/db_password$/m);
  assert.match(provision, /^      DB_WORKER_PASSWORD_FILE: \/run\/secrets\/db_worker_password$/m);
  assert.match(provision, /^      DB_MIGRATOR_PASSWORD_FILE: \/run\/secrets\/db_migrator_password$/m);
  assert.deepEqual(secrets(provision), [
    'db_root_password',
    'db_password',
    'db_worker_password',
    'db_migrator_password',
  ]);
  assert.match(migrate, /provision-db-users:[\s\S]*service_completed_successfully/);
  assert.match(finalize, /^      DB_PROVISION_PHASE: finalize$/m);
  assert.match(finalize, /migrate:[\s\S]*service_completed_successfully/);
  assert.match(app, /grant-db-users:[\s\S]*service_completed_successfully/);
  assert.match(provision, /condition: service_healthy/);
  assert.match(provision, /read_only: true/);
  assert.match(provision, /no-new-privileges:true/);
  assert.doesNotMatch(provision, /docker\.sock|\/library|ports:/);
});

test('database role provisioning uses a closed table-level privilege matrix', () => {
  const provisioner = read('scripts/provision-database-users.ts');

  assert.match(provisioner, /CREATE USER IF NOT EXISTS/);
  assert.match(provisioner, /ALTER USER/);
  assert.match(provisioner, /REVOKE ALL PRIVILEGES, GRANT OPTION FROM/);
  assert.match(provisioner, /GRANT CREATE, ALTER, INDEX, REFERENCES/);
  assert.match(provisioner, /folio_schema_migrations/);
  assert.match(provisioner, /image_palette_colors/);
  assert.match(provisioner, /scan_queue/);
  assert.match(provisioner, /projects/);
  assert.doesNotMatch(provisioner, /GRANT ALL PRIVILEGES ON/);
  assert.doesNotMatch(provisioner, /DROP USER|DROP DATABASE/);
  assert.match(provisioner, /requiredSecret\('DB_ROOT_PASSWORD', env\)/);
  assert.match(provisioner, /assertDistinctRoleAccounts\(accounts\)/);
  assert.match(provisioner, /must not be root/);
  assert.match(provisioner, /must be distinct from DB_/);
  assert.doesNotMatch(provisioner, /console\.(?:log|info|warn|error)\([^)]*password/i);
});

test('worker process selects worker-role credentials while app remains the default pool role', () => {
  const database = read('src/database/database.ts');
  const compose = read('compose.yaml');

  assert.match(database, /configuredRole\(process\.env\)/);
  assert.match(database, /getDatabaseConnectionConfig\(env, role\)/);
  assert.match(compose, /worker:[\s\S]*?FOLIO_DB_ROLE: worker/);
  assert.match(compose, /migrate:[\s\S]*?FOLIO_DB_ROLE: migrator/);
  assert.match(read('scripts/migrate-database.ts'), /import \{ pool \} from/);
});

test('role-specific secret files are declared and stay out of repository and image builds', () => {
  assert.match(compose, /^  db_worker_password:\n    file: \$\{FOLIO_SECRETS_PATH:-\.\/secrets\}\/db_worker_password$/m);
  assert.match(compose, /^  db_migrator_password:\n    file: \$\{FOLIO_SECRETS_PATH:-\.\/secrets\}\/db_migrator_password$/m);
  assert.match(read('.env.example'), /^DB_WORKER_USER=folio_worker$/m);
  assert.match(read('.env.example'), /^DB_MIGRATOR_USER=folio_migrator$/m);
  assert.match(read('.gitignore'), /^\/secrets\/$/m);
  assert.match(read('.dockerignore'), /^\/secrets\/$/m);
});
