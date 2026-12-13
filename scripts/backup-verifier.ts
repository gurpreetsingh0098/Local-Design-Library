import { createHash } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { lstat, readFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { promisify } from 'node:util';
import type { Readable } from 'node:stream';

import { parseRecoveryManifestJson } from '../src/backups/recovery-manifest.ts';
import type { BackupVerificationReceipt } from '../src/backups/verification-evidence.ts';
import { validateAuthenticatedComponentPayload, validateAuthenticatedPayload } from '../src/backups/backup-payload-verification.ts';

const execFileAsync = promisify(execFile);
const BACKUP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_PACKAGE_BYTES = 16 * 1024 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 128 * 1024;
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
  if (lines.length < 3 || lines.length > 10) {
    fail('The recovery package contains an unexpected member count.');
  }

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
      || !/^(manifest\.json|manifest\.sha256|components\/(database|runtime-config|runtime-secrets|caddy-data|caddy-config|app-data)\/[a-z0-9][a-z0-9._-]{0,123}\.age)$/.test(name)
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
  const components = members.filter((member) => member.name.startsWith('components/'));
  if (!seen.has('manifest.json') || !seen.has('manifest.sha256')
    || components.length < 1 || components.length > 8) {
    fail('The recovery package inventory is incomplete.');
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

function managerOrigin(managerUrl: string): string {
  const url = new URL(managerUrl);
  if (url.protocol !== 'http:' || url.hostname !== 'backup-manager' || url.port !== '5058'
    || url.pathname !== '/' || url.username || url.password || url.search || url.hash) {
    fail('The configured backup-manager verification endpoint is invalid.');
  }
  return url.origin;
}

async function fetchPendingBackupIds(
  managerUrl: string,
  verifierToken: string,
): Promise<string[]> {
  const response = await fetch(managerOrigin(managerUrl) + '/v1/verification-pending', {
    headers: { Authorization: 'Bearer ' + verifierToken },
    signal: AbortSignal.timeout(15_000),
    redirect: 'error',
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    fail('The backup manager could not provide pending verification work.');
  }
  if (!response.body) fail('The pending verification response was empty.');
  const chunks: Buffer[] = [];
  let responseBytes = 0;
  for await (const chunk of response.body) {
    responseBytes += chunk.byteLength;
    if (responseBytes > 4096) {
      await response.body.cancel().catch(() => {});
      fail('The pending verification response exceeded its supported size.');
    }
    chunks.push(Buffer.from(chunk));
  }
  const body = Buffer.concat(chunks).toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    fail('The pending verification response was invalid.');
  }
  if (!Array.isArray(parsed) || parsed.length > 20
    || new Set(parsed).size !== parsed.length
    || parsed.some((id) => typeof id !== 'string' || !BACKUP_ID_PATTERN.test(id))) {
    fail('The pending verification response contained invalid backup identifiers.');
  }
  return parsed as string[];
}

async function runPendingScheduledVerifications(
  managerUrl: string,
  identityFile: string,
  recipientsFile: string,
  tokenFile: string,
): Promise<void> {
  await requireRegularFile(identityFile, 1, 65_536, 'The operator-owned age identity');
  await readTrustedRecipients(recipientsFile);
  const verifierToken = await readSingleLineSecret(tokenFile, 'The verifier report token');
  const backupIds = await fetchPendingBackupIds(managerUrl, verifierToken);
  if (backupIds.length === 0) {
    process.stdout.write('No scheduled database backups await verification.\n');
    return;
  }

  let failed = 0;
  for (const backupId of backupIds) {
    const child = spawn(process.execPath, [process.argv[1]!, backupId], {
      stdio: 'inherit',
      env: process.env,
    });
    const exitCode = await new Promise<number>((resolve, reject) => {
      child.once('error', () => reject(new Error('A one-shot backup verifier could not be started.')));
      child.once('close', (code) => resolve(code ?? 1));
    });
    if (exitCode !== 0) failed += 1;
  }
  if (failed > 0) fail('One or more scheduled database packages remain unverified.');
  process.stdout.write('Verified ' + backupIds.length + ' scheduled database backup(s).\n');
}

function waitForSuccessfulExit(child: ReturnType<typeof spawn>, message: string): Promise<void> {
  return new Promise((resolve, reject) => {
    child.once('error', () => reject(new Error(message)));
    child.once('close', (code) => code === 0 ? resolve() : reject(new Error(message)));
  });
}

async function hashTarMember(packagePath: string, member: string): Promise<{ sizeBytes: number; sha256: string }> {
  const child = spawn('tar', ['-xOf', packagePath, member], { stdio: ['ignore', 'pipe', 'ignore'] });
  const exited = waitForSuccessfulExit(child, 'The database component could not be read from the package.');
  const hash = createHash('sha256');
  let sizeBytes = 0;
  try {
    for await (const chunk of child.stdout as Readable) {
      sizeBytes += chunk.length;
      if (sizeBytes > MAX_PACKAGE_BYTES) {
        child.kill('SIGKILL');
        fail('The encrypted database component exceeds the supported size.');
      }
      hash.update(chunk);
    }
    await exited;
    return { sizeBytes, sha256: hash.digest('hex') };
  } catch {
    child.kill('SIGKILL');
    await exited.catch(() => {});
    fail('The database component could not be read safely from the package.');
  }
}

async function postReceipt(
  managerUrl: string,
  verifierToken: string,
  receipt: BackupVerificationReceipt,
): Promise<void> {
  const origin = managerOrigin(managerUrl);
  const response = await fetch(origin + '/v1/verification-receipts/' + receipt.backupId, {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + verifierToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(receipt),
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status !== 204) {
    let diagnostic = '';
    if (process.env.FOLIO_BACKUP_VERIFIER_DIAGNOSTICS === '1') {
      const body = await response.text().catch(() => '');
      try {
        const parsed: unknown = JSON.parse(body);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          const value = parsed as Record<string, unknown>;
          const code = typeof value.code === 'string' ? value.code : '';
          const message = typeof value.message === 'string'
            ? value.message.replace(/[\\r\\n\\t]+/g, ' ').slice(0, 240)
            : '';
          diagnostic = [code, message].filter(Boolean).join(': ');
        }
      } catch {
        diagnostic = '';
      }
    } else {
      await response.body?.cancel().catch(() => {});
    }
    fail('The backup manager did not accept the verification receipt (HTTP ' + response.status
      + (diagnostic ? '; ' + diagnostic : '') + ').');
  }
}

async function main(): Promise<void> {
  if (process.argv.length !== 3) fail('Usage: folio backup verifier <backup-set-uuid|--pending>');
  const argument = process.argv[2] ?? '';
  const packageRoot = process.env.FOLIO_RECOVERY_PACKAGE_DIR ?? '/recovery-sets';
  const identityFile = process.env.FOLIO_AGE_IDENTITY_FILE ?? '';
  const recipientsFile = process.env.FOLIO_AGE_RECIPIENTS_FILE ?? '';
  const tokenFile = process.env.FOLIO_BACKUP_VERIFIER_TOKEN_FILE ?? '';
  const managerUrl = process.env.BACKUP_MANAGER_URL ?? 'http://backup-manager:5058';
  if (argument === '--pending') {
    await runPendingScheduledVerifications(managerUrl, identityFile, recipientsFile, tokenFile);
    return;
  }
  if (!BACKUP_ID_PATTERN.test(argument)) fail('Usage: folio backup verifier <backup-set-uuid|--pending>');
  const backupId = argument;
  const databaseName = process.env.FOLIO_DATABASE_NAME ?? 'folio';
  if (!/^[A-Za-z0-9_]{1,64}$/.test(databaseName)) fail('The configured database identifier is invalid.');
  await requireRegularFile(identityFile, 1, 65_536, 'The operator-owned age identity');
  const verifierToken = await readSingleLineSecret(tokenFile, 'The verifier report token');
  const trustedRecipients = await readTrustedRecipients(recipientsFile);

  const packageRootStat = await lstat(packageRoot).catch(() => null);
  if (!packageRootStat?.isDirectory() || packageRootStat.isSymbolicLink()) {
    fail('The recovery package directory is unavailable.');
  }
  const packageDirectory = packageRoot + '/' + backupId;
  const packageDirectoryStat = await lstat(packageDirectory).catch(() => null);
  if (!packageDirectoryStat?.isDirectory() || packageDirectoryStat.isSymbolicLink()) {
    fail('The selected recovery point is unavailable.');
  }

  const packageCandidates = ['folio-database-' + backupId + '.folio-backup', 'folio-recovery-set-' + backupId + '.folio-backup'];
  let packageFileName = '';
  let packagePath = '';
  for (const candidate of packageCandidates) {
    const candidatePath = packageDirectory + '/' + candidate;
    const candidateStat = await lstat(candidatePath).catch(() => null);
    if (candidateStat?.isFile() && !candidateStat.isSymbolicLink()) {
      if (packagePath) fail('The selected recovery point contains ambiguous package files.');
      packageFileName = candidate;
      packagePath = candidatePath;
    }
  }
  if (!packagePath) fail('The selected recovery package is unavailable.');
  await requireRegularFile(packagePath, 1, MAX_PACKAGE_BYTES, 'The selected recovery package');
  const packageSidecarPath = packagePath + '.sha256';
  const packageSidecarStat = await requireRegularFile(packageSidecarPath, 65, 65, 'The package checksum sidecar');
  const packageSidecar = await readFile(packageSidecarPath, 'utf8');
  if (packageSidecarStat.size !== 65 || !/^[a-f0-9]{64}\n$/.test(packageSidecar)) {
    fail('The package checksum sidecar is invalid.');
  }
  const packageSha256 = await sha256File(packagePath);
  if (packageSha256 !== packageSidecar.trim()) fail('The package checksum did not match its sidecar.');

  const members = await listSafePackageMembers(packagePath);
  const manifestMember = await extractTarMember(packagePath, 'manifest.json', MAX_MANIFEST_BYTES);
  const manifestText = manifestMember.toString('utf8');
  const manifestValidation = parseRecoveryManifestJson(manifestText);
  if (!manifestValidation.ok) fail('The recovery manifest is invalid.');
  const manifest = manifestValidation.manifest;
  if (manifest.backupSetId !== backupId || (manifest.scope !== 'database' && manifest.scope !== 'recovery-set')) {
    fail('The selected recovery package identity or scope is unsupported.');
  }
  const expectedPackageFileName = 'folio-' + manifest.scope + '-' + backupId + '.folio-backup';
  if (packageFileName !== expectedPackageFileName) fail('The recovery package filename does not match its manifest scope.');

  const manifestDigestMember = await extractTarMember(packagePath, 'manifest.sha256', 128);
  const manifestSidecar = manifestDigestMember.toString('utf8');
  const manifestSha256 = createHash('sha256').update(manifestMember).digest('hex');
  if (!/^[a-f0-9]{64}\n$/.test(manifestSidecar) || manifestSidecar.trim() !== manifestSha256) {
    fail('The manifest checksum did not match its sidecar.');
  }

  const componentEvidence: BackupVerificationReceipt['components'] = [];
  const expectedMembers = new Set(['manifest.json', 'manifest.sha256']);
  for (const component of manifest.components) {
    if (component.kind === 'app-data') {
      fail('The app-data component is not supported by the current read-only verifier.');
    }
    assertManifestRecipients(component.encryption.recipientIds, trustedRecipients);
    const componentMember = 'components/' + component.kind + '/' + component.archiveFilename;
    expectedMembers.add(componentMember);
    const member = members.find((entry) => entry.name === componentMember);
    if (!member || member.sizeBytes !== component.sizeBytes) {
      fail('An encrypted recovery component does not match the manifest inventory.');
    }
    const actualComponent = await hashTarMember(packagePath, componentMember);
    if (actualComponent.sizeBytes !== component.sizeBytes || actualComponent.sha256 !== component.sha256) {
      fail('An encrypted recovery component checksum did not match the manifest.');
    }
    componentEvidence.push({
      kind: component.kind,
      sizeBytes: actualComponent.sizeBytes,
      sha256: actualComponent.sha256,
      payloadVerified: false,
    });
  }
  if (expectedMembers.size !== members.length || members.some((member) => !expectedMembers.has(member.name))) {
    fail('The recovery package contains missing or unexpected members.');
  }

  for (let index = 0; index < manifest.components.length; index += 1) {
    const component = manifest.components[index]!;
    const componentMember = 'components/' + component.kind + '/' + component.archiveFilename;
    let payloadVerified = false;
    try {
      if (component.kind === 'database') {
        await validateAuthenticatedPayload(packagePath, componentMember, identityFile, databaseName);
      } else if (component.kind === 'runtime-config'
        || component.kind === 'runtime-secrets'
        || component.kind === 'caddy-data'
        || component.kind === 'caddy-config') {
        await validateAuthenticatedComponentPayload(
          packagePath,
          componentMember,
          identityFile,
          component.kind,
        );
      } else {
        fail('The recovery component kind is not supported by the current read-only verifier.');
      }
      payloadVerified = true;
    } catch (error) {
      if (process.env.FOLIO_BACKUP_VERIFIER_DIAGNOSTICS === '1') {
        const message = error instanceof Error
          ? error.message.replace(/[\\r\\n\\t]+/g, ' ').slice(0, 240)
          : 'Unknown payload validation failure';
        process.stderr.write('Verifier diagnostic [' + component.kind + ']: ' + message + '\\n');
      }
      payloadVerified = false;
    }
    componentEvidence[index]!.payloadVerified = payloadVerified;
  }

  const payloadFailure = componentEvidence.some((component) => !component.payloadVerified);
  const receipt: BackupVerificationReceipt = {
    backupId,
    packageSha256,
    manifestSha256,
    components: componentEvidence,
    verifierVersion: VERIFIER_VERSION,
    checkedAtUtc: new Date().toISOString(),
    result: payloadFailure ? 'failed' : 'verified',
    failureCode: payloadFailure ? 'integrity-check-failed' : null,
  };
  await postReceipt(managerUrl, verifierToken, receipt);
  if (payloadFailure) {
    fail('Authenticated recovery payload verification failed; the manager recorded an integrity failure.');
  }
  process.stdout.write(
    (manifest.scope === 'database' ? 'Database-only' : 'Whole recovery-set')
    + ' integrity verification passed. Restore-test remains Not tested; original image files remain host/operator managed.\n',
  );
}

main().catch((error: unknown) => {
  if (process.env.FOLIO_BACKUP_VERIFIER_DIAGNOSTICS === '1') {
    const message = error instanceof Error
      ? error.message.replace(/[\\r\\n\\t]+/g, ' ').slice(0, 240)
      : 'Unknown verifier failure';
    process.stderr.write('Verifier diagnostic: ' + message + '\\n');
  }
  process.stderr.write('Backup verification did not complete. The package remains unverified unless a valid receipt was accepted.\\n');
  process.exitCode = 1;
});
