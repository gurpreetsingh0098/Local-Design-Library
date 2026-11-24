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


test('keyboard navigation is discoverable and activates the existing HTMX links', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const directory = path.dirname(fileURLToPath(import.meta.url));
  const app = fs.readFileSync(path.join(directory, '../client/app.ts'), 'utf8');
  const template = fs.readFileSync(path.join(directory, '../views/inspector.html'), 'utf8');

  assert.match(app, /inspectorNavigationDirection\(event\.key, event\)/);
  assert.match(app, /if \(!dialog\?\.open\) return;/);
  assert.match(app, /\.inspector-zoom-controls, \[data-inspector-project-picker\]/);
  assert.match(app, /if \(!link\) return;\s*event\.preventDefault\(\);\s*link\.click\(\);/);
  assert.match(template, /aria-keyshortcuts="ArrowLeft" aria-label="Previous image"/);
  assert.match(template, /aria-keyshortcuts="ArrowRight" aria-label="Next image"/);
  assert.match(template, /aria-keyshortcuts="ArrowLeft ArrowRight"/);
});
