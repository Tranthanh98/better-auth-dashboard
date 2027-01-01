import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: { index: "src/index.ts", plugin: "src/plugin/index.ts" },
    format: ["esm", "cjs"],
    dts: true,
    // `dist/` is cleaned before `tsup` runs so parallel configs never race.
    clean: false,
    shims: true,
    // Both entries serve the UI. Without this, the CJS files each embed a copy.
    splitting: true,
  },
  {
    entry: { cli: "src/cli.ts" },
    format: ["esm"],
    platform: "node",
    target: "node20",
    dts: false,
    clean: false,
    splitting: false,
    banner: { js: "#!/usr/bin/env node" },
  },
]);
