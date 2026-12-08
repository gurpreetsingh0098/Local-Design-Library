import { Buffer } from 'node:buffer';

// Accommodates up to eight long native PQ recipients across each supported component while staying bounded.
export const MAX_RECOVERY_MANIFEST_BYTES = 128 * 1024;
export const MAX_RECOVERY_COMPONENTS = 8;

export const RECOVERY_COMPONENT_KINDS = [
  'database',
  'runtime-config',
  'runtime-secrets',
  'caddy-data',
  'caddy-config',
  'app-data',
] as const;

export type RecoveryComponentKind = (typeof RECOVERY_COMPONENT_KINDS)[number];
export type RecoveryBackupOrigin = 'manual' | 'scheduled' | 'pre-update' | 'imported';
export type RecoveryBackupScope = 'database' | 'recovery-set';

export interface RecoveryManifestComponent {
  kind: RecoveryComponentKind;
  archiveFilename: string;
  /** Exact byte size and SHA-256 of the published encrypted archive component. */
  sizeBytes: number;
  sha256: string;
  encryption: {
    algorithm: 'age';
    recipientIds: string[];
  };
}

export interface RecoveryManifestV2 {
  manifestVersion: 1;
  archiveFormatVersion: 2;
  backupSetId: string;
  createdAtUtc: string;
  origin: RecoveryBackupOrigin;
  scope: RecoveryBackupScope;
  folio: {
    version: string;
    sourceRevision: string;
    imageDigest?: string;
  };
  database: {
    name: string;
    serverVersion: string;
    schemaVersion: string;
  };
  sourceLibrary: {
    mountId: string;
    operatorBackupReference?: string;
  };
  ingress: {
    enabled: boolean;
  };
  components: RecoveryManifestComponent[];
}

export interface RecoveryManifestIssue {
  path: string;
  code: string;
}

export type RecoveryManifestValidation =
  | { ok: true; manifest: RecoveryManifestV2 }
  | { ok: false; issues: RecoveryManifestIssue[] };

const COMPONENT_KIND_SET = new Set<string>(RECOVERY_COMPONENT_KINDS);
const ORIGIN_SET = new Set<string>(['manual', 'scheduled', 'pre-update', 'imported']);
const BECH32_CHARSET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_GENERATORS = [
  0x3b6a57b2,
  0x26508e6d,
  0x1ea119fa,
  0x3d4233dd,
  0x2a1462b3,
] as const;
type UnknownRecord = Record<string, unknown>;

function bech32Polymod(values: readonly number[]): number {
  let checksum = 1;

  for (const value of values) {
    const top = checksum >>> 25;
    checksum = ((checksum & 0x1ffffff) << 5) ^ value;

    for (let index = 0; index < BECH32_GENERATORS.length; index += 1) {
      if (((top >>> index) & 1) === 1) {
        checksum ^= BECH32_GENERATORS[index]!;
      }
    }
  }

  return checksum >>> 0;
}

type NativeAgeRecipientKind = 'classic' | 'post-quantum';

function hasCanonicalBech32Payload(
  value: string,
  humanReadablePart: string,
  expectedPayloadBytes: number,
): boolean {
  const normalized = value.toLowerCase();
  if (value !== normalized && value !== value.toUpperCase()) {
    return false;
  }

  const separatorIndex = normalized.lastIndexOf('1');
  if (separatorIndex !== humanReadablePart.length) {
    return false;
  }

  const dataPart = normalized.slice(separatorIndex + 1);
  const expectedDataWordCount = Math.ceil((expectedPayloadBytes * 8) / 5);
  if (dataPart.length !== expectedDataWordCount + 6) {
    return false;
  }

  const words = Array.from(dataPart, (character) => BECH32_CHARSET.indexOf(character));
  if (words.some((word) => word < 0)) {
    return false;
  }

  const expandedHumanReadablePart = [
    ...Array.from(humanReadablePart, (character) => character.charCodeAt(0) >>> 5),
    0,
    ...Array.from(humanReadablePart, (character) => character.charCodeAt(0) & 31),
  ];
  if (bech32Polymod([...expandedHumanReadablePart, ...words]) !== 1) {
    return false;
  }

  let accumulator = 0;
  let bits = 0;
  let decodedByteCount = 0;

  for (const word of words.slice(0, -6)) {
    accumulator = ((accumulator << 5) | word) & 0xfff;
    bits += 5;

    if (bits >= 8) {
      bits -= 8;
      decodedByteCount += 1;
    }
  }

  const expectedPaddingBits = (expectedDataWordCount * 5) - (expectedPayloadBytes * 8);
  return decodedByteCount === expectedPayloadBytes
    && bits === expectedPaddingBits
    && bits <= 4
    && (accumulator & ((1 << bits) - 1)) === 0;
}

function nativeAgeRecipientKind(value: unknown): NativeAgeRecipientKind | null {
  if (typeof value !== 'string' || value.length > 1959) {
    return null;
  }

  const normalized = value.toLowerCase();
  if (normalized.startsWith('age1pq1')) {
    return hasCanonicalBech32Payload(value, 'age1pq', 1216) ? 'post-quantum' : null;
  }

  if (normalized.startsWith('age1')) {
    return hasCanonicalBech32Payload(value, 'age', 32) ? 'classic' : null;
  }

  return null;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(
  value: UnknownRecord,
  required: readonly string[],
  optional: readonly string[],
  path: string,
  issues: RecoveryManifestIssue[],
): void {
  const allowed = new Set([...required, ...optional]);
  const keys = Object.keys(value);

  if (keys.some((key) => !allowed.has(key))) {
    issues.push({ path, code: 'unknown_fields' });
  }

  for (const key of required) {
    if (!Object.hasOwn(value, key)) {
      issues.push({ path: `${path}.${key}`, code: 'required' });
    }
  }
}

function readString(
  value: unknown,
  path: string,
  pattern: RegExp,
  maximumLength: number,
  issues: RecoveryManifestIssue[],
): string | null {
  if (
    typeof value !== 'string'
    || value.length === 0
    || value.length > maximumLength
    || !pattern.test(value)
  ) {
    issues.push({ path, code: 'invalid_string' });
    return null;
  }

  return value;
}

function isCanonicalUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) {
    return false;
  }

  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

function validateFolio(value: unknown, issues: RecoveryManifestIssue[]): void {
  const path = '$.folio';
  if (!isRecord(value)) {
    issues.push({ path, code: 'invalid_object' });
    return;
  }

  hasExactKeys(value, ['version', 'sourceRevision'], ['imageDigest'], path, issues);
  readString(value.version, `${path}.version`, /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$/, 64, issues);
  readString(value.sourceRevision, `${path}.sourceRevision`, /^[a-f0-9]{40}$/, 40, issues);

  if (Object.hasOwn(value, 'imageDigest')) {
    readString(value.imageDigest, `${path}.imageDigest`, /^sha256:[a-f0-9]{64}$/, 71, issues);
  }
}

function validateDatabase(value: unknown, issues: RecoveryManifestIssue[]): void {
  const path = '$.database';
  if (!isRecord(value)) {
    issues.push({ path, code: 'invalid_object' });
    return;
  }

  hasExactKeys(value, ['name', 'serverVersion', 'schemaVersion'], [], path, issues);
  readString(value.name, `${path}.name`, /^[A-Za-z0-9_]{1,64}$/, 64, issues);
  readString(value.serverVersion, `${path}.serverVersion`, /^[A-Za-z0-9][A-Za-z0-9.+_-]{0,63}$/, 64, issues);
  readString(value.schemaVersion, `${path}.schemaVersion`, /^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$/, 64, issues);
}

function validateSourceLibrary(value: unknown, issues: RecoveryManifestIssue[]): void {
  const path = '$.sourceLibrary';
  if (!isRecord(value)) {
    issues.push({ path, code: 'invalid_object' });
    return;
  }

  hasExactKeys(value, ['mountId'], ['operatorBackupReference'], path, issues);
  readString(value.mountId, `${path}.mountId`, /^[a-z0-9][a-z0-9_-]{0,63}$/, 64, issues);

  if (Object.hasOwn(value, 'operatorBackupReference')) {
    const reference = readString(
      value.operatorBackupReference,
      `${path}.operatorBackupReference`,
      /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/,
      128,
      issues,
    );

    if (reference?.includes('..')) {
      issues.push({ path: `${path}.operatorBackupReference`, code: 'invalid_reference' });
    }
  }
}

function validateIngress(value: unknown, issues: RecoveryManifestIssue[]): boolean | null {
  const path = '$.ingress';
  if (!isRecord(value)) {
    issues.push({ path, code: 'invalid_object' });
    return null;
  }

  hasExactKeys(value, ['enabled'], [], path, issues);
  if (typeof value.enabled !== 'boolean') {
    issues.push({ path: `${path}.enabled`, code: 'invalid_boolean' });
    return null;
  }

  return value.enabled;
}

function validateComponent(value: unknown, index: number, issues: RecoveryManifestIssue[]): RecoveryComponentKind | null {
  const path = `$.components[${index}]`;
  if (!isRecord(value)) {
    issues.push({ path, code: 'invalid_object' });
    return null;
  }

  hasExactKeys(value, ['kind', 'archiveFilename', 'sizeBytes', 'sha256', 'encryption'], [], path, issues);

  const kind = typeof value.kind === 'string' && COMPONENT_KIND_SET.has(value.kind)
    ? value.kind as RecoveryComponentKind
    : null;
  if (!kind) {
    issues.push({ path: `${path}.kind`, code: 'unsupported_component' });
  }

  const filename = readString(
    value.archiveFilename,
    `${path}.archiveFilename`,
    /^[a-z0-9][a-z0-9._-]{0,123}\.age$/,
    128,
    issues,
  );
  if (filename?.includes('..')) {
    issues.push({ path: `${path}.archiveFilename`, code: 'unsafe_filename' });
  }

  if (typeof value.sizeBytes !== 'number' || !Number.isSafeInteger(value.sizeBytes) || value.sizeBytes <= 0) {
    issues.push({ path: `${path}.sizeBytes`, code: 'invalid_size' });
  }

  readString(value.sha256, `${path}.sha256`, /^[a-f0-9]{64}$/, 64, issues);

  const encryptionPath = `${path}.encryption`;
  if (!isRecord(value.encryption)) {
    issues.push({ path: encryptionPath, code: 'invalid_object' });
  } else {
    hasExactKeys(value.encryption, ['algorithm', 'recipientIds'], [], encryptionPath, issues);
    if (value.encryption.algorithm !== 'age') {
      issues.push({ path: `${encryptionPath}.algorithm`, code: 'unsupported_encryption' });
    }

    // Validate public recipient syntax only. The maintenance service must use trusted operator configuration;
    // manifest data must never select a private identity or become a command argument.
    const recipients = value.encryption.recipientIds;
    const recipientKinds = Array.isArray(recipients)
      ? recipients.map(nativeAgeRecipientKind)
      : [];
    if (
      !Array.isArray(recipients)
      || recipients.length < 1
      || recipients.length > 8
      || recipientKinds.some((kind) => kind === null)
      || new Set(recipientKinds).size !== 1
      || new Set(recipients.map((recipient) => (
        typeof recipient === 'string' ? recipient.toLowerCase() : null
      ))).size !== recipients.length
    ) {
      issues.push({ path: `${encryptionPath}.recipientIds`, code: 'invalid_public_recipients' });
    }
  }

  return kind;
}

function validateComponents(
  value: unknown,
  scope: RecoveryBackupScope | null,
  ingressEnabled: boolean | null,
  operatorBackupReferencePresent: boolean,
  issues: RecoveryManifestIssue[],
): void {
  const path = '$.components';
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_RECOVERY_COMPONENTS) {
    issues.push({ path, code: 'invalid_component_count' });
    return;
  }

  const kinds = new Set<RecoveryComponentKind>();
  const filenames = new Set<string>();

  value.forEach((componentValue, index) => {
    const kind = validateComponent(componentValue, index, issues);
    if (!kind) return;

    if (kinds.has(kind)) {
      issues.push({ path, code: 'duplicate_component' });
    }
    kinds.add(kind);

    if (isRecord(componentValue) && typeof componentValue.archiveFilename === 'string') {
      const filename = componentValue.archiveFilename.toLowerCase();
      if (filenames.has(filename)) {
        issues.push({ path, code: 'duplicate_archive' });
      }
      filenames.add(filename);
    }
  });

  if (!kinds.has('database')) {
    issues.push({ path, code: 'database_component_required' });
  }

  if (scope === 'database') {
    if (kinds.size !== 1 || !kinds.has('database')) {
      issues.push({ path, code: 'database_scope_must_be_database_only' });
    }
    return;
  }

  if (scope === 'recovery-set') {
    if (!operatorBackupReferencePresent) {
      issues.push({ path: '$.sourceLibrary.operatorBackupReference', code: 'external_library_backup_reference_required' });
    }

    for (const requiredKind of ['runtime-config', 'runtime-secrets'] as const) {
      if (!kinds.has(requiredKind)) {
        issues.push({ path, code: 'recovery_component_required' });
      }
    }

    const hasCaddyData = kinds.has('caddy-data');
    const hasCaddyConfig = kinds.has('caddy-config');

    if (ingressEnabled && (!hasCaddyData || !hasCaddyConfig)) {
      issues.push({ path, code: 'caddy_components_required_when_ingress_enabled' });
    }

    if (!ingressEnabled && (hasCaddyData || hasCaddyConfig)) {
      issues.push({ path, code: 'caddy_components_require_ingress' });
    }
  }
}

export function validateRecoveryManifest(value: unknown): RecoveryManifestValidation {
  const issues: RecoveryManifestIssue[] = [];
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '$', code: 'invalid_object' }] };
  }

  hasExactKeys(
    value,
    [
      'manifestVersion',
      'archiveFormatVersion',
      'backupSetId',
      'createdAtUtc',
      'origin',
      'scope',
      'folio',
      'database',
      'sourceLibrary',
      'ingress',
      'components',
    ],
    [],
    '$',
    issues,
  );

  if (value.manifestVersion !== 1) {
    issues.push({ path: '$.manifestVersion', code: 'unsupported_manifest_version' });
  }

  if (value.archiveFormatVersion !== 2) {
    issues.push({ path: '$.archiveFormatVersion', code: 'unsupported_archive_format' });
  }

  readString(
    value.backupSetId,
    '$.backupSetId',
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    36,
    issues,
  );

  if (!isCanonicalUtcTimestamp(value.createdAtUtc)) {
    issues.push({ path: '$.createdAtUtc', code: 'invalid_utc_timestamp' });
  }

  const origin = typeof value.origin === 'string' && ORIGIN_SET.has(value.origin) ? value.origin : null;
  if (!origin) {
    issues.push({ path: '$.origin', code: 'unsupported_origin' });
  }

  const scope = value.scope === 'database' || value.scope === 'recovery-set' ? value.scope : null;
  if (!scope) {
    issues.push({ path: '$.scope', code: 'unsupported_scope' });
  }

  validateFolio(value.folio, issues);
  validateDatabase(value.database, issues);
  validateSourceLibrary(value.sourceLibrary, issues);
  const ingressEnabled = validateIngress(value.ingress, issues);
  const sourceLibrary = isRecord(value.sourceLibrary) ? value.sourceLibrary : null;
  const operatorBackupReferencePresent = Boolean(
    sourceLibrary
    && typeof sourceLibrary.operatorBackupReference === 'string'
    && sourceLibrary.operatorBackupReference.length > 0,
  );
  validateComponents(value.components, scope, ingressEnabled, operatorBackupReferencePresent, issues);

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return { ok: true, manifest: value as unknown as RecoveryManifestV2 };
}

export function parseRecoveryManifestJson(json: string): RecoveryManifestValidation {
  if (Buffer.byteLength(json, 'utf8') > MAX_RECOVERY_MANIFEST_BYTES) {
    return { ok: false, issues: [{ path: '$', code: 'manifest_too_large' }] };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    return { ok: false, issues: [{ path: '$', code: 'invalid_json' }] };
  }

  return validateRecoveryManifest(parsed);
}
