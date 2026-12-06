import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (relativePath) => fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8');

test('the unified Filters panel stays closed for active filters and opens only for validation errors', () => {
  const gallery = read('views/gallery.html');
  assert.ok(gallery.includes('<details class="gallery-filter-disclosure gallery-filter-disclosure--panel" data-auto-dismiss{% if page.filter_errors.length %} open{% endif %}>'));
  assert.doesNotMatch(gallery, /page\.advanced_filter_count or page\.filter_errors\.length/);
});

test('closed image inspector does not receive the desktop flex display override', () => {
  const css = read('static/css/app.css');
  assert.match(css, /\.inspector-dialog\[open\]\s*\{[^}]*display:\s*flex/s);
  assert.doesNotMatch(css, /\.inspector-dialog\s*\{[^}]*display:\s*flex/s);
});

test('project picker opens below Add and only flips horizontally', () => {
  const css = read('static/css/app.css');
  const pickerStart = css.indexOf(".inspector-project-picker[popover]");
  const pickerEnd = css.indexOf(".inspector-project-picker-results", pickerStart);
  const pickerPositioning = css.slice(pickerStart, pickerEnd);
  assert.match(pickerPositioning, /position-area:\s*block-end span-inline-end;/);
  assert.match(pickerPositioning, /position-try-fallbacks:\s*flip-inline;/);
  assert.doesNotMatch(pickerPositioning, /position-try-fallbacks:\s*flip-block/);
});

test('project picker suppresses success copy but retains actionable errors', () => {
  const template = read('views/inspector-project-picker-results.html');
  const routes = read('src/projects/projects.ts');
  assert.match(template, /\{% if error and message %\}/);
  assert.match(
    routes,
    /if \(fromProjectPicker\) return renderInspectorPickerSwap\(res, req, imageId, '', false, true, result\.affectedRows \? projectId : null\);/,
  );
  assert.match(
    routes,
    /return renderInspectorPickerSwap\(\s*res, req, imageId, '', false, Boolean\(result\.affectedRows\),\s*result\.affectedRows \? projectId : null,\s*\);/,
  );
});
