import { projectColorStylesheetRules } from '../src/projects/projects.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
test('project colours are served for the sidebar and inspector picker', () => {
  assert.equal(
    projectColorStylesheetRules([{ id: 12, color: '#FF00Aa' }]),
    [
      '.sidebar-project-link[data-project-id="12"], .project-title-name[data-project-id="12"], .inspector-project-picker-name[data-project-id="12"] { color: #ff00aa; }',
      '.inspector-project-picker-color[data-project-id="12"] { background-color: #ff00aa; }',
    ].join('\n'),
  );
});

test('project colour rules ignore invalid IDs and non-preset colour values', () => {
  assert.equal(
    projectColorStylesheetRules([
      { id: 0, color: '#ff00aa' },
      { id: 2, color: 'none' },
      { id: 3, color: 'red' },
      { id: '4x', color: '#ff00aa' },
    ]),
    '',
  );
});





test('application stylesheet URL changes when the preview background is restored', () => {
  const index = fs.readFileSync(path.join(__dirname, '../views/index.html'), 'utf8');
  assert.match(index, /\/static\/css\/app\.css\?v=20261202-2/);
});
