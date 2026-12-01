import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const css = read("static/css/app.css");
const button = read("ui/src/components/ui/button.tsx");
const input = read("ui/src/components/ui/input.tsx");
const design = read("DESIGN.md");

test("the shared control contract defines the standard, compact and touch sizes", () => {
  assert.match(css, /--control-height:\\s*36px;/);
  assert.match(css, /--control-height-compact:\\s*32px;/);
  assert.match(css, /--control-height-touch:\\s*44px;/);
  assert.match(css, /--control-radius:\\s*var\\(--radius-control\\);/);
  assert.match(css, /--control-padding-inline:\\s*0\\.75rem;/);
  assert.match(css, /--control-font-size:\\s*var\\(--font-size-ui\\);/);
});

test("React Button uses semantic Folio classes instead of a second Tailwind visual skin", () => {
  assert.match(button, /cva\\("folio-button"/);
  for (const variant of ["default", "destructive", "outline", "secondary", "ghost", "link"]) {
    assert.ok(button.includes("folio-button--" + variant), "missing " + variant + " variant mapping");
    assert.ok(css.includes(".folio-button--" + variant), "missing CSS for " + variant + " variant");
  }
  for (const size of ["default-size", "xs", "sm", "lg", "icon", "icon-sm"]) {
    assert.ok(button.includes("folio-button--" + size), "missing " + size + " size mapping");
    assert.ok(css.includes(".folio-button--" + size), "missing CSS for " + size + " size");
  }
  assert.doesNotMatch(button, /bg-primary|h-9|rounded-md|focus-visible:ring|shadow-xs/);
});

test("React Input delegates visual styling to the shared Folio input class", () => {
  assert.match(input, /"folio-input"/);
  assert.match(css, /\.folio-input\\s*\\{[\\s\\S]*?min-height:\\s*var\\(--control-height\\)/);
  assert.match(css, /\.folio-input::placeholder/);
  assert.match(css, /\.folio-input:disabled/);
  assert.match(css, /\.folio-input:focus-visible/);
  assert.doesNotMatch(input, /h-9|border-input|focus-visible:ring|placeholder:text-muted-foreground/);
});

test("server-rendered actions share the standard control dimensions", () => {
  assert.match(css, /\.source-button,\\s*\\n\.load-more,\\s*\\n\.empty-action,\\s*\\n\.open-original,\\s*\\n\.search-submit\\s*\\{[\\s\\S]*?min-height:\\s*var\\(--control-height\\)/);
  assert.match(css, /\.gallery-filter-trigger\\s*\\{[\\s\\S]*?min-height:\\s*var\\(--control-height\\)/);
  assert.match(css, /\.gallery-sort-form select \\{ min-height: var\\(--control-height\\);/);
  assert.match(css, /@media \\(max-width: 520px\\)\\s*\\{\\s*\.gallery-filter-trigger,\\s*\.search-submit \\{ min-height: var\\(--control-height\\);/);
});

test("intentional large and compact controls remain exceptions to the shared baseline", () => {
  assert.match(css, /\.topbar \.icon-button\\s*\\{[^}]*44px/s);
  assert.match(css, /\.inspector-zoom-button, \.inspector-zoom-fit\\s*\\{[^}]*32px/s);
  assert.match(css, /\.app-dialog-actions \.source-button \\{ min-height: 44px; \\}/);
  assert.match(css, /\.notification-close \\{ width: 44px; height: 44px; \\}/);
});

test("the image inspector retains its historical orthogonal 28px grid", () => {
  assert.match(css, /linear-gradient\\(to right, color-mix\\(in srgb, var\\(--line\\) 38%, transparent\\) 1px, transparent 1px\\)/);
  assert.match(css, /linear-gradient\\(to bottom, color-mix\\(in srgb, var\\(--line\\) 38%, transparent\\) 1px, transparent 1px\\)/);
  assert.match(css, /background-size: 28px 28px;/);
});

test("design documentation records the shared CSS contract and its exceptions", () => {
  assert.match(design, /React Button variants and size options map to CSS classes/);
  assert.match(design, /Standard action controls use a 36px height and 8px radius/);
  assert.match(design, /global search and top-bar icon actions remain 44px/);
  assert.match(design, /desktop inspector zoom controls remain compact/);
});
