import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const css = readFileSync(path.join(root, "static/css/app.css"), "utf8");
const design = readFileSync(path.join(root, "DESIGN.md"), "utf8");
const designSidecar = JSON.parse(readFileSync(path.join(root, ".impeccable/design.json"), "utf8")) as {
  extensions?: { shadows?: Array<{ name?: string; value?: string; purpose?: string }> };
  narrative?: { rules?: Array<{ name?: string; body?: string; section?: string }> };
};

function ruleBodies(selector: string): string[] {
  const bodies: string[] = [];
  let cursor = 0;

  while (true) {
    const index = css.indexOf(selector, cursor);
    if (index < 0) break;
    const open = css.indexOf("{", index);
    const close = open < 0 ? -1 : css.indexOf("}", open);
    if (open < 0 || close < 0) break;
    const previousBrace = Math.max(css.lastIndexOf("{", index), css.lastIndexOf("}", index));
    const header = css.slice(previousBrace + 1, open);
    if (header.includes(selector)) bodies.push(css.slice(open + 1, close));
    cursor = close + 1;
  }

  return bodies;
}

function assertUsesElevation(selector: string, token: string): void {
  const bodies = ruleBodies(selector);
  assert.ok(bodies.length > 0, "expected CSS rule for " + selector);
  assert.ok(
    bodies.some((body) => new RegExp("box-shadow:\\s*var\\(--shadow-" + token + "\\)").test(body)),
    selector + " should use --" + token,
  );
}

test("semantic elevation tokens pair a contact shadow with a softer ambient layer in both themes", () => {
  const lightBlock = css.match(/(?:^|\n):root\s*\{([^}]+)\}/)?.[1] ?? "";
  const darkBlock = css.match(/(?:^|\n):root\[data-theme="dark"\]\s*\{([^}]+)\}/)?.[1] ?? "";
  const roles = ["card-raised", "floating-surface", "dialog", "drawer", "preview-image"];

  for (const role of roles) {
    const token = "--shadow-" + role;
    const lightValue = lightBlock.match(new RegExp(token + ":\\s*([^;]+);"))?.[1] ?? "";
    const darkValue = darkBlock.match(new RegExp(token + ":\\s*([^;]+);"))?.[1] ?? "";
    assert.equal(lightValue.split("rgb(").length - 1, 2, token + " needs two light-theme layers");
    assert.equal(darkValue.split("rgb(").length - 1, 2, token + " needs two dark-theme layers");
  }
});

test("raised image cards and compact gallery overlays use the shared card elevation", () => {
  assertUsesElevation(".image-tile:hover", "card-raised");
  assertUsesElevation(".gallery-category-scroll-arrow", "card-raised");
  assertUsesElevation(".gallery-card-action", "card-raised");
});

test("login, dialogs, menus, notifications, and filters use shared semantic elevation", () => {
  assertUsesElevation(".login-card", "floating-surface");
  assertUsesElevation(".source-add-dialog", "dialog");
  assertUsesElevation(".app-dialog", "dialog");
  assertUsesElevation(".inspector-dialog", "dialog");
  assertUsesElevation(".project-actions-panel, .project-color-panel", "floating-surface");
  assertUsesElevation(".notification-panel", "floating-surface");
  assertUsesElevation(".notification-toast", "floating-surface");
  assertUsesElevation(".gallery-filter-form:not(.gallery-filter-form--panel)", "floating-surface");
  assertUsesElevation(".gallery-filter-form--panel", "floating-surface");
  assertUsesElevation(".gallery-sort-options", "floating-surface");
  assertUsesElevation(".inspector-nav-arrow", "floating-surface");
  assertUsesElevation(".inspector-zoom-controls", "floating-surface");
  assertUsesElevation(".inspector-project-picker", "floating-surface");
});

test("directional drawer and image-preview shadows use dedicated two-layer roles", () => {
  assertUsesElevation(".sidebar", "drawer");
  assertUsesElevation(".inspector-preview img", "preview-image");
});

test("focus rings and selected-color halos remain independent of elevation", () => {
  assert.match(css, /\.search-form:focus-within\s*\{[^}]*box-shadow:\s*0 0 0 3px/s);
  assert.match(css, /\.project-color-option input\[type="radio"\]:checked \+ \.project-color-swatch-wrap[^{]*\{[^}]*box-shadow:\s*0 0 0 2px var\(--surface\), 0 0 0 4px var\(--accent-strong\)/s);
  assert.match(css, /\.project-image-card\.is-drop-target--before::after[^}]*box-shadow:\s*0 0 0 3px/s);
  assert.match(css, /\.source-empty\s*\{[^}]*box-shadow:\s*none/s);
});

test("design contract and Impeccable sidecar describe the same two-layer elevation model", () => {
  const frontmatter = design.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
  for (const role of ["card-raised", "floating-surface", "dialog", "drawer", "preview-image"]) {
    assert.ok(frontmatter.includes(role + ":"), "DESIGN.md should document " + role);
    assert.ok(
      designSidecar.extensions?.shadows?.some((shadow) => shadow.name === role),
      "Impeccable sidecar should document " + role,
    );
  }

  const elevationRules = designSidecar.narrative?.rules?.filter((rule) => rule.section === "elevation") ?? [];
  assert.ok(elevationRules.some((rule) => /two-layer elevation roles/.test(rule.body ?? "")));
  assert.doesNotMatch(elevationRules.map((rule) => rule.body ?? "").join(" "), /single soft shadow/);
});
