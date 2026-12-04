import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const projectRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
  root: projectRoot,
  plugins: [react()],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  build: {
    outDir: resolve(projectRoot, "dist"),
    emptyOutDir: true,
    minify: true,
    lib: {
      entry: resolve(projectRoot, "src/main.tsx"),
      formats: ["es"],
      fileName: () => "assets/poc.js",
    },
    rollupOptions: {
      output: {
        assetFileNames: "assets/[name][extname]",
        chunkFileNames: "assets/chunks/[name]-[hash].js",
      },
    },
  },
});
