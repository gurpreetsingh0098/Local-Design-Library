import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

function serviceBlock(compose: string, name: string): string {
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

function namedVolumeMounts(service: string): Array<{ source: string; target: string; readOnly: boolean }> {
  const mounts: Array<{ source: string; target: string; readOnly: boolean }> = [];
  const lines = service.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index]?.trim() !== '- type: volume') continue;
    const block = lines.slice(index, index + 5).join('\n');
    const source = block.match(/^\s+source: ([a-z][a-z0-9_-]*)$/m)?.[1];
    const target = block.match(/^\s+target: (\/[^\s]+)$/m)?.[1];
    const readOnly = /^\s+read_only: true$/m.test(block);
    assert.ok(source && target, 'named volume mounts must name a source and target');
    mounts.push({ source, target, readOnly });
  }
  return mounts;
}

function bindMounts(service: string): Array<{ source: string; target: string; readOnly: boolean }> {
  const mounts: Array<{ source: string; target: string; readOnly: boolean }> = [];
  const lines = service.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index]?.trim() !== '- type: bind') continue;
    const block = lines.slice(index, index + 7).join('\n');
    const rawSource = block.match(/^\s+source: (.+)$/m)?.[1];
    const source = rawSource?.replace(/^['"]|['"]$/g, '');
    const target = block.match(/^\s+target: (\/[^\s]+)$/m)?.[1];
    const readOnly = /^\s+read_only: true$/m.test(block);
    assert.ok(source && target, 'bind mounts must name a source and target');
    mounts.push({ source, target, readOnly });
  }
  return mounts;
}

function serviceSecrets(service: string): string[] {
  const match = service.match(/^    secrets:\n((?:      - [a-z][a-z0-9_-]*\n?)+)/m);
  return match?.[1].match(/^      - ([a-z][a-z0-9_-]*)$/gm)?.map((line) => line.trim().slice(2)) ?? [];
}

const recoveryCompose = read('compose.recovery.yaml');

test('Caddy backup and restore mount only the matching named volume and component archive folder', () => {
  for (const [component, volume] of [['data', 'caddy-data'], ['config', 'caddy-config']] as const) {
    const folder = 'caddy-' + component;
    const backup = serviceBlock(recoveryCompose, folder + '-backup');
    const restore = serviceBlock(recoveryCompose, folder + '-restore');

    assert.deepEqual(namedVolumeMounts(backup), [{ source: volume, target: '/source', readOnly: true }]);
    assert.deepEqual(namedVolumeMounts(restore), [{ source: volume, target: '/target', readOnly: false }]);
    for (const service of [backup, restore]) {
      const binds = bindMounts(service);
      const archiveMount = binds.find((mount) => mount.target === '/backups');
      assert.ok(archiveMount?.source.endsWith('/' + folder), 'service must mount only ' + folder + ' archives');
      assert.ok(binds.some((mount) => mount.target === '/maintenance.lock' && mount.source.includes('.folio-state/maintenance.lock')));
      assert.equal(binds.some((mount) => mount.target === '/backups' && mount.source.includes('FOLIO_BACKUP_PATH:-./backups}')), false);
      assert.match(service, /^    network_mode: none$/m);
      assert.match(service, /^    user: "10001:10001"$/m);
      assert.match(service, /group_add:\s*\n\s+- "\$\{FOLIO_BACKUP_GID:-1000\}"/);
      assert.match(service, /FOLIO_MAINTENANCE_LOCK_FILE: \/maintenance\.lock/);
      assert.match(service, /^    read_only: true$/m);
      assert.match(service, /cap_drop:\s*\n\s+- ALL/);
      assert.match(service, /no-new-privileges:true/);
      assert.doesNotMatch(service, /docker\.sock|privileged: true|network_mode: host|pid: host|folio-db-data|folio-app-data|\/library/);
    }
    assert.deepEqual(serviceSecrets(backup), ['age_recipients']);
    assert.deepEqual(serviceSecrets(restore), ['age_recipients', 'age_identity']);
  }
});

test('runtime secret exporter and restore are limited to their own archive family', () => {
  const backup = serviceBlock(recoveryCompose, 'runtime-secrets-backup');
  const restore = serviceBlock(recoveryCompose, 'runtime-secrets-restore');
  const backupArchive = bindMounts(backup).find((mount) => mount.target === '/backups');
  const restoreArchive = bindMounts(restore).find((mount) => mount.target === '/backups');

  assert.ok(backupArchive?.source.endsWith('/runtime-secrets'));
  assert.ok(restoreArchive?.source.endsWith('/runtime-secrets'));
  assert.equal(backupArchive?.readOnly, false);
  assert.equal(restoreArchive?.readOnly, true);
  assert.deepEqual(serviceSecrets(backup), [
    'db_password', 'db_worker_password', 'db_migrator_password',
    'db_root_password', 'auth_password', 'session_secret', 'age_recipients',
  ]);
  assert.deepEqual(serviceSecrets(restore), ['age_recipients', 'age_identity']);
  assert.match(backup, /^    network_mode: none$/m);
  assert.match(restore, /^    network_mode: none$/m);
  assert.match(restore, /target: \/staging/);
  assert.doesNotMatch(restore, /target: \/run\/secrets|db_root_password|auth_password|session_secret/);
  assert.doesNotMatch(backup, /age_identity|docker\.sock|network_mode: host/);
});

test('runtime configuration helpers mount only their own archive family and explicit non-secret inputs', () => {
  const backup = serviceBlock(recoveryCompose, 'runtime-config-backup');
  const restore = serviceBlock(recoveryCompose, 'runtime-config-restore');
  const binds = bindMounts(backup);
  const backupArchive = binds.find((mount) => mount.target === '/backups');
  const restoreArchive = bindMounts(restore).find((mount) => mount.target === '/backups');

  assert.ok(backupArchive?.source.endsWith('/runtime-config'));
  assert.ok(restoreArchive?.source.endsWith('/runtime-config'));
  assert.equal(backupArchive?.readOnly, false);
  assert.equal(restoreArchive?.readOnly, true);
  for (const file of ['.env', 'compose.yaml', 'compose.recovery.yaml', 'caddy']) {
    assert.ok(binds.some((mount) => mount.source.includes(file)), 'configuration backup must mount ' + file);
  }
  assert.ok(binds.every((mount) => mount.target !== '/run/secrets'));
  assert.deepEqual(serviceSecrets(backup), ['age_recipients']);
  assert.deepEqual(serviceSecrets(restore), ['age_recipients', 'age_identity']);
  assert.match(restore, /target: \/staging/);
  assert.match(restore, /^    network_mode: none$/m);
  assert.doesNotMatch(backup, /db_root_password|auth_password|session_secret|age_identity|docker\.sock/);
});

test('all component services use an opt-in non-root and isolated maintenance contract', () => {
  for (const name of [
    'caddy-data-backup', 'caddy-config-backup', 'caddy-data-restore', 'caddy-config-restore',
    'runtime-secrets-backup', 'runtime-secrets-restore', 'runtime-config-backup', 'runtime-config-restore',
  ]) {
    const service = serviceBlock(recoveryCompose, name);
    assert.match(service, /^    profiles: \["component-(?:backup|restore)"\]$/m);
    assert.match(service, /folio-maintenance:local/);
    assert.match(service, /docker-component-maintenance/);
    assert.match(service, /^    network_mode: none$/m);
    assert.match(service, /^    read_only: true$/m);
    assert.match(service, /tmpfs:\s*\n\s+- \/tmp:rw,noexec,nosuid,nodev,size=16m/);
    assert.match(service, /cap_drop:\s*\n\s+- ALL/);
    assert.match(service, /no-new-privileges:true/);
    assert.match(service, /target: \/maintenance\.lock/);
    assert.doesNotMatch(service, /docker\.sock|privileged: true|network_mode: host|pid: host/);
  }
});

test('component helper uses a separate archive directory and a single shared lock file', () => {
  const script = read('scripts/docker-component-maintenance.sh');
  assert.match(script, /LOCK_FILE="\$FOLIO_MAINTENANCE_LOCK_FILE"/);
  assert.match(script, /exec \{MAINTENANCE_LOCK_FD\}>>"\$LOCK_FILE"/);
  assert.match(script, /flock -n/);
  assert.match(script, /member != "\." &&/);
  assert.match(script, /LAST_COMPONENT_ARCHIVE="\$archive"/);
  assert.match(script, /FOLIO_COMPONENT_SOURCE_DIR/);
  assert.match(script, /MAX_COMPONENT_ARCHIVE_BYTES=4294967296/);
  assert.match(script, /MAX_COMPONENT_MEMBER_COUNT=20000/);
  assert.match(script, /MAX_COMPONENT_PAYLOAD_BYTES=8589934592/);
  assert.ok(script.includes('[[ -z "${seen[$canonical]+present}" ]]'));
  assert.equal(script.includes('\\${seen'), false);
  assert.doesNotMatch(script, /STATE_DIR|\.folio-state|docker\.sock|docker\s+(?:compose|run|exec)/);
});

test('read-only component archive mounts remain usable for verify and staging restore', () => {
  const script = read('scripts/docker-component-maintenance.sh');
  assert.ok(script.includes('local require_write="${1:-false}"'));
  assert.ok(script.includes('[[ -d "$BACKUP_DIR" && -r "$BACKUP_DIR" && -x "$BACKUP_DIR" ]]'));
  assert.ok(script.includes('if [[ "$require_write" == "true" && ! -w "$BACKUP_DIR" ]]'));
  assert.ok(script.includes('prepare_backup_storage "${1:-false}"'));
  const backupBlock = script.slice(script.indexOf('    backup)'), script.indexOf('    verify)'));
  const verifyBlock = script.slice(script.indexOf('    verify)'), script.indexOf('    restore)'));
  const restoreBlock = script.slice(script.indexOf('    restore)'), script.indexOf('    *)'));
  assert.ok(backupBlock.includes('acquire_maintenance_lock true'));
  assert.ok(verifyBlock.includes('acquire_maintenance_lock'));
  assert.ok(restoreBlock.includes('if [[ "$COMPONENT" == "caddy-data"'));
  assert.ok(restoreBlock.includes('acquire_maintenance_lock true'));
  assert.ok(restoreBlock.includes('acquire_maintenance_lock'));
});

test('runtime config export refuses known secret-bearing environment variable names', () => {
  const script = read('scripts/docker-component-maintenance.sh');
  assert.match(script, /DB_PASSWORD\\|DB_ROOT_PASSWORD\\|MARIADB_ROOT_PASSWORD\\|AUTH_PASSWORD\\|SESSION_SECRET\\|SIGNING_KEY\\|ENCRYPTION_KEY/);
  assert.ok(script.includes('[A-Z][A-Z0-9_]*_(PASSWORD|PASSWD|SECRET(_KEY)?|TOKEN|API_KEY|PRIVATE_KEY|ACCESS_KEY(_ID)?|CREDENTIAL|BEARER|ENCRYPTION_KEY|SIGNING_KEY)'));
  assert.match(script, /grep_status=\$\?/);
  assert.match(script, /grep_status == 1/);
});

test('runtime config secret scan permits path variables but rejects credential assignments', () => {
  const script = read('scripts/docker-component-maintenance.sh');
  const pattern = script.match(/grep -Eiq '([^']+)' "\$SOURCE_DIR\/\.env"/)?.[1];
  assert.ok(pattern, 'runtime config backup must have an explicit secret assignment scan');
  const secretAssignment = new RegExp(pattern.replaceAll('[[:space:]]', '\\s'));
  assert.equal(secretAssignment.test('FOLIO_SECRETS_PATH=./secrets'), false);
  assert.equal(secretAssignment.test('FOLIO_AGE_IDENTITY_PATH=./keys/age-identity.txt'), false);
  assert.equal(secretAssignment.test('DB_PASSWORD=redacted'), true);
  assert.equal(secretAssignment.test('OAUTH_CLIENT_SECRET=redacted'), true);
  assert.equal(secretAssignment.test('THIRD_PARTY_API_KEY=redacted'), true);
  assert.equal(secretAssignment.test('DB_PASSWORD = redacted'), true);
  assert.equal(secretAssignment.test('OAUTH_CLIENT_SECRET    = redacted'), true);
  assert.equal(secretAssignment.test('export THIRD_PARTY_API_KEY = redacted'), true);
  assert.equal(secretAssignment.test('AWS_ACCESS_KEY_ID=redacted'), true);
  assert.equal(secretAssignment.test('SIGNING_KEY=redacted'), true);
  assert.equal(secretAssignment.test('S3_SECRET_KEY=redacted'), true);
});

test('Caddy data verification requires private keys to remain owner-only', () => {
  const script = read('scripts/docker-component-maintenance.sh');
  assert.match(script, /Caddy private-key files must be owner-only/);
  assert.ok(script.includes('member ~ /(^|\\/)[^\\/]+\\.key$/'));
  assert.ok(script.includes('substr(mode, 5, 3) != "---"'));
  assert.ok(script.includes('substr(mode, 8, 3) != "---"'));
  assert.ok(script.includes('group/other permissions are not allowed'));
  assert.ok(script.includes('find "$SOURCE_DIR/caddy" -mindepth 1 -printf'));
  assert.ok(script.includes('--no-recursion --null --files-from=-'));
  assert.ok(script.includes("stat -c '%A %u:%g %a' -- \"$SOURCE_DIR/caddy\""));
  assert.ok(script.includes('local state_dir=/target/caddy'));
  assert.ok(script.includes('find "$state_dir" -mindepth 1 -maxdepth 1 -exec rm -rf -- {} +'));
  assert.ok(script.includes('--no-same-owner'));
  assert.ok(script.includes('member !~ /^caddy\\//'));
  assert.ok(script.includes('owner[1] != expected_uid || owner[2] != expected_gid'));
  assert.ok(script.includes('count == 0 && component != "caddy-data" && component != "caddy-config"'));

  assert.ok(script.includes('Caddy data extended ACLs are not supported'));
  assert.ok(script.includes('group/other permissions'));
});

test('component archives use post-quantum encryption and validate before replacing a Caddy volume', () => {
  const script = read('scripts/docker-component-maintenance.sh');
  for (const pattern of [
    /set -Eeuo pipefail/,
    /AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT/,
    /age\s+-R/,
    /age\s+-d\s+-i/,
    /sha256sum/,
    /tar\s+.*--numeric-owner/,
    /--acls/,
    /--xattrs/,
    /--quoting-style=escape/,
    /--replace-component/,
    /pre-restore/,
    /Caddy component restore failed/,
    /automatic rollback failed/,
    /The Docker-managed Caddy storage directory is unavailable/,
    /return 1/,
    /secret entries must be regular files/,
    /runtime configuration entries must be regular files/,
    /The staged runtime configuration set is incomplete/,
  ]) assert.match(script, pattern);
  assert.doesNotMatch(script, /docker\.sock|docker\s+(?:compose|run|exec)|network_mode: host/);
});

test('database maintenance grants component services only the shared lock file', () => {
  for (const file of ['scripts/docker-db-maintenance.sh', 'scripts/docker-db-scheduler.sh']) {
    const script = read(file);
    assert.match(script, /chmod 660 -- "\$(?:lock_file|file)"/);
  }
});

test('the maintenance image includes archive validation and metadata tools', () => {
  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /tar --version/);
  assert.match(dockerfile, /age --version.*v1\.4\.0/);
  assert.match(dockerfile, /sha256sum/);
  assert.match(dockerfile, /for tool in .* find cmp awk sed grep date stat wc sort tr;/);
  assert.match(dockerfile, /--acls/);
  assert.match(dockerfile, /--xattrs/);
});

test('plaintext recovery staging is ignored by Git and Docker build context', () => {
  assert.match(read('.gitignore'), /^\/recovery-staging\/$/m);
  assert.match(read('.dockerignore'), /^\/recovery-staging\/$/m);
});

test('component recovery workflow locates each archive in the matching folder', () => {
  const workflow = read('.github/workflows/runtime-smoke.yml');
  assert.match(workflow, /find "\$caddy_data_dir".*-name 'folio-caddy-data-manual-\*\.tar\.age'/);
  assert.match(workflow, /find "\$caddy_config_dir".*-name 'folio-caddy-config-manual-\*\.tar\.age'/);
  assert.match(workflow, /find "\$secrets_dir".*-name 'folio-runtime-secrets-manual-\*\.tar\.age'/);
  assert.match(workflow, /find "\$config_dir".*-name 'folio-runtime-config-manual-\*\.tar\.age'/);
  assert.doesNotMatch(workflow, /manual-\*'\.tar\.age'/);
  assert.match(workflow, /folio-caddy-data-pre-restore-\*\.tar\.age/);
  assert.match(workflow, /folio-caddy-config-pre-restore-\*\.tar\.age/);
  assert.match(workflow, /folio-recovery-rollback-marker/);
  assert.match(workflow, /folio-recovery-partial-marker/);
  assert.ok(workflow.includes('folio-tar-fault/tar'));
  assert.match(workflow, /chmod 640 \/target\/caddy\/pki\/authorities\/local\/root\.key/);
  assert.match(workflow, /chmod 755 "\$RUNNER_TEMP\/folio-tar-fault\/tar"/);
  assert.match(workflow, /rollback-attempted/);
});

test('component recovery instructions keep secrets and Caddy CA keys protected', () => {
  const guide = read('docs/deployment/docker.md');
  assert.match(guide, /Caddy component backup and restore/);
  assert.match(guide, /runtime-secrets/);
  assert.match(guide, /runtime-config/);
  assert.match(guide, /root\.key/);
  assert.match(guide, /FOLIO_RECOVERY_STAGING_PATH/);
  assert.match(guide, /public\/LAN ingress disabled/i);
  assert.match(guide, /Preserve the user's opt-in state/);
  assert.match(guide, /caddy_was_running/);
  assert.match(guide, /BACKUP_GID=.*FOLIO_BACKUP_GID/);
  assert.match(guide, /trap restore_caddy_state EXIT/);
  assert.match(guide, /Snapshot Caddy's mutable volumes only when ingress was already enabled/);
  assert.match(guide, /larger than 4 GiB.*larger than 8 GiB.*more than 20,000 members/);
  assert.match(guide, /group\/other permissions/);
  assert.match(guide, /rollback from the encrypted pre-restore archive/);
  assert.match(guide, /docker compose --profile ingress create --no-deps caddy/);
  assert.match(guide, /verify it is not running before restoration/i);
  assert.match(guide, /archive folder read-only/);
  assert.match(guide, /shared lock file remains writable/);
});
