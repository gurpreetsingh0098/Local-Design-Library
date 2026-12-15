import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');
const compose = read('compose.yaml');
const server = read('server.ts');
const runtimeSmoke = read('.github/workflows/runtime-smoke.yml');

function serviceBlock(name: string): string {
  const marker = '  ' + name + ':\n';
  const start = compose.indexOf(marker);
  assert.notEqual(start, -1, 'Compose service ' + name + ' must exist');
  const rest = compose.slice(start + marker.length);
  const next = rest.search(/^  [a-z][a-z0-9_-]*:\s*$/m);
  const topLevel = rest.search(/^[a-z][a-z0-9_-]*:\s*$/m);
  const candidates = [next, topLevel].filter((index) => index >= 0).sort((a, b) => a - b);
  return rest.slice(0, candidates[0] ?? rest.length);
}

function mountedSecrets(service: string): string[] {
  const match = service.match(/^    secrets:\n((?:      - [a-z][a-z0-9_-]*\n?)+)/m);
  assert.ok(match, 'service must declare a scoped secrets list');
  return match[1].match(/^      - ([a-z][a-z0-9_-]*)$/gm)?.map((line) => line.trim().slice(2)) ?? [];
}

test('MariaDB receives only the database and root password files', () => {
  const db = serviceBlock('db');
  assert.match(db, /^      MARIADB_PASSWORD_FILE: \/run\/secrets\/db_password$/m);
  assert.match(db, /^      MARIADB_ROOT_PASSWORD_FILE: \/run\/secrets\/db_root_password$/m);
  assert.doesNotMatch(db, /^      MARIADB_PASSWORD:/m);
  assert.doesNotMatch(db, /^      MARIADB_ROOT_PASSWORD:/m);
  assert.deepEqual(mountedSecrets(db), ['db_password', 'db_root_password']);
});

test('the one-shot provisioner receives all four database files and no user-facing auth secrets', () => {
  const provision = serviceBlock('provision-db-users');
  assert.match(provision, /^      DB_ROOT_PASSWORD_FILE: \/run\/secrets\/db_root_password$/m);
  assert.match(provision, /^      DB_APP_PASSWORD_FILE: \/run\/secrets\/db_password$/m);
  assert.match(provision, /^      DB_WORKER_PASSWORD_FILE: \/run\/secrets\/db_worker_password$/m);
  assert.match(provision, /^      DB_MIGRATOR_PASSWORD_FILE: \/run\/secrets\/db_migrator_password$/m);
  assert.deepEqual(mountedSecrets(provision), [
    'db_root_password', 'db_password', 'db_worker_password', 'db_migrator_password',
  ]);
  assert.doesNotMatch(provision, /docker\.sock|\/library|ports:/);
});


test('the Docker runtime fixture makes the root secret readable to its non-root provisioner', () => {
  const setupLines = runtimeSmoke.split('\n');
  assert.ok(setupLines.some((line) => line.includes('sudo chgrp "$node_gid"') && line.includes('db_root_password')));
  assert.ok(setupLines.some((line) => line.includes('chmod 640') && line.includes('db_root_password')));
  assert.ok(runtimeSmoke.includes('--user node'));
});

test('the final grant reconciler receives only database provisioning files', () => {
  const finalize = serviceBlock('grant-db-users');
  assert.match(finalize, /^      DB_PROVISION_PHASE: finalize$/m);
  assert.match(finalize, /^      DB_ROOT_PASSWORD_FILE: \/run\/secrets\/db_root_password$/m);
  assert.deepEqual(mountedSecrets(finalize), [
    'db_root_password', 'db_password', 'db_worker_password', 'db_migrator_password',
  ]);
  assert.doesNotMatch(finalize, /auth_password|session_secret|docker\.sock|\/library|ports:/);
});

test('the one-shot migrator receives only its own migration credential', () => {
  const migrate = serviceBlock('migrate');
  assert.match(migrate, /^      FOLIO_DB_ROLE: migrator$/m);
  assert.match(migrate, /^      DB_MIGRATOR_PASSWORD_FILE: \/run\/secrets\/db_migrator_password$/m);
  assert.doesNotMatch(migrate, /^      (?:DB_PASSWORD|DB_APP_PASSWORD|DB_WORKER_PASSWORD|DB_ROOT_PASSWORD|MARIADB_ROOT_PASSWORD):/m);
  assert.deepEqual(mountedSecrets(migrate), ['db_migrator_password']);
});

test('the Windows Docker secret verifier covers the one-shot migrator', () => {
  const verifier = read('scripts/verify-docker-secret-access.ps1');
  assert.match(verifier, /Assert-SecretMounts -Service 'provision-db-users'/);
  assert.match(verifier, /Assert-NodeSecretAccessOneShot -Service 'provision-db-users'/);
  assert.match(verifier, /Assert-SecretMounts -Service 'migrate'/);
  assert.match(verifier, /Assert-NodeSecretAccessOneShot -Service 'migrate'/);
  assert.match(verifier, /IncludeStopped \$true/);
});

test('the web app receives database, sign-in and session files but never the root secret', () => {
  const app = serviceBlock('app');
  assert.match(app, /^      FOLIO_DB_ROLE: app$/m);
  assert.match(app, /^      DB_APP_PASSWORD_FILE: \/run\/secrets\/db_password$/m);
  assert.match(app, /^      AUTH_PASSWORD_FILE: \/run\/secrets\/auth_password$/m);
  assert.match(app, /^      SESSION_SECRET_FILE: \/run\/secrets\/session_secret$/m);
  assert.doesNotMatch(app, /^      (?:DB_PASSWORD|AUTH_PASSWORD|SESSION_SECRET|MARIADB_ROOT_PASSWORD):/m);
  assert.deepEqual(mountedSecrets(app), ['db_password', 'auth_password', 'session_secret']);
});

test('production auth and session secrets use the shared file-backed loader', () => {
  assert.ok(server.includes("readSecret('AUTH_PASSWORD')"));
  assert.ok(server.includes("readSecret('SESSION_SECRET')"));
  assert.equal(server.includes('process.env.AUTH_PASSWORD'), false);
  assert.equal(server.includes('process.env.SESSION_SECRET'), false);
  assert.ok(server.includes('AUTH_PASSWORD_FILE'));
  assert.ok(server.includes('SESSION_SECRET_FILE'));
});

test('the indexing worker receives only the application database credential', () => {
  const worker = serviceBlock('worker');
  assert.match(worker, /^      FOLIO_DB_ROLE: worker$/m);
  assert.match(worker, /^      DB_WORKER_PASSWORD_FILE: \/run\/secrets\/db_worker_password$/m);
  assert.doesNotMatch(worker, /^      (?:DB_PASSWORD|DB_APP_PASSWORD|DB_ROOT_PASSWORD|MARIADB_ROOT_PASSWORD|AUTH_PASSWORD|SESSION_SECRET):/m);
  assert.deepEqual(mountedSecrets(worker), ['db_worker_password']);
});

test('database maintenance receives only the root credential file', () => {
  const tools = serviceBlock('db-tools');
  assert.match(tools, /^      MARIADB_ROOT_PASSWORD_FILE: \/run\/secrets\/db_root_password$/m);
  assert.doesNotMatch(tools, /^      MARIADB_ROOT_PASSWORD:/m);
  assert.deepEqual(mountedSecrets(tools), ['db_root_password']);
});

test('Compose secret sources use the local secrets directory without embedding credentials', () => {
  for (const [name, file] of [
    ['db_password', 'db_password'],
    ['db_worker_password', 'db_worker_password'],
    ['db_migrator_password', 'db_migrator_password'],
    ['db_root_password', 'db_root_password'],
    ['auth_password', 'auth_password'],
    ['session_secret', 'session_secret'],
  ]) {
    const pattern = '^  ' + name + ':\\n    file: \\$\\{FOLIO_SECRETS_PATH:-\\.\\/secrets\\}/' + file + '$';
    assert.match(compose, new RegExp(pattern, 'm'));
  }
  assert.doesNotMatch(read('.env.example'), /^(?:DB_PASSWORD|MARIADB_ROOT_PASSWORD|AUTH_PASSWORD|SESSION_SECRET)=/m);
  assert.match(read('.env.example'), /^FOLIO_SECRETS_PATH=\.\/secrets$/m);
});

test('secret files stay out of source control and the Docker build context', () => {
  assert.match(read('.gitignore'), /^\/secrets\/$/m);
  assert.match(read('.gitignore'), /^\/secrets-runtime\/$/m);
  assert.match(read('.dockerignore'), /^\/secrets\/$/m);
  assert.match(read('.dockerignore'), /^\/secrets-runtime\/$/m);
});

test('maintenance uses a temporary private MariaDB option file, not MYSQL_PWD', () => {
  const script = read('scripts/docker-db-maintenance.sh');
  assert.match(script, /MARIADB_ROOT_PASSWORD_FILE/);
  assert.doesNotMatch(script, /MARIADB_ROOT_PASSWORD(?!_FILE)/);
  assert.doesNotMatch(script, /MYSQL_PWD/);
  assert.match(script, /mktemp -d \/tmp\/folio-db-client/);
  assert.match(script, /chmod 700/);
  assert.match(script, /chmod 600/);
  assert.match(script, /escape_option_file_value\(/);
  assert.match(script, /MYSQL_ARGS=\(\s*--defaults-file="\$CLIENT_OPTION_FILE"/);
  assert.match(script, /rm -rf -- "\$CLIENT_SECRET_DIR"/);
  assert.doesNotMatch(runtimeSmoke, /MYSQL_PWD/);
  assert.match(runtimeSmoke, /--defaults-file=\/tmp\/folio-ci-db-client\/client\.cnf/);
  assert.ok(runtimeSmoke.includes('secret="${secret//\\\\/\\\\\\\\}"'));
  assert.ok(runtimeSmoke.includes('secret="${secret//\\"/\\\\\\"}"'));
  assert.match(runtimeSmoke, /chmod 750 "\$RUNNER_TEMP\/folio-secrets"/);
  assert.match(runtimeSmoke, /chmod 640 .*db_root_password/);
  assert.match(runtimeSmoke, /--user node .*db_root_password/);
});

test('the one-shot verifier token is separate and never reaches the web application', () => {
  const overlay = read('compose.backup-management.yaml');
  const appStart = overlay.indexOf('  app:\n');
  const managerStart = overlay.indexOf('  backup-manager:\n');
  assert.notEqual(appStart, -1);
  assert.ok(managerStart > appStart);
  const app = overlay.slice(appStart, managerStart);
  const manager = overlay.slice(managerStart);
  assert.match(app, /BACKUP_MANAGER_TOKEN_FILE: \/run\/secrets\/backup_manager_token/);
  assert.doesNotMatch(app, /backup_verifier_token|FOLIO_BACKUP_VERIFIER_TOKEN_FILE|backup-verification/);
  assert.match(manager, /FOLIO_BACKUP_VERIFIER_TOKEN_FILE: \/run\/secrets\/backup_verifier_token/);
  assert.match(manager, /- backup_verifier_token/);
  assert.doesNotMatch(manager, /AGE_IDENTITY_FILE|FOLIO_AGE_IDENTITY_FILE|age_identity/);
  assert.match(overlay, /backup_verifier_token:\n    file: \$\{FOLIO_SECRETS_PATH:-\.\/secrets\}\/backup_verifier_token/);
  const recovery = read('compose.recovery.yaml');
  const verifierStart = recovery.indexOf('  backup-verifier:\n');
  assert.notEqual(verifierStart, -1);
  const verifier = recovery.slice(verifierStart);
  assert.match(verifier, /FOLIO_BACKUP_VERIFIER_TOKEN_FILE: \/run\/secrets\/backup_verifier_token/);
  assert.match(verifier, /- backup_verifier_token/);
  assert.match(verifier, /FOLIO_AGE_IDENTITY_FILE: \/run\/secrets\/age_identity/);
  assert.doesNotMatch(verifier, /MARIADB_ROOT_PASSWORD_FILE|DB_HOST|docker\.sock|\/library/);
});
