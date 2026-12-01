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

test('inspector picker opens below Add and flips horizontally when needed', () => {
  const css = fs.readFileSync(path.join(__dirname, '../static/css/app.css'), 'utf8');
  const pickerStart = css.indexOf('.inspector-project-picker[popover]');
  const pickerEnd = css.indexOf('.inspector-project-picker-results', pickerStart);
  const pickerPositioning = css.slice(pickerStart, pickerEnd);
  assert.match(pickerPositioning, /position-area:\s*block-end span-inline-end;/);
  assert.match(pickerPositioning, /position-try-fallbacks:\s*flip-inline;/);
  assert.doesNotMatch(pickerPositioning, /position-try-fallbacks:\s*flip-block/);
});

test('inspector picker exposes project IDs without inline colour styles', () => {
  const template = fs.readFileSync(path.join(__dirname, '../views/inspector-project-picker-results.html'), 'utf8');
  assert.match(template, /class="inspector-project-picker-color" data-project-id="{{ project\.id }}"/);
  assert.match(template, /class="inspector-project-picker-name" data-project-id="{{ project\.id }}"/);
  assert.doesNotMatch(template, /style=/);
});

test('desktop inspector content fills its dialog while the preview and details rail stay bounded', () => {
  const css = fs.readFileSync(path.join(__dirname, '../static/css/app.css'), 'utf8');
  assert.match(css, /\.inspector-dialog\s*\{[^}]*height:\s*min\(94dvh,\s*1040px\)/s);
  assert.match(css, /\.inspector-content\s*\{[^}]*grid-template-rows:\s*minmax\(0,\s*1fr\)/s);
  assert.match(css, /\.inspector-preview-shell\s*\{[^}]*height:\s*100%/s);
  assert.match(css, /\.inspector-content \{\s*grid-template-columns: 1fr;\s*\}/);
});



test('desktop inspector content wrapper fills the dialog below its fixed header', () => {
  const css = fs.readFileSync(path.join(__dirname, '../static/css/app.css'), 'utf8');
  const index = fs.readFileSync(path.join(__dirname, '../views/index.html'), 'utf8');

  assert.match(index, /<dialog[^>]*class="inspector-dialog"[^>]*>\s*<div id="inspector-content">/);
  assert.match(
    css,
    /\.inspector-dialog\[open\]\s*>\s*#inspector-content\s*\{[^}]*display:\s*flex;[^}]*min-height:\s*0;[^}]*flex:\s*1 1 auto;/s,
  );
});


test('inspector preview uses the theme preview token and the information rail uses semantic surface tokens', () => {
  const css = fs.readFileSync(path.join(__dirname, '../static/css/app.css'), 'utf8');
  const viewerStart = css.indexOf('/* Folio inspector viewing-stage refinement */');
  const viewerRules = css.slice(viewerStart);
  assert.match(css, /:root\s*\{[^}]*--surface:\s*#FFFEFC/s);
  assert.match(css, /:root\[data-theme="dark"\]\s*\{[^}]*--surface:\s*#191F29/s);
  assert.match(css, /:root\[data-theme="dark"\]\s*\{[^}]*--preview:\s*#090D13/s);
  assert.match(viewerRules, /\.inspector-preview\s*\{[^}]*background-color:\s*var\(--preview\)/s);
  assert.match(viewerRules, /\.inspector-details\s*\{[^}]*background:\s*var\(--surface\)/s);
});
test('inspector preview retains the historical theme-aware 28px line grid', () => {
  const css = fs.readFileSync(path.join(__dirname, '../static/css/app.css'), 'utf8');
  const viewerStart = css.indexOf('/* Folio inspector viewing-stage refinement */');
  const viewerRules = css.slice(viewerStart);
  const previewRule = viewerRules.match(/\\.inspector-preview\\s*\\{[^}]*\\}/s)?.[0] ?? '';

  assert.match(previewRule, /background-color:\\s*var\\(--preview\\)/);
  assert.match(previewRule, /background-image:\\s*linear-gradient\\(to right,/);
  assert.match(previewRule, /linear-gradient\\(to bottom,/);
  assert.match(previewRule, /background-size:\\s*28px 28px/);
});

test('application stylesheet URL changes when the preview background is restored', () => {
  const index = fs.readFileSync(path.join(__dirname, '../views/index.html'), 'utf8');
  assert.match(index, /\\/static\\/css\\/app\\.css\\?v=20261201-5/);
});

test('mobile inspector keeps preview and metadata in one viewport-bounded stacked surface', () => {
  const css = fs.readFileSync(path.join(__dirname, '../static/css/app.css'), 'utf8');
  const viewerStart = css.indexOf('/* Folio inspector viewing-stage refinement */');
  const viewerEnd = css.length;
  const viewerRules = css.slice(viewerStart, viewerEnd);
  const tabletRules = viewerRules.slice(viewerRules.indexOf('@media (max-width: 760px)'), viewerRules.indexOf('@media (max-width: 420px)'));
  const phoneRules = viewerRules.slice(viewerRules.indexOf('@media (max-width: 420px)'));
  assert.match(tabletRules, /\.inspector-dialog\s*\{[^}]*height:\s*calc\(100dvh - 12px\)/s);
  assert.match(tabletRules, /\.inspector-content\s*\{[^}]*flex-direction:\s*column/s);
  assert.match(tabletRules, /\.inspector-details\s*\{[^}]*overflow:\s*auto/s);
  assert.match(phoneRules, /\.inspector-dialog\s*\{[^}]*width:\s*100vw/s);
});
