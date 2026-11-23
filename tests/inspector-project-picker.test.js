'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { projectColorStylesheetRules } = require('../projects');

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

test('inspector picker uses an above-left anchor with viewport-aware fallbacks', () => {
  const css = fs.readFileSync(path.join(__dirname, '../static/css/app.css'), 'utf8');
  assert.match(css, /position-area:\s*block-start span-inline-start;/);
  assert.match(css, /position-try-fallbacks:\s*flip-block,\s*flip-inline;/);
  assert.match(css, /position-try-order:\s*most-height;/);
});

test('inspector picker exposes project IDs without inline colour styles', () => {
  const template = fs.readFileSync(path.join(__dirname, '../views/inspector-project-picker-results.html'), 'utf8');
  assert.match(template, /class="inspector-project-picker-color" data-project-id="{{ project\.id }}"/);
  assert.match(template, /class="inspector-project-picker-name" data-project-id="{{ project\.id }}"/);
  assert.doesNotMatch(template, /style=/);
});

test('desktop inspector content fills its dialog while the preview and details rail stay bounded', () => {
  const css = fs.readFileSync(path.join(__dirname, '../static/css/app.css'), 'utf8');
  assert.match(css, /\.inspector-dialog\s*\{[^}]*height:\s*min\(90dvh,\s*900px\)/s);
  assert.match(css, /\.inspector-content\s*\{[^}]*grid-template-rows:\s*minmax\(0,\s*1fr\)/s);
  assert.match(css, /\.inspector-preview-shell\s*\{[^}]*height:\s*100%/s);
  assert.match(css, /@media \(max-width: 760px\) \{[^}]*\.inspector-content \{ grid-template-columns: 1fr; \}/s);
});
