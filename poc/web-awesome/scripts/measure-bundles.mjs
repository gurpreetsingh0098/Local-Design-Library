import { build } from "vite";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";
import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repositoryRoot = resolve(projectDirectory, "../..");
const artifactsDirectory = resolve(process.env.WA_POC_ARTIFACTS || "artifacts/web-awesome-poc");
const packagePath = resolve(repositoryRoot, "node_modules/@awesome.me/webawesome/package.json");
const packageMetadata = JSON.parse(await readFile(packagePath, "utf8"));
const components = [
  "button",
  "input",
  "icon",
  "dropdown",
  "popover",
  "dialog",
  "progress-bar",
  "toast",
  "details",
  "tab-group",
  "animation",
];

function measure(bytes) {
  return {
    raw: bytes.length,
    gzip: gzipSync(bytes, { level: 9 }).length,
    brotli: brotliCompressSync(bytes, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
    }).length,
  };
}

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesUnder(path));
    else if (entry.isFile()) files.push(path);
  }
  return files;
}

async function measureDirectory(directory) {
  const files = await filesUnder(directory);
  const assets = [];
  for (const path of files) {
    const bytes = await readFile(path);
    assets.push({ file: path.slice(directory.length + 1).replaceAll("\\", "/"), ...measure(bytes) });
  }
  return {
    assets,
    totals: assets.reduce(
      (total, asset) => ({
        raw: total.raw + asset.raw,
        gzip: total.gzip + asset.gzip,
        brotli: total.brotli + asset.brotli,
      }),
      { raw: 0, gzip: 0, brotli: 0 },
    ),
  };
}

await mkdir(artifactsDirectory, { recursive: true });
const standalone = [];

for (const component of components) {
  const entryPath = resolve(projectDirectory, `.bundle-entry-${component}.mjs`);
  const outputDirectory = resolve(projectDirectory, "dist/component-bundles", component);
  await writeFile(
    entryPath,
    `import "@awesome.me/webawesome/dist/components/${component}/${component}.js";\\n`,
    "utf8",
  );

  try {
    await build({
      configFile: resolve(projectDirectory, "vite.config.mjs"),
      logLevel: "error",
      build: {
        outDir: outputDirectory,
        emptyOutDir: true,
        lib: {
          entry: entryPath,
          formats: ["es"],
          fileName: () => component + ".js",
        },
        rollupOptions: {
          output: {
            assetFileNames: "[name][extname]",
            chunkFileNames: "chunks/[name]-[hash].js",
          },
        },
      },
    });
    standalone.push({ component, ...await measureDirectory(outputDirectory) });
  } finally {
    await rm(entryPath, { force: true });
  }
}

const currentProductionAssets = {};
for (const path of ["static/ui/app.js", "static/ui/app.css"]) {
  currentProductionAssets[path] = measure(await readFile(resolve(repositoryRoot, path)));
}

const combinedFixture = await measureDirectory(resolve(projectDirectory, "dist/assets"));
const report = {
  package: "@awesome.me/webawesome",
  version: packageMetadata.version,
  compression: {
    gzip: "level 9",
    brotli: "quality 5",
    note: "Offline per-file compression proxies; not observed network transfer sizes.",
  },
  combinedFixture,
  currentFolioProductionAssets: currentProductionAssets,
  standaloneComponents: standalone,
  interpretation: [
    "The combined fixture includes React 19, all POC controls and test harness code; it is not an incremental production dependency estimate.",
    "Each component measurement is a separate stand-alone import build. Shared dependencies are duplicated between samples, so the component totals are intentionally non-additive.",
    "The Web Awesome base stylesheet is measured once in the combined fixture; stand-alone component builds measure each component module and any component-local emitted assets.",
    "The existing Folio React-island assets are included as a size reference. They are not a replacement for the repository's full npm run perf:assets comparison.",
  ],
};
await writeFile(
  resolve(artifactsDirectory, "component-bundle-report.json"),
  JSON.stringify(report, null, 2),
);
process.stdout.write(
  "Measured " + standalone.length + " stand-alone Web Awesome component imports and the combined fixture bundle.\n",
);
