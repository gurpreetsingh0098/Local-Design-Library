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

test('image inspector shares the clicked gallery image on open and reverses to it on close', () => {
  const app = read('client/app.ts');
  const css = read('static/css/app.css');
  const product = read('PRODUCT.md');
  assert.match(app, /inspectorSharedImageOrigin/);
  assert.match(app, /runInspectorViewTransition\(\(\) =>/);
  assert.match(app, /document\.startViewTransition\(update\)/);
  assert.match(app, /showInspectorDialog\(inspectorSharedImageOrigin\)/);
  assert.match(app, /closeInspectorDialog\(\)/);
  assert.match(css, /::view-transition-group\(inspector-shared-image\)/);
  assert.match(css, /html\.is-inspector-image-transitioning\s*\{\s*view-transition-name:\s*none/s);
  assert.match(css, /\.inspector-dialog\s*\{\s*transition-property:\s*display, overlay;[\s\S]*?transition-behavior:\s*allow-discrete/s);
  assert.match(css, /\.inspector-dialog::backdrop\s*\{\s*opacity:\s*0;\s*transition:\s*opacity 140ms ease-out/s);
  assert.match(css, /@starting-style\s*\{\s*\.inspector-dialog\[open\]::backdrop\s*\{\s*opacity:\s*0;/s);
  assert.match(app, /settleThumbnailRevealForSharedTransition\(sharedOrigin\)/);
  assert.match(app, /dialog\.dataset\.inspectorSharedTransition = "true"/);
  assert.match(app, /if \(!dialog\?\.open\) dialog\?\.removeAttribute\("data-inspector-shared-transition"\)/);
  assert.match(css, /\.inspector-dialog\[data-inspector-shared-transition="true"\]\[open\]\s*\{\s*animation:\s*none/s);
  assert.match(css, /html\.is-inspector-image-transitioning \.inspector-dialog\[open\] \.inspector-header\s*\{[^}]*view-transition-name:\s*inspector-header/s);
  assert.match(css, /html\.is-inspector-image-transitioning \.inspector-dialog\[open\] \.inspector-details\s*\{[^}]*view-transition-name:\s*inspector-details/s);
  assert.match(css, /html\.is-inspector-image-transitioning \.inspector-dialog\[open\] \.inspector-zoom-controls\s*\{[^}]*view-transition-name:\s*inspector-zoom-controls/s);
  assert.match(css, /html\.is-inspector-image-transitioning \.inspector-dialog\[open\] \.inspector-nav-arrow--previous\s*\{[^}]*view-transition-name:\s*inspector-nav-previous/s);
  assert.match(css, /html\.is-inspector-image-transitioning \.inspector-dialog\[open\] \.inspector-nav-arrow--next\s*\{[^}]*view-transition-name:\s*inspector-nav-next/s);
  assert.match(css, /::view-transition-old\(inspector-header\)[\s\S]*?inspector-chrome-exit 100ms/);
  assert.match(css, /prefers-reduced-motion: reduce[\s\S]*?view-transition-name:\s*none/);
  // HTMX swap completion must never substitute for decoded preview readiness.
  assert.match(product, /wait for the inspector preview to decode, then transition the clicked gallery image into it as one shared visual element/);
  assert.match(app, /async function showInspectorDialog\(sharedOrigin: HTMLImageElement \| null = null\): Promise<void>/);
  assert.match(app, /await target\.decode\(\)/);
  assert.match(app, /if \(!dialog \|\| dialog\.open \|\| !target\.isConnected\) return/);
});

test('gallery card origin is not recaptured during previous/next inspector navigation', () => {
  const app = read('client/app.ts');
  const navBranch = app.indexOf('trigger instanceof HTMLAnchorElement && trigger.hasAttribute("data-inspector-nav")');
  const originCapture = app.indexOf('inspectorSharedImageOrigin = trigger instanceof HTMLAnchorElement');
  assert.ok(navBranch >= 0 && originCapture > navBranch);
  assert.match(app, /trigger\.closest<HTMLElement>\("\.image-tile\[data-image-id\]"\)/);
});
