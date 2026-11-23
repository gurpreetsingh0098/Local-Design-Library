import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const entries = [
  ["app.ts", "app.js", "FolioApp"],
  ["gallery-controls.ts", "gallery-controls.js", "FolioGalleryControls"],
  ["gallery-density-state.ts", "gallery-density-state.js", "FolioGalleryDensityState"],
  ["grayscale-preview.ts", "grayscale-preview.js", "FolioGrayscalePreview"],
  ["inspector-geometry.ts", "inspector-geometry.js", "FolioInspectorGeometry"],
  ["sidebar-state.ts", "sidebar-state.js", "FolioSidebarState"],
];

for (const [source, output, name] of entries) {
  await build({
    configFile: false,
    logLevel: "warn",
    root,
    build: {
      outDir: resolve(root, "static/js"),
      emptyOutDir: false,
      minify: true,
      lib: {
        entry: resolve(root, "static/ts", source),
        name,
        formats: ["iife"],
        fileName: () => output,
      },
      rollupOptions: {
        output: { inlineDynamicImports: true },
      },
    },
  });
}
