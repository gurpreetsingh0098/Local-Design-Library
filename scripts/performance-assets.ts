import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { brotliCompressSync, constants, gzipSync } from "node:zlib";

const BASELINE_COMMIT = process.env.FOLIO_ASSET_BASELINE?.trim() || "c7444f01ee695f165e60c87a79f09185ccbc7519";
const ASSETS = [
  { path: "static/css/app.css", group: "css" },
  { path: "static/css/material-symbols.css", group: "css" },
  { path: "static/fonts/material-symbols-outlined.woff2", group: "font" },
  { path: "static/js/htmx.min.js", group: "javascript" },
  { path: "static/js/sidebar-state.js", group: "javascript" },
  { path: "static/js/theme-state.js", group: "javascript" },
  { path: "static/js/gallery-controls.js", group: "javascript" },
  { path: "static/js/grayscale-preview.js", group: "javascript" },
  { path: "static/js/app.js", group: "javascript" },
  { path: "static/js/image-reveal.js", group: "javascript" },
  { path: "static/js/image-reveal-bootstrap.js", group: "javascript" },
  { path: "static/ui/app.css", group: "css" },
  { path: "static/ui/app.js", group: "javascript" },
] as const;

type Payload = { raw: number; gzip: number; brotli: number };

function measure(bytes: Buffer): Payload {
  return {
    raw: bytes.length,
    gzip: gzipSync(bytes, { level: 9 }).length,
    brotli: brotliCompressSync(bytes, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 5 },
    }).length,
  };
}

function readBaselineAsset(path: string): Buffer | null {
  try {
    execFileSync("git", ["cat-file", "-e", `${BASELINE_COMMIT}:${path}`], { stdio: "ignore" });
    return execFileSync("git", ["show", `${BASELINE_COMMIT}:${path}`], { maxBuffer: 8 * 1024 * 1024 });
  } catch {
    if (path === "static/js/theme-state.js" || path === "static/js/image-reveal.js" || path === "static/js/image-reveal-bootstrap.js") return null;
    throw new Error(`Baseline asset is missing or unavailable: ${path}`);
  }
}

function total(key: "baseline" | "current", rows: Array<{ baseline: Payload | null; current: Payload }>): Payload {
  return rows.reduce(
    (sum, row) => {
      const value = row[key];
      if (value) {
        sum.raw += value.raw;
        sum.gzip += value.gzip;
        sum.brotli += value.brotli;
      }
      return sum;
    },
    { raw: 0, gzip: 0, brotli: 0 },
  );
}

execFileSync("git", ["rev-parse", "--verify", `${BASELINE_COMMIT}^{commit}`], { stdio: "ignore" });
const rows = ASSETS.map(({ path, group }) => {
  const baseline = readBaselineAsset(path);
  const current = measure(readFileSync(path));
  return {
    path,
    group,
    baseline: baseline ? measure(baseline) : null,
    current,
    rawDelta: current.raw - (baseline?.length ?? 0),
  };
});

console.log(JSON.stringify({
  baselineCommit: BASELINE_COMMIT,
  compression: {
    gzip: "level 9",
    brotli: "quality 5",
    note: "Per-file offline compression proxies; sums exclude HTTP headers, TLS, cache and server negotiation. They are not observed network-transfer measurements.",
  },
  totals: {
    baseline: total("baseline", rows),
    current: total("current", rows),
  },
  assets: rows,
}, null, 2));
