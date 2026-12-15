import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { lstat, mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { createBackupManager } from '../src/backups/backup-manager.ts';
import { createBackupManagerHttpServer } from '../src/backups/backup-manager-http.ts';
import { safeMaintenanceFailureMessage } from '../src/backups/safe-maintenance-error.ts';

const execFileAsync = promisify(execFile);
const BACKUP_DIR = path.resolve(process.env.FOLIO_BACKUP_DIR ?? '/backups');
const STATE_DIR = path.resolve(process.env.FOLIO_MANAGER_STATE_DIR ?? path.join(BACKUP_DIR, '.folio-state', 'manager'));
const PACKAGE_DIR = path.resolve(process.env.FOLIO_RECOVERY_PACKAGE_DIR ?? path.join(BACKUP_DIR, 'recovery-sets'));
const DATABASE_DIR = path.resolve(process.env.FOLIO_RECOVERY_DATABASE_DIR ?? BACKUP_DIR);
const COMPONENT_ROOT = path.resolve(process.env.FOLIO_RECOVERY_COMPONENT_ROOT ?? path.join(BACKUP_DIR, 'components'));
const MAINTENANCE_LOCK_FILE = path.resolve(process.env.FOLIO_MAINTENANCE_LOCK_FILE ?? path.join(BACKUP_DIR, '.folio-state', 'maintenance.lock'));
const TOKEN_FILE = process.env.FOLIO_BACKUP_MANAGER_TOKEN_FILE ?? '';
const VERIFIER_TOKEN_FILE = process.env.FOLIO_BACKUP_VERIFIER_TOKEN_FILE ?? '';
const ROOT_PASSWORD_FILE = process.env.MARIADB_ROOT_PASSWORD_FILE ?? '';
const RECIPIENTS_FILE = process.env.FOLIO_AGE_RECIPIENTS_FILE ?? '';
const PORT = Number(process.env.PORT ?? 5058);
const DATABASE_NAME = process.env.MARIADB_DATABASE ?? '';

async function readSingleLineSecret(filePath: string, name: string): Promise<string> {
  if (!filePath) throw new Error(name + ' is required.');
  const fileStat = await lstat(filePath);
  if (!fileStat.isFile() || fileStat.isSymbolicLink() || fileStat.size < 32 || fileStat.size > 4096) {
    throw new Error(name + ' must be a regular, bounded secret file.');
  }
  const value = (await readFile(filePath, 'utf8')).replace(/\r?\n$/, '');
  if (!value || value.includes('\n') || value.includes('\r')) throw new Error(name + ' must contain exactly one line.');
  return value;
}

async function validateRecipientsFile(filePath: string): Promise<void> {
  if (!filePath) throw new Error('FOLIO_AGE_RECIPIENTS_FILE is required.');
  const fileStat = await lstat(filePath);
  if (!fileStat.isFile() || fileStat.isSymbolicLink() || fileStat.size < 1 || fileStat.size > 32 * 1024) {
    throw new Error('FOLIO_AGE_RECIPIENTS_FILE must be a regular, bounded public-recipient file.');
  }
  await readFile(filePath, 'utf8');
}

async function runScript(scriptPath: string, args: string[], env: NodeJS.ProcessEnv): Promise<string> {
  try {
    const result = await execFileAsync('/bin/bash', [scriptPath, ...args], {
      env,
      cwd: '/app',
      timeout: 30 * 60 * 1000,
      maxBuffer: 2 * 1024 * 1024,
      encoding: 'utf8',
    });
    return result.stdout;
  } catch (error) {
    throw new Error(safeMaintenanceFailureMessage(error));
  }
}

async function createEncryptedPackage(origin: 'manual' | 'scheduled') {
  const baseEnv: NodeJS.ProcessEnv = {
    ...process.env,
    DB_HOST: process.env.DB_HOST ?? 'db',
    DB_PORT: process.env.DB_PORT ?? '3306',
    MARIADB_DATABASE: DATABASE_NAME,
    MARIADB_ROOT_PASSWORD_FILE: ROOT_PASSWORD_FILE,
    FOLIO_AGE_RECIPIENTS_FILE: RECIPIENTS_FILE,
    FOLIO_BACKUP_DIR: BACKUP_DIR,
    FOLIO_RECOVERY_DATABASE_DIR: DATABASE_DIR,
    FOLIO_RECOVERY_COMPONENT_ROOT: COMPONENT_ROOT,
    FOLIO_RECOVERY_PACKAGE_DIR: PACKAGE_DIR,
    FOLIO_MAINTENANCE_LOCK_FILE: path.join(BACKUP_DIR, '.folio-state', 'maintenance.lock'),
    FOLIO_DATABASE_NAME: DATABASE_NAME,
    FOLIO_SOURCE_REVISION: process.env.FOLIO_SOURCE_REVISION ?? '',
    FOLIO_VERSION: process.env.FOLIO_VERSION ?? '',
    FOLIO_PACKAGE_JSON: '/app/package.json',
    FOLIO_LIBRARY_MOUNT_ID: process.env.FOLIO_LIBRARY_MOUNT_ID ?? '',
    FOLIO_LIBRARY_BACKUP_REFERENCE: process.env.FOLIO_LIBRARY_BACKUP_REFERENCE ?? '',
    FOLIO_INGRESS_ENABLED: process.env.FOLIO_INGRESS_ENABLED ?? '',
    FOLIO_IMAGE_DIGEST: process.env.FOLIO_IMAGE_DIGEST ?? '',
    FOLIO_BACKUP_ORIGIN: origin,
    FOLIO_RECOVERY_ORIGIN: origin,
  };
  delete baseEnv.AGE_IDENTITY_FILE;
  delete baseEnv.FOLIO_AGE_IDENTITY_FILE;
  delete baseEnv.FOLIO_BACKUP_VERIFIER_TOKEN_FILE;

  const backupOutput = await runScript('/usr/local/bin/folio-db-maintenance', ['backup'], baseEnv);
  const archiveMatch = backupOutput.match(/Encrypted database backup created: \/backups\/(folio-db-[A-Za-z0-9._-]+\.sql\.gz\.age)/);
  if (!archiveMatch?.[1]) throw new Error('The database backup did not publish a recognized encrypted archive.');
  const archiveName = archiveMatch[1];

  const packageOutput = await runScript('/usr/local/bin/folio-recovery-set', [
    'create', '--scope', 'database', '--database', archiveName,
  ], baseEnv);
  const packageMatch = packageOutput.match(/Created database package: ([0-9a-f-]{36}\/folio-database-[0-9a-f-]{36}\.folio-backup)/);
  const idMatch = packageOutput.match(/Backup-set ID: ([0-9a-f-]{36})/);
  if (!packageMatch?.[1] || !idMatch?.[1]) throw new Error('The recovery-set packager did not return a valid package identity.');
  const backupSetId = idMatch[1];
  const packageFileName = packageMatch[1].split('/')[1] ?? '';
  const packagePath = path.join(PACKAGE_DIR, backupSetId, packageFileName);
  const fileStat = await stat(packagePath);
  if (!fileStat.isFile() || fileStat.size < 1 || fileStat.size > 16 * 1024 * 1024 * 1024) {
    throw new Error('The portable recovery package has an invalid size.');
  }
  const [manifestResult, manifestDigestResult] = await Promise.all([
    execFileAsync('tar', ['-xOf', packagePath, 'manifest.json'], {
      cwd: '/app',
      timeout: 30_000,
      maxBuffer: 128 * 1024,
      encoding: 'utf8',
    }),
    execFileAsync('tar', ['-xOf', packagePath, 'manifest.sha256'], {
      cwd: '/app',
      timeout: 30_000,
      maxBuffer: 256,
      encoding: 'utf8',
    }),
  ]);
  const manifestSha256 = createHash('sha256').update(manifestResult.stdout).digest('hex');
  if (manifestDigestResult.stdout.trim() !== manifestSha256) {
    throw new Error('The portable package manifest digest did not match its sidecar.');
  }
  return {
    manifest: JSON.parse(manifestResult.stdout) as unknown,
    manifestSha256,
    packageFileName,
    packageSizeBytes: fileStat.size,
  };
}

async function main(): Promise<void> {
  if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw new Error('PORT is invalid.');
  if (!/^[A-Za-z0-9_]{1,64}$/.test(DATABASE_NAME)) throw new Error('MARIADB_DATABASE is invalid.');
  const [token, verifierToken, rootPassword] = await Promise.all([
    readSingleLineSecret(TOKEN_FILE, 'FOLIO_BACKUP_MANAGER_TOKEN_FILE'),
    readSingleLineSecret(VERIFIER_TOKEN_FILE, 'FOLIO_BACKUP_VERIFIER_TOKEN_FILE'),
    readSingleLineSecret(ROOT_PASSWORD_FILE, 'MARIADB_ROOT_PASSWORD_FILE'),
  ]);
  if (!rootPassword) throw new Error('The DB maintenance credential is empty.');
  await validateRecipientsFile(RECIPIENTS_FILE);
  if (!/^[a-f0-9]{40}$/.test(process.env.FOLIO_SOURCE_REVISION ?? '')) throw new Error('FOLIO_SOURCE_REVISION must be explicitly configured.');
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(process.env.FOLIO_LIBRARY_MOUNT_ID ?? '')) throw new Error('FOLIO_LIBRARY_MOUNT_ID must be explicitly configured.');
  if (process.env.FOLIO_INGRESS_ENABLED !== 'true' && process.env.FOLIO_INGRESS_ENABLED !== 'false') {
    throw new Error('FOLIO_INGRESS_ENABLED must be explicitly configured.');
  }
  await mkdir(STATE_DIR, { recursive: true, mode: 0o700 });
  await mkdir(PACKAGE_DIR, { recursive: true, mode: 0o700 });
  await mkdir(COMPONENT_ROOT, { recursive: true, mode: 0o700 });

  const manager = await createBackupManager({
    stateDirectory: STATE_DIR,
    packageDirectory: PACKAGE_DIR,
    maintenanceLockFile: MAINTENANCE_LOCK_FILE,
    createBackup: createEncryptedPackage,
  });
  const server = createBackupManagerHttpServer({
    manager,
    token,
    verifier: {
      token: verifierToken,
      listPendingBackupIds: () => manager.listPendingScheduledVerificationIds(),
      recordReceipt: (backupId, receipt) => manager.recordVerificationReceipt(backupId, receipt),
    },
  });
  server.listen(PORT, '0.0.0.0', () => {
    console.log("Folio backup manager is listening on internal port " + PORT + ".");
  });

  let scheduledRun: Promise<void> | null = null;
  const checkScheduledBackup = () => {
    if (scheduledRun) return;
    scheduledRun = manager.runScheduledBackupIfDue()
      .then(() => manager.waitForIdle())
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : 'unknown manager error';
        console.error('Scheduled backup check failed:', message.slice(0, 500));
      })
      .finally(() => { scheduledRun = null; });
  };
  const interval = setInterval(checkScheduledBackup, 60_000);
  checkScheduledBackup();
  interval.unref();

  const shutdown = () => {
    clearInterval(interval);
    server.close();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown startup error';
  console.error('Folio backup manager could not start:', message.slice(0, 1000));
  process.exitCode = 1;
});
