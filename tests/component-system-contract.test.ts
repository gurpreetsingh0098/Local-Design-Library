import assert from "node:assert/strict";
import { test } from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

function sourceFiles(directory: string): string[] {
  return readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(relative);
    return /\.(?:ts|tsx|html|njk)$/.test(entry.name) ? [relative] : [];
  });
}

test("the Folio component contract defines the selected runtime and native exceptions", () => {
  const contract = read("docs/development/component-system-contract.md");
  const inventory = read("docs/development/component-inventory.md");
  const design = read("DESIGN.md");

  for (const component of [
    "Button", "IconButton", "Field", "Input", "Select", "Checkbox / Radio",
    "ToggleButton / SegmentedControl", "Menu", "Popover", "Dialog",
    "Toast / Notification", "Badge", "Card / ImageCard", "Tabs",
    "Disclosure", "Progress", "ImageAction", "Search", "Drawer / Navigation",
  ]) {
    assert.ok(contract.includes(component), "missing canonical component contract: " + component);
  }
  assert.match(contract, /Web Awesome Core 3\.15\.0/);
  assert.match(contract, /--wa-color-surface-default/);
  assert.match(contract, /--wa-form-control-border-color/);
  assert.match(contract, /prefers-reduced-motion/);
  assert.match(contract, /tests\/component-system-contract\.test\.ts/);
  assert.match(inventory, /component-system-contract\.md/);
  assert.match(design, /component-system-contract\.md/);
});

test("production Web Awesome use stays limited to the two approved Button pilot surfaces", () => {
  const manifest = JSON.parse(read("package.json")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const lock = JSON.parse(read("package-lock.json")) as {
    packages?: Record<string, { version?: string }>;
  };
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies };
  assert.equal(dependencies["@awesome.me/webawesome"], "3.15.0");
  assert.equal(lock.packages?.["node_modules/@awesome.me/webawesome"]?.version, "3.15.0");

  const allowedAdapters = new Set([
    "ui/src/main.tsx",
    "ui/src/webawesome.d.ts",
    "ui/src/components/search-submit.tsx",
    "ui/src/components/ui/webawesome-button.tsx",
    "views/macros/button.html",
    "views/project-actions-menu.html",
  ]);
  for (const directory of ["client", "views", "ui/src"]) {
    for (const file of sourceFiles(directory)) {
      if (allowedAdapters.has(file)) continue;
      assert.doesNotMatch(
        read(file),
        /@awesome\.me\/webawesome|<\s*\/?\s*wa-[a-z][a-z0-9-]*/i,
        "Web Awesome must remain outside the two approved Button adapters: " + file,
      );
    }
  }

  assert.match(read("ui/src/components/search-submit.tsx"), /<WebAwesomeButton[\s\S]*?type="submit"/);
  assert.match(read("views/project-actions-menu.html"), /folio_button\("project-action-trigger"/);
  const buttonMacro = read("views/macros/button.html");
  assert.match(buttonMacro, /<wa-button\\b[\\s\\S]*?>\\s*\\{\\{\\s*caller\\(\\)\\s*\\}\\}\\s*<span class="visually-hidden">\\{\\{\\s*label\\s*\\}\\}<\\/span>\\s*<\\/wa-button>/,
    "the Nunjucks adapter slots its label so the native button inside Web Awesome receives an accessible name");
  assert.doesNotMatch(buttonMacro, /aria-label="{{ label }}"/,
    "the custom-element host label must not substitute for the shadow button label");
  assert.doesNotMatch(read("ui/src/main.tsx"), /@awesome\.me\/webawesome\/dist\/styles\/webawesome\.css/,
    "the pilot must not load Web Awesome's global native-button reset stylesheet");
});
