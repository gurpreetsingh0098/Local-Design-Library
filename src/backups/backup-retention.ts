import type { BackupId, ProtectedRetentionEntry, RetentionPolicy } from './backup-contracts.ts';

export interface RetentionCandidate {
  backupId: BackupId;
  createdAtUtc: string;
  sizeBytes: number;
  complete: boolean;
  integrityVerified: boolean;
}

export interface RetentionPlan {
  eligibleBackupIds: BackupId[];
  protected: ProtectedRetentionEntry[];
  estimatedReclaimedBytes: number;
}

export interface RetentionPlanOptions {
  now?: Date;
  inUseBackupIds?: readonly BackupId[];
  activeBackupIds?: readonly BackupId[];
}

interface OrderedCandidate {
  candidate: RetentionCandidate;
  timestamp: number;
}

const BACKUP_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function compareNewestFirst(left: OrderedCandidate, right: OrderedCandidate): number {
  return right.timestamp - left.timestamp || left.candidate.backupId.localeCompare(right.candidate.backupId);
}

function compareOldestFirst(left: OrderedCandidate, right: OrderedCandidate): number {
  return left.timestamp - right.timestamp || left.candidate.backupId.localeCompare(right.candidate.backupId);
}

/**
 * Pure retention decision engine. It never touches storage; the manager must
 * re-plan against its current index while holding the shared maintenance lock
 * immediately before moving a package out of the active recovery directory.
 */
export function planRetention(
  candidates: readonly RetentionCandidate[],
  policy: RetentionPolicy,
  options: RetentionPlanOptions = {},
): RetentionPlan {
  const now = options.now ?? new Date();
  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) throw new TypeError('Retention planning requires a valid current time.');

  const seen = new Set<BackupId>();
  const ordered: OrderedCandidate[] = [];
  for (const candidate of candidates) {
    if (!BACKUP_ID_PATTERN.test(candidate.backupId)
      || seen.has(candidate.backupId)
      || !Number.isSafeInteger(candidate.sizeBytes)
      || candidate.sizeBytes < 0) {
      throw new TypeError('Retention candidates must have unique canonical IDs and safe non-negative sizes.');
    }
    seen.add(candidate.backupId);
    const timestamp = Date.parse(candidate.createdAtUtc);
    if (!Number.isFinite(timestamp)) throw new TypeError('Retention candidates must have valid UTC timestamps.');
    ordered.push({ candidate, timestamp });
  }

  ordered.sort(compareNewestFirst);
  const lastKnownGood = ordered.find(({ candidate }) => candidate.complete && candidate.integrityVerified);
  const inUse = new Set(options.inUseBackupIds ?? []);
  const active = new Set(options.activeBackupIds ?? []);
  const protectedReasons = new Map<BackupId, ProtectedRetentionEntry['reason']>();
  const safeCandidates: OrderedCandidate[] = [];

  for (const item of ordered) {
    const candidate = item.candidate;
    let reason: ProtectedRetentionEntry['reason'] | null = null;
    if (!candidate.integrityVerified) reason = 'integrity-not-verified';
    else if (!candidate.complete) reason = 'incomplete-inventory';
    else if (lastKnownGood?.candidate.backupId === candidate.backupId) reason = 'last-known-good';
    else if (active.has(candidate.backupId)) reason = 'active-operation';
    else if (inUse.has(candidate.backupId)) reason = 'in-use';

    if (reason) protectedReasons.set(candidate.backupId, reason);
    else safeCandidates.push(item);
  }

  if (!policy.enabled) {
    for (const item of safeCandidates) {
      protectedReasons.set(item.candidate.backupId, 'policy-excluded');
    }
    return {
      eligibleBackupIds: [],
      protected: ordered.map(({ candidate }) => ({
        backupId: candidate.backupId,
        sizeBytes: candidate.sizeBytes,
        reason: protectedReasons.get(candidate.backupId)!,
      })),
      estimatedReclaimedBytes: 0,
    };
  }

  const eligible = new Set<BackupId>();
  if (policy.maxBackupSets !== undefined) {
    const retained = new Set(
      ordered
        .filter(({ candidate }) => candidate.complete && candidate.integrityVerified)
        .slice(0, policy.maxBackupSets)
        .map(({ candidate }) => candidate.backupId),
    );
    for (const item of safeCandidates) {
      if (!retained.has(item.candidate.backupId)) eligible.add(item.candidate.backupId);
    }
  }

  if (policy.maxAgeDays !== undefined) {
    const cutoff = nowMs - policy.maxAgeDays * 24 * 60 * 60 * 1000;
    for (const item of safeCandidates) {
      if (item.timestamp < cutoff) eligible.add(item.candidate.backupId);
    }
  }

  if (policy.maxBytes !== undefined) {
    let retainedBytes = ordered
      .filter(({ candidate }) => candidate.complete && candidate.integrityVerified)
      .reduce((total, { candidate }) => total + candidate.sizeBytes, 0);
    if (!Number.isSafeInteger(retainedBytes)) {
      throw new TypeError('Retention byte totals must remain safe integers.');
    }
    for (const item of [...safeCandidates].sort(compareOldestFirst)) {
      if (retainedBytes <= policy.maxBytes) break;
      if (eligible.has(item.candidate.backupId)) {
        retainedBytes -= item.candidate.sizeBytes;
        continue;
      }
      eligible.add(item.candidate.backupId);
      retainedBytes -= item.candidate.sizeBytes;
    }
  }

  const eligibleBackupIds = [...eligible].sort((left, right) => {
    const a = ordered.find(({ candidate }) => candidate.backupId === left)!;
    const b = ordered.find(({ candidate }) => candidate.backupId === right)!;
    return compareOldestFirst(a, b);
  });
  const protectedEntries = ordered
    .filter(({ candidate }) => !eligible.has(candidate.backupId))
    .map(({ candidate }) => ({
      backupId: candidate.backupId,
      sizeBytes: candidate.sizeBytes,
      reason: protectedReasons.get(candidate.backupId) ?? 'policy-excluded',
    }));

  const estimatedReclaimedBytes = ordered
    .filter(({ candidate }) => eligible.has(candidate.backupId))
    .reduce((total, { candidate }) => total + candidate.sizeBytes, 0);
  if (!Number.isSafeInteger(estimatedReclaimedBytes)) {
    throw new TypeError('Retention reclaimed-byte totals must remain safe integers.');
  }

  return { eligibleBackupIds, protected: protectedEntries, estimatedReclaimedBytes };
}
