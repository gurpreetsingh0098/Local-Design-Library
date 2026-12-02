import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (relativePath: string) => fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8').replace(/\r\n/g, '\n');

test('mobile sidebar trigger controls its drawer and the backdrop sits directly after the app shell', () => {
  const index = read('views/index.html');
  const shellStart = index.indexOf('<div class="app-shell" id="app-shell">');
  const sidebar = index.match(/<aside\b[^>]*class="sidebar"[^>]*>[\s\S]*?<\/aside>/)?.[0] || '';
  const trigger = index.match(/<button\b[^>]*data-sidebar-toggle[^>]*>/)?.[0] || '';
  const shellAndBackdrop = index.slice(shellStart);

  assert.ok(shellStart >= 0, 'the application shell exists');
  assert.match(sidebar, /id="library-sidebar"/);
  assert.match(sidebar, /data-sidebar-close/, 'the mobile drawer exposes its own close control');
  assert.match(trigger, /aria-controls="library-sidebar"/);
  assert.match(trigger, /aria-expanded="true"/);
  assert.match(
    shellAndBackdrop,
    /<\/div>\s*<button class="sidebar-backdrop"[^>]*data-sidebar-close[^>]*aria-hidden="true"[^>]*tabindex="-1"/,
  );
});

