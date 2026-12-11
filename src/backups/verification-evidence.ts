import type { RecoveryComponentKind } from './recovery-manifest.ts';

const BACKUP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;
const COMPONENT_KINDS = new Set<string>([
  'database',
  'runtime-config',
  'runtime-secrets',
  'caddy-data',
  'caddy-config',
  'app-data',
]);

export interface BackupVerificationComponentEvidence {
  kind: RecoveryComponentKind;
  sizeBytes: number;
  sha256: string;
  payloadVerified: boolean;
}

export interface BackupVerificationReceipt {
  backupId: string;
  packageSha256: string;
  manifestSha256: string | null;
  components: BackupVerificationComponentEvidence[];
  verifierVersion: string;
  checkedAtUtc: string;
  result: 'verified' | 'failed';
  failureCode: 'integrity-check-failed' | null;
}

export interface VerificationEvidenceIssue {
  path: string;
  code: string;
}

export type VerificationEvidenceValidation =
  | { ok: true; value: BackupVerificationReceipt }
  | { ok: false; issues: VerificationEvidenceIssue[] };

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: UnknownRecord, keys: readonly string[]): boolean {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
}

function isUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string'
    || !/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{3}Z$/.test(value)) {
    return false;
  }
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

/**
 * Validate the small, authenticated receipt sent by the one-shot verifier.
 * This proves only that the receipt is well formed; callers must still
 * authenticate its sender and bind every digest to the current package.
 */
export function validateBackupVerificationReceipt(
  value: unknown,
): VerificationEvidenceValidation {
  if (!isRecord(value) || !hasOnlyKeys(value, [
    'backupId',
    'packageSha256',
    'manifestSha256',
    'components',
    'verifierVersion',
    'checkedAtUtc',
    'result',
    'failureCode',
  ])) {
    return { ok: false, issues: [{ path: 'receipt', code: 'invalid-object' }] };
  }

  const issues: VerificationEvidenceIssue[] = [];
  if (typeof value.backupId !== 'string' || !BACKUP_ID_PATTERN.test(value.backupId)) {
    issues.push({ path: 'backupId', code: 'invalid-id' });
  }
  if (typeof value.packageSha256 !== 'string' || !SHA256_PATTERN.test(value.packageSha256)) {
    issues.push({ path: 'packageSha256', code: 'invalid-digest' });
  }
  if (value.manifestSha256 !== null
    && (typeof value.manifestSha256 !== 'string' || !SHA256_PATTERN.test(value.manifestSha256))) {
    issues.push({ path: 'manifestSha256', code: 'invalid-digest' });
  }
  if (typeof value.verifierVersion !== 'string'
    || !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/.test(value.verifierVersion)) {
    issues.push({ path: 'verifierVersion', code: 'invalid-version' });
  }
  if (!isUtcTimestamp(value.checkedAtUtc)) {
    issues.push({ path: 'checkedAtUtc', code: 'invalid-utc-timestamp' });
  }

  const result = value.result;
  if (result !== 'verified' && result !== 'failed') {
    issues.push({ path: 'result', code: 'invalid-result' });
  }
  if (result === 'verified' && value.failureCode !== null) {
    issues.push({ path: 'failureCode', code: 'verified-must-not-have-failure-code' });
  }
  if (result === 'failed' && value.failureCode !== 'integrity-check-failed') {
    issues.push({ path: 'failureCode', code: 'invalid-failure-code' });
  }

  const components: BackupVerificationComponentEvidence[] = [];
  if (!Array.isArray(value.components) || value.components.length > 8) {
    issues.push({ path: 'components', code: 'invalid-component-count' });
  } else {
    const seen = new Set<string>();
    for (let index = 0; index < value.components.length; index += 1) {
      const component = value.components[index];
      const path = 'components.' + index;
      if (!isRecord(component) || !hasOnlyKeys(component, [
        'kind', 'sizeBytes', 'sha256', 'payloadVerified',
      ])) {
        issues.push({ path, code: 'invalid-component' });
        continue;
      }
      if (typeof component.kind !== 'string' || !COMPONENT_KINDS.has(component.kind)) {
        issues.push({ path: path + '.kind', code: 'invalid-kind' });
      } else if (seen.has(component.kind)) {
        issues.push({ path: path + '.kind', code: 'duplicate-kind' });
      } else {
        seen.add(component.kind);
      }
      if (typeof component.sizeBytes !== 'number'
        || !Number.isSafeInteger(component.sizeBytes)
        || component.sizeBytes <= 0) {
        issues.push({ path: path + '.sizeBytes', code: 'invalid-size' });
      }
      if (typeof component.sha256 !== 'string' || !SHA256_PATTERN.test(component.sha256)) {
        issues.push({ path: path + '.sha256', code: 'invalid-digest' });
      }
      if (typeof component.payloadVerified !== 'boolean') {
        issues.push({ path: path + '.payloadVerified', code: 'invalid-boolean' });
      }
      if (typeof component.kind === 'string' && COMPONENT_KINDS.has(component.kind)
        && typeof component.sizeBytes === 'number' && Number.isSafeInteger(component.sizeBytes)
        && component.sizeBytes > 0
        && typeof component.sha256 === 'string' && SHA256_PATTERN.test(component.sha256)
        && typeof component.payloadVerified === 'boolean') {
        components.push({
          kind: component.kind as RecoveryComponentKind,
          sizeBytes: component.sizeBytes,
          sha256: component.sha256,
          payloadVerified: component.payloadVerified,
        });
      }
    }
  }

  if (result === 'verified') {
    if (value.manifestSha256 === null) {
      issues.push({ path: 'manifestSha256', code: 'verified-requires-manifest-digest' });
    }
    if (components.length === 0) {
      issues.push({ path: 'components', code: 'verified-requires-components' });
    }
    if (components.some((component) => !component.payloadVerified)) {
      issues.push({ path: 'components', code: 'verified-requires-payload-validation' });
    }
  }

  if (result === 'failed' && components.length > 0
    && components.every((component) => component.payloadVerified)) {
    issues.push({ path: 'components', code: 'failed-cannot-claim-all-payloads-verified' });
  }

  if (issues.length > 0) return { ok: false, issues };
  return {
    ok: true,
    value: {
      backupId: value.backupId as string,
      packageSha256: value.packageSha256 as string,
      manifestSha256: value.manifestSha256 as string | null,
      components,
      verifierVersion: value.verifierVersion as string,
      checkedAtUtc: value.checkedAtUtc as string,
      result: result as 'verified' | 'failed',
      failureCode: value.failureCode as 'integrity-check-failed' | null,
    },
  };
}
