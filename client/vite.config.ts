import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// The npm package embeds this build, so it must stay one script and one
// stylesheet. See packages/express-adapter/scripts/embed-ui.mjs.
export default defineConfig({
  plugins: [tailwindcss(), react()],
  resolve: {
    alias: { "@": fileURLToPath(new URL("./app", import.meta.url)) },
  },
  build: { modulePreload: { polyfill: false } },
});
