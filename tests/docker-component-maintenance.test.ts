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
    const source = block.match(/^\s+source: (.+)$/m)?.[1];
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

test('Caddy backup and restore use one exact named volume and a separate component archive folder', () => {
  for (const [component, volume] of [['data', 'caddy-data'], ['config', 'caddy-config']] as const) {
    const backup = serviceBlock(recoveryCompose, 'caddy-' + component + '-backup');
    const restore = serviceBlock(recoveryCompose, 'caddy-' + component + '-restore');

    assert.deepEqual(namedVolumeMounts(backup), [{ source: volume, target: '/source', readOnly: true }]);
    assert.deepEqual(namedVolumeMounts(restore), [{ source: volume, target: '/target', readOnly: false }]);
    for (const service of [backup, restore]) {
      const binds = bindMounts(service);
      assert.ok(binds.some((mount) => mount.target === '/backups' && mount.source.includes('FOLIO_COMPONENT_BACKUP_PATH')));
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

test('runtime secret export and restore keep the private identity out of the exporter and live secret folder', () => {
  const backup = serviceBlock(recoveryCompose, 'runtime-secrets-backup');
  const restore = serviceBlock(recoveryCompose, 'runtime-secrets-restore');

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

test('runtime configuration backup mounts only explicit non-secret deployment inputs', () => {
  const backup = serviceBlock(recoveryCompose, 'runtime-config-backup');
  const restore = serviceBlock(recoveryCompose, 'runtime-config-restore');
  const binds = bindMounts(backup);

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
  assert.doesNotMatch(script, /STATE_DIR|\.folio-state|docker\.sock|docker\s+(?:compose|run|exec)/);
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

test('component recovery instructions keep secrets and Caddy CA keys protected', () => {
  const guide = read('docs/deployment/docker.md');
  assert.match(guide, /Caddy component backup and restore/);
  assert.match(guide, /runtime-secrets/);
  assert.match(guide, /runtime-config/);
  assert.match(guide, /root\.key/);
  assert.match(guide, /FOLIO_RECOVERY_STAGING_PATH/);
  assert.match(guide, /public\/LAN ingress disabled/i);
});
