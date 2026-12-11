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
