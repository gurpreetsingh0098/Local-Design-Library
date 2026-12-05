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
      '.project-color-marker[data-project-id="12"] { background-color: #ff00aa; }',
      '.inspector-project-picker-name[data-project-id="12"] { color: #ff00aa; }',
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
  assert.match(index, /\/static\/css\/app\.css\?v=20261205-1/);
});


test('shared Add picker shows pinned projects first and exposes the existing pin endpoint', () => {
  const source = fs.readFileSync(path.join(__dirname, '../src/projects/projects.ts'), 'utf8');
  const results = fs.readFileSync(path.join(__dirname, '../views/inspector-project-picker-results.html'), 'utf8');
  const types = fs.readFileSync(path.join(__dirname, '../types/database.ts'), 'utf8');

  assert.match(source, /SELECT p\.id, p\.name, p\.color, p\.is_pinned, pi\.image_id AS included_image_id/);
  assert.match(source, /project_choices_pinned: projectChoices\.filter\(\(project\) => project\.is_pinned\)/);
  assert.match(source, /project_choices_unpinned: projectChoices\.filter\(\(project\) => !project\.is_pinned\)/);
  assert.match(types, /export interface ProjectChoiceRow extends RowDataPacket \{[\s\S]*?is_pinned: number;/);
  assert.equal(results.includes("data-project-list-heading"), false);
  assert.equal(results.includes("data-project-group"), false);
  assert.match(results, /aria-label="Pin \{\{ project\.name \}\} to the end of pinned projects"/);
  assert.equal(results.includes("data-project-group"), false);
  assert.ok(results.includes("for project in project_choices_pinned"));
  assert.ok(results.includes("for project in project_choices_unpinned"));
  assert.match(results, /hx-post="\/projects\/\{\{ project\.id \}\}\/pin"/);
  assert.equal((results.match(/data-inspector-project-picker-action/g) || []).length, 2);
});
