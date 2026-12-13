import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const deployment = readFileSync(path.join(root, 'docs/deployment/docker.md'), 'utf8');

test('Docker operator guide explains all six file-backed secrets and their host permission limits', () => {
  for (const name of ['db_password', 'db_root_password', 'db_worker_password', 'db_migrator_password', 'auth_password', 'session_secret']) {
    assert.ok(deployment.includes(name), 'document the ' + name + ' file');
  }
  assert.match(deployment, /FOLIO_SECRETS_PATH/);
  assert.match(deployment, /not encrypted/i);
  assert.match(deployment, /chmod 640.*db_root_password/);
  assert.match(deployment, /root secret needed by the non-root one-shot provisioners/);
  assert.match(deployment, /NTFS ACL/i);
  assert.match(deployment, /### Worker and migrator database passwords/);
  assert.match(deployment, /--force-recreate provision-db-users migrate grant-db-users app worker/);
  assert.match(deployment, /Docker Desktop/i);
  assert.match(deployment, /does not.*NTFS ACL|not.*audit.*NTFS ACL|does not.*audit.*NTFS/i);
});


test('Docker operator guide documents the pinned Sigsum-verified maintenance image', () => {
  assert.match(deployment, /docker compose --profile maintenance build db-tools/);
  assert.match(deployment, /age v1\.4\.0/i);
  assert.match(deployment, /Sigsum/i);
  assert.match(deployment, /SHA-256/i);
  assert.match(deployment, /AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT/);
  assert.match(deployment, /private age identity.*restore helper|restore helper.*private age identity/i);
});

test('Docker operator guide documents safe database, sign-in and session-secret rotation', () => {
  assert.match(deployment, /## Secret rotation/);
  assert.match(deployment, /ALTER USER|update the MariaDB account/i);
  assert.match(deployment, /db_password/);
  assert.match(deployment, /session_secret/);
  assert.match(deployment, /invalidat(e|es).*session/i);
  assert.match(deployment, /rollback/i);
});

test('Docker operator guide documents additive PQ age-recipient rollover without stranding old archives', () => {
  assert.ok(deployment.includes('### Additive age-recipient rollover'));
  assert.ok(deployment.includes('AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT age -R'));
  assert.ok(deployment.includes('age-recipients-overlap.txt'));
  assert.ok(deployment.includes('age-identity-next.txt'));
  assert.match(deployment, /both the previous and replacement identity must decrypt/i);
  assert.match(deployment, /old-only ciphertext/i);
  assert.match(deployment, /eight-recipient limit/i);
  assert.match(deployment, /no automated archive re-encryption or deletion path/i);
  assert.match(deployment, /private age identity.*read-only/i);
  assert.match(deployment, /\*\*Rollback:\*\*/);
});

test('Docker operator guide documents the opt-in Caddy ingress and exact static IPv4 tuple', () => {
  assert.match(deployment, /## Optional Caddy ingress and TLS/);
  assert.match(deployment, /docker compose --profile ingress up -d/);
  assert.match(deployment, /FOLIO_PROXY_SUBNET=10\.255\.240\.0\/24/);
  assert.match(deployment, /FOLIO_PROXY_GATEWAY=10\.255\.240\.1/);
  assert.match(deployment, /FOLIO_PROXY_IP=10\.255\.240\.2/);
  assert.match(deployment, /FOLIO_APP_PROXY_IP=10\.255\.240\.3/);
  assert.match(deployment, /TRUST_PROXY=10\.255\.240\.2/);
  assert.match(deployment, /SESSION_COOKIE_SECURE=true/);
  assert.match(deployment, /loopback-only|127\.0\.0\.1/);
  assert.match(deployment, /\/29/);
});

test('Docker operator guide documents local CA trust without distributing the private key', () => {
  assert.match(deployment, /root\.crt/);
  assert.match(deployment, /certutil -hashfile/);
  assert.match(deployment, /sha256sum/);
  assert.match(deployment, /certutil -addstore/);
  assert.match(deployment, /skip_install_trust/);
  assert.match(deployment, /Never (?:copy|export|distribute).*root\.key/i);
});

test('Docker operator guide documents Caddy state recovery and public ACME prerequisites', () => {
  assert.match(deployment, /\/data/);
  assert.match(deployment, /\/config/);
  assert.match(deployment, /encrypted/i);
  assert.match(deployment, /public DNS/);
  assert.match(deployment, /firewall/);
  assert.match(deployment, /ACME/);
  assert.match(deployment, /Phase 4/);
});

test('Docker operator guide documents one-shot and host-scheduled database verification', () => {
  assert.match(deployment, /backup_manager_token/);
  assert.match(deployment, /backup_verifier_token/);
  assert.match(deployment, /two separate internal bearer tokens/);
  assert.match(deployment, /Automatic scheduled database package integrity verification/);
  assert.match(deployment, /ADR-004/);
  assert.match(deployment, /15 minutes/);
  assert.match(deployment, /Windows Docker Desktop/);
  assert.match(deployment, /systemd timer/);
  assert.match(deployment, /--profile backup-verification run --rm --no-deps backup-verifier BACKUP_SET_UUID/);
  assert.match(deployment, /same pending queue immediately/);
  assert.match(deployment, /--no-deps backup-verifier BACKUP_SET_UUID/i);
  assert.match(deployment, /Integrity.*Source provenance.*Restore test/s);
  assert.match(deployment, /read-only recovery-package mount/);
  assert.match(deployment, /no database credential, no database network, no Docker socket/);
  assert.match(deployment, /Folio recovery set/);
  assert.match(deployment, /runtime-config and runtime-secrets/);
  assert.match(deployment, /both Caddy data\/config components/);
  assert.match(deployment, /app-data.*not supported/is);
  assert.match(deployment, /--pending.*Database-only/s);
});


test('Docker operator guide documents coordinated Backup Manager token rotation and rollback', () => {
  assert.match(deployment, /Rotate Backup Manager bearer tokens/);
  assert.match(deployment, /backup_manager_token\.next/);
  assert.match(deployment, /backup_verifier_token\.next/);
  assert.match(deployment, /systemctl stop folio-backup-verification\.timer/);
  assert.match(deployment, /Disable-ScheduledTask/);
  assert.match(deployment, /already-running verifier invocation to finish/i);
  assert.match(deployment, /stop app backup-manager/);
  assert.match(deployment, /--force-recreate app backup-manager/);
  assert.match(deployment, /Enable-ScheduledTask/);
  assert.match(deployment, /\*\*Rollback:\*\*/);
  assert.match(deployment, /Age recipient\/identity rotation remains a separate recovery migration/);
});
