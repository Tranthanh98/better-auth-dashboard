import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { worldMap } from "./world-map-plugin";

// The npm package embeds this build: one stylesheet, one main script and the
// scripts it loads on demand. See packages/better-auth-panel/scripts/embed-ui.mjs.
export default defineConfig({
  plugins: [tailwindcss(), react(), worldMap()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./app", import.meta.url)) },
  },
  // Terser takes a few seconds longer than esbuild and saves about 4%.
  build: {
    modulePreload: { polyfill: false },
    minify: "terser",
    terserOptions: { compress: { passes: 2 } },
  },
});
