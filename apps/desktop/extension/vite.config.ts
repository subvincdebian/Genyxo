import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import { manifest } from "./src/manifest.ts";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const slashes = (path: string) => path.replaceAll("\\", "/");
const { version } = JSON.parse(readFileSync(at("../package.json"), "utf8")) as {
  version: string;
};
const out = at("../dist/extension");
const stamp = "@genyxo-build@";

const swapped: Readonly<Record<string, string>> = {
  "links.ts": "src/desk/links.ts",
  "save-file.ts": "src/desk/save-file.ts",
};
const workspace = slashes(at("../src/workspace/"));

const desk: Plugin = {
  name: "genyxo-desk",
  enforce: "pre",
  resolveId(source, importer) {
    if (source === "@tauri-apps/api/core") return at("src/desk/core.ts");
    if (source === "@tauri-apps/api/event") return at("src/desk/event.ts");
    if (source === "@tauri-apps/api/window") return at("src/desk/window.ts");
    if (!importer || !source.startsWith("./")) return null;
    const from = slashes(importer);
    if (!from.startsWith(workspace)) return null;
    const name = `${source.slice(2).replace(/\.ts$/, "")}.ts`;
    const other = swapped[name];
    return other && from.slice(workspace.length).indexOf("/") < 0
      ? at(other)
      : null;
  },
};

const light: Plugin = {
  name: "genyxo-light",
  enforce: "pre",
  transform: (code, id) =>
    /katex[^?]*\.css/.test(id)
      ? code.replace(/,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\([^)]+\)/g, "")
      : null,
};

const parts: Plugin = {
  name: "genyxo-parts",
  generateBundle(_options, bundle) {
    this.emitFile({
      type: "asset",
      fileName: "manifest.json",
      source: JSON.stringify(manifest(version), null, 2),
    });
    const hash = createHash("sha256").update(version);
    for (const name of readdirSync(out, { recursive: true }).sort())
      if (statSync(`${out}/${name}`).isFile() && String(name) !== "build.txt")
        hash.update(readFileSync(`${out}/${name}`));
    for (const item of Object.values(bundle))
      if (item.type === "chunk") hash.update(item.code);
    const build = hash.digest("hex").slice(0, 16);
    for (const item of Object.values(bundle))
      if (item.type === "chunk") item.code = item.code.replace(stamp, build);
    this.emitFile({ type: "asset", fileName: "build.txt", source: build });
  },
};

export default defineConfig(({ mode }) => {
  const shared = {
    root: at("."),
    base: "./",
    define: { __BUILD__: JSON.stringify(stamp) },
    resolve: {
      alias: { "@/": slashes(at("../../web/src/fsd/")) },
      dedupe: ["react", "react-dom"],
    },
  };
  if (mode === "page")
    return {
      ...shared,
      publicDir: false,
      build: {
        target: "chrome125",
        outDir: out,
        emptyOutDir: false,
        lib: {
          entry: at("../src/page/agent.ts"),
          formats: ["iife"],
          name: "genyxoPageBuild",
          fileName: () => "page.js",
        },
      },
    };
  if (mode === "parts")
    return {
      ...shared,
      publicDir: false,
      define: {
        ...shared.define,
        "process.env.NODE_ENV": JSON.stringify("production"),
      },
      plugins: [parts],
      build: {
        target: "chrome125",
        outDir: out,
        emptyOutDir: false,
        rollupOptions: {
          input: { background: at("src/background.ts") },
          output: { entryFileNames: "[name].js" },
        },
      },
    };
  return {
    ...shared,
    plugins: [desk, light],
    build: {
      target: "chrome125",
      outDir: out,
      emptyOutDir: true,
      assetsInlineLimit: 0,
      chunkSizeWarningLimit: 1500,
      modulePreload: { polyfill: false },
      rollupOptions: { input: at("panel.html") },
    },
  };
});
