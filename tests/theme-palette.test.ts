import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.join(__dirname, '../static/css/folio-workspace.css'), 'utf8');
const themeStateSource = fs.readFileSync(path.join(__dirname, '../client/theme-state.ts'), 'utf8');
const themeStateBuild = fs.readFileSync(path.join(__dirname, '../static/js/theme-state.js'), 'utf8');
const index = fs.readFileSync(path.join(__dirname, '../views/index.html'), 'utf8');
const appSource = fs.readFileSync(path.join(__dirname, '../client/app.ts'), 'utf8');
const appBuild = fs.readFileSync(path.join(__dirname, '../static/js/app.js'), 'utf8');
const design = fs.readFileSync(path.join(__dirname, '../DESIGN.md'), 'utf8');

function token(block: string, name: string): string {
  const match = block.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})\\s*;`));
  assert.ok(match, `Expected --${name} color token`);
  return match[1];
}

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const linear = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(first: string, second: string): number {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

function themeBlock(selector: string): string {
  const start = css.indexOf(selector);
  assert.notEqual(start, -1, `Missing theme selector: ${selector}`);
  const end = css.indexOf('}', start);
  assert.notEqual(end, -1, `Unclosed theme selector: ${selector}`);
  return css.slice(start, end + 1);
}

test('light theme uses warm mineral surfaces and a restrained amber accent', () => {
  const light = themeBlock(':root {');
  assert.equal(token(light, 'canvas'), '#F4F1ED');
  assert.equal(token(light, 'surface'), '#FFFEFC');
  assert.equal(token(light, 'sidebar'), '#EFEBE5');
  assert.equal(token(light, 'sidebar-active'), '#F4E5C8');
  assert.equal(token(light, 'sidebar-active-ink'), '#65430F');
  assert.equal(token(light, 'ink'), '#26231F');
  assert.equal(token(light, 'muted'), '#6E655B');
  assert.equal(token(light, 'accent'), '#D7A649');
  assert.equal(token(light, 'accent-wash'), '#F7EEDC');
});

test('dark theme uses warm graphite surfaces and a readable amber accent', () => {
  const dark = themeBlock(':root[data-theme="dark"]');
  assert.equal(token(dark, 'canvas'), '#1E1D1B');
  assert.equal(token(dark, 'surface'), '#252421');
  assert.equal(token(dark, 'surface-raised'), '#2E2B27');
  assert.equal(token(dark, 'sidebar-active'), '#44361F');
  assert.equal(token(dark, 'sidebar-active-ink'), '#F3D699');
  assert.equal(token(dark, 'ink'), '#F5F0E8');
  assert.equal(token(dark, 'muted'), '#B1A99E');
  assert.equal(token(dark, 'accent'), '#E1B45F');
  assert.equal(token(dark, 'accent-wash'), '#3A2E1B');
  assert.equal(token(dark, 'preview'), '#171715');
});

test('primary, secondary, and muted text meet WCAG AA contrast in both themes', () => {
  const light = themeBlock(':root {');
  const dark = themeBlock(':root[data-theme="dark"]');
  for (const [block, background] of [[light, '#F4F1ED'], [dark, '#1E1D1B']] as const) {
    for (const name of ['ink', 'ink-soft', 'muted']) {
      assert.ok(
        contrast(token(block, name), background) >= 4.5,
        `Expected --${name} to meet 4.5:1 contrast against ${background}`,
      );
    }
    assert.ok(
      contrast(token(block, 'accent-ink'), token(block, 'accent')) >= 4.5,
      `Expected accent button text to meet 4.5:1 contrast in ${background}`,
    );
  }
});

test('theme metadata and cache keys match the updated palette assets', () => {
  assert.match(index, /<meta name="theme-color" content="#F4F1ED">/);
  assert.match(index, /theme-state\.js\?v=20261216-1/);
  assert.match(index, /app\.js\?v=\d{8}-\d+/);
  assert.match(index, /app\.css\?v=\d{8}-\d+/);
  assert.match(index, /folio-workspace\.css\?v=20261216-2/);
  for (const source of [themeStateSource, themeStateBuild]) {
    assert.match(source, /theme === "dark" \? "#1E1D1B" : "#F4F1ED"/);
  }
  for (const source of [appSource, appBuild]) {
    assert.match(source, /themeMeta\.content = getComputedStyle\(document\.documentElement\)\.getPropertyValue\("--canvas"\)\.trim\(\);/);
  }
});

test('design documentation describes the same warm mineral and amber direction', () => {
  assert.match(design, /canvas: "#F4F1ED"/);
  assert.match(design, /accent: "#D7A649"/);
  assert.match(design, /dark-canvas: "#1E1D1B"/);
  assert.match(design, /dark-accent: "#E1B45F"/);
  assert.match(design, /warm mineral palette/i);
});
