import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("static/css/app.css");
const index = read("views/index.html");
const gallery = read("views/gallery.html");
const packageJson = read("package.json");

test("gallery orientation radios use the Animate UI selection surface and dot response", () => {
  assert.match(css, /\.gallery-orientation-option::before/);
  assert.match(css, /\.gallery-orientation-option:has\(input:checked\)::before/);
  assert.match(css, /\.gallery-orientation-option input\[type="radio"\]::after/);
  assert.match(css, /\.gallery-orientation-option input\[type="radio"\]:checked::after/);
  assert.match(css, /\.gallery-filter-section \.gallery-orientation-option input\[type="radio"\]:checked\s*\{\s*box-shadow:\s*none;/);
  assert.match(css, /cubic-bezier\(0\.4,\s*0,\s*0\.2,\s*1\)/);
});

test("project-colour radios animate the swatch selection halo without covering the colour", () => {
  assert.match(css, /\.project-color-option::before/);
  assert.match(css, /\.project-color-option:has\(input\[type="radio"\]:checked\)::before/);
  assert.match(css, /\.project-color-option input\[type="radio"\]:checked \+ \.project-color-swatch-wrap \.project-color-swatch/);
  assert.match(css, /\.project-color-selection-check/);
  assert.match(css, /\.project-color-option \.project-color-selection-check\s*\{[^}]*transition:[^;]*220ms/);
  assert.match(css, /\.project-color-option \.project-color-selection-check\s*\{[^}]*cubic-bezier\(0\.34,\s*1\.56,\s*0\.64,\s*1\)/);
  assert.match(
    css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)")),
    /\.project-color-option \.project-color-selection-check\s*\{[^}]*transition:\s*opacity 120ms ease-out/,
  );
  assert.match(css, /:focus-visible \+ \.project-color-swatch-wrap/);
  assert.match(index, /project-color-swatch-wrap/);
  assert.match(index, /<fieldset class="project-color-options"><legend>Project color<\/legend>/);
  assert.match(index, /data-project-color-picker name="custom_color" type="color"/);
});

test("radio controls preserve native form values, labels, and server-rendered initial selection", () => {
  assert.match(index, /<input type="radio" name="color" value="none" checked>/);
  assert.match(index, /<input id="project-editor-custom-color-mode" type="radio" name="color" value="custom">/);
  assert.match(gallery, /<div class="gallery-orientation-options" role="radiogroup" aria-label="Image orientation">/);
  assert.match(gallery, /name="orientation" value=""\{% if not page\.filter_state\.orientation %\} checked/);
  assert.match(gallery, /name="orientation" value="\{\{ option\.value \}\}"\{% if option\.selected %\} checked/);
});

test("radio motion follows the button press and reduced-motion contracts without a runtime dependency", () => {
  const radioMotion = css.slice(css.indexOf("/* Native radio selection motion"));
  assert.match(radioMotion, /\.gallery-orientation-option:active:not\(:has\(input:disabled\)\)[\s\S]*?transform:\s*scale\(\.97\)/);
  const reducedMotion = radioMotion.slice(radioMotion.indexOf("@media (prefers-reduced-motion: reduce)"));
  assert.match(reducedMotion, /\.gallery-orientation-option::before[\s\S]*?transform:\s*none/);
  assert.match(reducedMotion, /\.gallery-orientation-option input\[type="radio"\]::after[\s\S]*?transition:\s*opacity/);
  assert.match(reducedMotion, /\.project-color-option::before[\s\S]*?transform:\s*translate\(-50%,\s*-50%\)/);
  assert.doesNotMatch(radioMotion, /animation:/);
  assert.doesNotMatch(packageJson, /@animate-ui\/react|\bmotion\b/);
});
