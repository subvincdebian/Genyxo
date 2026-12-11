import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildOpenApiDocument } from "./openapi";

const outDir = path.resolve(__dirname);
mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, "openapi.json");
writeFileSync(outFile, `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`, "utf8");
console.log(`Generated OpenAPI 3.1 document at ${outFile}`);
