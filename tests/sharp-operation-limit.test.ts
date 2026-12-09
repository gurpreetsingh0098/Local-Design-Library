import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { MAX_SHARP_OPERATIONS, withSharpOperationLimit } from '../src/catalog/sharp-operation-limit.ts';

test('keeps simultaneous Sharp work within the configured operation budget', async () => {
  let active = 0;
  let maximum = 0;
  const results = await Promise.all(Array.from({ length: 9 }, (_, index) => (
    withSharpOperationLimit(async () => {
      active += 1;
      maximum = Math.max(maximum, active);
      await delay(5);
      active -= 1;
      return index;
    })
  )));

  assert.deepEqual(results, [0, 1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(maximum, MAX_SHARP_OPERATIONS);
});

test('queues operations in FIFO order and hands permits directly to waiters', async () => {
  const started: number[] = [];
  const releases: Array<() => void> = [];
  const tasks = Array.from({ length: 5 }, (_, index) => (
    withSharpOperationLimit(async () => {
      started.push(index);
      await new Promise<void>((resolve) => releases.push(resolve));
    })
  ));
  const tick = () => delay(0);

  await tick();
  assert.deepEqual(started, [0, 1]);

  for (const expected of [2, 3, 4]) {
    const release = releases.shift();
    assert.ok(release);
    release();
    await tick();
    assert.deepEqual(started, Array.from({ length: expected + 1 }, (_, index) => index));
  }

  while (releases.length) releases.shift()?.();
  await Promise.all(tasks);
});

test('releases an operation permit when a decoder throws', async () => {
  await assert.rejects(
    withSharpOperationLimit(async () => {
      throw new Error('decoder failed');
    }),
    /decoder failed/,
  );

  let completed = false;
  await withSharpOperationLimit(async () => {
    completed = true;
  });
  assert.equal(completed, true);
});
