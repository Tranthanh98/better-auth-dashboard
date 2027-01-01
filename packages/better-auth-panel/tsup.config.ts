import { defineConfig } from "tsup";

export default defineConfig({
  entry: { index: "src/index.ts", plugin: "src/plugin/index.ts" },
  format: ["esm", "cjs"],
  dts: true,
  clean: true,
  shims: true,
  // Both entries serve the UI. Without this, the CJS files each embed a copy.
  splitting: true,
});
