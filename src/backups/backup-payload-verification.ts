import { spawn } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { Transform, type Readable } from 'node:stream';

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


const MAX_COMPONENT_ARCHIVE_STREAM_BYTES = 8 * 1024 * 1024 * 1024 + 32 * 1024 * 1024;
const MAX_COMPONENT_MEMBER_COUNT = 20_000;
const MAX_COMPONENT_PAYLOAD_BYTES = 8 * 1024 * 1024 * 1024;
const MAX_COMPONENT_LISTING_LINE_CHARS = 8192;

type VerifiedComponentKind = 'runtime-config' | 'runtime-secrets' | 'caddy-data' | 'caddy-config';

const RUNTIME_SECRET_NAMES = new Set([
  'db_password',
  'db_worker_password',
  'db_migrator_password',
  'db_root_password',
  'auth_password',
  'session_secret',
]);
const RUNTIME_CONFIG_NAMES = new Set([
  '.env',
  'compose.yaml',
  'compose.recovery.yaml',
  'caddy/Caddyfile',
  'caddy/entrypoint.sh',
]);

function validateComponentListingLine(
  lineValue: string,
  component: VerifiedComponentKind,
  state: { count: number; fileCount: number; totalBytes: number; seen: Set<string> },
): void {
  const columns = lineValue.trim().split(/\s+/);
  if (columns.length !== 6) fail('The encrypted component contains an ambiguous tar member listing.');

  const mode = columns[0] ?? '';
  const sizeText = columns[2] ?? '';
  const ownerText = columns[1] ?? '';
  if ((mode[0] !== '-' && mode[0] !== 'd') || mode.length < 10
    || !/^[0-9]+$/.test(sizeText)) {
    fail('The encrypted component contains an unsupported tar member type or size.');
  }

  const sizeBytes = Number(sizeText);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0) {
    fail('The encrypted component contains an invalid tar member size.');
  }
  state.totalBytes += sizeBytes;
  if (!Number.isSafeInteger(state.totalBytes) || state.totalBytes > MAX_COMPONENT_PAYLOAD_BYTES) {
    fail('The encrypted component expands beyond the supported payload limit.');
  }

  state.count += 1;
  if (state.count > MAX_COMPONENT_MEMBER_COUNT) {
    fail('The encrypted component contains too many tar members.');
  }

  const owner = ownerText.split('/');
  if (owner.length !== 2 || !/^[0-9]+$/.test(owner[0] ?? '') || !/^[0-9]+$/.test(owner[1] ?? '')) {
    fail('The encrypted component contains invalid numeric ownership metadata.');
  }

  let member = columns[5] ?? '';
  if (member.startsWith('./')) member = member.slice(2);
  if (member.endsWith('/')) member = member.slice(0, -1);
  if (!member) member = '.';
  if (member.length > 1024) fail('The encrypted component contains an overlong tar member path.');
  if (member !== '.' && (
    member.startsWith('/')
    || member.split('/').some((part) => part === '.' || part === '..' || part === '')
    || !/^[A-Za-z0-9._/@+-]+$/.test(member)
  )) {
    fail('The encrypted component contains an absolute, traversal or unsupported path.');
  }
  if (state.seen.has(member)) fail('The encrypted component contains a duplicate tar member.');
  state.seen.add(member);

  const memberType = mode[0];
  if (component === 'caddy-data' || component === 'caddy-config') {
    // The Caddy component restore helpers run as this fixed non-root volume owner.
    if (!member.startsWith('caddy/') || owner[0] !== '10001' || owner[1] !== '10001') {
      fail('Caddy component members must remain beneath caddy/ with the Docker-managed volume owner.');
    }
  }

  if (component === 'caddy-data') {
    if (mode.includes('+')
      || mode[5] === 'w'
      || mode[6] === 's'
      || mode[6] === 'S'
      || mode[8] === 'w'
      || mode[9] === 't'
      || mode[9] === 'T') {
      fail('Caddy data contains widened group/other permissions or unsupported extended ACLs.');
    }
    if (/(^|\/)[^/]+\.key$/.test(member)) {
      if (memberType !== '-' || mode.slice(4, 7) !== '---' || mode.slice(7, 10) !== '---'
        || !/^rw?-/.test(mode.slice(1, 4)) || mode.includes('+')) {
        fail('Caddy private-key files must be regular, owner-readable and inaccessible to group/other users.');
      }
    }
  } else if (component === 'runtime-secrets') {
    if (memberType !== '-' || !RUNTIME_SECRET_NAMES.has(member)) {
      fail('The runtime-secrets component contains an unexpected entry.');
    }
  } else if (component === 'runtime-config') {
    if (memberType === 'd' && member === 'caddy') return;
    if (memberType !== '-' || !RUNTIME_CONFIG_NAMES.has(member)) {
      fail('The runtime-config component contains an unexpected entry.');
    }
    state.fileCount += 1;
  }
}

async function validateComponentTarListing(
  stream: Readable,
  component: VerifiedComponentKind,
): Promise<void> {
  const decoder = new TextDecoder();
  const state = { count: 0, fileCount: 0, totalBytes: 0, seen: new Set<string>() };
  let pending = '';

  const inspect = (line: string) => {
    if (!line) return;
    validateComponentListingLine(line, component, state);
  };

  for await (const chunk of stream) {
    pending += decoder.decode(chunk, { stream: true });
    let newline = pending.indexOf('\n');
    while (newline >= 0) {
      if (newline > MAX_COMPONENT_LISTING_LINE_CHARS) {
        fail('An encrypted component tar member listing exceeded its supported line length.');
      }
      inspect(pending.slice(0, newline));
      pending = pending.slice(newline + 1);
      newline = pending.indexOf('\n');
    }
    if (pending.length > MAX_COMPONENT_LISTING_LINE_CHARS) {
      fail('An encrypted component tar member listing exceeded its supported line length.');
    }
  }
  pending += decoder.decode();
  if (pending.length > MAX_COMPONENT_LISTING_LINE_CHARS) {
    fail('An encrypted component tar member listing exceeded its supported line length.');
  }
  inspect(pending);

  if (component === 'runtime-secrets' && state.count !== 6) {
    fail('The runtime-secrets component does not contain the complete required secret set.');
  }
  if (component === 'runtime-config' && state.fileCount !== 5) {
    fail('The runtime-config component does not contain the complete required configuration set.');
  }
}

/**
 * Authenticate a non-database component and validate its tar inventory without
 * extracting plaintext to disk or exposing it to the manager/application.
 */
export async function validateAuthenticatedComponentPayload(
  packagePath: string,
  member: string,
  identityFile: string,
  component: VerifiedComponentKind,
): Promise<void> {
  const outerTar = spawn('tar', ['-xOf', packagePath, member], { stdio: ['ignore', 'pipe', 'ignore'] });
  const age = spawn('age', ['-d', '-i', identityFile, '-'], {
    stdio: ['pipe', 'pipe', 'ignore'],
    env: { ...process.env, AGE_PQC_REQUIRED: 'ALLOW_ONLY_DECRYPT' },
  });
  const componentTar = spawn('tar', [
    // Read through the archive's zero-block padding to EOF. GNU tar may otherwise
    // close stdin after the first end marker while age is still streaming output.
    '--list', '--verbose', '--numeric-owner', '--full-time', '--quoting-style=escape',
    '--ignore-zeros', '--file=-',
  ], { stdio: ['pipe', 'pipe', 'ignore'] });

  let plaintextBytes = 0;
  const plaintextLimit = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      plaintextBytes += chunk.length;
      if (plaintextBytes > MAX_COMPONENT_ARCHIVE_STREAM_BYTES) {
        callback(new Error('The decrypted component archive exceeds its streaming limit.'));
        return;
      }
      callback(null, chunk);
    },
  });

  const outerTarToAge = pipeline(outerTar.stdout!, age.stdin!);
  const ageToComponentTar = pipeline(age.stdout!, plaintextLimit, componentTar.stdin!);
  const listingValidation = validateComponentTarListing(componentTar.stdout as Readable, component);
  const exits = [
    waitForSuccessfulExit(outerTar, 'The encrypted component could not be read from the recovery package.'),
    waitForSuccessfulExit(age, 'Age authenticated decryption failed for a recovery component.'),
    waitForSuccessfulExit(componentTar, 'The decrypted component tar archive is invalid.'),
  ];

  const labelledChecks: Array<[string, Promise<unknown>]> = [
    ['outer tar to age stdin', outerTarToAge],
    ['age output to component tar stdin', ageToComponentTar],
    ['component tar inventory', listingValidation],
    ['outer tar process exit', exits[0]!],
    ['age process exit', exits[1]!],
    ['component tar process exit', exits[2]!],
  ];
  const checked = labelledChecks.map(([label, check]) => check.catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown error';
    throw new Error(label + ': ' + message);
  }));

  try {
    await Promise.all(checked);
  } catch (error) {
    if (process.env.FOLIO_BACKUP_VERIFIER_DIAGNOSTICS === '1') {
      const message = error instanceof Error
        ? error.message.replace(/[\r\n\t]+/g, ' ').slice(0, 240)
        : 'Unknown component payload validation failure';
      process.stderr.write('Component payload diagnostic [' + component + ']: ' + message + '\n');
    }
    outerTar.kill('SIGKILL');
    age.kill('SIGKILL');
    componentTar.kill('SIGKILL');
    await Promise.allSettled([outerTarToAge, ageToComponentTar, listingValidation, ...exits]);
    fail('The component ciphertext, authenticated decryption or component-specific tar validation failed.');
  }
}
