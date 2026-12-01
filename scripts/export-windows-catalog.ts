import 'dotenv/config';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGzip } from 'node:zlib';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

interface ChildExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface CreateDatabaseBackupOptions {
  dumpExecutable: string;
  dumpArguments: string[];
  outputDirectory: string;
  databaseName: string;
  password: string;
}

export interface DatabaseBackupFiles {
  archivePath: string;
  checksumPath: string;
  metadataPath: string;
}

function validateDatabaseName(value: string): void {
  if (!/^[A-Za-z0-9_]+$/.test(value)) {
    throw new Error('DB_NAME must contain only letters, numbers and underscores.');
  }
}

export async function createDatabaseBackup(
  options: CreateDatabaseBackupOptions,
): Promise<DatabaseBackupFiles> {
  validateDatabaseName(options.databaseName);
  await fs.mkdir(options.outputDirectory, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const stem = `folio-db-${timestamp}-${randomUUID().slice(0, 8)}`;
  const archivePath = path.join(options.outputDirectory, `${stem}.sql.gz`);
  const checksumPath = `${archivePath}.sha256`;
  const metadataPath = `${archivePath}.meta`;
  const temporaryArchive = `${archivePath}.partial`;
  const temporaryChecksum = `${checksumPath}.partial`;
  const temporaryMetadata = `${metadataPath}.partial`;

  const child = spawn(options.dumpExecutable, options.dumpArguments, {
    env: { ...process.env, MYSQL_PWD: options.password },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  let stderr = '';
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
    if (stderr.length < 8192) stderr += chunk.slice(0, 8192 - stderr.length);
  });

  const childExit = new Promise<ChildExit>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
  const digest = createHash('sha256');
  const digestStream = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      digest.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    if (!child.stdout) throw new Error('MariaDB dump process did not expose stdout.');
    const [exit] = await Promise.all([
      childExit,
      pipeline(
        child.stdout,
        createGzip(),
        digestStream,
        createWriteStream(temporaryArchive, { flags: 'wx', mode: 0o600 }),
      ),
    ]);
    if (exit.code !== 0) {
      const status = exit.signal ? `signal ${exit.signal}` : `exit code ${exit.code}`;
      throw new Error(`MariaDB dump failed with ${status}.${stderr.trim() ? `\n${stderr.trim()}` : ''}`);
    }

    const checksum = digest.digest('hex');
    const createdAt = new Date().toISOString();
    await fs.writeFile(temporaryChecksum, `${checksum}\n`, { flag: 'wx', mode: 0o600 });
    await fs.writeFile(
      temporaryMetadata,
      `format=1\ndatabase=${options.databaseName}\ncreated_at_utc=${createdAt}\n`,
      { flag: 'wx', mode: 0o600 },
    );

    await fs.rename(temporaryMetadata, metadataPath);
    await fs.rename(temporaryChecksum, checksumPath);
    await fs.rename(temporaryArchive, archivePath);

    return { archivePath, checksumPath, metadataPath };
  } catch (error) {
    child.kill();
    await Promise.all([
      fs.rm(temporaryArchive, { force: true }),
      fs.rm(temporaryChecksum, { force: true }),
      fs.rm(temporaryMetadata, { force: true }),
      fs.rm(checksumPath, { force: true }),
      fs.rm(metadataPath, { force: true }),
    ]);
    throw error;
  }
}

async function findMariaDbDumpExecutable(): Promise<string> {
  const configured = process.env.MARIADB_DUMP_PATH?.trim();
  if (configured) {
    const stat = await fs.stat(configured).catch(() => null);
    if (stat?.isFile()) return configured;
    throw new Error(`MARIADB_DUMP_PATH does not point to a file: ${configured}`);
  }

  const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const entries = await fs.readdir(programFiles, { withFileTypes: true }).catch(() => []);
  const installations = entries
    .filter((entry) => entry.isDirectory() && /^MariaDB/i.test(entry.name))
    .sort((left, right) => right.name.localeCompare(left.name, undefined, { numeric: true }));

  for (const installation of installations) {
    for (const executable of ['mariadb-dump.exe', 'mysqldump.exe']) {
      const candidate = path.join(programFiles, installation.name, 'bin', executable);
      const stat = await fs.stat(candidate).catch(() => null);
      if (stat?.isFile()) return candidate;
    }
  }

  throw new Error('Could not find mariadb-dump.exe under Program Files\\MariaDB*. Set MARIADB_DUMP_PATH to its full path.');
}

async function runExport(): Promise<void> {
  const databaseName = (process.env.DB_NAME || 'local_design_library').trim();
  const host = (process.env.DB_HOST || '127.0.0.1').trim();
  const port = Number(process.env.DB_PORT || 3306);
  const user = (process.env.DB_USER || 'root').trim();
  const password = process.env.DB_PASSWORD || '';

  validateDatabaseName(databaseName);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user) {
    throw new Error('DB_HOST, DB_PORT or DB_USER is invalid in .env.');
  }

  const executable = await findMariaDbDumpExecutable();
  const dumpArguments = [
    '--protocol=TCP',
    `--host=${host}`,
    `--port=${port}`,
    `--user=${user}`,
    '--single-transaction',
    '--quick',
    '--routines',
    '--events',
    '--triggers',
    '--hex-blob',
    '--add-drop-database',
    '--databases',
    databaseName,
  ];
  const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
  const outputDirectory = path.resolve(process.argv[2] || path.join(scriptDirectory, '..', 'backups'));
  const backup = await createDatabaseBackup({
    dumpExecutable: executable,
    dumpArguments,
    outputDirectory,
    databaseName,
    password,
  });

  console.log(`Database backup created: ${backup.archivePath}`);
  console.log(`Keep these three files together:\n  ${backup.archivePath}\n  ${backup.checksumPath}\n  ${backup.metadataPath}`);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath && pathToFileURL(invokedPath).href === import.meta.url) {
  runExport().catch((error: unknown) => {
    console.error('Windows catalog export failed:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
