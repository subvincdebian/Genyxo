import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist/page",
    emptyOutDir: true,
    target: "es2023",
    lib: {
      entry: fileURLToPath(new URL("src/page/agent.ts", import.meta.url)),
      formats: ["iife"],
      name: "genyxoPageBuild",
      fileName: () => "agent.js",
    },
  },
});
