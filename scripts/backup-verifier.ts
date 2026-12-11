import { createHash } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';

import { parseRecoveryManifestJson } from '../src/backups/recovery-manifest.ts';
import type { BackupVerificationReceipt } from '../src/backups/verification-evidence.ts';

const execFileAsync = promisify(execFile);
const BACKUP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const MAX_PACKAGE_BYTES = 16 * 1024 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 128 * 1024;
const MAX_SQL_BYTES = 16 * 1024 * 1024 * 1024;
const MAX_SQL_LINE_CHARS = 8 * 1024 * 1024;
const VERIFIER_VERSION = '1.0.0';

function fail(message: string): never {
  throw new Error(message);
}

async function requireRegularFile(filePath: string, minBytes: number, maxBytes: number, label: string) {
  const stat = await lstat(filePath).catch(() => null);
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size < minBytes || stat.size > maxBytes) {
    fail(label + ' is missing, unsafe or outside its supported size.');
  }
  return stat;
}

async function readSingleLineSecret(filePath: string, label: string): Promise<string> {
  await requireRegularFile(filePath, 32, 4096, label);
  const value = (await readFile(filePath, 'utf8')).replace(/\r?\n$/, '');
  if (!value || value.includes('\n') || value.includes('\r')) fail(label + ' must contain exactly one line.');
  return value;
}

async function readTrustedRecipients(filePath: string): Promise<Set<string>> {
  await requireRegularFile(filePath, 1, 32 * 1024, 'The trusted public-recipient file');
  const contents = await readFile(filePath, 'utf8');
  if (contents.includes('\r')) fail('The trusted public-recipient file is malformed.');
  const recipients = contents.split('\n').filter(Boolean);
  if (recipients.length < 1 || recipients.length > 8
    || recipients.some((recipient) => !/^age1pq1[023456789acdefghjklmnpqrstuvwxyz]+$/.test(recipient))
    || new Set(recipients).size !== recipients.length) {
    fail('The trusted public-recipient file is invalid.');
  }
  return new Set(recipients);
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

async function extractTarMember(packagePath: string, member: string, maximumBytes: number): Promise<Buffer> {
  const result = await execFileAsync('tar', ['-xOf', packagePath, member], {
    timeout: 30_000,
    maxBuffer: maximumBytes,
    encoding: 'buffer',
  });
  if (!Buffer.isBuffer(result.stdout) || result.stdout.length > maximumBytes) {
    fail('The recovery package metadata exceeded its supported size.');
  }
  return result.stdout;
}

interface PackageMember {
  name: string;
  sizeBytes: number;
}

async function listSafePackageMembers(packagePath: string): Promise<PackageMember[]> {
  const result = await execFileAsync('tar', [
    '--list',
    '--verbose',
    '--numeric-owner',
    '--full-time',
    '--quoting-style=escape',
    '--file',
    packagePath,
  ], {
    timeout: 30_000,
    maxBuffer: 32 * 1024,
    encoding: 'utf8',
  });
  const lines = result.stdout.split('\n').filter(Boolean);
  if (lines.length !== 3) fail('The database-only package contains an unexpected member count.');

  const members: PackageMember[] = [];
  const seen = new Set<string>();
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
      || !/^(manifest\.json|manifest\.sha256|components\/database\/[a-z0-9][a-z0-9._-]{0,123}\.age)$/.test(name)
      || name.includes('..')
      || seen.has(name)) {
      fail('The recovery package contains an unsafe, duplicate or unsupported member.');
    }
    const sizeBytes = Number(sizeText);
    if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_PACKAGE_BYTES) {
      fail('A recovery package member has an invalid size.');
    }
    seen.add(name);
    members.push({ name, sizeBytes });
  }
  if (!seen.has('manifest.json') || !seen.has('manifest.sha256')
    || members.filter((member) => member.name.startsWith('components/database/')).length !== 1) {
    fail('The database-only package inventory is incomplete.');
  }
  return members;
}

function assertManifestRecipients(recipientIds: readonly string[], trustedRecipients: ReadonlySet<string>): void {
  if (recipientIds.length < 1 || recipientIds.length > 8
    || new Set(recipientIds).size !== recipientIds.length
    || recipientIds.some((recipient) => !trustedRecipients.has(recipient))) {
    fail('The package recipient metadata is not trusted by this verifier configuration.');
  }
}

function waitForSuccessfulExit(child: ReturnType<typeof spawn>, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once('error', () => reject(new Error(message)));
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(message)));
  });
}

async function hashTarMember(packagePath: string, member: string): Promise<{ sizeBytes: number; sha256: string }> {
  const child = spawn('tar', ['-xOf', packagePath, member], { stdio: ['ignore', 'pipe', 'ignore'] });
  const hash = createHash('sha256');
  let sizeBytes = 0;
  for await (const chunk of child.stdout as Readable) {
    sizeBytes += chunk.length;
    if (sizeBytes > MAX_PACKAGE_BYTES) {
      child.kill('SIGKILL');
      fail('The encrypted database component exceeds the supported size.');
    }
    hash.update(chunk);
  }
  await waitForSuccessfulExit(child, 'The database component could not be read from the package.');
  return { sizeBytes, sha256: hash.digest('hex') };
}

function inspectSqlLine(
  lineValue: string,
  databaseName: string,
  found: { header: boolean; create: boolean; use: boolean },
): void {
  const line = lineValue.replace(/\r$/, '');
  const quote = String.fromCharCode(96);
  if (line.startsWith('-- Host:')) {
    const marker = 'Database: ' + databaseName;
    const markerIndex = line.indexOf(marker);
    if (markerIndex < 0 || line.slice(markerIndex + marker.length).trim() !== '') {
      fail('The decrypted SQL database identity did not match the configured database.');
    }
    found.header = true;
  }
  if (line.startsWith('CREATE DATABASE ')) {
    if (!line.includes(quote + databaseName + quote)) {
      fail('The decrypted SQL CREATE DATABASE target did not match the configured database.');
    }
    found.create = true;
  }
  if (line.startsWith('USE ' + quote)) {
    let statement = line.slice(('USE ' + quote).length);
    if (!(statement.endsWith(quote + ';'))) fail('The decrypted SQL USE statement was malformed.');
    statement = statement.slice(0, -2).replaceAll(quote + quote, quote);
    if (statement !== databaseName) fail('The decrypted SQL USE target did not match the configured database.');
    found.use = true;
  }
}

async function validateSqlDump(stream: Readable, databaseName: string): Promise<void> {
  const decoder = new TextDecoder();
  const found = { header: false, create: false, use: false };
  let pending = '';
  let totalBytes = 0;

  for await (const chunk of stream) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_SQL_BYTES) fail('The decrypted SQL payload exceeds the supported expansion limit.');
    pending += decoder.decode(chunk, { stream: true });
    if (pending.length > MAX_SQL_LINE_CHARS && !pending.includes('\n')) {
      fail('A decrypted SQL line exceeds the supported limit.');
    }
    let newline = pending.indexOf('\n');
    while (newline >= 0) {
      inspectSqlLine(pending.slice(0, newline), databaseName, found);
      pending = pending.slice(newline + 1);
      if (pending.length > MAX_SQL_LINE_CHARS && !pending.includes('\n')) {
        fail('A decrypted SQL line exceeds the supported limit.');
      }
      newline = pending.indexOf('\n');
    }
  }
  pending += decoder.decode();
  if (pending.length > 0) inspectSqlLine(pending, databaseName, found);
  if (!found.header || !found.create || !found.use) {
    fail('The decrypted SQL payload did not contain the required database identity statements.');
  }
}

async function validateAuthenticatedPayload(
  packagePath: string,
  member: string,
  identityFile: string,
  databaseName: string,
): Promise<void> {
  const tar = spawn('tar', ['-xOf', packagePath, member], { stdio: ['ignore', 'pipe', 'ignore'] });
  const age = spawn('age', ['-d', '-i', identityFile, '-'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, AGE_PQC_REQUIRED: 'ALLOW_ONLY_DECRYPT' },
  });
  const gzip = spawn('gzip', ['-dc'], { stdio: ['pipe', 'pipe', 'ignore'] });

  const tarToAge = pipeline(tar.stdout!, age.stdin!);
  const ageToGzip = pipeline(age.stdout!, gzip.stdin!);
  const sqlValidation = validateSqlDump(gzip.stdout as Readable, databaseName);
  const exits = [
    waitForSuccessfulExit(tar, 'The database ciphertext could not be streamed from the package.'),
    waitForSuccessfulExit(age, 'Age authenticated decryption failed.'),
    waitForSuccessfulExit(gzip, 'The decrypted database gzip payload is corrupt.'),
  ];
  try {
    await Promise.all([tarToAge, ageToGzip, sqlValidation, ...exits]);
  } catch {
    tar.kill('SIGKILL');
    age.kill('SIGKILL');
    gzip.kill('SIGKILL');
    await Promise.allSettled([tarToAge, ageToGzip, sqlValidation, ...exits]);
    fail('The database ciphertext, authenticated decryption, gzip stream or SQL identity validation failed.');
  }
}
