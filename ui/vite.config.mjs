import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const uiRoot = fileURLToPath(new URL(".", import.meta.url));
const watchBuildOptions = process.env.FOLIO_UI_WATCH === "1"
  ? {
      watch: {
        chokidar: {
          usePolling: true,
          interval: 500,
        },
      },
    }
  : {};

export default defineConfig({
  root: uiRoot,
  plugins: [react(), tailwindcss()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    ...watchBuildOptions,
    outDir: resolve(uiRoot, "../static/ui"),
    emptyOutDir: true,
    cssCodeSplit: false,
    minify: true,
    lib: {
      entry: resolve(uiRoot, "src/main.tsx"),
      formats: ["es"],
      fileName: () => "app.js",
      cssFileName: "app",
    },
    rollupOptions: {
      output: {
        assetFileNames: "app.css",
      },
    },
  },
});