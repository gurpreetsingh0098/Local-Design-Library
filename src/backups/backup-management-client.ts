import type {
  BackupDetails,
  BackupDownload,
  BackupJob,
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

export class BackupManagementClientError extends Error {
  readonly code: string;
  readonly statusCode: number;

  constructor(code: string, message: string, statusCode: number) {
    super(message);
    this.name = 'BackupManagementClientError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface BackupManagementClientOptions {
  baseUrl: string;
  token: string;
  fetcher?: typeof fetch;
}

interface ManagerErrorPayload {
  code?: unknown;
  message?: unknown;
}

function parseManagerError(value: unknown): { code: string; message: string } {
  if (typeof value === 'object' && value !== null) {
    const candidate = value as ManagerErrorPayload;
    const code = typeof candidate.code === 'string' ? candidate.code : 'manager-unavailable';
    const message = typeof candidate.message === 'string' ? candidate.message : 'Backup management is unavailable.';
    return { code, message: message.slice(0, 500) };
  }
  return { code: 'manager-unavailable', message: 'Backup management is unavailable.' };
}

export class BackupManagementClient implements BackupManagementPort {
  private readonly baseUrl: URL;
  private readonly tokenValue: string;
  private readonly fetcher: typeof fetch;

  constructor(options: BackupManagementClientOptions) {
    const baseUrl = new URL(options.baseUrl);
    if ((baseUrl.protocol !== 'http:' && baseUrl.protocol !== 'https:')
      || baseUrl.username || baseUrl.password || baseUrl.search || baseUrl.hash) {
      throw new Error('The backup-manager URL is invalid.');
    }
    if (Buffer.byteLength(options.token, 'utf8') < 32) {
      throw new Error('The internal backup-manager token is too short.');
    }
    this.baseUrl = baseUrl;
    this.tokenValue = options.token;
    this.fetcher = options.fetcher ?? fetch;
  }

  private async request<T>(pathname: string, init: RequestInit = {}): Promise<T> {
    let response: Response;
    try {
      const headers = new Headers(init.headers);
      headers.set('Accept', 'application/json');
      headers.set('Authorization', 'Bearer ' + this.tokenValue);
      if (init.body) headers.set('Content-Type', 'application/json');
      response = await this.fetcher(new URL(pathname, this.baseUrl), {
        ...init,
        headers,
        cache: 'no-store',
      });
    } catch {
      throw new BackupManagementClientError(
        'manager-unavailable',
        'Backup management is not connected. The Libraries settings remain available.',
        503,
      );
    }
    if (!response.ok) {
      let payload: unknown = null;
      try { payload = await response.json(); } catch {}
      const error = parseManagerError(payload);
      throw new BackupManagementClientError(error.code, error.message, response.status);
    }
    if (response.status === 204) return undefined as T;
    try {
      return await response.json() as T;
    } catch {
      throw new BackupManagementClientError(
        'manager-unavailable',
        'The backup manager returned an invalid response.',
        502,
      );
    }
  }

  async listBackups(): Promise<BackupSummary[]> {
    return this.request<BackupSummary[]>('/v1/backups');
  }

  async getSchedule(): Promise<BackupSchedule | null> {
    return this.request<BackupSchedule | null>('/v1/schedule');
  }

  async listJobs(): Promise<BackupJob[]> {
    return this.request<BackupJob[]>('/v1/jobs');
  }

  async updateSchedule(input: BackupScheduleInput): Promise<BackupSchedule> {
    return this.request<BackupSchedule>('/v1/schedule', {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  }

  async createBackup(input: CreateBackupInput): Promise<BackupJob> {
    return this.request<BackupJob>('/v1/backups', {
      method: 'POST',
      headers: { 'Idempotency-Key': input.idempotencyKey },
      body: JSON.stringify({ scope: input.scope ?? 'database' }),
    });
  }

  async getJob(jobId: string): Promise<BackupJob | null> {
    return this.request<BackupJob | null>('/v1/jobs/' + encodeURIComponent(jobId));
  }

  async getBackupDetails(backupId: string): Promise<BackupDetails | null> {
    return this.request<BackupDetails | null>('/v1/backups/' + encodeURIComponent(backupId) + '/details');
  }

  async stageUpload(_input: StagedBackupUpload): Promise<StagedBackup> {
    throw new BackupManagementClientError(
      'operation-conflict',
      'Upload staging is unavailable until the bounded archive-validation service is integrated.',
      409,
    );
  }

  async getStagedUpload(_uploadId: string): Promise<StagedBackup | null> {
    return null;
  }

  async deleteBackup(backupId: string, request: RetentionDeleteRequest): Promise<void> {
    await this.request<void>('/v1/backups/' + encodeURIComponent(backupId) + '/delete', {
      method: 'POST',
      body: JSON.stringify(request),
    });
  }

  async getDownload(backupId: string): Promise<BackupDownload> {
    let response: Response;
    try {
      response = await this.fetcher(
        new URL('/v1/backups/' + encodeURIComponent(backupId) + '/download', this.baseUrl),
        {
          headers: { Authorization: 'Bearer ' + this.tokenValue },
          cache: 'no-store',
        },
      );
    } catch {
      throw new BackupManagementClientError('manager-unavailable', 'The recovery package is temporarily unavailable.', 503);
    }
    if (!response.ok) {
      let payload: unknown = null;
      try { payload = await response.json(); } catch {}
      const error = parseManagerError(payload);
      throw new BackupManagementClientError(error.code, error.message, response.status);
    }
    const contentType = response.headers.get('content-type');
    const disposition = response.headers.get('content-disposition') ?? '';
    const fileName = disposition.match(/filename="([A-Za-z0-9._-]+\.folio-backup)"/)?.[1];
    const sizeBytes = Number(response.headers.get('content-length'));
    const stream = response.body;
    if (contentType !== 'application/vnd.folio.backup'
      || !fileName
      || !Number.isSafeInteger(sizeBytes)
      || sizeBytes < 1
      || !stream) {
      throw new BackupManagementClientError('manager-unavailable', 'The recovery package response was invalid.', 502);
    }

    const body = (async function* (): AsyncGenerator<Uint8Array> {
      const reader = stream.getReader();
      try {
        while (true) {
          const result = await reader.read();
          if (result.done) break;
          if (result.value) yield result.value;
        }
      } finally {
        reader.releaseLock();
      }
    })();

    return {
      fileName,
      contentType: 'application/vnd.folio.backup',
      sizeBytes,
      body,
    };
  }

  async previewRetention(policy: RetentionPolicy): Promise<RetentionPreview> {
    return this.request<RetentionPreview>('/v1/retention/preview', {
      method: 'POST',
      body: JSON.stringify(policy),
    });
  }
}
