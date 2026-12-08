import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chmod, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';

interface CommandResult {
  stdout: string;
  stderr: string;
}

interface RecoveryEnvironment {
  projectName: string;
  databaseName: string;
  recoveryRoot: string;
  backupDirectory: string;
  envFile: string;
  libraryDirectory: string;
  secretsDirectory: string;
}

interface BackupPackage {
  fileName: string;
  metadata: Map<string, string>;
}

const SOURCE_PATH = '/folio-migration-recovery-source';
const PROJECT_NAME = 'B4 Migration Recovery Project';
const SCAN_ID = '00000000-0000-4000-8000-000000000001';
let composeArgs: string[] = [];
let recoveryEnvironment: RecoveryEnvironment | null = null;
let rootClientFile = '';

function run(command: string, args: string[], input?: Buffer | string): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: process.env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => { stdout += chunk; });
    child.stderr.on('data', (chunk: string) => { stderr += chunk; });
    child.stdin.end(input);
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      const status = code === null ? String(signal ?? 'unknown signal') : String(code);
      reject(new Error(
        command + ' failed (exit ' + status + ').\n' +
        stderr.slice(-12000) + '\n' + stdout.slice(-12000),
      ));
    });
  });
}

async function compose(args: string[]): Promise<CommandResult> {
  return run('docker', ['compose', ...composeArgs, ...args]);
}

function requireEnvironment(): RecoveryEnvironment {
  assert.equal(process.platform, 'linux', 'B4 recovery is restricted to a disposable Linux CI runner.');
  assert.equal(process.env.GITHUB_ACTIONS, 'true', 'Refusing to use a developer or owner Docker environment.');
  assert.equal(process.env.FOLIO_MIGRATION_RECOVERY_SMOKE, '1');
  const runnerTemp = process.env.RUNNER_TEMP;
  assert.ok(runnerTemp && path.isAbsolute(runnerTemp), 'RUNNER_TEMP must be an absolute CI directory.');
  const projectName = process.env.COMPOSE_PROJECT_NAME ?? '';
  assert.match(projectName, /^folio_migration_recovery_[0-9]+_[0-9]+$/);
  const recoveryRoot = path.join(runnerTemp, 'folio-migration-recovery');
  return {
    projectName,
    databaseName: projectName,
    recoveryRoot,
    backupDirectory: path.join(recoveryRoot, 'backups'),
    envFile: path.join(recoveryRoot, '.env'),
    libraryDirectory: path.join(recoveryRoot, 'library'),
    secretsDirectory: path.join(recoveryRoot, 'secrets'),
  };
}

async function prepareEnvironment(environment: RecoveryEnvironment): Promise<void> {
  await mkdir(environment.backupDirectory, { recursive: true, mode: 0o700 });
  await mkdir(environment.libraryDirectory, { recursive: true, mode: 0o700 });
  await mkdir(environment.secretsDirectory, { recursive: true, mode: 0o700 });

  const values: Record<string, string> = {
    db_password: randomBytes(32).toString('hex'),
    db_root_password: randomBytes(32).toString('hex'),
    db_worker_password: randomBytes(32).toString('hex'),
    db_migrator_password: randomBytes(32).toString('hex'),
    auth_password: randomBytes(24).toString('base64url'),
    session_secret: randomBytes(32).toString('hex'),
  };
  const secretPaths: string[] = [];
  for (const [name, value] of Object.entries(values)) {
    const file = path.join(environment.secretsDirectory, name);
    await writeFile(file, value, { flag: 'wx', mode: 0o600 });
    secretPaths.push(file);
  }

  const group = (await run('docker', [
    'run', '--rm', '--entrypoint', 'id', 'folio:local', '-g', 'node',
  ])).stdout.trim();
  assert.match(group, /^[0-9]+$/);
  await run('sudo', ['chgrp', group, environment.secretsDirectory, ...secretPaths]);
  for (const file of secretPaths) await chmod(file, 0o640);
  await chmod(environment.secretsDirectory, 0o750);

  const uid = process.getuid?.();
  const gid = process.getgid?.();
  assert.ok(uid !== undefined && gid !== undefined, 'A POSIX CI runner UID/GID is required.');
  const lines = [
    'COMPOSE_PROJECT_NAME=' + environment.projectName,
    'FOLIO_LIBRARY_PATH=' + environment.libraryDirectory,
    'FOLIO_BACKUP_PATH=' + environment.backupDirectory,
    'FOLIO_BACKUP_UID=' + String(uid),
    'FOLIO_BACKUP_GID=' + String(gid),
    'FOLIO_SECRETS_PATH=' + environment.secretsDirectory,
    'FOLIO_AGE_RECIPIENTS_PATH=' + path.join(environment.secretsDirectory, 'age-recipients.txt'),
    'FOLIO_AGE_IDENTITY_PATH=' + path.join(environment.secretsDirectory, 'age-identity.txt'),
    'FOLIO_PORT=5057',
    'DB_NAME=' + environment.databaseName,
    'DB_USER=folio_recovery_app',
    'DB_APP_USER=folio_recovery_app',
    'DB_WORKER_USER=folio_recovery_worker',
    'DB_MIGRATOR_USER=folio_recovery_migrator',
  ];
  await writeFile(environment.envFile, lines.join('\n') + '\n', { mode: 0o600 });
  await chmod(environment.recoveryRoot, 0o700);
  await chmod(environment.envFile, 0o600);


  rootClientFile = '/tmp/' + environment.projectName + '-client.cnf';
}


async function generateAgeKeyPair(environment: RecoveryEnvironment): Promise<void> {
  const uid = process.getuid?.();
  const gid = process.getgid?.();
  assert.ok(uid !== undefined && gid !== undefined, 'A POSIX CI runner UID/GID is required.');
  const shell = [
    'set -euo pipefail',
    'umask 077',
    'age-keygen -o /age-keys/age-identity.txt >/dev/null 2>&1',
    'age-keygen -y /age-keys/age-identity.txt > /age-keys/age-recipients.txt',
    'chmod 600 /age-keys/age-identity.txt /age-keys/age-recipients.txt',
  ].join('; ');
  await run('docker', [
    'run', '--rm', '--user', String(uid) + ':' + String(gid),
    '--volume', environment.secretsDirectory + ':/age-keys',
    '--entrypoint', '/bin/bash', 'folio-maintenance:local', '-ec', shell,
  ]);
}

async function waitForMariaDb(): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try {
      await compose(['exec', '-T', 'db', 'healthcheck.sh', '--connect', '--innodb_initialized']);
      return;
    } catch {
      await delay(1000);
    }
  }
  throw new Error('Disposable MariaDB did not become healthy within 60 seconds.');
}

async function prepareRootClient(): Promise<void> {
  const shell = [
    'umask 077',
    'password="$(cat /run/secrets/db_root_password)"',
    'printf "[client]\\nuser=root\\npassword=\\"%s\\"\\n" "$password" > ' + rootClientFile,
    'chmod 600 ' + rootClientFile,
    'unset password',
  ].join('; ');
  await compose(['exec', '-T', 'db', 'sh', '-ec', shell]);
}

function databaseName(): string {
  assert.ok(recoveryEnvironment);
  return recoveryEnvironment.databaseName;
}

async function query(sql: string): Promise<string[]> {
  const result = await compose([
    'exec', '-T', 'db', 'mariadb',
    '--defaults-file=' + rootClientFile,
    '--batch', '--raw', '--skip-column-names',
    databaseName(), '-e', sql,
  ]);
  return result.stdout.trimEnd().split(/\r?\n/).filter((line) => line.length > 0);
}

async function scalar(sql: string): Promise<string> {
  const rows = await query(sql);
  assert.equal(rows.length, 1, 'Expected exactly one scalar row.');
  return rows[0];
}

async function runStartupChain(): Promise<void> {
  for (const service of ['provision-db-users', 'migrate', 'grant-db-users']) {
    const result = await compose(['run', '--rm', '--no-deps', service]);
    assert.ok(result.stdout.length > 0 || result.stderr.length > 0, service + ' should report its completion.');
    console.info('PASS: one-shot startup phase ' + service);
  }
}

async function seedFixture(): Promise<void> {
  await query(
    "INSERT INTO sources (path, path_hash, visible) VALUES (" +
    "'" + SOURCE_PATH + "', SHA2('" + SOURCE_PATH + "', 256), 1)",
  );
  await query(
    "INSERT INTO projects (name, description, color, is_pinned, is_archived, sort_order) VALUES (" +
    "'" + PROJECT_NAME + "', 'pre-migration recovery sentinel', '#345678', 0, 0, 17)",
  );
  await query(
    "INSERT INTO scan_state (source_id, scan_id, status, processed, discovered, queue_built, warning, last_error) " +
    "SELECT id, '" + SCAN_ID + "', 'complete', 12, 42, 1, 1, 'pre-migration scan sentinel' " +
    "FROM sources WHERE path = '" + SOURCE_PATH + "'",
  );

  const imageColumns = '(source_id, relative_path, relative_path_hash, file_name, category, extension, ' +
    'size_bytes, modified_ns, scan_id, width, height, mime_type, preview_status, preview_error)';
  const imageRows = [
    "SELECT id, 'older.png', SHA2('older.png', 256), 'recovery-older.png', 'recovery', 'png', " +
    "128, 1700000000000000000, '" + SCAN_ID + "', 32, 24, 'image/png', 'complete', '' " +
    "FROM sources WHERE path = '" + SOURCE_PATH + "'",
    "SELECT id, 'newer.png', SHA2('newer.png', 256), 'recovery-newer.png', 'recovery', 'png', " +
    "256, 1700000001000000000, '" + SCAN_ID + "', 32, 24, 'image/png', 'complete', '' " +
    "FROM sources WHERE path = '" + SOURCE_PATH + "'",
  ];
  for (const row of imageRows) await query('INSERT INTO images ' + imageColumns + ' ' + row);

  await query(
    "INSERT INTO project_images (project_id, image_id, sort_order, added_at) " +
    "SELECT p.id, i.id, 50, '2026-12-06 09:00:00' FROM projects p JOIN images i " +
    "ON i.file_name = 'recovery-older.png' WHERE p.name = '" + PROJECT_NAME + "'",
  );
  await query(
    "INSERT INTO project_images (project_id, image_id, sort_order, added_at) " +
    "SELECT p.id, i.id, 60, '2026-12-06 10:00:00' FROM projects p JOIN images i " +
    "ON i.file_name = 'recovery-newer.png' WHERE p.name = '" + PROJECT_NAME + "'",
  );
  await verifyFixtureRows();
  console.info('PASS: deterministic source, project, images, membership and scan state seeded');
}

async function verifyFixtureRows(): Promise<void> {
  assert.equal(await scalar("SELECT COUNT(*) FROM sources WHERE path = '" + SOURCE_PATH + "'"), '1');
  assert.equal(await scalar(
    "SELECT COUNT(*) FROM projects WHERE name = '" + PROJECT_NAME + "' AND color = '#345678'",
  ), '1');
  assert.equal(await scalar(
    "SELECT COUNT(*) FROM images WHERE file_name IN ('recovery-older.png', 'recovery-newer.png')",
  ), '2');
  assert.equal(await scalar(
    "SELECT COUNT(*) FROM project_images pi JOIN projects p ON p.id = pi.project_id " +
    "WHERE p.name = '" + PROJECT_NAME + "'",
  ), '2');
}

async function downgradeToRecognizedLegacySchema(): Promise<void> {
  await query(
    "UPDATE scan_state st JOIN sources s ON s.id = st.source_id " +
    "SET st.status = 'complete', st.processed = 12, st.discovered = 42, st.queue_built = 1, " +
    "st.warning = 1, st.last_error = 'pre-migration scan sentinel' WHERE s.path = '" + SOURCE_PATH + "'",
  );
  await query('ALTER TABLE images DROP COLUMN preview_error');
  await query('ALTER TABLE images DROP COLUMN preview_status');
  await query('ALTER TABLE images DROP COLUMN mime_type');
  await query('ALTER TABLE projects DROP COLUMN is_archived');
  await query('ALTER TABLE projects DROP COLUMN is_pinned');
  await query('ALTER TABLE projects DROP COLUMN description');
  await query('ALTER TABLE project_images DROP INDEX project_images_order');
  await query('ALTER TABLE project_images DROP COLUMN sort_order');
  await query('ALTER TABLE scan_state DROP COLUMN queue_built');
  await query('ALTER TABLE scan_state DROP COLUMN discovered');
  await query('DROP TABLE image_palette_colors');
  await query('DROP TABLE image_visual_analysis');
  await query('DROP TABLE scan_queue');
  await query('DROP TABLE folio_schema_migrations');
  await verifyLegacySchema();
  await verifyLegacyFixture();
  console.info('PASS: known legacy shape restored without altering sentinel rows');
}

async function verifyLegacySchema(): Promise<void> {
  assert.equal(await scalar(
    "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND (" +
    "(TABLE_NAME = 'images' AND COLUMN_NAME IN ('mime_type', 'preview_status', 'preview_error')) OR " +
    "(TABLE_NAME = 'projects' AND COLUMN_NAME IN ('description', 'is_pinned', 'is_archived')) OR " +
    "(TABLE_NAME = 'project_images' AND COLUMN_NAME = 'sort_order') OR " +
    "(TABLE_NAME = 'scan_state' AND COLUMN_NAME IN ('discovered', 'queue_built')))",
  ), '0');
  assert.equal(await scalar(
    "SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() " +
    "AND TABLE_NAME = 'project_images' AND INDEX_NAME = 'project_images_order'",
  ), '0');
  assert.equal(await scalar(
    "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() " +
    "AND TABLE_NAME IN ('folio_schema_migrations', 'scan_queue', 'image_visual_analysis', 'image_palette_colors')",
  ), '0');
}

async function verifyLegacyFixture(): Promise<void> {
  await verifyFixtureRows();
  assert.equal(await scalar(
    "SELECT CONCAT(st.status, '|', st.processed, '|', st.warning, '|', st.last_error) " +
    "FROM scan_state st JOIN sources s ON s.id = st.source_id WHERE s.path = '" + SOURCE_PATH + "'",
  ), 'complete|12|1|pre-migration scan sentinel');
}

async function verifyCurrentSchema(): Promise<void> {
  assert.equal(await scalar(
    "SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND (" +
    "(TABLE_NAME = 'images' AND COLUMN_NAME IN ('mime_type', 'preview_status', 'preview_error')) OR " +
    "(TABLE_NAME = 'projects' AND COLUMN_NAME IN ('description', 'is_pinned', 'is_archived')) OR " +
    "(TABLE_NAME = 'project_images' AND COLUMN_NAME = 'sort_order') OR " +
    "(TABLE_NAME = 'scan_state' AND COLUMN_NAME IN ('discovered', 'queue_built')))",
  ), '9');
  assert.equal(await scalar(
    "SELECT COUNT(*) FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() " +
    "AND TABLE_NAME = 'project_images' AND INDEX_NAME = 'project_images_order'",
  ), '2');
  assert.equal(await scalar(
    "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() " +
    "AND TABLE_NAME IN ('folio_schema_migrations', 'scan_queue', 'image_visual_analysis', 'image_palette_colors')",
  ), '4');
  assert.equal(await scalar(
    "SELECT CONCAT(mode, '|', state) FROM folio_schema_migrations WHERE version = '0001'",
  ), 'legacy|applied');
}

async function verifyCurrentFixture(): Promise<void> {
  await verifyCurrentSchema();
  await verifyFixtureRows();
  assert.equal(await scalar(
    "SELECT CONCAT(st.status, '|', st.processed, '|', st.discovered, '|', st.queue_built, '|', st.warning, '|', st.last_error) " +
    "FROM scan_state st JOIN sources s ON s.id = st.source_id WHERE s.path = '" + SOURCE_PATH + "'",
  ), 'pending|0|0|0|0|');
  assert.deepEqual(await query(
    "SELECT CONCAT(i.file_name, '|', pi.sort_order) FROM project_images pi " +
    "JOIN projects p ON p.id = pi.project_id JOIN images i ON i.id = pi.image_id " +
    "WHERE p.name = '" + PROJECT_NAME + "' ORDER BY pi.sort_order",
  ), ['recovery-newer.png|0', 'recovery-older.png|1']);
}

async function backupPackage(fileName: string): Promise<BackupPackage> {
  assert.match(fileName, /^folio-db-[A-Za-z0-9._-]+\.sql\.gz\.age$/);
  assert.ok(recoveryEnvironment);
  const archivePath = path.join(recoveryEnvironment.backupDirectory, fileName);
  const checksumPath = archivePath + '.sha256';
  const metadataPath = archivePath + '.meta';
  for (const file of [archivePath, checksumPath, metadataPath]) {
    const info = await lstat(file);
    assert.ok(info.isFile() && !info.isSymbolicLink(), 'Backup package members must be regular files.');
    assert.equal(info.mode & 0o777, 0o600, 'Backup package members must use mode 0600.');
  }
  const archive = await readFile(archivePath);
  assert.ok(archive.subarray(0, 32).toString('ascii').startsWith('age-encryption.org/v1'));
  assert.equal(archive.includes(Buffer.from('CREATE TABLE')), false, 'Backup ciphertext must not contain plaintext SQL.');
  const expectedDigest = (await readFile(checksumPath, 'utf8')).trim();
  assert.match(expectedDigest, /^[a-f0-9]{64}$/);
  assert.equal(createHash('sha256').update(archive).digest('hex'), expectedDigest);
  const metadataText = await readFile(metadataPath, 'utf8');
  assert.ok(metadataText.startsWith('format=2\n'), 'New backups must declare format=2.');
  const metadata = new Map<string, string>();
  for (const line of metadataText.trim().split(/\r?\n/)) {
    const separator = line.indexOf('=');
    assert.ok(separator > 0, 'Backup metadata must contain key/value entries.');
    const key = line.slice(0, separator);
    assert.equal(metadata.has(key), false, 'Backup metadata keys must be unique.');
    metadata.set(key, line.slice(separator + 1));
  }
  assert.equal(metadata.get('format'), '2');
  assert.equal(metadata.get('database'), databaseName());
  assert.match(metadata.get('created_at_utc') ?? '', /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
  assert.ok(metadata.get('server_version'));
  assert.ok(metadata.get('schema_version'));
  assert.equal(metadata.get('compression'), 'gzip');
  assert.equal(metadata.get('encryption'), 'age');
  assert.equal(metadata.get('archive_size_bytes'), String(archive.byteLength));
  assert.match(metadata.get('recipient_ids') ?? '', /^age1pq1[a-z0-9]+$/);
  return { fileName, metadata };
}

async function verifyBackup(fileName: string): Promise<void> {
  const output = await compose([
    '--profile', 'restore', 'run', '--rm', '--no-deps',
    'db-restore-tools', 'verify', fileName,
  ]);
  assert.ok(
    (output.stdout + output.stderr).includes('Backup integrity and payload verification passed:'),
    'The restore helper must authenticate/decompress the complete backup payload.',
  );
}

async function createBackup(): Promise<string> {
  const output = await compose([
    '--profile', 'maintenance', 'run', '--rm', '--no-deps', 'db-tools', 'backup',
  ]);
  const match = (output.stdout + output.stderr)
    .match(/Encrypted database backup created: \/backups\/(folio-db-[A-Za-z0-9._-]+\.sql\.gz\.age)/);
  assert.ok(match, 'db-tools must report the immutable encrypted archive name.');
  await backupPackage(match[1]);
  await verifyBackup(match[1]);
  console.info('PASS: db-tools created, checksummed and authenticated ' + match[1]);
  return match[1];
}

async function restoreBackup(fileName: string): Promise<BackupPackage> {
  const output = await compose([
    '--profile', 'restore', 'run', '--rm', '--no-deps',
    'db-restore-tools', 'restore', fileName, '--replace-database',
  ]);
  const combined = output.stdout + output.stderr;
  assert.ok(combined.includes('Database restore completed.'), 'db-restore-tools must report successful restore.');
  const match = combined.match(/Encrypted safety backup retained at: \/backups\/(folio-db-[A-Za-z0-9._-]+\.sql\.gz\.age)/);
  assert.ok(match, 'Restore must report the retained encrypted safety backup.');
  const safetyPackage = await backupPackage(match[1]);
  await verifyBackup(match[1]);
  console.info('PASS: restore retained and validated encrypted safety backup ' + match[1]);
  return safetyPackage;
}

async function createLegacyFormat1Backup(): Promise<string> {
  assert.ok(recoveryEnvironment);
  const dump = await compose([
    'exec', '-T', 'db', 'mariadb-dump',
    '--defaults-file=' + rootClientFile,
    '--single-transaction', '--quick', '--routines', '--events', '--triggers', '--hex-blob',
    '--add-drop-database', '--databases', databaseName(),
  ]);
  assert.ok(dump.stdout.includes('CREATE TABLE'), 'The legacy fixture must contain SQL dump statements.');
  const archive = gzipSync(Buffer.from(dump.stdout, 'utf8'));
  const fileName = 'folio-db-legacy-fixture-' + Date.now() + '-' + randomBytes(4).toString('hex') + '.sql.gz';
  const archivePath = path.join(recoveryEnvironment.backupDirectory, fileName);
  await writeFile(archivePath, archive, { flag: 'wx', mode: 0o600 });
  const digest = createHash('sha256').update(archive).digest('hex');
  await writeFile(archivePath + '.sha256', digest + '\n', { flag: 'wx', mode: 0o600 });
  const createdAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  await writeFile(
    archivePath + '.meta',
    'format=1\n' + 'database=' + databaseName() + '\n' + 'created_at_utc=' + createdAt + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  console.info('PASS: synthetic historical format-1 SQL archive created in the disposable CI fixture');
  return fileName;
}

async function restoreAttempt(fileName: string, overrides: string[] = []): Promise<CommandResult> {
  return compose([
    '--profile', 'restore', 'run', '--rm', '--no-deps', ...overrides,
    'db-restore-tools', 'restore', fileName, '--replace-database',
  ]);
}


async function createEncryptedMismatchedDatabaseBackup(): Promise<string> {
  assert.ok(recoveryEnvironment);
  const uid = process.getuid?.();
  const gid = process.getgid?.();
  assert.ok(uid !== undefined && gid !== undefined, 'A POSIX CI runner UID/GID is required.');
  const fileName = 'folio-db-wrong-database-' + Date.now() + '-' + randomBytes(4).toString('hex') + '.sql.gz.age';
  const archivePath = path.join(recoveryEnvironment.backupDirectory, fileName);
  const serverVersion = await scalar('SELECT VERSION()');
  const schemaVersion = await scalar(
    "SELECT COALESCE(MAX(version), 'legacy') FROM folio_schema_migrations WHERE state = 'applied'",
  );
  const recipients = (await readFile(path.join(recoveryEnvironment.secretsDirectory, 'age-recipients.txt'), 'utf8')).trim();
  // The untrusted component metadata claims the expected database, while the authenticated SQL says otherwise.
  const sql = [
    '-- Host: localhost    Database: not_folio',
    '-- Server version 11.4.14-MariaDB',
    'CREATE DATABASE /*!32312 IF NOT EXISTS*/ \`not_folio\`;',
    'USE \`not_folio\`;',
    '',
  ].join('\n');
  const compressed = gzipSync(Buffer.from(sql, 'utf8'));
  await run('docker', [
    'run', '--rm', '--interactive', '--user', String(uid) + ':' + String(gid),
    '--env', 'AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT',
    '--volume', recoveryEnvironment.secretsDirectory + ':/age-keys:ro',
    '--volume', recoveryEnvironment.backupDirectory + ':/backups',
    '--entrypoint', '/usr/local/bin/age', 'folio-maintenance:local',
    '-R', '/age-keys/age-recipients.txt', '-o', '/backups/' + fileName,
  ], compressed);
  const archive = await readFile(archivePath);
  const digest = createHash('sha256').update(archive).digest('hex');
  const createdAt = new Date().toISOString().slice(0, 19) + 'Z';
  const metadata = [
    'format=2',
    'database=' + databaseName(),
    'created_at_utc=' + createdAt,
    'server_version=' + serverVersion,
    'schema_version=' + schemaVersion,
    'compression=gzip',
    'encryption=age',
    'archive_size_bytes=' + archive.byteLength,
    'recipient_ids=' + recipients,
    '',
  ].join('\n');
  await writeFile(archivePath + '.sha256', digest + '\n', { flag: 'wx', mode: 0o600 });
  await writeFile(archivePath + '.meta', metadata, { flag: 'wx', mode: 0o600 });
  return fileName;
}

async function createEncryptedImportFailureBackup(): Promise<string> {
  assert.ok(recoveryEnvironment);
  const uid = process.getuid?.();
  const gid = process.getgid?.();
  assert.ok(uid !== undefined && gid !== undefined, 'A POSIX CI runner UID/GID is required.');
  const fileName = 'folio-db-import-failure-' + Date.now() + '-' + randomBytes(4).toString('hex') + '.sql.gz.age';
  const archivePath = path.join(recoveryEnvironment.backupDirectory, fileName);
  const serverVersion = await scalar('SELECT VERSION()');
  const schemaVersion = await scalar(
    "SELECT COALESCE(MAX(version), 'legacy') FROM folio_schema_migrations WHERE state = 'applied'",
  );
  const recipients = (await readFile(path.join(recoveryEnvironment.secretsDirectory, 'age-recipients.txt'), 'utf8')).trim();
  const sql = [
    '-- Host: localhost    Database: ' + databaseName(),
    '-- Server version 11.4.14-MariaDB',
    'CREATE DATABASE /*!32312 IF NOT EXISTS*/ \`' + databaseName() + '\`;',
    'USE \`' + databaseName() + '\`;',
    "UPDATE projects SET name = 'B4 Import Failure Mutation' WHERE name = '" + PROJECT_NAME + "';",
    'THIS IS INTENTIONALLY INVALID SQL;',
    '',
  ].join('\n');
  const compressed = gzipSync(Buffer.from(sql, 'utf8'));
  await run('docker', [
    'run', '--rm', '--interactive', '--user', String(uid) + ':' + String(gid),
    '--env', 'AGE_PQC_REQUIRED=ALLOW_ONLY_DECRYPT',
    '--volume', recoveryEnvironment.secretsDirectory + ':/age-keys:ro',
    '--volume', recoveryEnvironment.backupDirectory + ':/backups',
    '--entrypoint', '/usr/local/bin/age', 'folio-maintenance:local',
    '-R', '/age-keys/age-recipients.txt', '-o', '/backups/' + fileName,
  ], compressed);
  const archive = await readFile(archivePath);
  const digest = createHash('sha256').update(archive).digest('hex');
  const createdAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
  const metadata = [
    'format=2',
    'database=' + databaseName(),
    'created_at_utc=' + createdAt,
    'server_version=' + serverVersion,
    'schema_version=' + schemaVersion,
    'compression=gzip',
    'encryption=age',
    'archive_size_bytes=' + archive.byteLength,
    'recipient_ids=' + recipients,
    '',
  ].join('\n');
  await writeFile(archivePath + '.sha256', digest + '\n', { flag: 'wx', mode: 0o600 });
  await writeFile(archivePath + '.meta', metadata, { flag: 'wx', mode: 0o600 });
  return fileName;
}

async function backupNames(): Promise<string[]> {
  assert.ok(recoveryEnvironment);
  return (await readdir(recoveryEnvironment.backupDirectory)).sort();
}

async function assertRestoreRejectedWithoutBackupMutation(
  fileName: string,
  overrides: string[],
  expectedError: RegExp,
): Promise<void> {
  const before = await backupNames();
  const beforeProject = await scalar("SELECT COUNT(*) FROM projects WHERE name = '" + PROJECT_NAME + "'");
  let failure = '';
  try {
    await restoreAttempt(fileName, overrides);
  } catch (error) {
    failure = error instanceof Error ? error.message : String(error);
  }
  assert.match(failure, expectedError);
  assert.deepEqual(await backupNames(), before, 'Preflight rejection must not create a safety backup or alter the archive set.');
  assert.equal(
    await scalar("SELECT COUNT(*) FROM projects WHERE name = '" + PROJECT_NAME + "'"),
    beforeProject,
    'Preflight rejection must leave the live database unchanged.',
  );
}

async function runRecoveryProof(): Promise<void> {
  assert.deepEqual(await query(
    "SELECT CONCAT(mode, '|', state) FROM folio_schema_migrations WHERE version = '0001'",
  ), ['fresh|applied']);
  await seedFixture();
  await downgradeToRecognizedLegacySchema();

  const preMigrationBackup = await createBackup();
  const preMigrationPackage = await backupPackage(preMigrationBackup);
  assert.equal(preMigrationPackage.metadata.get('schema_version'), 'legacy');
  console.info('PASS: encrypted pre-migration backup records the recognized legacy schema');

  await runStartupChain();
  await verifyCurrentFixture();
  console.info('PASS: legacy migration preserved catalog, reset scan state and backfilled project order');

  const preRestoreSafetyBackup = await restoreBackup(preMigrationBackup);
  assert.equal(preRestoreSafetyBackup.metadata.get('format'), '2');
  assert.notEqual(preRestoreSafetyBackup.metadata.get('schema_version'), 'legacy');
  await verifyLegacySchema();
  await verifyLegacyFixture();
  console.info('PASS: encrypted format-2 archive restored legacy schema and sentinel rows');

  await runStartupChain();
  await verifyCurrentFixture();
  console.info('PASS: restored legacy database migrated again with identical results');

  const postMigrationBackup = await createBackup();
  const postMigrationPackage = await backupPackage(postMigrationBackup);
  assert.notEqual(postMigrationPackage.metadata.get('schema_version'), 'legacy');
  await query(
    "UPDATE projects SET name = 'B4 Post Backup Mutation' WHERE name = '" + PROJECT_NAME + "'",
  );
  await query(
    "UPDATE scan_state st JOIN sources s ON s.id = st.source_id SET st.status = 'error', " +
    "st.last_error = 'post-backup mutation sentinel' WHERE s.path = '" + SOURCE_PATH + "'",
  );

  const postRestoreSafetyBackup = await restoreBackup(postMigrationBackup);
  assert.equal(postRestoreSafetyBackup.metadata.get('format'), '2');
  await runStartupChain();
  await verifyCurrentFixture();
  console.info('PASS: encrypted format-2 restore recovered pre-mutation state and idempotent startup');

  const legacyFormat1 = await createLegacyFormat1Backup();
  await query("UPDATE projects SET name = 'B4 Format1 Mutation' WHERE name = '" + PROJECT_NAME + "'");
  const format1SafetyBackup = await restoreBackup(legacyFormat1);
  assert.equal(format1SafetyBackup.metadata.get('format'), '2');
  await verifyCurrentFixture();
  console.info('PASS: legacy unencrypted format-1 archive restored with an encrypted format-2 safety copy');

  await assertRestoreRejectedWithoutBackupMutation(
    postMigrationBackup,
    ['-e', 'AGE_IDENTITY_FILE=/run/secrets/missing_age_identity'],
    /AGE_IDENTITY_FILE must reference a readable regular identity file/,
  );

  assert.ok(recoveryEnvironment);
  const wrongIdentity = path.join(recoveryEnvironment.secretsDirectory, 'wrong-age-identity.txt');
  const uid = process.getuid?.();
  const gid = process.getgid?.();
  assert.ok(uid !== undefined && gid !== undefined);
  await run('docker', [
    'run', '--rm', '--user', String(uid) + ':' + String(gid),
    '--volume', recoveryEnvironment.secretsDirectory + ':/age-keys',
    '--entrypoint', '/bin/bash', 'folio-maintenance:local', '-ec',
    'umask 077; age-keygen -o /age-keys/wrong-age-identity.txt >/dev/null 2>&1; chmod 600 /age-keys/wrong-age-identity.txt',
  ]);
  await assertRestoreRejectedWithoutBackupMutation(
    postMigrationBackup,
    ['--volume', wrongIdentity + ':/run/folio-wrong-identity:ro', '-e', 'AGE_IDENTITY_FILE=/run/folio-wrong-identity'],
    /cannot decrypt a safety backup encrypted to the configured public recipients/,
  );

  const originalArchivePath = path.join(recoveryEnvironment.backupDirectory, postMigrationBackup);
  const originalArchive = await readFile(originalArchivePath);
  const tamperedArchive = Buffer.from(originalArchive);
  tamperedArchive[tamperedArchive.length - 1] = tamperedArchive[tamperedArchive.length - 1]! ^ 1;
  const tamperedName = postMigrationBackup.replace(/\.sql\.gz\.age$/, '-tampered.sql.gz.age');
  const tamperedPath = path.join(recoveryEnvironment.backupDirectory, tamperedName);
  await writeFile(tamperedPath, tamperedArchive, { flag: 'wx', mode: 0o600 });
  await writeFile(
    tamperedPath + '.sha256',
    createHash('sha256').update(tamperedArchive).digest('hex') + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  await writeFile(
    tamperedPath + '.meta',
    await readFile(originalArchivePath + '.meta'),
    { flag: 'wx', mode: 0o600 },
  );
  await assertRestoreRejectedWithoutBackupMutation(
    tamperedName,
    [],
    /Encrypted backup authentication, gzip validation or database identity validation failed; refusing to restore/,
  );
  console.info('PASS: missing/wrong identities and authenticated-ciphertext tampering fail before database replacement');

  const wrongDatabaseBackup = await createEncryptedMismatchedDatabaseBackup();
  await assertRestoreRejectedWithoutBackupMutation(
    wrongDatabaseBackup,
    [],
    /database header does not match the configured database/i,
  );
  console.info('PASS: authenticated SQL payload database identity is checked independently of editable component metadata');

  const invalidSqlBackup = await createEncryptedImportFailureBackup();
  const beforeImportFailure = await backupNames();
  let importFailure = '';
  try {
    await restoreAttempt(invalidSqlBackup);
  } catch (error) {
    importFailure = error instanceof Error ? error.message : String(error);
  }
  assert.match(importFailure, /pre-restore database was recovered from/i);
  assert.equal(await scalar("SELECT COUNT(*) FROM projects WHERE name = '" + PROJECT_NAME + "'"), '1');
  assert.equal(await scalar("SELECT COUNT(*) FROM projects WHERE name = 'B4 Import Failure Mutation'"), '0');
  assert.ok((await backupNames()).length > beforeImportFailure.length, 'A retained encrypted safety archive must remain after rollback.');
  await verifyCurrentFixture();
  console.info('PASS: SQL import failure rolled back through the encrypted safety backup');
}

async function main(): Promise<void> {
  const environment = requireEnvironment();
  recoveryEnvironment = environment;
  composeArgs = [
    '--project-name', environment.projectName,
    '--env-file', environment.envFile,
    '--file', path.join(process.cwd(), 'compose.yaml'),
  ];
  try {
    await prepareEnvironment(environment);
    await compose(['config', '--quiet']);
    await compose(['--profile', 'maintenance', 'build', 'db-tools']);
    await generateAgeKeyPair(environment);
    composeArgs.push('--file', path.join(process.cwd(), 'compose.recovery.yaml'));
    await compose(['config', '--quiet']);
    await compose(['up', '-d', 'db']);
    await waitForMariaDb();
    await prepareRootClient();
    console.info('PASS: isolated MariaDB started; app and worker were not started');
    await runStartupChain();
    await runRecoveryProof();
    console.info('PASS: B4 migration backup/restore recovery proof');
  } finally {
    try {
      await compose(['down', '--volumes', '--remove-orphans']);
    } catch (error) {
      console.error(
        'Compose cleanup will be retried by the unconditional workflow cleanup step:',
        error instanceof Error ? error.message : String(error),
      );
    }
  }
}

main().catch((error: unknown) => {
  console.error(
    'Folio migration backup/restore recovery smoke failed:',
    error instanceof Error ? error.message : String(error),
  );
  process.exitCode = 1;
});
