import assert from 'node:assert/strict';
import { test } from 'node:test';

import { planRetention } from '../src/backups/backup-retention.ts';
import type { RetentionPolicy } from '../src/backups/backup-contracts.ts';

function candidate(backupId: string, createdAtUtc: string, sizeBytes = 100, options: { complete?: boolean; integrityVerified?: boolean } = {}) {
  return { backupId, createdAtUtc, sizeBytes, complete: options.complete ?? true, integrityVerified: options.integrityVerified ?? true };
}
const now = new Date('2026-12-13T12:00:00.000Z');

test('disabled retention never marks a recovery point eligible', () => {
  const result = planRetention([candidate('newest','2026-12-12T12:00:00.000Z'),candidate('older','2026-11-01T12:00:00.000Z')],{enabled:false},{now});
  assert.deepEqual(result.eligibleBackupIds,[]);
  assert.deepEqual(result.protected,[{backupId:'newest',reason:'policy-disabled'},{backupId:'older',reason:'policy-disabled'}]);
  assert.equal(result.estimatedReclaimedBytes,0);
});

test('maxBackupSets removes only older verified complete points beyond the configured count', () => {
  const result=planRetention([candidate('oldest','2026-09-01T00:00:00.000Z'),candidate('older','2026-10-01T00:00:00.000Z'),candidate('recent','2026-11-01T00:00:00.000Z'),candidate('newest','2026-12-12T00:00:00.000Z')],{enabled:true,maxBackupSets:2},{now});
  assert.deepEqual(result.eligibleBackupIds,['oldest','older']);
  assert.deepEqual(result.protected,[{backupId:'newest',reason:'last-known-good'},{backupId:'recent',reason:'policy-excluded'}]);
  assert.equal(result.estimatedReclaimedBytes,200);
});

test('the last complete integrity-verified recovery point is never eligible', () => {
  const result=planRetention([candidate('only-good','2020-01-01T00:00:00.000Z')],{enabled:true,maxAgeDays:1},{now});
  assert.deepEqual(result.eligibleBackupIds,[]);
  assert.deepEqual(result.protected,[{backupId:'only-good',reason:'last-known-good'}]);
});

test('incomplete and unverified recovery points are protected instead of pruned', () => {
  const result=planRetention([candidate('incomplete','2026-11-01T00:00:00.000Z',100,{complete:false}),candidate('unverified','2026-10-01T00:00:00.000Z',100,{integrityVerified:false}),candidate('good','2026-12-12T00:00:00.000Z')],{enabled:true,maxBackupSets:1},{now});
  assert.deepEqual(result.eligibleBackupIds,[]);
  assert.deepEqual(result.protected,[{backupId:'good',reason:'last-known-good'},{backupId:'incomplete',reason:'incomplete-inventory'},{backupId:'unverified',reason:'integrity-not-verified'}]);
  assert.equal(result.estimatedReclaimedBytes,0);
});

test('in-use downloads and active maintenance operations are protected', () => {
  const result=planRetention([candidate('active','2026-09-01T00:00:00.000Z'),candidate('downloading','2026-10-01T00:00:00.000Z'),candidate('newest','2026-12-12T00:00:00.000Z')],{enabled:true,maxBackupSets:1},{now,inUseBackupIds:['downloading'],activeBackupIds:['active']});
  assert.deepEqual(result.eligibleBackupIds,[]);
  assert.deepEqual(result.protected,[{backupId:'newest',reason:'last-known-good'},{backupId:'downloading',reason:'in-use'},{backupId:'active',reason:'active-operation'}]);
});

test('age policy marks only recovery points older than the configured window', () => {
  const result=planRetention([candidate('old','2026-10-01T00:00:00.000Z'),candidate('recent','2026-12-01T00:00:00.000Z'),candidate('newest','2026-12-12T00:00:00.000Z')],{enabled:true,maxAgeDays:30},{now});
  assert.deepEqual(result.eligibleBackupIds,['old']);
  assert.deepEqual(result.protected,[{backupId:'newest',reason:'last-known-good'},{backupId:'recent',reason:'policy-excluded'}]);
  assert.equal(result.estimatedReclaimedBytes,100);
});

test('maxBytes selects the oldest eligible points until the retained total fits the budget', () => {
  const result=planRetention([candidate('oldest','2026-09-01T00:00:00.000Z',100),candidate('older','2026-10-01T00:00:00.000Z',100),candidate('newest','2026-12-12T00:00:00.000Z',100)],{enabled:true,maxBytes:150},{now});
  assert.deepEqual(result.eligibleBackupIds,['oldest','older']);
  assert.deepEqual(result.protected,[{backupId:'newest',reason:'last-known-good'}]);
  assert.equal(result.estimatedReclaimedBytes,200);
});

test('retention decision order is deterministic regardless of index insertion order', () => {
  const input=[candidate('middle','2026-10-01T00:00:00.000Z'),candidate('newest','2026-12-12T00:00:00.000Z'),candidate('oldest','2026-09-01T00:00:00.000Z')];
  const policy:RetentionPolicy={enabled:true,maxBackupSets:1};
  const forward=planRetention(input,policy,{now});
  const reverse=planRetention([...input].reverse(),policy,{now});
  assert.deepEqual(reverse,forward);
});
