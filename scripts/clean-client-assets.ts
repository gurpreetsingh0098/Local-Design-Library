import { readdirSync, unlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function cleanGeneratedClientAssets(outputDirectory: string): void {
  for (const entry of readdirSync(outputDirectory, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".js") && entry.name !== "htmx.min.js") {
      unlinkSync(path.join(outputDirectory, entry.name));
    }
  }
}

const scriptPath = process.argv[1];
if (scriptPath && path.resolve(scriptPath) === fileURLToPath(import.meta.url)) {
  cleanGeneratedClientAssets(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../static/js"));
}
