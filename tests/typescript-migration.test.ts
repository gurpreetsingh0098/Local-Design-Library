import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath: string): string => readFileSync(path.join(root, relativePath), "utf8");
const readJson = <T>(relativePath: string): T => JSON.parse(read(relativePath)) as T;

test("Node runs the server and maintenance commands from TypeScript on the supported runtime", () => {
  const manifest = readJson<{
    type?: string;
    main?: string;
    engines?: { node?: string };
    scripts: Record<string, string>;
  }>("package.json");

  assert.equal(manifest.type, "module");
  assert.equal(manifest.main, "server.ts");
  assert.equal(manifest.engines?.node, ">=24.15");
  assert.equal(manifest.scripts.start, "node server.ts");
  assert.equal(manifest.scripts["index:batch"], "node scripts/index-batch.ts");
  assert.equal(manifest.scripts["import:sqlite"], "node scripts/import-sqlite.ts");
});

test("server entrypoints stay at the root while reusable Node modules live under src", () => {
  const config = readJson<{ include: string[] }>("tsconfig.server.json");
  assert.ok(config.include.includes("server.ts"));
  assert.ok(config.include.includes("src/**/*.ts"));
  assert.equal(config.include.includes("*.ts"), false);

  for (const source of [
    "src/catalog/bmp-decoder.ts",
    "src/catalog/color-space.ts",
    "src/catalog/gallery-filters.ts",
    "src/catalog/image-formats.ts",
    "src/catalog/scan-progress.ts",
    "src/catalog/scanner.ts",
    "src/catalog/search.ts",
    "src/catalog/visual-analysis.ts",
    "src/database/database-config.ts",
    "src/database/database.ts",
    "src/projects/projects.ts",
    "src/security/session.ts",
    "src/platform/windows-explorer.ts",
  ]) {
    assert.ok(existsSync(path.join(root, source)), source);
  }
  for (const legacy of [
    "bmp-decoder.ts", "color-space.ts", "gallery-filters.ts", "image-formats.ts",
    "scan-progress.ts", "scanner.ts", "search.ts", "visual-analysis.ts",
    "database-config.ts", "database.ts", "projects.ts", "session.ts", "windows-explorer.ts",
  ]) {
    assert.equal(existsSync(path.join(root, legacy)), false, legacy);
  }
});

test("the standard check command type-checks all application TypeScript projects before both production builds", () => {
  const manifest = readJson<{ scripts: Record<string, string> }>("package.json");
  const check = manifest.scripts.check;

  assert.match(manifest.scripts.typecheck, /tsconfig\.server\.json/);
  assert.match(manifest.scripts.typecheck, /tsconfig\.client\.json/);
  assert.match(manifest.scripts.typecheck, /ui\/tsconfig\.json/);
  assert.match(check, /npm run typecheck/);
  assert.match(check, /npm run build:client/);
  assert.match(check, /npm test/);
  assert.match(check, /npm run build:ui/);
});

test("project route types are checked strictly as part of the aggregate typecheck", () => {
  const manifest = readJson<{ scripts: Record<string, string> }>("package.json");
  const config = readJson<{
    compilerOptions: Record<string, unknown>;
    include: string[];
  }>("tsconfig.projects.json");

  assert.equal(config.compilerOptions.strict, true);
  assert.equal(config.compilerOptions.noImplicitAny, true);
  assert.equal(config.compilerOptions.strictNullChecks, true);
  assert.ok(config.include.includes("src/projects/projects.ts"));
  assert.ok(manifest.scripts["typecheck:projects"].includes("tsconfig.projects.json"));
  assert.match(manifest.scripts.typecheck, /npm run typecheck:projects/);
});

test("the Express server is included in the strict server typecheck", () => {
  const manifest = readJson<{ scripts: Record<string, string> }>("package.json");
  const config = readJson<{
    compilerOptions: Record<string, unknown>;
    include: string[];
  }>("tsconfig.server-app.json");

  assert.equal(config.compilerOptions.strict, true);
  assert.equal(config.compilerOptions.noImplicitAny, true);
  assert.equal(config.compilerOptions.strictNullChecks, true);
  assert.ok(config.include.includes("server.ts"));
  assert.ok(manifest.scripts["typecheck:server-app"].includes("tsconfig.server-app.json"));
  assert.match(manifest.scripts.typecheck, /npm run typecheck:server-app/);
});

test("Windows and maintenance TypeScript entrypoints are checked strictly", () => {
  const manifest = readJson<{ scripts: Record<string, string> }>("package.json");
  const config = readJson<{
    compilerOptions: Record<string, unknown>;
    include: string[];
  }>("tsconfig.maintenance.json");

  assert.equal(config.compilerOptions.strict, true);
  assert.equal(config.compilerOptions.noImplicitAny, true);
  assert.equal(config.compilerOptions.strictNullChecks, true);
  for (const entrypoint of ["src/platform/windows-explorer.ts", "scripts/index-batch.ts", "scripts/import-sqlite.ts", "scripts/git-hook.ts"]) {
    assert.ok(config.include.includes(entrypoint));
  }
  assert.ok(manifest.scripts["typecheck:maintenance"].includes("tsconfig.maintenance.json"));
  assert.match(manifest.scripts.typecheck, /npm run typecheck:maintenance/);
});

test("browser controllers are checked with strict null and implicit-any rules", () => {
  const manifest = readJson<{ scripts: Record<string, string> }>("package.json");
  const config = readJson<{
    compilerOptions: Record<string, unknown>;
    include: string[];
  }>("tsconfig.client-strict.json");

  assert.equal(config.compilerOptions.strict, true);
  assert.equal(config.compilerOptions.noImplicitAny, true);
  assert.equal(config.compilerOptions.strictNullChecks, true);
  assert.ok(config.include.includes("client/**/*.ts"));
  assert.ok(manifest.scripts["typecheck:client-strict"].includes("tsconfig.client-strict.json"));
  assert.match(manifest.scripts.typecheck, /npm run typecheck:client-strict/);
});

test("Node runtime TypeScript is restricted to erasable syntax and browser output is emitted only on successful type checks", () => {
  const server = readJson<{ compilerOptions: Record<string, unknown> }>("tsconfig.server.json");
  const client = readJson<{ compilerOptions: Record<string, unknown> }>("tsconfig.client.json");

  assert.equal(server.compilerOptions.noUnusedLocals, true);
  assert.equal(server.compilerOptions.noUnusedParameters, true);
  assert.equal(client.compilerOptions.noUnusedLocals, true);
  assert.equal(client.compilerOptions.noUnusedParameters, true);
  assert.equal(server.compilerOptions.erasableSyntaxOnly, true);
  assert.equal(server.compilerOptions.module, "NodeNext");
  assert.equal(server.compilerOptions.moduleResolution, "NodeNext");
  assert.equal(server.compilerOptions.allowImportingTsExtensions, true);
  assert.equal(client.compilerOptions.noEmitOnError, true);
  assert.equal(client.compilerOptions.outDir, "static/js");
});

test("early preference bootstraps remain classic blocking scripts ahead of stylesheets", () => {
  const html = read("views/index.html");
  const stylesheet = html.indexOf('<link rel="stylesheet"');
  const sidebar = html.indexOf('<script src="/static/js/sidebar-state.js');
  const density = html.indexOf('<script src="/static/js/gallery-density-state.js');

  assert.ok(sidebar >= 0 && sidebar < stylesheet);
  assert.ok(density >= 0 && density < stylesheet);
  assert.doesNotMatch(html.slice(sidebar, html.indexOf(">", sidebar)), /type=/);
  assert.doesNotMatch(html.slice(density, html.indexOf(">", density)), /type=/);
  assert.match(html, /<script type="module" src="\/static\/js\/app\.js/);
  assert.match(html, /<script type="module" src="\/static\/js\/gallery-controls\.js/);
  assert.match(html, /<script type="module" src="\/static\/js\/grayscale-preview\.js/);
  assert.doesNotMatch(html, /src="\/static\/js\/inspector-geometry\.js/);
  assert.match(read("client/app.ts"), /from ['"]\.\/inspector-geometry\.js['"]/);
});

test("client builds remove orphaned generated JavaScript while preserving vendored HTMX", () => {
  const manifest = readJson<{ scripts: Record<string, string> }>("package.json");

  assert.match(manifest.scripts["build:client"], /clean-client-assets\.ts && tsc -p tsconfig\.client\.json/);
  assert.ok(existsSync(path.join(root, "scripts/clean-client-assets.ts")));
});

test("the Vite entry and React components use TSX while generated output stays under static/ui", () => {
  const vite = read("ui/vite.config.mjs");
  const uiConfig = readJson<{ compilerOptions: { jsx?: string; noEmit?: boolean } }>("ui/tsconfig.json");

  assert.match(vite, /src\/main\.tsx/);
  assert.equal(uiConfig.compilerOptions.jsx, "react-jsx");
  assert.equal(uiConfig.compilerOptions.noEmit, true);
  assert.ok(existsSync(path.join(root, "ui/src/main.tsx")));
  assert.ok(existsSync(path.join(root, "ui/src/components/density-control.tsx")));
  assert.equal(existsSync(path.join(root, "ui/src/main.jsx")), false);
  assert.equal(existsSync(path.join(root, "ui/src/components/density-control.jsx")), false);
});

test("React UI components are checked with strict implicit-any and nullability rules", () => {
  const config = readJson<{
    compilerOptions: Record<string, unknown>;
    include: string[];
  }>("ui/tsconfig.json");
  const manifest = readJson<{ scripts: Record<string, string> }>("package.json");

  assert.equal(config.compilerOptions.strict, true);
  assert.equal(config.compilerOptions.noImplicitAny, true);
  assert.equal(config.compilerOptions.strictNullChecks, true);
  assert.equal(config.compilerOptions.noUnusedLocals, true);
  assert.equal(config.compilerOptions.noUnusedParameters, true);
  assert.equal(config.compilerOptions.jsx, "react-jsx");
  assert.ok(config.compilerOptions.noEmit);
  assert.ok(config.include.includes("src/**/*.ts"));
  assert.ok(config.include.includes("src/**/*.tsx"));
  assert.ok(manifest.scripts.typecheck.includes("ui/tsconfig.json"));
});

test("first-party server, script, and test sources no longer exist as JavaScript files", () => {
  const migrated = [
    "server.js", "windows-explorer.js", "search.js", "gallery-filters.js",
    "color-space.js", "visual-analysis.js", "database.js", "scanner.js",
    "projects.js", "image-formats.js", "bmp-decoder.js",
    "scripts/index-batch.js", "scripts/import-sqlite.js",
    "tests/search.test.js", "tests/gallery-filters.test.js",
  ];

  for (const relativePath of migrated) {
    assert.equal(existsSync(path.join(root, relativePath)), false, relativePath);
  }

  assert.ok(existsSync(path.join(root, "static/js/htmx.min.js")));
  assert.ok(existsSync(path.join(root, "static/js/app.js")));
  assert.ok(existsSync(path.join(root, "static/ui/app.js")));
});

test("first-party Node tests are kept as ESM TypeScript sources", () => {
  const testFiles = readdirSync(path.join(root, "tests"));
  const testSources = testFiles.filter((file) => file.endsWith(".test.ts"));
  const legacyJavaScriptTests = testFiles.filter((file) => file.endsWith(".test.js") || file.endsWith(".test.jsx"));

  assert.equal(legacyJavaScriptTests.length, 0, "first-party behavior tests must not remain JavaScript");
  assert.ok(testSources.length > 0, "the Node test suite must contain TypeScript tests");
  assert.equal(readJson<{ scripts: Record<string, string> }>("package.json").scripts.test, 'node --test "tests/*.test.ts"');
});

test("generated asset synchronization builds only frontend outputs without duplicating the full PR check", () => {
  const workflow = read(".github/workflows/sync-generated-ui.yml");

  assert.match(workflow, /npm run build:client && npm run build:ui/);
  assert.doesNotMatch(workflow, /npm run check/);
  assert.match(workflow, /git add -- static\/js\/ static\/ui\//);
  assert.match(workflow, /git commit -m "chore: sync generated frontend assets"/);
  assert.match(workflow, /cancel-in-progress: true/);
});

test("GitHub verification checks whitespace and tracks every strict TypeScript project config", () => {
  const ci = read(".github/workflows/ci.yml");
  const assetSync = read(".github/workflows/sync-generated-ui.yml");
  const frontendBuildInputs = [
    "tsconfig.client.json",
    "ui/tsconfig.json",
    "ui/vite.config.mjs",
  ];

  assert.ok(ci.includes("git diff --check"), "pull request CI must check diff whitespace");
  assert.ok(assetSync.includes("git diff --check"), "branch asset verification must check generated-output whitespace");
  for (const input of frontendBuildInputs) {
    assert.ok(assetSync.includes(input), "frontend asset synchronization must run when " + input + " changes");
  }
  assert.doesNotMatch(assetSync, /tsconfig\.domain\.json|tsconfig\.projects\.json|tsconfig\.server-app\.json|tsconfig\.maintenance\.json/);
});

test("Folio Manager installs locked dependencies and validates source without rebuilding generated UI", () => {
  const manager = read("tools/FolioManager/FolioManager.cpp");
  const install = manager.indexOf('auto install = RunNpm(L"ci --include=dev", 480000);');
  const check = manager.indexOf('auto check = RunNpm(L"run check:update", 480000);');

  assert.ok(install >= 0, "updates must install from package-lock.json");
  assert.ok(check > install, "source validation must run after the clean dependency install");
  assert.equal(
    manager.includes("bool dependenciesChanged"),
    false,
    "the updater must not trust an existing node_modules directory as proof of lockfile consistency",
  );
  assert.equal(manager.includes('L"static/ui"'), false, "end-user updates must not rebuild or compare generated UI assets");
  assert.equal(
    read("package.json").includes('"check:update": "npm run typecheck && npm test"'),
    true,
    "update validation must type-check and test without running generated asset builds",
  );
});

test("Folio Manager skips frontend builds only when every generated browser and UI asset exists", () => {
  const startup = read("Start.bat");
  const start = startup.indexOf("if defined FOLIO_MANAGER (");
  const end = startup.indexOf(")", start);
  assert.ok(start >= 0 && end > start, "Folio Manager startup guard must exist");
  const guard = startup.slice(start, end + 1);

  const requiredAssets = [
    "static\\js\\app.js",
    "static\\js\\gallery-controls.js",
    "static\\js\\gallery-density-state.js",
    "static\\js\\grayscale-preview.js",
    "static\\js\\inspector-geometry.js",
    "static\\js\\sidebar-state.js",
    "static\\ui\\app.js",
    "static\\ui\\app.css",
  ];

  for (const asset of requiredAssets) {
    assert.ok(guard.includes('if exist "' + asset + '"'), "Folio Manager startup must verify " + asset + " before skipping the build");
  }

  assert.match(guard, /goto ui_ready/i);
});

test("pure domain modules are checked with strict null and implicit-any rules", () => {
  const manifest = readJson<{ scripts: Record<string, string> }>("package.json");
  const configPath = path.join(root, "tsconfig.domain.json");

  assert.ok(existsSync(configPath), "the strict domain TypeScript project must exist");
  const config = readJson<{
    compilerOptions: Record<string, unknown>;
    include: string[];
  }>("tsconfig.domain.json");

  assert.equal(config.compilerOptions.strict, true);
  assert.equal(config.compilerOptions.noImplicitAny, true);
  assert.equal(config.compilerOptions.strictNullChecks, true);
  assert.match(manifest.scripts["typecheck:domain"], /tsconfig\.domain\.json/);
  assert.match(manifest.scripts.typecheck, /npm run typecheck:domain/);
  assert.ok(config.include.includes("src/catalog/search.ts"));
  assert.ok(config.include.includes("src/catalog/gallery-filters.ts"));
  assert.ok(config.include.includes("src/catalog/color-space.ts"));
  assert.ok(config.include.includes("src/catalog/bmp-decoder.ts"));
  assert.ok(config.include.includes("types/domain.ts"));
  const workflow = read(".github/workflows/sync-generated-ui.yml");
  assert.doesNotMatch(workflow, /tsconfig\.domain\.json/, "server/domain typecheck config changes do not generate frontend assets");
});

test("category search normalizes both category labels and queries before matching", () => {
  const categoryFilter = read("ui/src/components/category-filter.tsx");

  assert.ok(categoryFilter.includes('const label = (link.querySelector<HTMLElement>(".category-name")?.textContent ?? "").trim().toLocaleLowerCase();'));
  assert.ok(categoryFilter.includes('const query = nextValue.trim().toLocaleLowerCase();'));
});

test("Windows startup enforces the minimum Node version required for native TypeScript", () => {
  const startup = read("Start.bat");

  assert.ok(startup.includes(`for /f "tokens=1,2 delims=." %%A in ('node -p "process.versions.node"') do (`));
  assert.ok(startup.includes("if %%A LSS 24 goto unsupported_node"));
  assert.ok(startup.includes("if %%A EQU 24 if %%B LSS 15 goto unsupported_node"));
  assert.ok(startup.includes(":unsupported_node"));
  assert.ok(startup.includes("Node.js 24.15 or newer is required"));
});

test("strict pipeline typechecking covers database, scanner, image formats and visual analysis", () => {
  const config = readJson<{ include: string[] }>("tsconfig.domain.json");
  const requiredModules = [
    "src/database/database.ts",
    "src/catalog/scanner.ts",
    "src/catalog/image-formats.ts",
    "src/catalog/visual-analysis.ts",
  ];

  for (const modulePath of requiredModules) {
    assert.ok(config.include.includes(modulePath), "strict pipeline typecheck must include " + modulePath);
  }
});

test("database contracts preserve exact BIGINT values as strings", () => {
  const database = read("src/database/database.ts");
  const databaseConfig = read("src/database/database-config.ts");
  const contracts = read("types/database.ts");

  assert.match(database, /mysql\.createPool\(getDatabaseConnectionConfig\(\)\)/);
  assert.match(databaseConfig, /supportBigNumbers:\s*true/);
  assert.match(databaseConfig, /bigNumberStrings:\s*true/);
  assert.doesNotMatch(database, /as unknown as SqlPool/);
  assert.ok(contracts.includes("export type DatabaseBigInt = string;"));
  assert.ok(contracts.includes("id: DatabaseBigInt;"));
  assert.ok(contracts.includes("size_bytes: DatabaseBigInt;"));
  assert.ok(contracts.includes("modified_ns: DatabaseBigInt;"));
});
