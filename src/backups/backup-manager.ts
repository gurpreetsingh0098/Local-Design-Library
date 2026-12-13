import { Buffer } from 'node:buffer';
import { createHash, randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { lstat, mkdir, open, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  BackupDetails,
  BackupDownload,
  BackupJob,
  BackupJobState,
  BackupManagementPort,
  BackupSchedule,
  BackupScheduleInput,
  BackupSummary,
  CreateBackupInput,
  RetentionPolicy,
  RetentionPreview,
  RetentionDeleteRequest,
  StagedBackup,
  StagedBackupUpload,
} from './backup-contracts.ts';
import type { BackupVerificationReceipt, BackupVerificationComponentEvidence } from './verification-evidence.ts';
import { validateBackupVerificationReceipt } from './verification-evidence.ts';
import {
  canTransitionBackupJob,
  normalizeBackupJobProgress,
  parseBackupId,
  parseBackupJobId,
  parseIdempotencyKey,
  validateBackupScheduleInput,
  validateBackupSummary,
  hasCompleteComponentInventory,
  validateRetentionPolicy,
  validateRetentionPreview,
} from './backup-contracts.ts';
import { validateRecoveryManifest } from './recovery-manifest.ts';
import { planRetention } from './backup-retention.ts';

const execFileAsync = promisify(execFile);

const MANAGER_STATE_VERSION = 1;
const MAX_MANAGER_STATE_BYTES = 4 * 1024 * 1024;
const MAX_BACKUPS = 1_000;
const MAX_JOBS = 200;
const MAX_PACKAGE_BYTES = 16 * 1024 * 1024 * 1024;
const PACKAGE_NAME_PATTERN = /^folio-(database|recovery-set)-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.folio-backup$/;
const BACKUP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_RECOVERY_EVIDENCE_BYTES = 16 * 1024;
const JOB_STATES = new Set<BackupJobState>(['queued', 'running', 'verifying', 'completed', 'failed', 'cancelled']);

export interface BackupPackageResult {
  manifest: unknown;
  packageFileName: string;
  packageSizeBytes: number;
  manifestSha256: string;
}

export interface BackupManagerOptions {
  /** Writable only by this manager service; persisted outside MariaDB. */
  stateDirectory: string;
  /** The manager-owned recovery package directory. Never mounted into the web app. */
  packageDirectory: string;
  /** The exact flock file shared with backup, component-maintenance and verifier operations. */
  maintenanceLockFile?: string;
  createBackup: (origin: 'manual' | 'scheduled') => Promise<BackupPackageResult>;
  now?: () => Date;
}

interface StoredComponentDigest {
  kind: BackupVerificationComponentEvidence['kind'];
  sizeBytes: number;
  sha256: string;
}

interface StoredBackupRecord {
  summary: BackupSummary;
  packageFileName: string;
  packageSha256?: string;
  manifestSha256?: string;
  componentDigests?: StoredComponentDigest[];
  verificationReceipt?: BackupVerificationReceipt;
}

interface RetentionDeleteJournal {
  schemaVersion: 1;
  backupId: string;
  scope: 'database' | 'recovery-set';
  packageFileName: string;
  packageSha256: string;
  manifestSha256: string;
  createdAtUtc: string;
  tombstoneDirectory: string;
}

interface StoredManagerState {
  version: 1;
  revision: number;
  schedule: BackupScheduleInput | null;
  backups: StoredBackupRecord[];
  jobs: BackupJob[];
  idempotency: Record<string, string>;
}


interface RecoveryPackageMember {
  name: string;
  sizeBytes: number;
}

async function readTarMember(packagePath: string, member: string, maximumBytes: number): Promise<Buffer> {
  const result = await execFileAsync('tar', ['-xOf', packagePath, member], {
    timeout: 30_000,
    maxBuffer: maximumBytes,
    encoding: 'buffer',
  });
  if (!Buffer.isBuffer(result.stdout) || result.stdout.length > maximumBytes) {
    throw new Error('The recovery package metadata exceeded its supported size.');
  }
  return result.stdout;
}

async function listRecoveryPackageMembers(packagePath: string): Promise<RecoveryPackageMember[]> {
  const result = await execFileAsync('tar', [
    '--list', '--verbose', '--numeric-owner', '--full-time', '--quoting-style=escape', '--file', packagePath,
  ], {
    timeout: 30_000,
    maxBuffer: 32 * 1024,
    encoding: 'utf8',
  });
  const lines = result.stdout.split('\n').filter(Boolean);
  if (lines.length < 3 || lines.length > 10) throw new Error('The recovery package inventory is outside its supported bounds.');

  const seen = new Set<string>();
  const members: RecoveryPackageMember[] = [];
  for (const line of lines) {
    const columns = line.trim().split(/\s+/);
    const mode = columns[0] ?? '';
    const sizeText = columns[2] ?? '';
    const name = columns[columns.length - 1] ?? '';
    if (!/^-[-rwx]{9}$/.test(mode)
      || !/^[0-9]+$/.test(sizeText)
      || !name
      || name.startsWith('/')
      || name.split('/').some((part) => part === '.' || part === '..' || part === '')
      || !/^(manifest\.json|manifest\.sha256|components\/(database|runtime-config|runtime-secrets|caddy-data|caddy-config|app-data)\/[a-z0-9][a-z0-9._-]{0,123}\.age)$/.test(name)
      || name.includes('..')
      || seen.has(name)) {
      throw new Error('The recovery package contains an unsafe, duplicate or unsupported member.');
    }
    const sizeBytes = Number(sizeText);
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_PACKAGE_BYTES) {
      throw new Error('A recovery package member has an invalid size.');
    }
    seen.add(name);
    members.push({ name, sizeBytes });
  }
  if (!seen.has('manifest.json') || !seen.has('manifest.sha256')
    || members.filter((member) => member.name.startsWith('components/')).length < 1) {
    throw new Error('The recovery package inventory is incomplete.');
  }
  return members;
}

async function hashTarMember(packagePath: string, member: string): Promise<{ sizeBytes: number; sha256: string }> {
  const child = spawn('tar', ['-xOf', packagePath, member], { stdio: ['ignore', 'pipe', 'ignore'] });
  const exited = new Promise<void>((resolve, reject) => {
    child.once('error', () => reject(new Error('The recovery component could not be read from the package.')));
    child.once('close', (code) => code === 0
      ? resolve()
      : reject(new Error('The recovery component could not be read from the package.')));
  });
  const hash = createHash('sha256');
  let sizeBytes = 0;
  try {
    for await (const chunk of child.stdout as Readable) {
      sizeBytes += chunk.length;
      if (!Number.isSafeInteger(sizeBytes) || sizeBytes > MAX_PACKAGE_BYTES) {
        child.kill('SIGKILL');
        throw new Error('The encrypted recovery component exceeds its supported size.');
      }
      hash.update(chunk);
    }
    await exited;
    return { sizeBytes, sha256: hash.digest('hex') };
  } catch {
    child.kill('SIGKILL');
    await exited.catch(() => {});
    throw new Error('The recovery component could not be read safely from the package.');
  }
}

function isRecoverySetEvidence(value: unknown, backupId: string, packageFileName: string): value is Record<string, unknown> {
  if (!isRecord(value) || Object.keys(value).sort().join(',') !== [
    'backupSetId', 'createdAtUtc', 'integrityState', 'manifestSha256', 'packageFilename',
    'packageSha256', 'packageSizeBytes', 'restoreTest', 'schemaVersion', 'sourceProvenance',
  ].sort().join(',')) return false;
  return value.schemaVersion === 1
    && value.backupSetId === backupId
    && value.packageFilename === packageFileName
    && validTimestamp(value.createdAtUtc)
    && typeof value.manifestSha256 === 'string' && /^[a-f0-9]{64}$/.test(value.manifestSha256)
    && typeof value.packageSha256 === 'string' && /^[a-f0-9]{64}$/.test(value.packageSha256)
    && typeof value.packageSizeBytes === 'number' && Number.isSafeInteger(value.packageSizeBytes)
    && value.packageSizeBytes > 0 && value.packageSizeBytes <= MAX_PACKAGE_BYTES
    && value.sourceProvenance === 'local-job'
    && value.integrityState === 'unchecked'
    && isRecord(value.restoreTest)
    && Object.keys(value.restoreTest).sort().join(',') === 'failureCode,lastTestedAtUtc,state'
    && value.restoreTest.state === 'not-tested'
    && value.restoreTest.lastTestedAtUtc === null
    && value.restoreTest.failureCode === null;
}

function isRetentionDeleteJournal(value: unknown, backupId: string): value is RetentionDeleteJournal {
  if (!isRecord(value)
    || Object.keys(value).sort().join(',') !== [
      'backupId', 'createdAtUtc', 'manifestSha256', 'packageFileName', 'packageSha256', 'schemaVersion', 'scope', 'tombstoneDirectory',
    ].sort().join(',')) return false;
  return value.schemaVersion === 1
    && value.backupId === backupId
    && (value.scope === 'database' || value.scope === 'recovery-set')
    && safePackageFileName(value.packageFileName, backupId, value.scope)
    && typeof value.packageSha256 === 'string'
    && /^[a-f0-9]{64}$/.test(value.packageSha256)
    && typeof value.manifestSha256 === 'string'
    && /^[a-f0-9]{64}$/.test(value.manifestSha256)
    && validTimestamp(value.createdAtUtc)
    && typeof value.tombstoneDirectory === 'string'
    && value.tombstoneDirectory.startsWith('.retention-delete-' + backupId + '-')
    && parseBackupId(value.tombstoneDirectory.slice(('.retention-delete-' + backupId + '-').length)) !== null;
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function safePackageFileName(value: unknown, backupId: string, scope: 'database' | 'recovery-set'): value is string {
  return typeof value === 'string'
    && PACKAGE_NAME_PATTERN.test(value)
    && value === `folio-${scope}-${backupId}.folio-backup`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, expectedKeys: readonly string[]): boolean {
  const actual = Object.keys(value).sort();
  const expected = [...expectedKeys].sort();
  return actual.length === expected.length && actual.every((key, index) => key === expected[index]);
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function validStoredComponentDigests(value: unknown): value is StoredComponentDigest[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) return false;
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry)
      || typeof entry.kind !== 'string'
      || !['database', 'runtime-config', 'runtime-secrets', 'caddy-data', 'caddy-config', 'app-data'].includes(entry.kind)
      || seen.has(entry.kind)
      || typeof entry.sizeBytes !== 'number'
      || !Number.isSafeInteger(entry.sizeBytes)
      || entry.sizeBytes <= 0
      || typeof entry.sha256 !== 'string'
      || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
      return false;
    }
    seen.add(entry.kind);
  }
  return true;
}

async function ensureRealDirectory(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new BackupManagerError('manager-unavailable', 'Backup manager storage is unavailable.');
  }
}

function validateStoredJob(value: unknown): value is BackupJob {
  if (!isRecord(value)) return false;
  return parseBackupJobId(value.id) !== null
    && value.operation === 'backup'
    && typeof value.state === 'string'
    && JOB_STATES.has(value.state as BackupJobState)
    && validTimestamp(value.createdAtUtc)
    && typeof value.phase === 'string'
    && value.phase.length > 0
    && isRecord(value.progress)
    && (value.progress.kind === 'indeterminate' || value.progress.kind === 'determinate');
}

function validateStoredState(value: unknown): value is StoredManagerState {
  if (!isRecord(value)
    || value.version !== MANAGER_STATE_VERSION
    || !Number.isSafeInteger(value.revision)
    || (value.revision as number) < 0
    || !Array.isArray(value.backups)
    || !Array.isArray(value.jobs)
    || !isRecord(value.idempotency)
    || !(value.schedule === null || isRecord(value.schedule))) {
    return false;
  }

  if (value.schedule !== null && !validateBackupScheduleInput(value.schedule).ok) return false;
  if (!value.backups.every((record) => {
    if (!isRecord(record)
      || !validateBackupSummary(record.summary).ok
      || typeof record.packageFileName !== 'string'
      || !safePackageFileName(record.packageFileName, String((record.summary as BackupSummary).id), (record.summary as BackupSummary).type)) {
      return false;
    }
    const hasDigestEvidence = record.packageSha256 !== undefined
      || record.manifestSha256 !== undefined
      || record.componentDigests !== undefined;
    if (hasDigestEvidence && (
      typeof record.packageSha256 !== 'string'
      || !/^[a-f0-9]{64}$/.test(record.packageSha256)
      || typeof record.manifestSha256 !== 'string'
      || !/^[a-f0-9]{64}$/.test(record.manifestSha256)
      || !validStoredComponentDigests(record.componentDigests)
    )) return false;
    const summary = record.summary as BackupSummary;
    if (record.verificationReceipt === undefined) {
      if (summary.integrityState === 'verified' || summary.integrityState === 'failed') return false;
    } else {
      const receipt = validateBackupVerificationReceipt(record.verificationReceipt);
      const componentDigests = record.componentDigests;
      if (!receipt.ok
        || !validStoredComponentDigests(componentDigests)
        || receipt.value.backupId !== summary.id
        || receipt.value.packageSha256 !== record.packageSha256
        || receipt.value.manifestSha256 !== record.manifestSha256
        || summary.integrityState !== receipt.value.result
        || summary.status !== receipt.value.result) {
        return false;
      }
      const expected = new Map(componentDigests.map((component) => [component.kind, component]));
      for (const component of receipt.value.components) {
        const storedComponent = expected.get(component.kind);
        if (!storedComponent
          || storedComponent.sizeBytes !== component.sizeBytes
          || storedComponent.sha256 !== component.sha256) {
          return false;
        }
      }
      if (receipt.value.result === 'verified' && (
        (summary.type !== 'database' && summary.type !== 'recovery-set')
        || summary.formatVersion !== 2
        || receipt.value.components.length !== expected.size
        || receipt.value.components.some((component) => !component.payloadVerified)
      )) return false;
    }
    return true;
  })) return false;
  if (!value.jobs.every(validateStoredJob)) return false;
  if (!Object.entries(value.idempotency).every(([key, jobId]) => (
    parseIdempotencyKey(key) !== null && parseBackupJobId(jobId) !== null
  ))) return false;
  return true;
}

export class BackupManager implements BackupManagementPort {
  private state: StoredManagerState;
  private readonly stateFile: string;
  private readonly now: () => Date;
  private mutationQueue: Promise<unknown> = Promise.resolve();
  private worker: Promise<void> | null = null;
  private recoverySetRefresh: Promise<void> | null = null;
  private readonly activeDownloads = new Map<BackupSummary['id'], number>();
  private readonly options: BackupManagerOptions;

  private constructor(
    options: BackupManagerOptions,
    state: StoredManagerState,
  ) {
    this.options = options;
    this.state = state;
    this.stateFile = path.join(options.stateDirectory, 'manager-state.json');
    this.now = options.now ?? (() => new Date());
  }

  static async create(options: BackupManagerOptions): Promise<BackupManager> {
    await ensureRealDirectory(options.stateDirectory);
    await ensureRealDirectory(options.packageDirectory);
    const stateFile = path.join(options.stateDirectory, 'manager-state.json');
    let state: StoredManagerState;
    try {
      const stat = await lstat(stateFile);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_MANAGER_STATE_BYTES) {
        throw new BackupManagerError('manager-unavailable', 'Backup manager state is unsafe or too large.');
      }
      const parsed: unknown = JSON.parse(await readFile(stateFile, 'utf8'));
      if (!validateStoredState(parsed)) {
        throw new BackupManagerError('manager-unavailable', 'Backup manager state is invalid.');
      }
      state = parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      state = {
        version: MANAGER_STATE_VERSION,
        revision: 0,
        schedule: null,
        backups: [],
        jobs: [],
        idempotency: {},
      };
    }

    const manager = new BackupManager(options, state);
    await manager.recoverPendingRetentionDeletes();
    await manager.recoverInterruptedJobs();
    const persistedState = await lstat(stateFile).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!persistedState) await manager.persist();
    return manager;
  }

  private serialized<T>(operation: () => Promise<T> | T): Promise<T> {
    const result = this.mutationQueue.then(operation, operation);
    this.mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private timestamp(): string {
    const value = this.now();
    if (!Number.isFinite(value.getTime())) {
      throw new BackupManagerError('manager-unavailable', 'The manager clock is unavailable.');
    }
    return value.toISOString();
  }

  private async withMaintenanceLock<T>(operation: () => Promise<T>): Promise<T> {
    const lockFile = this.options.maintenanceLockFile;
    if (!lockFile) {
      throw new BackupManagerError('operation-conflict', 'Safe retention deletion is unavailable because the shared maintenance lock is not configured.');
    }
    const lockStat = await lstat(lockFile).catch(() => null);
    if (!lockStat?.isFile() || lockStat.isSymbolicLink()) {
      throw new BackupManagerError('manager-unavailable', 'The shared maintenance lock file is missing or unsafe.');
    }

    const lockProgram = "process.stdout.write('FOLIO_LOCK_HELD'); process.stdin.resume(); process.stdin.on('end', () => process.exit(0));";
    const child = spawn('flock', ['-n', '-E', '75', lockFile, process.execPath, '-e', lockProgram], {
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let ready = false;
    const exit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });

    try {
      await new Promise<void>((resolve, reject) => {
        child.stdout?.setEncoding('utf8');
        child.stdout?.on('data', (chunk: string) => {
          if (chunk.includes('FOLIO_LOCK_HELD')) {
            ready = true;
            resolve();
          }
        });
        child.once('error', reject);
        child.once('close', (code) => {
          if (!ready) {
            reject(new BackupManagerError(
              code === 75 ? 'operation-conflict' : 'manager-unavailable',
              code === 75
                ? 'Another Folio backup, verification, packaging or restore operation is running.'
                : 'The shared maintenance lock could not be acquired.',
            ));
          }
        });
      });
    } catch (error) {
      child.stdin?.end();
      await exit.catch(() => {});
      throw error;
    }

    let result: T | undefined;
    let operationError: unknown;
    try {
      result = await operation();
    } catch (error) {
      operationError = error;
    }
    child.stdin?.end();
    const exited = await exit;
    if (exited.code !== 0 || exited.signal !== null) {
      if (operationError) throw operationError;
      throw new BackupManagerError('manager-unavailable', 'The shared maintenance lock was released unexpectedly.');
    }
    if (operationError) throw operationError;
    return result as T;
  }

  private async writeRetentionDeleteJournal(journal: RetentionDeleteJournal): Promise<string> {
    const filePath = path.join(this.options.stateDirectory, 'retention-delete-' + journal.backupId + '.json');
    const existing = await lstat(filePath).catch(() => null);
    if (existing) throw new BackupManagerError('operation-conflict', 'A retention transaction for this recovery point is already pending.');
    const temporary = path.join(this.options.stateDirectory, '.retention-delete-' + randomUUID() + '.tmp');
    try {
      await writeFile(temporary, JSON.stringify(journal), { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      const handle = await open(temporary, 'r');
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
      await rename(temporary, filePath);
      await syncDirectory(this.options.stateDirectory);
      return filePath;
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }

  private async recoverPendingRetentionDeletes(): Promise<void> {
    const entries = await readdir(this.options.stateDirectory, { withFileTypes: true });
    const journalNames = entries
      .filter((entry) => entry.name.startsWith('retention-delete-') && entry.name.endsWith('.json'))
      .map((entry) => entry.name);
    if (journalNames.length === 0) return;

    await this.withMaintenanceLock(async () => {
      await this.serialized(async () => {
        for (const journalName of journalNames) {
          const backupId = journalName.slice('retention-delete-'.length, -'.json'.length);
          const id = parseBackupId(backupId);
          if (!id) throw new BackupManagerError('manager-unavailable', 'A retention recovery journal has an invalid identifier.');
          const journalPath = path.join(this.options.stateDirectory, journalName);
          const journalStat = await lstat(journalPath);
          if (!journalStat.isFile() || journalStat.isSymbolicLink() || journalStat.size < 2 || journalStat.size > 4096) {
            throw new BackupManagerError('manager-unavailable', 'A retention recovery journal is unsafe.');
          }
          let journalValue: unknown;
          try {
            journalValue = JSON.parse(await readFile(journalPath, 'utf8'));
          } catch {
            throw new BackupManagerError('manager-unavailable', 'A retention recovery journal is malformed.');
          }
          if (!isRetentionDeleteJournal(journalValue, id)) {
            throw new BackupManagerError('manager-unavailable', 'A retention recovery journal failed validation.');
          }

          const originalPath = path.join(this.options.packageDirectory, id);
          const tombstonePath = path.join(this.options.packageDirectory, journalValue.tombstoneDirectory);
          const originalStat = await lstat(originalPath).catch(() => null);
          const tombstoneStat = await lstat(tombstonePath).catch(() => null);
          const indexed = this.state.backups.find((record) => record.summary.id === id);

          if (indexed) {
            if (indexed.packageSha256 !== journalValue.packageSha256
              || indexed.manifestSha256 !== journalValue.manifestSha256
              || indexed.summary.createdAtUtc !== journalValue.createdAtUtc
              || indexed.packageFileName !== journalValue.packageFileName
              || indexed.summary.type !== journalValue.scope) {
              throw new BackupManagerError('manager-unavailable', 'A retention journal does not match its durable recovery index record.');
            }
            if (originalStat && tombstoneStat) {
              throw new BackupManagerError('manager-unavailable', 'Both the original recovery package and its retention tombstone exist.');
            }
            if (originalStat) {
              if (!originalStat.isDirectory() || originalStat.isSymbolicLink()) {
                throw new BackupManagerError('manager-unavailable', 'The original recovery package directory is unsafe.');
              }
              await validatePortablePackageDirectory(
                originalPath, id, journalValue.scope, journalValue.packageFileName,
                journalValue.packageSha256, journalValue.manifestSha256, journalValue.createdAtUtc,
              );
            } else if (tombstoneStat) {
              if (!tombstoneStat.isDirectory() || tombstoneStat.isSymbolicLink()) {
                throw new BackupManagerError('manager-unavailable', 'An interrupted retention tombstone is unsafe.');
              }
              await validatePortablePackageDirectory(
                tombstonePath, id, journalValue.scope, journalValue.packageFileName,
                journalValue.packageSha256, journalValue.manifestSha256, journalValue.createdAtUtc,
              );
              await rename(tombstonePath, originalPath);
              await syncDirectory(this.options.packageDirectory);
            } else {
              throw new BackupManagerError('manager-unavailable', 'An interrupted retention transaction cannot restore its original package.');
            }
          } else {
            if (originalStat) {
              throw new BackupManagerError('manager-unavailable', 'A committed retention transaction unexpectedly has an original package directory.');
            }
            if (tombstoneStat) {
              if (!tombstoneStat.isDirectory() || tombstoneStat.isSymbolicLink()) {
                throw new BackupManagerError('manager-unavailable', 'A committed retention tombstone is unsafe.');
              }
              const remaining = await readdir(tombstonePath, { withFileTypes: true });
              const allowed = new Set([journalValue.packageFileName, journalValue.packageFileName + '.sha256', 'evidence.json']);
              if (remaining.some((entry) => !allowed.has(entry.name) || !entry.isFile() || entry.isSymbolicLink())) {
                throw new BackupManagerError('manager-unavailable', 'A committed retention tombstone contains unexpected files.');
              }
              const packagePath = path.join(tombstonePath, journalValue.packageFileName);
              const packageStat = await lstat(packagePath).catch(() => null);
              if (packageStat) {
                await validatePortablePackageDirectory(
                  tombstonePath, id, journalValue.scope, journalValue.packageFileName,
                  journalValue.packageSha256, journalValue.manifestSha256, journalValue.createdAtUtc,
                );
              }
              await rm(tombstonePath, { recursive: true, force: false });
              await syncDirectory(this.options.packageDirectory);
            }
          }
          await unlink(journalPath);
          await syncDirectory(this.options.stateDirectory);
        }
      });
    });
  }

  private async validateRecordForRetentionDeletion(record: StoredBackupRecord): Promise<string> {
    if (record.summary.status !== 'verified'
      || record.summary.integrityState !== 'verified'
      || !hasCompleteComponentInventory(record.summary)
      || !record.packageSha256
      || !record.manifestSha256
      || !record.componentDigests
      || !record.verificationReceipt) {
      throw new BackupManagerError('operation-conflict', 'Only complete integrity-verified recovery points can be deleted.');
    }
    const receipt = validateBackupVerificationReceipt(record.verificationReceipt);
    if (!receipt.ok || receipt.value.result !== 'verified'
      || receipt.value.packageSha256 !== record.packageSha256
      || receipt.value.manifestSha256 !== record.manifestSha256
      || receipt.value.components.length !== record.componentDigests.length
      || receipt.value.components.some((component) => {
        const stored = record.componentDigests?.find((candidate) => candidate.kind === component.kind);
        return !stored || component.payloadVerified !== true
          || stored.sizeBytes !== component.sizeBytes || stored.sha256 !== component.sha256;
      })) {
      throw new BackupManagerError('operation-conflict', 'Complete authenticated verification evidence is required before deletion.');
    }

    const directory = path.join(this.options.packageDirectory, record.summary.id);
    const package = await validatePortablePackageDirectory(
      directory,
      record.summary.id,
      record.summary.type,
      record.packageFileName,
      record.packageSha256,
      record.manifestSha256,
      record.summary.createdAtUtc,
    );
    if (package.packageSizeBytes !== record.summary.sizeBytes) {
      throw new BackupManagerError('operation-conflict', 'The recovery package size changed; retention was refused.');
    }
    return directory;
  }

  private async persist(): Promise<void> {
    this.state.revision += 1;
    const temporary = path.join(this.options.stateDirectory, `.manager-state-${randomUUID()}.tmp`);
    const contents = JSON.stringify(this.state);
    if (Buffer.byteLength(contents, 'utf8') > MAX_MANAGER_STATE_BYTES) {
      this.state.revision -= 1;
      throw new BackupManagerError('manager-unavailable', 'Backup manager state exceeded its safe size limit.');
    }

    try {
      await writeFile(temporary, contents, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      const handle = await open(temporary, 'r');
      await handle.sync();
      await handle.close();
      const existing = await lstat(this.stateFile).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (existing && (!existing.isFile() || existing.isSymbolicLink())) {
        throw new BackupManagerError('manager-unavailable', 'Backup manager state is unsafe.');
      }
      await rename(temporary, this.stateFile);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }

  private async enqueueBackup(
    idempotencyKey: string,
    origin: 'manual' | 'scheduled',
  ): Promise<BackupJob> {
    return this.serialized(async () => {
      const existingId = this.state.idempotency[idempotencyKey];
      if (existingId) {
        const existing = this.state.jobs.find((job) => job.id === existingId);
        if (existing) return clone(existing);
      }
      if (this.state.backups.length >= MAX_BACKUPS) {
        throw new BackupManagerError('operation-conflict', 'The recovery index is full; no backup was queued.');
      }

      const createdAtUtc = this.timestamp();
      const job: BackupJob = {
        id: randomUUID() as BackupJob['id'],
        operation: 'backup',
        origin,
        state: 'queued',
        createdAtUtc,
        phase: 'Queued for encrypted database backup',
        progress: normalizeBackupJobProgress('Queued for encrypted database backup'),
      };
      this.state.jobs.unshift(job);
      this.state.idempotency[idempotencyKey] = job.id;
      while (this.state.jobs.length > MAX_JOBS) {
        const removed = this.state.jobs.pop();
        if (removed) {
          for (const [key, value] of Object.entries(this.state.idempotency)) {
            if (value === removed.id) delete this.state.idempotency[key];
          }
        }
      }
      await this.persist();
      return clone(job);
    });
  }

  private startWorker(): void {
    if (this.worker) return;
    this.worker = this.drainQueue().finally(() => {
      this.worker = null;
      void this.serialized(() => this.state.jobs.some((job) => job.state === 'queued'))
        .then((queued) => { if (queued) this.startWorker(); });
    });
  }

  private async drainQueue(): Promise<void> {
    for (;;) {
      const job = await this.serialized(async () => {
        const queued = this.state.jobs.find((candidate) => candidate.state === 'queued');
        if (!queued) return null;
        if (!canTransitionBackupJob(queued.state, 'running')) {
          queued.state = 'failed';
          queued.finishedAtUtc = this.timestamp();
          queued.phase = 'Invalid backup job transition';
          queued.failureCode = 'operation-failed';
          await this.persist();
          return null;
        }
        queued.state = 'running';
        queued.startedAtUtc = this.timestamp();
        queued.phase = 'Creating encrypted database archive and portable package';
        queued.progress = normalizeBackupJobProgress(queued.phase);
        await this.persist();
        return clone(queued);
      });
      if (!job) return;

      try {
        const result = await this.options.createBackup(job.origin ?? 'manual');
        const manifestResult = validateRecoveryManifest(result.manifest);
        if (!manifestResult.ok) {
          throw new BackupManagerError('backup-failed', 'The created package manifest did not pass the canonical schema validator.');
        }
        const manifest = manifestResult.manifest;
        const id = parseBackupId(manifest.backupSetId);
        if (!id || !safePackageFileName(result.packageFileName, id, 'database')) {
          throw new BackupManagerError('backup-failed', 'The created package identity or filename was invalid.');
        }
        if (!Number.isSafeInteger(result.packageSizeBytes)
          || result.packageSizeBytes < 1
          || result.packageSizeBytes > MAX_PACKAGE_BYTES) {
          throw new BackupManagerError('backup-failed', 'The created package size was outside the supported limit.');
        }
        const packagePath = path.join(this.options.packageDirectory, id, result.packageFileName);
        const packageDirectory = await lstat(path.dirname(packagePath));
        const packageStat = await lstat(packagePath);
        if (!packageDirectory.isDirectory() || packageDirectory.isSymbolicLink()
          || !packageStat.isFile() || packageStat.isSymbolicLink()
          || packageStat.size !== result.packageSizeBytes) {
          throw new BackupManagerError('backup-failed', 'The generated package was missing or unsafe.');
        }
        if (!/^[a-f0-9]{64}$/.test(result.manifestSha256)) {
          throw new BackupManagerError('backup-failed', 'The generated manifest digest was invalid.');
        }
        const packageSha256 = await sha256File(packagePath);
        const componentDigests: StoredComponentDigest[] = manifest.components.map((component) => ({
          kind: component.kind,
          sizeBytes: component.sizeBytes,
          sha256: component.sha256,
        }));

        const componentSummaries = manifest.components.map((component) => ({
          kind: component.kind,
          sizeBytes: component.sizeBytes,
          encrypted: component.encryption.algorithm === 'age',
          required: manifest.scope === 'database' || (
            component.kind === 'database'
            || component.kind === 'runtime-config'
            || component.kind === 'runtime-secrets'
            || component.kind === 'caddy-data'
            || component.kind === 'caddy-config'
          ),
        }));
        const summary: BackupSummary = {
          id,
          createdAtUtc: manifest.createdAtUtc,
          type: manifest.scope,
          origin: manifest.origin,
          sourceProvenance: 'local-job',
          formatVersion: manifest.archiveFormatVersion as 1 | 2,
          folioVersion: manifest.folio.version,
          databaseVersion: manifest.database.serverVersion,
          schemaVersion: manifest.database.schemaVersion,
          sizeBytes: result.packageSizeBytes,
          status: 'unverified',
          integrityState: 'unchecked',
          restoreTest: { status: 'not-tested', lastTestedAtUtc: null, failureCode: null },
          compatibility: {
            state: 'warning',
            warnings: ['Authenticated decryption and restore compatibility have not been tested.'],
          },
          components: componentSummaries,
        };
        const parsedSummary = validateBackupSummary(summary);
        if (!parsedSummary.ok) {
          throw new BackupManagerError('backup-failed', 'The generated backup summary did not pass the management contract.');
        }

        await this.serialized(async () => {
          this.state.backups.unshift({
            summary: parsedSummary.value,
            packageFileName: result.packageFileName,
            packageSha256,
            manifestSha256: result.manifestSha256,
            componentDigests,
          });
          const current = this.state.jobs.find((candidate) => candidate.id === job.id);
          if (current && canTransitionBackupJob(current.state, 'completed')) {
            current.state = 'completed';
            current.finishedAtUtc = this.timestamp();
            current.phase = 'Package created; authenticated integrity verification is still pending';
            current.progress = normalizeBackupJobProgress(current.phase);
            current.message = 'The encrypted package was created. Authenticated decryption has not been performed, so this recovery point remains unverified.';
          }
          await this.persist();
        });
      } catch (error) {
        const currentError = error instanceof BackupManagerError ? error : null;
        await this.serialized(async () => {
          const current = this.state.jobs.find((candidate) => candidate.id === job.id);
          if (current && (current.state === 'running' || current.state === 'verifying')) {
            current.state = 'failed';
            current.finishedAtUtc = this.timestamp();
            current.phase = 'Backup creation failed';
            current.progress = normalizeBackupJobProgress(current.phase);
            current.failureCode = currentError?.code === 'operation-conflict'
              ? 'operation-conflict'
              : 'backup-failed';
            current.message = currentError?.message ?? 'The backup could not be created. No verified recovery point was recorded.';
            await this.persist();
          }
        });
      }
    }
  }

  async listBackups(): Promise<BackupSummary[]> {
    await this.refreshRecoverySetPackages();
    return this.serialized(() => this.state.backups.map((record) => clone(record.summary)));
  }


  /**
   * Reconcile packages created by the separately isolated recovery-set packager.
   * Its sidecar is treated only as local-job inventory evidence: integrity stays
   * unchecked until the disposable verifier returns a digest-bound receipt.
   */
  private async refreshRecoverySetPackages(): Promise<void> {
    if (!this.recoverySetRefresh) {
      const refresh = this.discoverRecoverySetPackages();
      this.recoverySetRefresh = refresh;
    }
    const refresh = this.recoverySetRefresh;
    try {
      await refresh;
    } finally {
      if (this.recoverySetRefresh === refresh) this.recoverySetRefresh = null;
    }
  }

  private async discoverRecoverySetPackages(): Promise<void> {
    const knownIds = await this.serialized(() => new Set<string>(this.state.backups.map((record) => record.summary.id)));
    const rootStat = await lstat(this.options.packageDirectory).catch(() => null);
    if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) {
      throw new BackupManagerError('manager-unavailable', 'The recovery package directory is unavailable.');
    }
    const entries = await readdir(this.options.packageDirectory, { withFileTypes: true });
    if (entries.length > MAX_BACKUPS * 2) {
      throw new BackupManagerError('manager-unavailable', 'The recovery package index exceeded its supported entry limit.');
    }
    const discovered: StoredBackupRecord[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || !BACKUP_ID_PATTERN.test(entry.name) || knownIds.has(entry.name)) continue;
      const backupId = entry.name;
      const directory = path.join(this.options.packageDirectory, backupId);
      const directoryStat = await lstat(directory).catch(() => null);
      if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) continue;

      try {
        const packageFileName = 'folio-recovery-set-' + backupId + '.folio-backup';
        if (!safePackageFileName(packageFileName, backupId, 'recovery-set')) continue;
        const packagePath = path.join(directory, packageFileName);
        const packageStat = await lstat(packagePath).catch(() => null);
        const packageSidecarPath = packagePath + '.sha256';
        const packageSidecarStat = await lstat(packageSidecarPath).catch(() => null);
        const evidencePath = path.join(directory, 'evidence.json');
        const evidenceStat = await lstat(evidencePath).catch(() => null);
        if (!packageStat?.isFile() || packageStat.isSymbolicLink()
          || packageStat.size < 1 || packageStat.size > MAX_PACKAGE_BYTES
          || !packageSidecarStat?.isFile() || packageSidecarStat.isSymbolicLink() || packageSidecarStat.size !== 65
          || !evidenceStat?.isFile() || evidenceStat.isSymbolicLink()
          || evidenceStat.size < 2 || evidenceStat.size > MAX_RECOVERY_EVIDENCE_BYTES) continue;

        const evidenceValue: unknown = JSON.parse(await readFile(evidencePath, 'utf8'));
        if (!isRecoverySetEvidence(evidenceValue, backupId, packageFileName)
          || evidenceValue.packageSizeBytes !== packageStat.size) continue;
        const packageSidecar = await readFile(packageSidecarPath, 'utf8');
        if (!/^[a-f0-9]{64}\n$/.test(packageSidecar)) continue;
        const packageSha256 = await sha256File(packagePath);
        if (packageSha256 !== packageSidecar.trim() || packageSha256 !== evidenceValue.packageSha256) continue;

        const members = await listRecoveryPackageMembers(packagePath);
        const manifestBytes = await readTarMember(packagePath, 'manifest.json', MAX_MANIFEST_BYTES);
        const manifestValidation = validateRecoveryManifest(JSON.parse(manifestBytes.toString('utf8')) as unknown);
        if (!manifestValidation.ok) continue;
        const manifest = manifestValidation.manifest;
        if (manifest.backupSetId !== backupId || manifest.scope !== 'recovery-set'
          || manifest.createdAtUtc !== evidenceValue.createdAtUtc) continue;

        const manifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
        const manifestSidecar = (await readTarMember(packagePath, 'manifest.sha256', 128)).toString('utf8');
        if (!/^[a-f0-9]{64}\n$/.test(manifestSidecar)
          || manifestSidecar.trim() !== manifestDigest
          || manifestDigest !== evidenceValue.manifestSha256) continue;

        const expectedMembers = new Set(['manifest.json', 'manifest.sha256']);
        const componentDigests: StoredComponentDigest[] = [];
        const componentSummaries: BackupSummary['components'] = [];
        let inventoryValid = true;
        for (const component of manifest.components) {
          const memberName = 'components/' + component.kind + '/' + component.archiveFilename;
          expectedMembers.add(memberName);
          const member = members.find((candidate) => candidate.name === memberName);
          if (!member || member.sizeBytes !== component.sizeBytes) {
            inventoryValid = false;
            break;
          }
          const actual = await hashTarMember(packagePath, memberName);
          if (actual.sizeBytes !== component.sizeBytes || actual.sha256 !== component.sha256) {
            inventoryValid = false;
            break;
          }
          componentDigests.push({ kind: component.kind, sizeBytes: actual.sizeBytes, sha256: actual.sha256 });
          componentSummaries.push({
            kind: component.kind,
            sizeBytes: component.sizeBytes,
            encrypted: true,
            required: component.kind === 'database'
              || component.kind === 'runtime-config'
              || component.kind === 'runtime-secrets'
              || ((component.kind === 'caddy-data' || component.kind === 'caddy-config') && manifest.ingress.enabled),
          });
        }
        if (!inventoryValid || expectedMembers.size !== members.length
          || members.some((member) => !expectedMembers.has(member.name))) continue;

        const summary: BackupSummary = {
          id: parseBackupId(backupId)!,
          createdAtUtc: manifest.createdAtUtc,
          type: 'recovery-set',
          origin: manifest.origin,
          sourceProvenance: 'local-job',
          formatVersion: 2,
          folioVersion: manifest.folio.version,
          databaseVersion: manifest.database.serverVersion,
          schemaVersion: manifest.database.schemaVersion,
          sizeBytes: packageStat.size,
          status: 'unverified',
          integrityState: 'unchecked',
          restoreTest: { status: 'not-tested', lastTestedAtUtc: null, failureCode: null },
          compatibility: {
            state: 'warning',
            warnings: ['A disposable restore has not been tested; integrity verification does not prove restoreability.'],
          },
          components: componentSummaries,
        };
        const validSummary = validateBackupSummary(summary);
        if (!validSummary.ok) continue;
        discovered.push({
          summary: validSummary.value,
          packageFileName,
          packageSha256,
          manifestSha256: manifestDigest,
          componentDigests,
        });
      } catch {
        // Untrusted, incomplete or concurrently changing package directories stay unindexed.
        continue;
      }
    }

    if (discovered.length === 0) return;
    await this.serialized(async () => {
      let changed = false;
      for (const record of discovered) {
        if (this.state.backups.some((current) => current.summary.id === record.summary.id)) continue;
        if (this.state.backups.length >= MAX_BACKUPS) break;
        this.state.backups.unshift(record);
        changed = true;
      }
      if (changed) {
        this.state.backups.sort((left, right) => Date.parse(right.summary.createdAtUtc) - Date.parse(left.summary.createdAtUtc));
        await this.persist();
      }
    });
  }

  private hasActiveBackupJob(): boolean {
    return this.state.jobs.some((job) => job.operation === 'backup'
      && (job.state === 'queued' || job.state === 'running' || job.state === 'verifying'));
  }

  /** Keep the Settings deadline and scheduler retry gate on the same UTC calculation. */
  private latestDatabaseBackupAt(): string | null {
    let latestTimestamp = Number.NEGATIVE_INFINITY;
    let latestAtUtc: string | null = null;
    for (const record of this.state.backups) {
      if (record.summary.type !== 'database') continue;
      const timestamp = Date.parse(record.summary.createdAtUtc);
      if (Number.isFinite(timestamp) && timestamp > latestTimestamp) {
        latestTimestamp = timestamp;
        latestAtUtc = record.summary.createdAtUtc;
      }
    }
    return latestAtUtc;
  }

  private nextScheduledRunAt(schedule: BackupScheduleInput): string | null {
    if (!schedule.enabled || this.hasActiveBackupJob()) return null;

    const lastSuccessfulBackupAt = this.latestDatabaseBackupAt();
    const latestScheduledFailure = this.state.jobs.find((job) => (
      job.operation === 'backup' && job.origin === 'scheduled' && job.state === 'failed'
    ));
    const latestFailureAt = latestScheduledFailure?.finishedAtUtc
      ?? latestScheduledFailure?.createdAtUtc
      ?? null;
    const timestamps = [lastSuccessfulBackupAt, latestFailureAt]
      .filter((value): value is string => value !== null)
      .map((value) => Date.parse(value))
      .filter(Number.isFinite);
    const intervalMs = schedule.intervalHours * 60 * 60 * 1000;
    const nextDueMs = timestamps.length > 0
      ? Math.max(...timestamps) + intervalMs
      : this.now().getTime();
    return new Date(nextDueMs).toISOString();
  }

  async getSchedule(): Promise<BackupSchedule | null> {
    return this.serialized(() => {
      const schedule = this.state.schedule;
      if (!schedule) return null;
      const lastSuccessAtUtc = this.latestDatabaseBackupAt();
      return {
        ...clone(schedule),
        lastSuccessAtUtc,
        nextDueAtUtc: this.nextScheduledRunAt(schedule),
      };
    });
  }

  async listJobs(): Promise<BackupJob[]> {
    return this.serialized(() => this.state.jobs.map((job) => clone(job)));
  }

  async updateSchedule(input: BackupScheduleInput): Promise<BackupSchedule> {
    const validated = validateBackupScheduleInput(input);
    if (!validated.ok) {
      throw new BackupManagerError('operation-failed', 'The schedule settings are invalid. Check the interval, timezone, scope and retention fields.');
    }
    if (validated.value.scope !== 'database') {
      throw new BackupManagerError('operation-conflict', 'Only Database only scope is available until complete recovery-set capture is integrated.');
    }
    if (validated.value.retention.enabled) {
      throw new BackupManagerError('operation-conflict', 'Automatic pruning remains disabled until authenticated integrity verification is available.');
    }

    await this.serialized(async () => {
      this.state.schedule = clone(validated.value);
      await this.persist();
    });
    const result = await this.getSchedule();
    if (!result) throw new BackupManagerError('manager-unavailable', 'The backup schedule could not be loaded.');
    return result;
  }

  async createBackup(input: CreateBackupInput): Promise<BackupJob> {
    const key = parseIdempotencyKey(input.idempotencyKey);
    if (!key) throw new BackupManagerError('operation-failed', 'The backup request identifier is invalid.');
    if (input.scope !== undefined && input.scope !== 'database') {
      throw new BackupManagerError('operation-conflict', 'Only Database only backups are available until complete recovery-set capture is integrated.');
    }
    const job = await this.enqueueBackup(key, 'manual');
    this.startWorker();
    return job;
  }

  async runScheduledBackupIfDue(): Promise<BackupJob | null> {
    const due = await this.serialized(() => {
      const schedule = this.state.schedule;
      const nextDueAtUtc = schedule ? this.nextScheduledRunAt(schedule) : null;
      return nextDueAtUtc !== null && this.now().getTime() >= Date.parse(nextDueAtUtc);
    });
    if (!due) return null;
    const job = await this.enqueueBackup(randomUUID(), 'scheduled');
    this.startWorker();
    return job;
  }

  async waitForIdle(): Promise<void> {
    while (this.worker) await this.worker;
    await this.serialized(() => undefined);
  }

  /** Return a bounded list of scheduled database packages awaiting authenticated verification. */
  async listPendingScheduledVerificationIds(): Promise<string[]> {
    return this.serialized(() => this.state.backups
      .filter((record) => record.summary.origin === 'scheduled'
        && record.summary.sourceProvenance === 'local-job'
        && record.summary.type === 'database'
        && record.summary.formatVersion === 2
        && record.summary.status === 'unverified'
        && record.summary.integrityState === 'unchecked'
        && record.verificationReceipt === undefined)
      .sort((left, right) => left.summary.createdAtUtc.localeCompare(right.summary.createdAtUtc))
      .slice(0, 20)
      .map((record) => record.summary.id));
  }

  async getJob(jobId: string): Promise<BackupJob | null> {
    const id = parseBackupJobId(jobId);
    if (!id) return null;
    return this.serialized(() => {
      const job = this.state.jobs.find((candidate) => candidate.id === id);
      return job ? clone(job) : null;
    });
  }

  async getBackupDetails(backupId: string): Promise<BackupDetails | null> {
    await this.refreshRecoverySetPackages();
    const id = parseBackupId(backupId);
    if (!id) return null;
    return this.serialized(() => {
      const record = this.state.backups.find((candidate) => candidate.summary.id === id);
      if (!record) return null;
      return {
        summary: clone(record.summary),
        manifest: null,
        components: clone(record.summary.components),
        verification: {
          integrityState: record.summary.integrityState,
          checkedAtUtc: record.verificationReceipt?.checkedAtUtc ?? null,
          failureCode: record.verificationReceipt?.failureCode ?? null,
        },
      };
    });
  }

  /**
   * Accept an authenticated receipt from the isolated verifier. The manager
   * re-hashes the current package and binds every claim to immutable creation
   * evidence before allowing the integrity state to change.
   */
  async recordVerificationReceipt(backupId: string, input: unknown): Promise<void> {
    const id = parseBackupId(backupId);
    const validated = validateBackupVerificationReceipt(input);
    if (!id || !validated.ok || validated.value.backupId !== id) {
      throw new BackupManagerError('operation-failed', 'The verification receipt is invalid.');
    }
    const receipt = validated.value;
    await this.refreshRecoverySetPackages();

    await this.serialized(async () => {
      const record = this.state.backups.find((candidate) => candidate.summary.id === id);
      if (!record) {
        throw new BackupManagerError('operation-conflict', 'The recovery point no longer exists.');
      }
      if (!record.packageSha256 || !record.manifestSha256 || !record.componentDigests) {
        throw new BackupManagerError('operation-conflict', 'This recovery point predates digest-bound verification and cannot be promoted.');
      }
      const packagePath = path.join(this.options.packageDirectory, id, record.packageFileName);
      const directoryStat = await lstat(path.dirname(packagePath)).catch(() => null);
      const fileStat = await lstat(packagePath).catch(() => null);
      if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()
        || !fileStat?.isFile() || fileStat.isSymbolicLink()
        || fileStat.size !== record.summary.sizeBytes) {
        throw new BackupManagerError('manager-unavailable', 'The recovery package is temporarily unavailable.');
      }

      const actualPackageSha256 = await sha256File(packagePath);
      if (actualPackageSha256 !== record.packageSha256
        || receipt.packageSha256 !== record.packageSha256
        || receipt.manifestSha256 !== record.manifestSha256) {
        throw new BackupManagerError('operation-conflict', 'The recovery package or manifest digest changed; verification evidence was rejected.');
      }

      if ((record.summary.type !== 'database' && record.summary.type !== 'recovery-set') || record.summary.formatVersion !== 2) {
        throw new BackupManagerError('operation-conflict', 'This verifier accepts only supported format-2 database or complete recovery-set packages.');
      }

      const expectedComponents = new Map(record.componentDigests.map((component) => [component.kind, component]));
      for (const component of receipt.components) {
        const expected = expectedComponents.get(component.kind);
        if (!expected || expected.sizeBytes !== component.sizeBytes || expected.sha256 !== component.sha256) {
          throw new BackupManagerError('operation-conflict', 'The verification receipt component inventory does not match the recorded package.');
        }
      }
      if (receipt.result === 'verified') {
        if (receipt.components.length !== expectedComponents.size
          || receipt.components.some((component) => !component.payloadVerified)) {
          throw new BackupManagerError('operation-conflict', 'Only complete format-2 recovery component evidence can mark this recovery point verified.');
        }
      }

      if (record.verificationReceipt) {
        if (JSON.stringify(record.verificationReceipt) === JSON.stringify(receipt)) return;
        throw new BackupManagerError('operation-conflict', 'Conflicting verification evidence was already recorded for this recovery point.');
      }

      record.verificationReceipt = clone(receipt);
      record.summary.integrityState = receipt.result;
      record.summary.status = receipt.result;
      await this.persist();
    });
  }

  async getStagedUpload(_uploadId: string): Promise<StagedBackup | null> {
    return null;
  }

  async stageUpload(_input: StagedBackupUpload): Promise<StagedBackup> {
    throw new BackupManagerError('operation-conflict', 'Upload staging is not enabled until the bounded archive validator is available.');
  }

  async deleteBackup(backupId: string, request: RetentionDeleteRequest): Promise<void> {
    const id = parseBackupId(backupId);
    if (!id) throw new BackupManagerError('operation-conflict', 'The recovery point no longer exists.');
    if (!isRecord(request) || !hasOnlyKeys(request, ['policy', 'indexRevision'])) {
      throw new BackupManagerError('operation-failed', 'A reviewed retention policy and exact preview revision are required.');
    }
    const validatedPolicy = validateRetentionPolicy(request.policy);
    if (!validatedPolicy.ok || !validatedPolicy.value.enabled
      || typeof request.indexRevision !== 'string'
      || !/^revision-(0|[1-9][0-9]*)$/.test(request.indexRevision)) {
      throw new BackupManagerError('operation-failed', 'The retention deletion request is invalid.');
    }

    await this.withMaintenanceLock(async () => {
      await this.refreshRecoverySetPackages();
      // Re-scan while holding the shared OS lock so completed packagers are included
      // in the index revision that is revalidated immediately before pruning.
      await this.discoverRecoverySetPackages();
      await this.serialized(async () => {
        const currentRevision = 'revision-' + this.state.revision;
        if (request.indexRevision !== currentRevision) {
          throw new BackupManagerError('operation-conflict', 'The retention preview is stale; refresh the preview before deleting.');
        }

        const record = this.state.backups.find((candidate) => candidate.summary.id === id);
        if (!record) throw new BackupManagerError('operation-conflict', 'The recovery point no longer exists.');
        const backups = this.state.backups.map((candidate) => clone(candidate.summary));
        const inUseBackupIds = [...this.activeDownloads.keys()];
        const activeBackupIds = this.hasActiveBackupJob() ? backups.map((backup) => backup.id) : [];
        const plan = planRetention(backups.map((backup) => ({
          backupId: backup.id,
          createdAtUtc: backup.createdAtUtc,
          sizeBytes: backup.sizeBytes,
          complete: hasCompleteComponentInventory(backup),
          integrityVerified: backup.status === 'verified' && backup.integrityState === 'verified',
        })), validatedPolicy.value, {
          now: this.now(),
          inUseBackupIds,
          activeBackupIds,
        });
        if (!plan.eligibleBackupIds.includes(id)) {
          const protectedEntry = plan.protected.find((entry) => entry.backupId === id);
          throw new BackupManagerError(
            'operation-conflict',
            protectedEntry
              ? 'The recovery point is protected from retention deletion (' + protectedEntry.reason + ').'
              : 'The recovery point is not eligible under the reviewed retention policy.',
          );
        }
        if (this.activeDownloads.has(id)) {
          throw new BackupManagerError('operation-conflict', 'The recovery package is currently being downloaded.');
        }

        const packageDirectory = await this.validateRecordForRetentionDeletion(record);
        const tombstoneDirectory = '.retention-delete-' + id + '-' + randomUUID();
        const journal: RetentionDeleteJournal = {
          schemaVersion: 1,
          backupId: id,
          scope: record.summary.type,
          packageFileName: record.packageFileName,
          packageSha256: record.packageSha256!,
          manifestSha256: record.manifestSha256!,
          createdAtUtc: record.summary.createdAtUtc,
          tombstoneDirectory,
        };
        const journalPath = await this.writeRetentionDeleteJournal(journal);
        const tombstonePath = path.join(this.options.packageDirectory, tombstoneDirectory);
        let packageMoved = false;
        try {
          await rename(packageDirectory, tombstonePath);
          packageMoved = true;
          await syncDirectory(this.options.packageDirectory);
        } catch (error) {
          if (packageMoved) {
            try {
              await rename(tombstonePath, packageDirectory);
              await syncDirectory(this.options.packageDirectory);
              await unlink(journalPath);
              await syncDirectory(this.options.stateDirectory);
            } catch {
              throw new BackupManagerError('manager-unavailable', 'The retention rename could not be rolled back; the durable journal will recover it on restart.');
            }
          } else {
            await unlink(journalPath).catch(() => {});
            await syncDirectory(this.options.stateDirectory).catch(() => {});
          }
          throw error;
        }

        const previousBackups = this.state.backups;
        this.state.backups = previousBackups.filter((candidate) => candidate.summary.id !== id);
        try {
          await this.persist();
        } catch (error) {
          this.state.backups = previousBackups;
          try {
            await rename(tombstonePath, packageDirectory);
            await syncDirectory(this.options.packageDirectory);
            await unlink(journalPath);
            await syncDirectory(this.options.stateDirectory);
          } catch {
            throw new BackupManagerError('manager-unavailable', 'Retention state persistence failed and package rollback is pending journal recovery on restart.');
          }
          throw error;
        }

        try {
          await rm(tombstonePath, { recursive: true, force: false });
          await syncDirectory(this.options.packageDirectory);
          await unlink(journalPath);
          await syncDirectory(this.options.stateDirectory);
        } catch {
          throw new BackupManagerError(
            'manager-unavailable',
            'The recovery point was removed from the index; package cleanup is pending recovery on the next manager start.',
          );
        }
      });
    });
  }

  async getDownload(backupId: string): Promise<BackupDownload> {
    await this.refreshRecoverySetPackages();
    const id = parseBackupId(backupId);
    if (!id) throw new BackupManagerError('operation-conflict', 'The recovery point was not found.');
    return this.serialized(async () => {
      const record = this.state.backups.find((candidate) => candidate.summary.id === id) ?? null;
      if (!record) throw new BackupManagerError('operation-conflict', 'The recovery point was not found.');
      const filePath = path.join(this.options.packageDirectory, id, record.packageFileName);
      const directoryStat = await lstat(path.dirname(filePath)).catch(() => null);
      const fileStat = await lstat(filePath).catch(() => null);
      if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()
        || !fileStat?.isFile() || fileStat.isSymbolicLink()
        || fileStat.size !== record.summary.sizeBytes) {
        throw new BackupManagerError('manager-unavailable', 'The recovery package is temporarily unavailable.');
      }

      this.activeDownloads.set(id, (this.activeDownloads.get(id) ?? 0) + 1);
      const stream = createReadStream(filePath);
      let released = false;
      const release = async () => {
        if (released) return;
        released = true;
        await this.serialized(() => {
          const active = this.activeDownloads.get(id) ?? 0;
          if (active <= 1) this.activeDownloads.delete(id);
          else this.activeDownloads.set(id, active - 1);
        });
      };
      const body = (async function* (): AsyncGenerator<Uint8Array> {
        try {
          for await (const chunk of stream) yield chunk;
        } finally {
          await release();
        }
      })();
      return {
        fileName: record.packageFileName,
        contentType: 'application/vnd.folio.backup',
        sizeBytes: record.summary.sizeBytes,
        body,
      };
    });
  }

  async previewRetention(policy: RetentionPolicy): Promise<RetentionPreview> {
    const validated = validateRetentionPolicy(policy);
    if (!validated.ok) {
      throw new BackupManagerError('operation-failed', 'The retention preview settings are invalid.');
    }
    await this.refreshRecoverySetPackages();
    return this.serialized(() => {
      const backups = this.state.backups.map((record) => clone(record.summary));
      const indexRevision = `revision-${this.state.revision}`;
      const inUseBackupIds = [...this.activeDownloads.keys()];
      const activeBackupIds = this.hasActiveBackupJob() ? backups.map((backup) => backup.id) : [];
      const plan = planRetention(backups.map((backup) => ({
        backupId: backup.id,
        createdAtUtc: backup.createdAtUtc,
        sizeBytes: backup.sizeBytes,
        complete: hasCompleteComponentInventory(backup),
        integrityVerified: backup.status === 'verified' && backup.integrityState === 'verified',
      })), validated.value, {
        now: this.now(),
        inUseBackupIds,
        activeBackupIds,
      });
      const byId = new Map(backups.map((backup) => [backup.id, backup]));
      const preview = {
        generatedAtUtc: this.timestamp(),
        indexRevision,
        eligible: plan.eligibleBackupIds.map((backupId) => {
          const backup = byId.get(backupId);
          if (!backup) throw new BackupManagerError('manager-unavailable', 'The retention preview index changed unexpectedly.');
          return { backupId, sizeBytes: backup.sizeBytes };
        }),
        protected: plan.protected,
        estimatedReclaimedBytes: plan.estimatedReclaimedBytes,
      };
      const result = validateRetentionPreview(preview, backups, {
        currentIndexRevision: indexRevision,
        inUseBackupIds,
      });
      if (!result.ok) throw new BackupManagerError('manager-unavailable', 'The retention preview could not be validated.');
      return result.value;
    });
  }

  private async recoverInterruptedJobs(): Promise<void> {
    await this.serialized(async () => {
      let changed = false;
      for (const job of this.state.jobs) {
        if (job.state !== 'queued' && job.state !== 'running' && job.state !== 'verifying') continue;
        job.state = 'failed';
        job.finishedAtUtc = this.timestamp();
        job.phase = 'Manager restarted before the operation finished';
        job.progress = normalizeBackupJobProgress(job.phase);
        job.failureCode = 'manager-restarted';
        job.message = 'The operation was interrupted by a manager restart. It was not automatically replayed.';
        changed = true;
      }
      if (changed) await this.persist();
    });
  }
}

export async function createBackupManager(options: BackupManagerOptions): Promise<BackupManager> {
  return BackupManager.create(options);
}
).test(value.tombstoneDirectory);
}

async function syncDirectory(directory: string): Promise<void> {
  const handle = await open(directory, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function validatePortablePackageDirectory(
  directory: string,
  backupId: string,
  scope: 'database' | 'recovery-set',
  packageFileName: string,
  expectedPackageSha256: string,
  expectedManifestSha256?: string,
  expectedCreatedAtUtc?: string,
): Promise<{ packageSizeBytes: number; packageSha256: string; manifestSha256: string; createdAtUtc: string }> {
  if (!safePackageFileName(packageFileName, backupId, scope)) {
    throw new BackupManagerError('operation-conflict', 'The recovery package filename is not eligible for retention.');
  }
  const directoryStat = await lstat(directory).catch(() => null);
  if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) {
    throw new BackupManagerError('manager-unavailable', 'The recovery package directory is missing or unsafe.');
  }
  const packagePath = path.join(directory, packageFileName);
  const checksumPath = packagePath + '.sha256';
  const evidencePath = path.join(directory, 'evidence.json');
  const entries = await readdir(directory, { withFileTypes: true });
  const expectedEntries = new Set([packageFileName, packageFileName + '.sha256', 'evidence.json']);
  if (entries.length !== expectedEntries.size || entries.some((entry) => (
    !expectedEntries.has(entry.name) || !entry.isFile() || entry.isSymbolicLink()
  ))) {
    throw new BackupManagerError('operation-conflict', 'The recovery package directory contains unexpected or unsafe files.');
  }

  const [packageStat, checksumStat, evidenceStat] = await Promise.all([
    lstat(packagePath),
    lstat(checksumPath),
    lstat(evidencePath),
  ]);
  if (!packageStat.isFile() || packageStat.isSymbolicLink()
    || packageStat.size < 1 || packageStat.size > MAX_PACKAGE_BYTES
    || !checksumStat.isFile() || checksumStat.isSymbolicLink() || checksumStat.size !== 65
    || !evidenceStat.isFile() || evidenceStat.isSymbolicLink()
    || evidenceStat.size < 2 || evidenceStat.size > MAX_RECOVERY_EVIDENCE_BYTES) {
    throw new BackupManagerError('operation-conflict', 'The recovery package files are unsafe or outside their supported size limits.');
  }

  const [checksum, evidenceText] = await Promise.all([
    readFile(checksumPath, 'utf8'),
    readFile(evidencePath, 'utf8'),
  ]);
  const packageSha256 = await sha256File(packagePath);
  if (checksum.length !== 65
    || checksum[64] !== '\n'
    || !/^[a-f0-9]{64}$/.test(checksum.slice(0, 64))
    || checksum.slice(0, 64) !== packageSha256
    || packageSha256 !== expectedPackageSha256) {
    throw new BackupManagerError('operation-conflict', 'The recovery package digest changed; retention was refused.');
  }

  let evidenceValue: unknown;
  try {
    evidenceValue = JSON.parse(evidenceText);
  } catch {
    throw new BackupManagerError('operation-conflict', 'The recovery package evidence is malformed; retention was refused.');
  }
  if (!isRecoverySetEvidence(evidenceValue, backupId, packageFileName)
    || evidenceValue.packageSizeBytes !== packageStat.size
    || evidenceValue.packageSha256 !== packageSha256
    || (expectedManifestSha256 !== undefined && evidenceValue.manifestSha256 !== expectedManifestSha256)
    || (expectedCreatedAtUtc !== undefined && evidenceValue.createdAtUtc !== expectedCreatedAtUtc)) {
    throw new BackupManagerError('operation-conflict', 'The recovery package evidence changed; retention was refused.');
  }

  return {
    packageSizeBytes: packageStat.size,
    packageSha256,
    manifestSha256: String(evidenceValue.manifestSha256),
    createdAtUtc: String(evidenceValue.createdAtUtc),
  };
}

export class BackupManagerError extends Error {
  readonly code: 'operation-conflict' | 'operation-failed' | 'backup-failed' | 'manager-unavailable';

  constructor(
    code: BackupManagerError['code'],
    message: string,
  ) {
    super(message);
    this.name = 'BackupManagerError';
    this.code = code;
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function safePackageFileName(value: unknown, backupId: string, scope: 'database' | 'recovery-set'): value is string {
  return typeof value === 'string'
    && PACKAGE_NAME_PATTERN.test(value)
    && value === `folio-${scope}-${backupId}.folio-backup`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

function validStoredComponentDigests(value: unknown): value is StoredComponentDigest[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 8) return false;
  const seen = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry)
      || typeof entry.kind !== 'string'
      || !['database', 'runtime-config', 'runtime-secrets', 'caddy-data', 'caddy-config', 'app-data'].includes(entry.kind)
      || seen.has(entry.kind)
      || typeof entry.sizeBytes !== 'number'
      || !Number.isSafeInteger(entry.sizeBytes)
      || entry.sizeBytes <= 0
      || typeof entry.sha256 !== 'string'
      || !/^[a-f0-9]{64}$/.test(entry.sha256)) {
      return false;
    }
    seen.add(entry.kind);
  }
  return true;
}

async function ensureRealDirectory(directory: string): Promise<void> {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const stat = await lstat(directory);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new BackupManagerError('manager-unavailable', 'Backup manager storage is unavailable.');
  }
}

function validateStoredJob(value: unknown): value is BackupJob {
  if (!isRecord(value)) return false;
  return parseBackupJobId(value.id) !== null
    && value.operation === 'backup'
    && typeof value.state === 'string'
    && JOB_STATES.has(value.state as BackupJobState)
    && validTimestamp(value.createdAtUtc)
    && typeof value.phase === 'string'
    && value.phase.length > 0
    && isRecord(value.progress)
    && (value.progress.kind === 'indeterminate' || value.progress.kind === 'determinate');
}

function validateStoredState(value: unknown): value is StoredManagerState {
  if (!isRecord(value)
    || value.version !== MANAGER_STATE_VERSION
    || !Number.isSafeInteger(value.revision)
    || (value.revision as number) < 0
    || !Array.isArray(value.backups)
    || !Array.isArray(value.jobs)
    || !isRecord(value.idempotency)
    || !(value.schedule === null || isRecord(value.schedule))) {
    return false;
  }

  if (value.schedule !== null && !validateBackupScheduleInput(value.schedule).ok) return false;
  if (!value.backups.every((record) => {
    if (!isRecord(record)
      || !validateBackupSummary(record.summary).ok
      || typeof record.packageFileName !== 'string'
      || !safePackageFileName(record.packageFileName, String((record.summary as BackupSummary).id), (record.summary as BackupSummary).type)) {
      return false;
    }
    const hasDigestEvidence = record.packageSha256 !== undefined
      || record.manifestSha256 !== undefined
      || record.componentDigests !== undefined;
    if (hasDigestEvidence && (
      typeof record.packageSha256 !== 'string'
      || !/^[a-f0-9]{64}$/.test(record.packageSha256)
      || typeof record.manifestSha256 !== 'string'
      || !/^[a-f0-9]{64}$/.test(record.manifestSha256)
      || !validStoredComponentDigests(record.componentDigests)
    )) return false;
    const summary = record.summary as BackupSummary;
    if (record.verificationReceipt === undefined) {
      if (summary.integrityState === 'verified' || summary.integrityState === 'failed') return false;
    } else {
      const receipt = validateBackupVerificationReceipt(record.verificationReceipt);
      const componentDigests = record.componentDigests;
      if (!receipt.ok
        || !validStoredComponentDigests(componentDigests)
        || receipt.value.backupId !== summary.id
        || receipt.value.packageSha256 !== record.packageSha256
        || receipt.value.manifestSha256 !== record.manifestSha256
        || summary.integrityState !== receipt.value.result
        || summary.status !== receipt.value.result) {
        return false;
      }
      const expected = new Map(componentDigests.map((component) => [component.kind, component]));
      for (const component of receipt.value.components) {
        const storedComponent = expected.get(component.kind);
        if (!storedComponent
          || storedComponent.sizeBytes !== component.sizeBytes
          || storedComponent.sha256 !== component.sha256) {
          return false;
        }
      }
      if (receipt.value.result === 'verified' && (
        (summary.type !== 'database' && summary.type !== 'recovery-set')
        || summary.formatVersion !== 2
        || receipt.value.components.length !== expected.size
        || receipt.value.components.some((component) => !component.payloadVerified)
      )) return false;
    }
    return true;
  })) return false;
  if (!value.jobs.every(validateStoredJob)) return false;
  if (!Object.entries(value.idempotency).every(([key, jobId]) => (
    parseIdempotencyKey(key) !== null && parseBackupJobId(jobId) !== null
  ))) return false;
  return true;
}

export class BackupManager implements BackupManagementPort {
  private state: StoredManagerState;
  private readonly stateFile: string;
  private readonly now: () => Date;
  private mutationQueue: Promise<unknown> = Promise.resolve();
  private worker: Promise<void> | null = null;
  private recoverySetRefresh: Promise<void> | null = null;
  private readonly activeDownloads = new Map<BackupSummary['id'], number>();
  private readonly options: BackupManagerOptions;

  private constructor(
    options: BackupManagerOptions,
    state: StoredManagerState,
  ) {
    this.options = options;
    this.state = state;
    this.stateFile = path.join(options.stateDirectory, 'manager-state.json');
    this.now = options.now ?? (() => new Date());
  }

  static async create(options: BackupManagerOptions): Promise<BackupManager> {
    await ensureRealDirectory(options.stateDirectory);
    await ensureRealDirectory(options.packageDirectory);
    const stateFile = path.join(options.stateDirectory, 'manager-state.json');
    let state: StoredManagerState;
    try {
      const stat = await lstat(stateFile);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_MANAGER_STATE_BYTES) {
        throw new BackupManagerError('manager-unavailable', 'Backup manager state is unsafe or too large.');
      }
      const parsed: unknown = JSON.parse(await readFile(stateFile, 'utf8'));
      if (!validateStoredState(parsed)) {
        throw new BackupManagerError('manager-unavailable', 'Backup manager state is invalid.');
      }
      state = parsed;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      state = {
        version: MANAGER_STATE_VERSION,
        revision: 0,
        schedule: null,
        backups: [],
        jobs: [],
        idempotency: {},
      };
    }

    const manager = new BackupManager(options, state);
    await manager.recoverInterruptedJobs();
    const persistedState = await lstat(stateFile).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!persistedState) await manager.persist();
    return manager;
  }

  private serialized<T>(operation: () => Promise<T> | T): Promise<T> {
    const result = this.mutationQueue.then(operation, operation);
    this.mutationQueue = result.then(() => undefined, () => undefined);
    return result;
  }

  private timestamp(): string {
    const value = this.now();
    if (!Number.isFinite(value.getTime())) {
      throw new BackupManagerError('manager-unavailable', 'The manager clock is unavailable.');
    }
    return value.toISOString();
  }

  private async persist(): Promise<void> {
    this.state.revision += 1;
    const temporary = path.join(this.options.stateDirectory, `.manager-state-${randomUUID()}.tmp`);
    const contents = JSON.stringify(this.state);
    if (Buffer.byteLength(contents, 'utf8') > MAX_MANAGER_STATE_BYTES) {
      this.state.revision -= 1;
      throw new BackupManagerError('manager-unavailable', 'Backup manager state exceeded its safe size limit.');
    }

    try {
      await writeFile(temporary, contents, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      const handle = await open(temporary, 'r');
      await handle.sync();
      await handle.close();
      const existing = await lstat(this.stateFile).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (existing && (!existing.isFile() || existing.isSymbolicLink())) {
        throw new BackupManagerError('manager-unavailable', 'Backup manager state is unsafe.');
      }
      await rename(temporary, this.stateFile);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }

  private async enqueueBackup(
    idempotencyKey: string,
    origin: 'manual' | 'scheduled',
  ): Promise<BackupJob> {
    return this.serialized(async () => {
      const existingId = this.state.idempotency[idempotencyKey];
      if (existingId) {
        const existing = this.state.jobs.find((job) => job.id === existingId);
        if (existing) return clone(existing);
      }
      if (this.state.backups.length >= MAX_BACKUPS) {
        throw new BackupManagerError('operation-conflict', 'The recovery index is full; no backup was queued.');
      }

      const createdAtUtc = this.timestamp();
      const job: BackupJob = {
        id: randomUUID() as BackupJob['id'],
        operation: 'backup',
        origin,
        state: 'queued',
        createdAtUtc,
        phase: 'Queued for encrypted database backup',
        progress: normalizeBackupJobProgress('Queued for encrypted database backup'),
      };
      this.state.jobs.unshift(job);
      this.state.idempotency[idempotencyKey] = job.id;
      while (this.state.jobs.length > MAX_JOBS) {
        const removed = this.state.jobs.pop();
        if (removed) {
          for (const [key, value] of Object.entries(this.state.idempotency)) {
            if (value === removed.id) delete this.state.idempotency[key];
          }
        }
      }
      await this.persist();
      return clone(job);
    });
  }

  private startWorker(): void {
    if (this.worker) return;
    this.worker = this.drainQueue().finally(() => {
      this.worker = null;
      void this.serialized(() => this.state.jobs.some((job) => job.state === 'queued'))
        .then((queued) => { if (queued) this.startWorker(); });
    });
  }

  private async drainQueue(): Promise<void> {
    for (;;) {
      const job = await this.serialized(async () => {
        const queued = this.state.jobs.find((candidate) => candidate.state === 'queued');
        if (!queued) return null;
        if (!canTransitionBackupJob(queued.state, 'running')) {
          queued.state = 'failed';
          queued.finishedAtUtc = this.timestamp();
          queued.phase = 'Invalid backup job transition';
          queued.failureCode = 'operation-failed';
          await this.persist();
          return null;
        }
        queued.state = 'running';
        queued.startedAtUtc = this.timestamp();
        queued.phase = 'Creating encrypted database archive and portable package';
        queued.progress = normalizeBackupJobProgress(queued.phase);
        await this.persist();
        return clone(queued);
      });
      if (!job) return;

      try {
        const result = await this.options.createBackup(job.origin ?? 'manual');
        const manifestResult = validateRecoveryManifest(result.manifest);
        if (!manifestResult.ok) {
          throw new BackupManagerError('backup-failed', 'The created package manifest did not pass the canonical schema validator.');
        }
        const manifest = manifestResult.manifest;
        const id = parseBackupId(manifest.backupSetId);
        if (!id || !safePackageFileName(result.packageFileName, id, 'database')) {
          throw new BackupManagerError('backup-failed', 'The created package identity or filename was invalid.');
        }
        if (!Number.isSafeInteger(result.packageSizeBytes)
          || result.packageSizeBytes < 1
          || result.packageSizeBytes > MAX_PACKAGE_BYTES) {
          throw new BackupManagerError('backup-failed', 'The created package size was outside the supported limit.');
        }
        const packagePath = path.join(this.options.packageDirectory, id, result.packageFileName);
        const packageDirectory = await lstat(path.dirname(packagePath));
        const packageStat = await lstat(packagePath);
        if (!packageDirectory.isDirectory() || packageDirectory.isSymbolicLink()
          || !packageStat.isFile() || packageStat.isSymbolicLink()
          || packageStat.size !== result.packageSizeBytes) {
          throw new BackupManagerError('backup-failed', 'The generated package was missing or unsafe.');
        }
        if (!/^[a-f0-9]{64}$/.test(result.manifestSha256)) {
          throw new BackupManagerError('backup-failed', 'The generated manifest digest was invalid.');
        }
        const packageSha256 = await sha256File(packagePath);
        const componentDigests: StoredComponentDigest[] = manifest.components.map((component) => ({
          kind: component.kind,
          sizeBytes: component.sizeBytes,
          sha256: component.sha256,
        }));

        const componentSummaries = manifest.components.map((component) => ({
          kind: component.kind,
          sizeBytes: component.sizeBytes,
          encrypted: component.encryption.algorithm === 'age',
          required: manifest.scope === 'database' || (
            component.kind === 'database'
            || component.kind === 'runtime-config'
            || component.kind === 'runtime-secrets'
            || component.kind === 'caddy-data'
            || component.kind === 'caddy-config'
          ),
        }));
        const summary: BackupSummary = {
          id,
          createdAtUtc: manifest.createdAtUtc,
          type: manifest.scope,
          origin: manifest.origin,
          sourceProvenance: 'local-job',
          formatVersion: manifest.archiveFormatVersion as 1 | 2,
          folioVersion: manifest.folio.version,
          databaseVersion: manifest.database.serverVersion,
          schemaVersion: manifest.database.schemaVersion,
          sizeBytes: result.packageSizeBytes,
          status: 'unverified',
          integrityState: 'unchecked',
          restoreTest: { status: 'not-tested', lastTestedAtUtc: null, failureCode: null },
          compatibility: {
            state: 'warning',
            warnings: ['Authenticated decryption and restore compatibility have not been tested.'],
          },
          components: componentSummaries,
        };
        const parsedSummary = validateBackupSummary(summary);
        if (!parsedSummary.ok) {
          throw new BackupManagerError('backup-failed', 'The generated backup summary did not pass the management contract.');
        }

        await this.serialized(async () => {
          this.state.backups.unshift({
            summary: parsedSummary.value,
            packageFileName: result.packageFileName,
            packageSha256,
            manifestSha256: result.manifestSha256,
            componentDigests,
          });
          const current = this.state.jobs.find((candidate) => candidate.id === job.id);
          if (current && canTransitionBackupJob(current.state, 'completed')) {
            current.state = 'completed';
            current.finishedAtUtc = this.timestamp();
            current.phase = 'Package created; authenticated integrity verification is still pending';
            current.progress = normalizeBackupJobProgress(current.phase);
            current.message = 'The encrypted package was created. Authenticated decryption has not been performed, so this recovery point remains unverified.';
          }
          await this.persist();
        });
      } catch (error) {
        const currentError = error instanceof BackupManagerError ? error : null;
        await this.serialized(async () => {
          const current = this.state.jobs.find((candidate) => candidate.id === job.id);
          if (current && (current.state === 'running' || current.state === 'verifying')) {
            current.state = 'failed';
            current.finishedAtUtc = this.timestamp();
            current.phase = 'Backup creation failed';
            current.progress = normalizeBackupJobProgress(current.phase);
            current.failureCode = currentError?.code === 'operation-conflict'
              ? 'operation-conflict'
              : 'backup-failed';
            current.message = currentError?.message ?? 'The backup could not be created. No verified recovery point was recorded.';
            await this.persist();
          }
        });
      }
    }
  }

  async listBackups(): Promise<BackupSummary[]> {
    await this.refreshRecoverySetPackages();
    return this.serialized(() => this.state.backups.map((record) => clone(record.summary)));
  }


  /**
   * Reconcile packages created by the separately isolated recovery-set packager.
   * Its sidecar is treated only as local-job inventory evidence: integrity stays
   * unchecked until the disposable verifier returns a digest-bound receipt.
   */
  private async refreshRecoverySetPackages(): Promise<void> {
    if (!this.recoverySetRefresh) {
      const refresh = this.discoverRecoverySetPackages();
      this.recoverySetRefresh = refresh;
    }
    const refresh = this.recoverySetRefresh;
    try {
      await refresh;
    } finally {
      if (this.recoverySetRefresh === refresh) this.recoverySetRefresh = null;
    }
  }

  private async discoverRecoverySetPackages(): Promise<void> {
    const knownIds = await this.serialized(() => new Set<string>(this.state.backups.map((record) => record.summary.id)));
    const rootStat = await lstat(this.options.packageDirectory).catch(() => null);
    if (!rootStat?.isDirectory() || rootStat.isSymbolicLink()) {
      throw new BackupManagerError('manager-unavailable', 'The recovery package directory is unavailable.');
    }
    const entries = await readdir(this.options.packageDirectory, { withFileTypes: true });
    if (entries.length > MAX_BACKUPS * 2) {
      throw new BackupManagerError('manager-unavailable', 'The recovery package index exceeded its supported entry limit.');
    }
    const discovered: StoredBackupRecord[] = [];

    for (const entry of entries) {
      if (!entry.isDirectory() || !BACKUP_ID_PATTERN.test(entry.name) || knownIds.has(entry.name)) continue;
      const backupId = entry.name;
      const directory = path.join(this.options.packageDirectory, backupId);
      const directoryStat = await lstat(directory).catch(() => null);
      if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) continue;

      try {
        const packageFileName = 'folio-recovery-set-' + backupId + '.folio-backup';
        if (!safePackageFileName(packageFileName, backupId, 'recovery-set')) continue;
        const packagePath = path.join(directory, packageFileName);
        const packageStat = await lstat(packagePath).catch(() => null);
        const packageSidecarPath = packagePath + '.sha256';
        const packageSidecarStat = await lstat(packageSidecarPath).catch(() => null);
        const evidencePath = path.join(directory, 'evidence.json');
        const evidenceStat = await lstat(evidencePath).catch(() => null);
        if (!packageStat?.isFile() || packageStat.isSymbolicLink()
          || packageStat.size < 1 || packageStat.size > MAX_PACKAGE_BYTES
          || !packageSidecarStat?.isFile() || packageSidecarStat.isSymbolicLink() || packageSidecarStat.size !== 65
          || !evidenceStat?.isFile() || evidenceStat.isSymbolicLink()
          || evidenceStat.size < 2 || evidenceStat.size > MAX_RECOVERY_EVIDENCE_BYTES) continue;

        const evidenceValue: unknown = JSON.parse(await readFile(evidencePath, 'utf8'));
        if (!isRecoverySetEvidence(evidenceValue, backupId, packageFileName)
          || evidenceValue.packageSizeBytes !== packageStat.size) continue;
        const packageSidecar = await readFile(packageSidecarPath, 'utf8');
        if (!/^[a-f0-9]{64}\n$/.test(packageSidecar)) continue;
        const packageSha256 = await sha256File(packagePath);
        if (packageSha256 !== packageSidecar.trim() || packageSha256 !== evidenceValue.packageSha256) continue;

        const members = await listRecoveryPackageMembers(packagePath);
        const manifestBytes = await readTarMember(packagePath, 'manifest.json', MAX_MANIFEST_BYTES);
        const manifestValidation = validateRecoveryManifest(JSON.parse(manifestBytes.toString('utf8')) as unknown);
        if (!manifestValidation.ok) continue;
        const manifest = manifestValidation.manifest;
        if (manifest.backupSetId !== backupId || manifest.scope !== 'recovery-set'
          || manifest.createdAtUtc !== evidenceValue.createdAtUtc) continue;

        const manifestDigest = createHash('sha256').update(manifestBytes).digest('hex');
        const manifestSidecar = (await readTarMember(packagePath, 'manifest.sha256', 128)).toString('utf8');
        if (!/^[a-f0-9]{64}\n$/.test(manifestSidecar)
          || manifestSidecar.trim() !== manifestDigest
          || manifestDigest !== evidenceValue.manifestSha256) continue;

        const expectedMembers = new Set(['manifest.json', 'manifest.sha256']);
        const componentDigests: StoredComponentDigest[] = [];
        const componentSummaries: BackupSummary['components'] = [];
        let inventoryValid = true;
        for (const component of manifest.components) {
          const memberName = 'components/' + component.kind + '/' + component.archiveFilename;
          expectedMembers.add(memberName);
          const member = members.find((candidate) => candidate.name === memberName);
          if (!member || member.sizeBytes !== component.sizeBytes) {
            inventoryValid = false;
            break;
          }
          const actual = await hashTarMember(packagePath, memberName);
          if (actual.sizeBytes !== component.sizeBytes || actual.sha256 !== component.sha256) {
            inventoryValid = false;
            break;
          }
          componentDigests.push({ kind: component.kind, sizeBytes: actual.sizeBytes, sha256: actual.sha256 });
          componentSummaries.push({
            kind: component.kind,
            sizeBytes: component.sizeBytes,
            encrypted: true,
            required: component.kind === 'database'
              || component.kind === 'runtime-config'
              || component.kind === 'runtime-secrets'
              || ((component.kind === 'caddy-data' || component.kind === 'caddy-config') && manifest.ingress.enabled),
          });
        }
        if (!inventoryValid || expectedMembers.size !== members.length
          || members.some((member) => !expectedMembers.has(member.name))) continue;

        const summary: BackupSummary = {
          id: parseBackupId(backupId)!,
          createdAtUtc: manifest.createdAtUtc,
          type: 'recovery-set',
          origin: manifest.origin,
          sourceProvenance: 'local-job',
          formatVersion: 2,
          folioVersion: manifest.folio.version,
          databaseVersion: manifest.database.serverVersion,
          schemaVersion: manifest.database.schemaVersion,
          sizeBytes: packageStat.size,
          status: 'unverified',
          integrityState: 'unchecked',
          restoreTest: { status: 'not-tested', lastTestedAtUtc: null, failureCode: null },
          compatibility: {
            state: 'warning',
            warnings: ['A disposable restore has not been tested; integrity verification does not prove restoreability.'],
          },
          components: componentSummaries,
        };
        const validSummary = validateBackupSummary(summary);
        if (!validSummary.ok) continue;
        discovered.push({
          summary: validSummary.value,
          packageFileName,
          packageSha256,
          manifestSha256: manifestDigest,
          componentDigests,
        });
      } catch {
        // Untrusted, incomplete or concurrently changing package directories stay unindexed.
        continue;
      }
    }

    if (discovered.length === 0) return;
    await this.serialized(async () => {
      let changed = false;
      for (const record of discovered) {
        if (this.state.backups.some((current) => current.summary.id === record.summary.id)) continue;
        if (this.state.backups.length >= MAX_BACKUPS) break;
        this.state.backups.unshift(record);
        changed = true;
      }
      if (changed) {
        this.state.backups.sort((left, right) => Date.parse(right.summary.createdAtUtc) - Date.parse(left.summary.createdAtUtc));
        await this.persist();
      }
    });
  }

  private hasActiveBackupJob(): boolean {
    return this.state.jobs.some((job) => job.operation === 'backup'
      && (job.state === 'queued' || job.state === 'running' || job.state === 'verifying'));
  }

  /** Keep the Settings deadline and scheduler retry gate on the same UTC calculation. */
  private latestDatabaseBackupAt(): string | null {
    let latestTimestamp = Number.NEGATIVE_INFINITY;
    let latestAtUtc: string | null = null;
    for (const record of this.state.backups) {
      if (record.summary.type !== 'database') continue;
      const timestamp = Date.parse(record.summary.createdAtUtc);
      if (Number.isFinite(timestamp) && timestamp > latestTimestamp) {
        latestTimestamp = timestamp;
        latestAtUtc = record.summary.createdAtUtc;
      }
    }
    return latestAtUtc;
  }

  private nextScheduledRunAt(schedule: BackupScheduleInput): string | null {
    if (!schedule.enabled || this.hasActiveBackupJob()) return null;

    const lastSuccessfulBackupAt = this.latestDatabaseBackupAt();
    const latestScheduledFailure = this.state.jobs.find((job) => (
      job.operation === 'backup' && job.origin === 'scheduled' && job.state === 'failed'
    ));
    const latestFailureAt = latestScheduledFailure?.finishedAtUtc
      ?? latestScheduledFailure?.createdAtUtc
      ?? null;
    const timestamps = [lastSuccessfulBackupAt, latestFailureAt]
      .filter((value): value is string => value !== null)
      .map((value) => Date.parse(value))
      .filter(Number.isFinite);
    const intervalMs = schedule.intervalHours * 60 * 60 * 1000;
    const nextDueMs = timestamps.length > 0
      ? Math.max(...timestamps) + intervalMs
      : this.now().getTime();
    return new Date(nextDueMs).toISOString();
  }

  async getSchedule(): Promise<BackupSchedule | null> {
    return this.serialized(() => {
      const schedule = this.state.schedule;
      if (!schedule) return null;
      const lastSuccessAtUtc = this.latestDatabaseBackupAt();
      return {
        ...clone(schedule),
        lastSuccessAtUtc,
        nextDueAtUtc: this.nextScheduledRunAt(schedule),
      };
    });
  }

  async listJobs(): Promise<BackupJob[]> {
    return this.serialized(() => this.state.jobs.map((job) => clone(job)));
  }

  async updateSchedule(input: BackupScheduleInput): Promise<BackupSchedule> {
    const validated = validateBackupScheduleInput(input);
    if (!validated.ok) {
      throw new BackupManagerError('operation-failed', 'The schedule settings are invalid. Check the interval, timezone, scope and retention fields.');
    }
    if (validated.value.scope !== 'database') {
      throw new BackupManagerError('operation-conflict', 'Only Database only scope is available until complete recovery-set capture is integrated.');
    }
    if (validated.value.retention.enabled) {
      throw new BackupManagerError('operation-conflict', 'Automatic pruning remains disabled until authenticated integrity verification is available.');
    }

    await this.serialized(async () => {
      this.state.schedule = clone(validated.value);
      await this.persist();
    });
    const result = await this.getSchedule();
    if (!result) throw new BackupManagerError('manager-unavailable', 'The backup schedule could not be loaded.');
    return result;
  }

  async createBackup(input: CreateBackupInput): Promise<BackupJob> {
    const key = parseIdempotencyKey(input.idempotencyKey);
    if (!key) throw new BackupManagerError('operation-failed', 'The backup request identifier is invalid.');
    if (input.scope !== undefined && input.scope !== 'database') {
      throw new BackupManagerError('operation-conflict', 'Only Database only backups are available until complete recovery-set capture is integrated.');
    }
    const job = await this.enqueueBackup(key, 'manual');
    this.startWorker();
    return job;
  }

  async runScheduledBackupIfDue(): Promise<BackupJob | null> {
    const due = await this.serialized(() => {
      const schedule = this.state.schedule;
      const nextDueAtUtc = schedule ? this.nextScheduledRunAt(schedule) : null;
      return nextDueAtUtc !== null && this.now().getTime() >= Date.parse(nextDueAtUtc);
    });
    if (!due) return null;
    const job = await this.enqueueBackup(randomUUID(), 'scheduled');
    this.startWorker();
    return job;
  }

  async waitForIdle(): Promise<void> {
    while (this.worker) await this.worker;
    await this.serialized(() => undefined);
  }

  /** Return a bounded list of scheduled database packages awaiting authenticated verification. */
  async listPendingScheduledVerificationIds(): Promise<string[]> {
    return this.serialized(() => this.state.backups
      .filter((record) => record.summary.origin === 'scheduled'
        && record.summary.sourceProvenance === 'local-job'
        && record.summary.type === 'database'
        && record.summary.formatVersion === 2
        && record.summary.status === 'unverified'
        && record.summary.integrityState === 'unchecked'
        && record.verificationReceipt === undefined)
      .sort((left, right) => left.summary.createdAtUtc.localeCompare(right.summary.createdAtUtc))
      .slice(0, 20)
      .map((record) => record.summary.id));
  }

  async getJob(jobId: string): Promise<BackupJob | null> {
    const id = parseBackupJobId(jobId);
    if (!id) return null;
    return this.serialized(() => {
      const job = this.state.jobs.find((candidate) => candidate.id === id);
      return job ? clone(job) : null;
    });
  }

  async getBackupDetails(backupId: string): Promise<BackupDetails | null> {
    await this.refreshRecoverySetPackages();
    const id = parseBackupId(backupId);
    if (!id) return null;
    return this.serialized(() => {
      const record = this.state.backups.find((candidate) => candidate.summary.id === id);
      if (!record) return null;
      return {
        summary: clone(record.summary),
        manifest: null,
        components: clone(record.summary.components),
        verification: {
          integrityState: record.summary.integrityState,
          checkedAtUtc: record.verificationReceipt?.checkedAtUtc ?? null,
          failureCode: record.verificationReceipt?.failureCode ?? null,
        },
      };
    });
  }

  /**
   * Accept an authenticated receipt from the isolated verifier. The manager
   * re-hashes the current package and binds every claim to immutable creation
   * evidence before allowing the integrity state to change.
   */
  async recordVerificationReceipt(backupId: string, input: unknown): Promise<void> {
    const id = parseBackupId(backupId);
    const validated = validateBackupVerificationReceipt(input);
    if (!id || !validated.ok || validated.value.backupId !== id) {
      throw new BackupManagerError('operation-failed', 'The verification receipt is invalid.');
    }
    const receipt = validated.value;
    await this.refreshRecoverySetPackages();

    await this.serialized(async () => {
      const record = this.state.backups.find((candidate) => candidate.summary.id === id);
      if (!record) {
        throw new BackupManagerError('operation-conflict', 'The recovery point no longer exists.');
      }
      if (!record.packageSha256 || !record.manifestSha256 || !record.componentDigests) {
        throw new BackupManagerError('operation-conflict', 'This recovery point predates digest-bound verification and cannot be promoted.');
      }
      const packagePath = path.join(this.options.packageDirectory, id, record.packageFileName);
      const directoryStat = await lstat(path.dirname(packagePath)).catch(() => null);
      const fileStat = await lstat(packagePath).catch(() => null);
      if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()
        || !fileStat?.isFile() || fileStat.isSymbolicLink()
        || fileStat.size !== record.summary.sizeBytes) {
        throw new BackupManagerError('manager-unavailable', 'The recovery package is temporarily unavailable.');
      }

      const actualPackageSha256 = await sha256File(packagePath);
      if (actualPackageSha256 !== record.packageSha256
        || receipt.packageSha256 !== record.packageSha256
        || receipt.manifestSha256 !== record.manifestSha256) {
        throw new BackupManagerError('operation-conflict', 'The recovery package or manifest digest changed; verification evidence was rejected.');
      }

      if ((record.summary.type !== 'database' && record.summary.type !== 'recovery-set') || record.summary.formatVersion !== 2) {
        throw new BackupManagerError('operation-conflict', 'This verifier accepts only supported format-2 database or complete recovery-set packages.');
      }

      const expectedComponents = new Map(record.componentDigests.map((component) => [component.kind, component]));
      for (const component of receipt.components) {
        const expected = expectedComponents.get(component.kind);
        if (!expected || expected.sizeBytes !== component.sizeBytes || expected.sha256 !== component.sha256) {
          throw new BackupManagerError('operation-conflict', 'The verification receipt component inventory does not match the recorded package.');
        }
      }
      if (receipt.result === 'verified') {
        if (receipt.components.length !== expectedComponents.size
          || receipt.components.some((component) => !component.payloadVerified)) {
          throw new BackupManagerError('operation-conflict', 'Only complete format-2 recovery component evidence can mark this recovery point verified.');
        }
      }

      if (record.verificationReceipt) {
        if (JSON.stringify(record.verificationReceipt) === JSON.stringify(receipt)) return;
        throw new BackupManagerError('operation-conflict', 'Conflicting verification evidence was already recorded for this recovery point.');
      }

      record.verificationReceipt = clone(receipt);
      record.summary.integrityState = receipt.result;
      record.summary.status = receipt.result;
      await this.persist();
    });
  }

  async getStagedUpload(_uploadId: string): Promise<StagedBackup | null> {
    return null;
  }

  async stageUpload(_input: StagedBackupUpload): Promise<StagedBackup> {
    throw new BackupManagerError('operation-conflict', 'Upload staging is not enabled until the bounded archive validator is available.');
  }

  async deleteBackup(backupId: string, _request: RetentionDeleteRequest): Promise<void> {
    const id = parseBackupId(backupId);
    if (!id) return;
    const record = await this.serialized(() => this.state.backups.find((candidate) => candidate.summary.id === id) ?? null);
    if (!record) throw new BackupManagerError('operation-conflict', 'The recovery point no longer exists.');
    throw new BackupManagerError('operation-conflict', 'This recovery point is unverified and protected; deletion is unavailable.');
  }

  async getDownload(backupId: string): Promise<BackupDownload> {
    await this.refreshRecoverySetPackages();
    const id = parseBackupId(backupId);
    if (!id) throw new BackupManagerError('operation-conflict', 'The recovery point was not found.');
    return this.serialized(async () => {
      const record = this.state.backups.find((candidate) => candidate.summary.id === id) ?? null;
      if (!record) throw new BackupManagerError('operation-conflict', 'The recovery point was not found.');
      const filePath = path.join(this.options.packageDirectory, id, record.packageFileName);
      const directoryStat = await lstat(path.dirname(filePath)).catch(() => null);
      const fileStat = await lstat(filePath).catch(() => null);
      if (!directoryStat?.isDirectory() || directoryStat.isSymbolicLink()
        || !fileStat?.isFile() || fileStat.isSymbolicLink()
        || fileStat.size !== record.summary.sizeBytes) {
        throw new BackupManagerError('manager-unavailable', 'The recovery package is temporarily unavailable.');
      }

      this.activeDownloads.set(id, (this.activeDownloads.get(id) ?? 0) + 1);
      const stream = createReadStream(filePath);
      let released = false;
      const release = async () => {
        if (released) return;
        released = true;
        await this.serialized(() => {
          const active = this.activeDownloads.get(id) ?? 0;
          if (active <= 1) this.activeDownloads.delete(id);
          else this.activeDownloads.set(id, active - 1);
        });
      };
      const body = (async function* (): AsyncGenerator<Uint8Array> {
        try {
          for await (const chunk of stream) yield chunk;
        } finally {
          await release();
        }
      })();
      return {
        fileName: record.packageFileName,
        contentType: 'application/vnd.folio.backup',
        sizeBytes: record.summary.sizeBytes,
        body,
      };
    });
  }

  async previewRetention(policy: RetentionPolicy): Promise<RetentionPreview> {
    const validated = validateRetentionPolicy(policy);
    if (!validated.ok) {
      throw new BackupManagerError('operation-failed', 'The retention preview settings are invalid.');
    }
    await this.refreshRecoverySetPackages();
    return this.serialized(() => {
      const backups = this.state.backups.map((record) => clone(record.summary));
      const indexRevision = `revision-${this.state.revision}`;
      const inUseBackupIds = [...this.activeDownloads.keys()];
      const activeBackupIds = this.hasActiveBackupJob() ? backups.map((backup) => backup.id) : [];
      const plan = planRetention(backups.map((backup) => ({
        backupId: backup.id,
        createdAtUtc: backup.createdAtUtc,
        sizeBytes: backup.sizeBytes,
        complete: hasCompleteComponentInventory(backup),
        integrityVerified: backup.status === 'verified' && backup.integrityState === 'verified',
      })), validated.value, {
        now: this.now(),
        inUseBackupIds,
        activeBackupIds,
      });
      const byId = new Map(backups.map((backup) => [backup.id, backup]));
      const preview = {
        generatedAtUtc: this.timestamp(),
        indexRevision,
        eligible: plan.eligibleBackupIds.map((backupId) => {
          const backup = byId.get(backupId);
          if (!backup) throw new BackupManagerError('manager-unavailable', 'The retention preview index changed unexpectedly.');
          return { backupId, sizeBytes: backup.sizeBytes };
        }),
        protected: plan.protected,
        estimatedReclaimedBytes: plan.estimatedReclaimedBytes,
      };
      const result = validateRetentionPreview(preview, backups, {
        currentIndexRevision: indexRevision,
        inUseBackupIds,
      });
      if (!result.ok) throw new BackupManagerError('manager-unavailable', 'The retention preview could not be validated.');
      return result.value;
    });
  }

  private async recoverInterruptedJobs(): Promise<void> {
    await this.serialized(async () => {
      let changed = false;
      for (const job of this.state.jobs) {
        if (job.state !== 'queued' && job.state !== 'running' && job.state !== 'verifying') continue;
        job.state = 'failed';
        job.finishedAtUtc = this.timestamp();
        job.phase = 'Manager restarted before the operation finished';
        job.progress = normalizeBackupJobProgress(job.phase);
        job.failureCode = 'manager-restarted';
        job.message = 'The operation was interrupted by a manager restart. It was not automatically replayed.';
        changed = true;
      }
      if (changed) await this.persist();
    });
  }
}

export async function createBackupManager(options: BackupManagerOptions): Promise<BackupManager> {
  return BackupManager.create(options);
}
