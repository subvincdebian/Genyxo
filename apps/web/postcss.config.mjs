import { fileURLToPath } from "node:url";

const routeScopePlugin = fileURLToPath(
  new URL("./scripts/postcss-route-scope.cjs", import.meta.url),
);

export default {
  plugins: {
    "@tailwindcss/postcss": {},
    [routeScopePlugin]: {},
  },
};
