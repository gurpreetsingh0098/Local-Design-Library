import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';

const MAX_SQL_BYTES = 16 * 1024 * 1024 * 1024;
const MAX_SQL_LINE_CHARS = 8 * 1024 * 1024;

function fail(message: string): never {
  throw new Error(message);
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

function waitForSuccessfulExit(child: ReturnType<typeof spawn>, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once('error', () => reject(new Error(message)));
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(message)));
  });
}

/**
 * Authenticate and inspect a packaged database component without persisting
 * decrypted bytes or importing SQL into a live database.
 */
export async function validateAuthenticatedPayload(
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
