import { timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import type {
  BackupManagementPort,
  CreateBackupInput,
  RetentionPolicy,
  RetentionDeleteRequest,
} from './backup-contracts.ts';
import { parseIdempotencyKey } from './backup-contracts.ts';
import { BackupManagerError } from './backup-manager.ts';
import type { BackupVerificationReceipt } from './verification-evidence.ts';
import { validateBackupVerificationReceipt } from './verification-evidence.ts';

const MAX_REQUEST_BYTES = 16 * 1024;
const BACKUP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface BackupManagerVerificationReceiver {
  /** A separate credential available only to the one-shot verifier. */
  token: string;
  listPendingBackupIds: () => Promise<string[]>;
  recordReceipt: (backupId: string, receipt: BackupVerificationReceipt) => Promise<void>;
}

export interface BackupManagerHttpOptions {
  manager: BackupManagementPort;
  token: string;
  verifier?: BackupManagerVerificationReceiver;
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  if (response.headersSent || response.destroyed) return;
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(value));
}

function authorized(request: IncomingMessage, expected: Buffer): boolean {
  const header = request.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const received = Buffer.from(header.slice(7), 'utf8');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += bytes.length;
    if (total > MAX_REQUEST_BYTES) {
      throw Object.assign(new Error('The request body exceeds the 16 KiB limit.'), { statusCode: 413 });
    }
    chunks.push(bytes);
  }
  if (total === 0) throw Object.assign(new Error('A JSON request body is required.'), { statusCode: 400 });
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('The request body must contain valid JSON.'), { statusCode: 400 });
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw Object.assign(new Error('The request body must be a JSON object.'), { statusCode: 400 });
  }
  return parsed as Record<string, unknown>;
}

function errorResponse(error: unknown): { status: number; code: string; message: string } {
  if (error instanceof BackupManagerError) {
    const status = error.code === 'operation-conflict' ? 409
      : error.code === 'manager-unavailable' ? 503
      : 400;
    return { status, code: error.code, message: error.message };
  }
  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    const statusCode = (error as { statusCode?: unknown }).statusCode;
    if (typeof statusCode === 'number' && statusCode >= 400 && statusCode <= 599) {
      return {
        status: statusCode,
        code: statusCode === 413 ? 'request-too-large' : 'invalid-request',
        message: error instanceof Error ? error.message : 'The request could not be processed.',
      };
    }
  }
  return {
    status: 500,
    code: 'manager-unavailable',
    message: 'The backup manager could not complete the request.',
  };
}

function safeSegment(value: string): string | null {
  try {
    const decoded = decodeURIComponent(value);
    return decoded.length <= 128 && !/[\/\u0000-\u001f\u007f]/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

export function createBackupManagerHttpServer(options: BackupManagerHttpOptions): Server {
  const expectedToken = Buffer.from(options.token, 'utf8');
  if (expectedToken.length < 32) {
    throw new Error('The internal backup-manager token must contain at least 32 bytes.');
  }
  const expectedVerifierToken = options.verifier
    ? Buffer.from(options.verifier.token, 'utf8')
    : null;
  if (expectedVerifierToken && expectedVerifierToken.length < 32) {
    throw new Error('The internal backup-verifier token must contain at least 32 bytes.');
  }

  return createServer(async (request, response) => {
    const method = request.method ?? 'GET';
    const url = new URL(request.url ?? '/', 'http://backup-manager.internal');
    const pathname = url.pathname;

    if (method === 'GET' && pathname === '/health') {
      sendJson(response, 200, { status: 'ok' });
      return;
    }

    if (method === 'GET' && pathname === '/v1/verification-pending') {
      if (!options.verifier || !expectedVerifierToken || !authorized(request, expectedVerifierToken)) {
        sendJson(response, 401, { code: 'unauthorized', message: 'A valid verifier token is required.' });
        return;
      }
      try {
        const backupIds = await options.verifier.listPendingBackupIds();
        if (!Array.isArray(backupIds) || backupIds.length > 20
          || new Set(backupIds).size !== backupIds.length
          || backupIds.some((id) => !BACKUP_ID_PATTERN.test(id))) {
          throw new Error('The pending verification index was invalid.');
        }
        sendJson(response, 200, backupIds);
      } catch {
        sendJson(response, 503, { code: 'verification-unavailable', message: 'Pending verification work is unavailable.' });
      }
      return;
    }

    const verificationMatch = pathname.match(/^\/v1\/verification-receipts\/([^/]+)$/);
    if (method === 'POST' && verificationMatch) {
      if (!options.verifier || !expectedVerifierToken || !authorized(request, expectedVerifierToken)) {
        sendJson(response, 401, { code: 'unauthorized', message: 'A valid verifier token is required.' });
        return;
      }
      try {
        const id = safeSegment(verificationMatch[1] ?? '');
        if (!id || !BACKUP_ID_PATTERN.test(id)) {
          sendJson(response, 400, { code: 'invalid-backup-id', message: 'The backup identifier is invalid.' });
          return;
        }
        const body = await readJsonBody(request);
        const receipt = validateBackupVerificationReceipt(body);
        if (!receipt.ok || receipt.value.backupId !== id) {
          sendJson(response, 400, { code: 'invalid-verification-receipt', message: 'The verification receipt is invalid.' });
          return;
        }
        await options.verifier.recordReceipt(id, receipt.value);
        response.writeHead(204, { 'Cache-Control': 'no-store' });
        response.end();
      } catch (error) {
        const mapped = errorResponse(error);
        sendJson(response, mapped.status, { code: mapped.code, message: mapped.message });
      }
      return;
    }

    if (!authorized(request, expectedToken)) {
      sendJson(response, 401, { code: 'unauthorized', message: 'A valid manager token is required.' });
      return;
    }

    try {
      if (method === 'GET' && pathname === '/v1/backups') {
        sendJson(response, 200, await options.manager.listBackups());
        return;
      }
      if (method === 'GET' && pathname === '/v1/jobs') {
        sendJson(response, 200, await options.manager.listJobs());
        return;
      }
      if (method === 'GET' && pathname === '/v1/schedule') {
        sendJson(response, 200, await options.manager.getSchedule());
        return;
      }
      if (method === 'PUT' && pathname === '/v1/schedule') {
        const input = await readJsonBody(request);
        sendJson(response, 200, await options.manager.updateSchedule(input as never));
        return;
      }
      if (method === 'POST' && pathname === '/v1/backups') {
        const body = await readJsonBody(request);
        const idempotencyHeader = request.headers['idempotency-key'];
        const key = parseIdempotencyKey(typeof idempotencyHeader === 'string'
          ? idempotencyHeader
          : body.idempotencyKey);
        if (!key) {
          sendJson(response, 400, {
            code: 'operation-failed',
            message: 'A valid Idempotency-Key header is required.',
          });
          return;
        }
        const input: CreateBackupInput = {
          idempotencyKey: key,
          ...(body.scope === undefined ? {} : { scope: body.scope as CreateBackupInput['scope'] }),
        };
        sendJson(response, 202, await options.manager.createBackup(input));
        return;
      }
      if (method === 'POST' && pathname === '/v1/retention/preview') {
        const body = await readJsonBody(request);
        sendJson(response, 200, await options.manager.previewRetention(body as unknown as RetentionPolicy));
        return;
      }

      const jobMatch = pathname.match(/^\/v1\/jobs\/([^/]+)$/);
      if (method === 'GET' && jobMatch) {
        const id = safeSegment(jobMatch[1] ?? '');
        if (!id || !BACKUP_ID_PATTERN.test(id)) {
          sendJson(response, 400, { code: 'operation-failed', message: 'The job identifier is invalid.' });
          return;
        }
        const job = await options.manager.getJob(id);
        if (!job) sendJson(response, 404, { code: 'operation-conflict', message: 'The backup job was not found.' });
        else sendJson(response, 200, job);
        return;
      }

      const backupMatch = pathname.match(/^\/v1\/backups\/([^/]+)\/(details|download|delete)$/);
      if (backupMatch) {
        const id = safeSegment(backupMatch[1] ?? '');
        const action = backupMatch[2];
        if (!id || !BACKUP_ID_PATTERN.test(id)) {
          sendJson(response, 400, { code: 'operation-failed', message: 'The backup identifier is invalid.' });
          return;
        }
        if (method === 'GET' && action === 'details') {
          const details = await options.manager.getBackupDetails(id);
          if (!details) sendJson(response, 404, { code: 'operation-conflict', message: 'The recovery point was not found.' });
          else sendJson(response, 200, details);
          return;
        }
        if (method === 'GET' && action === 'download') {
          const download = await options.manager.getDownload(id);
          if (!/^folio-(database|recovery-set)-[0-9a-f-]+\.folio-backup$/.test(download.fileName)) {
            throw new BackupManagerError('manager-unavailable', 'The recovery package filename is invalid.');
          }
          response.writeHead(200, {
            'Cache-Control': 'no-store',
            'Content-Disposition': 'attachment; filename="' + download.fileName + '"',
            'Content-Length': String(download.sizeBytes),
            'Content-Type': download.contentType,
            'X-Content-Type-Options': 'nosniff',
          });
          Readable.from(download.body).on('error', () => response.destroy()).pipe(response);
          return;
        }
        if (method === 'POST' && action === 'delete') {
          const body = await readJsonBody(request);
          await options.manager.deleteBackup(id, body as unknown as RetentionDeleteRequest);
          response.writeHead(204, { 'Cache-Control': 'no-store' });
          response.end();
          return;
        }
      }

      sendJson(response, 404, { code: 'not-found', message: 'The requested manager operation is not available.' });
    } catch (error) {
      const mapped = errorResponse(error);
      sendJson(response, mapped.status, { code: mapped.code, message: mapped.message });
    }
  });
}
