import assert from 'node:assert/strict';
import { test } from 'node:test';
import { safeMaintenanceFailureMessage } from '../src/backups/safe-maintenance-error.ts';

test('maintenance lock conflicts use a stable safe message', () => {
  assert.equal(
    safeMaintenanceFailureMessage({ code: 75, stderr: 'private lock path: /run/secrets/backup-manager-token' }),
    'Another maintenance operation is already running. Try again after it finishes.',
  );
});

test('maintenance failures never expose raw stderr, messages, stack traces or host paths', () => {
  const privateDetails = [
    '/run/secrets/db_root_password',
    '/backups/.folio-state/maintenance.lock',
    'mysql://folio:secret@db/folio',
  ];
  const error = Object.assign(new Error(privateDetails.join(' | ')), {
    code: 1,
    stderr: privateDetails.join('\n'),
  });
  const message = safeMaintenanceFailureMessage(error);

  assert.equal(
    message,
    'The encrypted backup operation could not be confirmed. Check Backup & Restore before retrying.',
  );
  for (const detail of privateDetails) {
    assert.ok(!message.includes(detail), 'user-facing message must not reveal ' + detail);
  }
  assert.ok(!message.includes(error.message));
  assert.ok(!message.includes(String(error.stderr)));
  assert.ok(!message.includes(error.stack ?? ''));
});

test('unknown maintenance failures use the same bounded safe message', () => {
  assert.equal(
    safeMaintenanceFailureMessage(null),
    'The encrypted backup operation could not be confirmed. Check Backup & Restore before retrying.',
  );
});
