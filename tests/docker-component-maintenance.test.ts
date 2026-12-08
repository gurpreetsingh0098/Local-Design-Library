import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

function serviceBlock(compose: string, name: string): string {
  const marker = '  ' + name + ':\\n';
  const start = compose.indexOf(marker);
  assert.notEqual(start, -1, 'Compose service ' + name + ' must exist');
  const rest = compose.slice(start + marker.length);
  const boundaries = [
    rest.search(/^  [a-z][a-z0-9_-]*:\\s*$/m),
    rest.search(/^[a-z][a-z0-9_-]*:\\s*$/m),
  ].filter((index) => index >= 0).sort((left, right) => left - right);
  return rest.slice(0, boundaries[0] ?? rest.length);
}

function serviceSecrets(service: string): string[] {
  const match = service.match(/^    secrets:\\n((?:      - [a-z][a-z0-9_-]*\\n?)+)/m);
  return match?.[1].match(/^      - ([a-z][a-z0-9_-]*)$/gm)?.map((line) => line.trim().slice(2)) ?? [];
}

function volumeMounts(service: string): Array<{ source: string; target: string; readOnly: boolean }> {
  const mounts: Array<{ source: string; target: string; readOnly: boolean }> = [];
  const lines = service.split('\\n');
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index]?.trim() !== '- type: volume') continue;
    const block = lines.slice(index, index + 5).join('\\n');
    const source = block.match(/^\\s+source: ([a-z][a-z0-9_-]*)$/m)?.[1];
    const target = block.match(/^\\s+target: (\\/[^\\s]+)$/m)?.[1];
    const readOnly = /^\\s+read_only: true$/m.test(block);
    assert.ok(source && target, 'volume mounts must name a source and target');
    mounts.push({ source, target, readOnly });
  }
  return mounts;
}

const recoveryCompose = read('compose.recovery.yaml');

test('Caddy component backup and restore are split into exact-volume one-shot services', () => {
  for (const [component, volume] of [['data', 'caddy-data'], ['config', 'caddy-config']] as const) {
    const backup = serviceBlock(recoveryCompose, 'caddy-' + component + '-backup');
    const restore = serviceBlock(recoveryCompose, 'caddy-' + component + '-restore');

    assert.deepEqual(volumeMounts(backup), [{ source: volume, target: '/source', readOnly: true }]);
    assert.deepEqual(volumeMounts(restore), [{ source: volume, target: '/target', readOnly: false }]);
    for (const service of [backup, restore]) {
      assert.match(service, /^    network_mode: none$/m);
      assert.match(service, /^    user: "10001:10001"$/m);
      assert.match(service, /^    read_only: true$/m);
      assert.match(service, /- /);
      assert.match(service, /cap_drop:\\s*\\n\\s+- ALL/);
      assert.match(service, /no-new-privileges:true/);
      assert.doesNotMatch(service, /docker\\.sock|privileged: true|network_mode: host|pid: host|folio-db-data|folio-app-data|\\/library/);
    }
    assert.deepEqual(serviceSecrets(backup), ['age_recipients']);
    assert.deepEqual(serviceSecrets(restore), ['age_recipients', 'age_identity']);
    assert.match(backup, /target: \\/backups/);
    assert.match(restore, /target: \\/backups/);
  }
});

test('runtime secret export receives exactly the six service credentials and public recipients', () => {
  const backup = serviceBlock(recoveryCompose, 'runtime-secrets-backup');
  const restore = serviceBlock(recoveryCompose, 'runtime-secrets-restore');

  assert.deepEqual(serviceSecrets(backup), [
    'db_password',
    'db_worker_password',
    'db_migrator_password',
    'db_root_password',
    'auth_password',
    'session_secret',
    'age_recipients',
  ]);
  assert.deepEqual(serviceSecrets(restore), ['age_recipients', 'age_identity']);
  assert.match(backup, /^    network_mode: none$/m);
  assert.match(restore, /^    network_mode: none$/m);
  assert.match(restore, /target: \\/staging/);
  assert.doesNotMatch(restore, /target: \\/run\\/secrets|db_root_password|auth_password|session_secret/);
  assert.doesNotMatch(backup, /age_identity|AGE_IDENTITY_FILE|docker\\.sock|network_mode: host/);
});

test('runtime configuration recovery contains only explicit non-secret configuration inputs', () => {
  const backup = serviceBlock(recoveryCompose, 'runtime-config-backup');
  const restore = serviceBlock(recoveryCompose, 'runtime-config-restore');

  for (const file of ['.env', 'compose.yaml', 'compose.recovery.yaml']) {
    assert.ok(backup.includes(file), 'configuration backup must include ' + file);
  }
  assert.match(backup, /source: \.\\.env|source: \.\\/.env/);
  assert.match(backup, /target: \\/source/);
  assert.match(backup, /read_only: true/);
  assert.deepEqual(serviceSecrets(backup), ['age_recipients']);
  assert.deepEqual(serviceSecrets(restore), ['age_recipients', 'age_identity']);
  assert.match(restore, /target: \\/staging/);
  assert.match(restore, /^    network_mode: none$/m);
  assert.doesNotMatch(backup, /db_root_password|auth_password|session_secret|age_identity|docker\\.sock/);
});

test('all component services use the shared non-root, isolated maintenance contract', () => {
  for (const name of [
    'caddy-data-backup',
    'caddy-config-backup',
    'caddy-data-restore',
    'caddy-config-restore',
    'runtime-secrets-backup',
    'runtime-secrets-restore',
    'runtime-config-backup',
    'runtime-config-restore',
  ]) {
    const service = serviceBlock(recoveryCompose, name);
    assert.match(service, /^    profiles: \\["component-(?:backup|restore)"\\]$/m);
    assert.match(service, /folio-maintenance:local/);
    assert.match(service, /docker-component-maintenance/);
    assert.match(service, /^    network_mode: none$/m);
    assert.match(service, /^    read_only: true$/m);
    assert.match(service, /tmpfs:\\s*\\n\\s+- \\/tmp:rw,noexec,nosuid,nodev,size=16m/);
    assert.match(service, /cap_drop:\\s*\\n\\s+- ALL/);
    assert.match(service, /no-new-privileges:true/);
    assert.doesNotMatch(service, /docker\\.sock|privileged: true|network_mode: host|pid: host/);
  }
});

test('the component helper encrypts archives, verifies them before restore and rolls back failed replacement', () => {
  const script = read('scripts/docker-component-maintenance.sh');

  for (const pattern of [
    /set -Eeuo pipefail/,
    /AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT/,
    /age\\s+-R/,
    /age\\s+-d\\s+-i/,
    /sha256sum/,
    /tar\\s+.*--numeric-owner/,
    /--acls/,
    /--xattrs/,
    /--quoting-style=escape/,
    /flock/,
    /maintenance\\.lock/,
    /--replace-component/,
    /safety_archive/,
    /automatic recovery also failed/,
    /\\.folio-state/,
    /\\.partial/,
  ]) {
    assert.match(script, pattern);
  }
  assert.doesNotMatch(script, /docker\\.sock|docker\\s+(?:compose|run|exec)|network_mode: host/);
});

test('the maintenance image includes the tools required for metadata-preserving component archives', () => {
  const dockerfile = read('Dockerfile');
  assert.match(dockerfile, /tar --version/);
  assert.match(dockerfile, /age --version.*v1\\.4\\.0/);
  assert.match(dockerfile, /sha256sum/);
});

test('component recovery instructions keep secrets and Caddy state separate and ingress disabled until restore checks pass', () => {
  const guide = read('docs/deployment/docker.md');
  assert.match(guide, /Caddy component backup and restore/);
  assert.match(guide, /runtime-secrets/);
  assert.match(guide, /runtime-config/);
  assert.match(guide, /root\\.key/);
  assert.match(guide, /FOLIO_RECOVERY_STAGING_PATH/);
  assert.match(guide, /public\\/LAN ingress remains disabled|public ingress remains disabled/i);
});
