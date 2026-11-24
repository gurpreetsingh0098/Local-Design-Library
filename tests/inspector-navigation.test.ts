import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectorNavigationDirection } from '../client/inspector-navigation.ts';

test('maps unmodified horizontal arrow keys to inspector navigation', () => {
  assert.equal(inspectorNavigationDirection('ArrowLeft'), 'previous');
  assert.equal(inspectorNavigationDirection('ArrowRight'), 'next');
});

test('ignores keys that do not represent inspector navigation', () => {
  for (const key of ['ArrowUp', 'ArrowDown', 'Escape', 'Enter', 'a']) {
    assert.equal(inspectorNavigationDirection(key), null, key);
  }
});

test('does not consume modified, composing, or already-handled keyboard events', () => {
  const ignored = [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { shiftKey: true },
    { isComposing: true },
    { defaultPrevented: true },
  ];

  for (const modifiers of ignored) {
    assert.equal(inspectorNavigationDirection('ArrowLeft', modifiers), null);
    assert.equal(inspectorNavigationDirection('ArrowRight', modifiers), null);
  }
});
