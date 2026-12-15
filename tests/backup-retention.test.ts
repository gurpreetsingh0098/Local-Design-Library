import assert from 'node:assert/strict';
import { test } from 'node:test';

import { planRetention } from '../src/backups/backup-retention.ts';
import { parseBackupId } from '../src/backups/backup-contracts.ts';
import type { BackupId, RetentionPolicy } from '../src/backups/backup-contracts.ts';

function candidate(backupId: BackupId, createdAtUtc: string, sizeBytes = 100, options: { complete?: boolean; integrityVerified?: boolean } = {}) {
  return { backupId, createdAtUtc, sizeBytes, complete: options.complete ?? true, integrityVerified: options.integrityVerified ?? true };
}
const id = (value: string): BackupId => parseBackupId(value)!;
const ids = {
  newest: id('00000000-0000-4000-8000-000000000001'),
  older: id('00000000-0000-4000-8000-000000000002'),
  oldest: id('00000000-0000-4000-8000-000000000003'),
  recent: id('00000000-0000-4000-8000-000000000004'),
  onlyGood: id('00000000-0000-4000-8000-000000000005'),
  incomplete: id('00000000-0000-4000-8000-000000000006'),
  unverified: id('00000000-0000-4000-8000-000000000007'),
  good: id('00000000-0000-4000-8000-000000000008'),
  active: id('00000000-0000-4000-8000-000000000009'),
  downloading: id('00000000-0000-4000-8000-000000000010'),
  old: id('00000000-0000-4000-8000-000000000011'),
  middle: id('00000000-0000-4000-8000-000000000012'),
} as const;
const now = new Date('2026-12-13T12:00:00.000Z');

test('disabled retention never marks a recovery point eligible', () => {
  const result = planRetention([candidate(ids.newest,'2026-12-12T12:00:00.000Z'),candidate(ids.older,'2026-11-01T12:00:00.000Z')],{enabled:false},{now});
  assert.deepEqual(result.eligibleBackupIds,[]);
  assert.deepEqual(result.protected,[{backupId:ids.newest,sizeBytes:100,reason:'last-known-good'},{backupId:ids.older,sizeBytes:100,reason:'policy-excluded'}]);
  assert.equal(result.estimatedReclaimedBytes,0);
});

test('maxBackupSets removes only older verified complete points beyond the configured count', () => {
  const result=planRetention([candidate(ids.oldest,'2026-09-01T00:00:00.000Z'),candidate(ids.older,'2026-10-01T00:00:00.000Z'),candidate(ids.recent,'2026-11-01T00:00:00.000Z'),candidate(ids.newest,'2026-12-12T00:00:00.000Z')],{enabled:true,maxBackupSets:2},{now});
  assert.deepEqual(result.eligibleBackupIds,[ids.oldest,ids.older]);
  assert.deepEqual(result.protected,[{backupId:ids.newest,sizeBytes:100,reason:'last-known-good'},{backupId:ids.recent,sizeBytes:100,reason:'policy-excluded'}]);
  assert.equal(result.estimatedReclaimedBytes,200);
});

test('the last complete integrity-verified recovery point is never eligible', () => {
  const result=planRetention([candidate(ids.onlyGood,'2020-01-01T00:00:00.000Z')],{enabled:true,maxAgeDays:1},{now});
  assert.deepEqual(result.eligibleBackupIds,[]);
  assert.deepEqual(result.protected,[{backupId:ids.onlyGood,sizeBytes:100,reason:'last-known-good'}]);
});

test('incomplete and unverified recovery points are protected instead of pruned', () => {
  const result=planRetention([candidate(ids.incomplete,'2026-11-01T00:00:00.000Z',100,{complete:false}),candidate(ids.unverified,'2026-10-01T00:00:00.000Z',100,{integrityVerified:false}),candidate(ids.good,'2026-12-12T00:00:00.000Z')],{enabled:true,maxBackupSets:1},{now});
  assert.deepEqual(result.eligibleBackupIds,[]);
  assert.deepEqual(result.protected,[{backupId:ids.good,sizeBytes:100,reason:'last-known-good'},{backupId:ids.incomplete,sizeBytes:100,reason:'incomplete-inventory'},{backupId:ids.unverified,sizeBytes:100,reason:'integrity-not-verified'}]);
  assert.equal(result.estimatedReclaimedBytes,0);
});

test('in-use downloads and active maintenance operations are protected', () => {
  const result=planRetention([candidate(ids.active,'2026-09-01T00:00:00.000Z'),candidate(ids.downloading,'2026-10-01T00:00:00.000Z'),candidate(ids.newest,'2026-12-12T00:00:00.000Z')],{enabled:true,maxBackupSets:1},{now,inUseBackupIds:[ids.downloading],activeBackupIds:[ids.active]});
  assert.deepEqual(result.eligibleBackupIds,[]);
  assert.deepEqual(result.protected,[{backupId:ids.newest,sizeBytes:100,reason:'last-known-good'},{backupId:ids.downloading,sizeBytes:100,reason:'in-use'},{backupId:ids.active,sizeBytes:100,reason:'active-operation'}]);
});

test('age policy marks only recovery points older than the configured window', () => {
  const result=planRetention([candidate(ids.old,'2026-10-01T00:00:00.000Z'),candidate(ids.recent,'2026-12-01T00:00:00.000Z'),candidate(ids.newest,'2026-12-12T00:00:00.000Z')],{enabled:true,maxAgeDays:30},{now});
  assert.deepEqual(result.eligibleBackupIds,[ids.old]);
  assert.deepEqual(result.protected,[{backupId:ids.newest,sizeBytes:100,reason:'last-known-good'},{backupId:ids.recent,sizeBytes:100,reason:'policy-excluded'}]);
  assert.equal(result.estimatedReclaimedBytes,100);
});

test('maxBytes selects the oldest eligible points until the retained total fits the budget', () => {
  const result=planRetention([candidate(ids.oldest,'2026-09-01T00:00:00.000Z',100),candidate(ids.older,'2026-10-01T00:00:00.000Z',100),candidate(ids.newest,'2026-12-12T00:00:00.000Z',100)],{enabled:true,maxBytes:150},{now});
  assert.deepEqual(result.eligibleBackupIds,[ids.oldest,ids.older]);
  assert.deepEqual(result.protected,[{backupId:ids.newest,sizeBytes:100,reason:'last-known-good'}]);
  assert.equal(result.estimatedReclaimedBytes,200);
});

test('retention decision order is deterministic regardless of index insertion order', () => {
  const input=[candidate(ids.middle,'2026-10-01T00:00:00.000Z'),candidate(ids.newest,'2026-12-12T00:00:00.000Z'),candidate(ids.oldest,'2026-09-01T00:00:00.000Z')];
  const policy:RetentionPolicy={enabled:true,maxBackupSets:1};
  const forward=planRetention(input,policy,{now});
  const reverse=planRetention([...input].reverse(),policy,{now});
  assert.deepEqual(reverse,forward);
});
