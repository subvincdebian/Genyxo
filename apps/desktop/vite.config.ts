import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const woff2Only: Plugin = {
  name: "genyxo-woff2-only",
  enforce: "pre",
  transform: (code, id) =>
    /katex[^?]*\.css/.test(id)
      ? code.replace(/,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\([^)]+\)/g, "")
      : null,
};

export default defineConfig({
  build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 1500 },
  plugins: [woff2Only],
  resolve: {
    alias: {
      "@/": fileURLToPath(new URL("../web/src/fsd/", import.meta.url)),
    },
  },
});
