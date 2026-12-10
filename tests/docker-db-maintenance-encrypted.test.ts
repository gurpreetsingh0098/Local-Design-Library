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

test('new database backups stream gzip directly into PQ-only age encryption', () => {
  const script = read('scripts/docker-db-maintenance.sh');

  assert.match(script, /create_encrypted_backup/);
  assert.match(script, /AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT/);
  assert.match(script, /age\s+-R/);
  assert.match(script, /folio-db-\$\{?timestamp\}?.*\.sql\.gz\.age|folio-db-\$timestamp\.sql\.gz\.age/);
  assert.match(script, /recipient_ids=/);
  assert.match(script, /archive_size_bytes=/);
  assert.match(script, /compression=gzip/);
  assert.match(script, /encryption=age/);
  assert.match(script, /format=2/);
  assert.match(script, /sha256sum/);
  assert.match(script, /archive.*partial/);
  assert.doesNotMatch(script, /sql\.plain|decrypted\.sql|plaintext\.sql/);
});

test('format-2 validation authenticates ciphertext and completes decryption before database replacement', () => {
  const script = read('scripts/docker-db-maintenance.sh');

  assert.match(script, /validate_encrypted_backup/);
  assert.match(script, /validate_database_dump_identity/);
  assert.match(script, /expected_database/);
  assert.match(script, /saw_header/);
  assert.match(script, /saw_create/);
  assert.match(script, /saw_use/);
  assert.match(script, /archive_size_bytes/);
  assert.match(script, /AGE_IDENTITY_FILE/);
  assert.match(script, /age\s+-d\s+-i/);
  assert.match(script, /gzip\s+-dc/);
  assert.match(script, /verify_command/);
  assert.match(script, /validate_legacy_backup/);
  assert.match(script, /require_restore_key_pair/);
  assert.match(script, /format=1/);
  assert.match(script, /format=2/);
  assert.match(script, /create_encrypted_backup/);
  assert.match(script, /safety_archive/);
  const restoreCommand = script.slice(script.indexOf('restore_command()'));
  assert.ok(restoreCommand.indexOf('validate_requested_backup') < restoreCommand.indexOf('create_encrypted_backup'));
  assert.ok(restoreCommand.indexOf('create_encrypted_backup') < restoreCommand.indexOf('restore_archive'));
  assert.match(script, /automatic recovery also failed/);
});

test('restore helper alone receives the private age identity; backup service receives only public recipients', () => {
  assert.ok(exists('compose.recovery.yaml'), 'recovery-only Compose overlay must exist');
  const base = read('compose.yaml');
  const recovery = read('compose.recovery.yaml');
  const baseTools = composeService(base, 'db-tools');
  const backupTools = composeService(recovery, 'db-tools');
  const restoreTools = composeService(recovery, 'db-restore-tools');

  assert.doesNotMatch(baseTools, /age_identity|AGE_IDENTITY_FILE|AGE-SECRET-KEY/);
  assert.match(backupTools, /FOLIO_AGE_RECIPIENTS_FILE/);
  assert.match(backupTools, /age_recipients/);
  assert.doesNotMatch(backupTools, /age_identity|AGE_IDENTITY_FILE/);
  assert.match(restoreTools, /AGE_IDENTITY_FILE/);
  assert.match(restoreTools, /age_identity/);
  assert.match(restoreTools, /age_recipients/);
  assert.match(restoreTools, /read_only: true/);
  assert.match(restoreTools, /cap_drop:\s*\n\s+- ALL/);
  assert.match(restoreTools, /no-new-privileges:true/);
  assert.doesNotMatch(recovery, /docker\.sock|pid:\s*host|network_mode:\s*host/);
});

test('the recovery overlay is opt-in and does not make ordinary Compose startup depend on age key files', () => {
  const base = read('compose.yaml');
  const recovery = read('compose.recovery.yaml');
  const envExample = read('.env.example');

  assert.doesNotMatch(base, /age_recipients|age_identity|FOLIO_AGE_/);
  assert.match(recovery, /profiles:\s*\["restore"\]/);
  assert.match(recovery, /FOLIO_AGE_RECIPIENTS_PATH/);
  assert.match(recovery, /FOLIO_AGE_IDENTITY_PATH/);
  assert.match(envExample, /FOLIO_AGE_RECIPIENTS_PATH/);
  assert.match(envExample, /FOLIO_AGE_IDENTITY_PATH/);
});

test('the disposable recovery proof inspects ciphertext and retains format-1 restore coverage', () => {
  const smoke = read('scripts/migration-recovery-smoke.ts');

  assert.match(smoke, /folio-db-\[A-Za-z0-9._-\]\+\\\.sql\\\.gz\\\.age/);
  assert.match(smoke, /format=2/);
  assert.match(smoke, /recipient_ids/);
  assert.match(smoke, /AGE_PQC_REQUIRED/);
  assert.match(smoke, /db-restore-tools/);
  assert.match(smoke, /format=1/);
  assert.match(smoke, /legacy.*restore|restore.*legacy/i);
  assert.match(smoke, /wrong.*identity|missing.*identity/i);
  assert.match(smoke, /tamper|ciphertext.*modified/i);
});

test('database backup metadata uses the canonical recovery-manifest server-version bounds', () => {
  const script = read('scripts/docker-db-maintenance.sh');
  assert.match(script, /server_version.*\\^\\[A-Za-z0-9\\]\\[A-Za-z0-9\\.\\+_-\\]\\{0,63\\}\\$/);
});
