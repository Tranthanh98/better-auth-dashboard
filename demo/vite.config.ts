import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { worldMap } from "../client/world-map-plugin";

const EMPTY_UI_ID = "\0demo-empty-ui";
const DEMO_CSS = fileURLToPath(new URL("./src/demo.css", import.meta.url));

/**
 * The demo renders the client directly, so the plugin's UI endpoints never need
 * the 230 KB embedded UI bundle. Also redirect the client's stylesheet import
 * to demo.css so Tailwind scans client/app/ once without emitting a second CSS file.
 */
function demoAliases(): Plugin {
  return {
    name: "demo-aliases",
    enforce: "pre",
    resolveId(source, importer) {
      if (
        importer?.includes("packages/express-adapter") &&
        source.endsWith("/generated/ui.js")
      ) {
        return EMPTY_UI_ID;
      }
      if (importer?.includes("client/app/main") && source === "./app.css") {
        return DEMO_CSS;
      }
      return null;
    },
    load(id) {
      if (id !== EMPTY_UI_ID) return null;
      return `export const ui = {
        script: { name: "", content: "" },
        style: { name: "", content: "" },
        chunks: [],
      };`;
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [demoAliases(), tailwindcss(), react(), worldMap()],
  define: {
    "import.meta.env.VITE_DEMO": JSON.stringify("1"),
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("../client/app", import.meta.url)),
    },
  },
  server: {
    port: 5180,
    fs: {
      allow: [fileURLToPath(new URL("..", import.meta.url))],
    },
  },
  preview: {
    port: 5180,
  },
  build: {
    sourcemap: false,
    minify: "esbuild",
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes("node_modules/react-dom") ||
            id.includes("node_modules/react/")
          ) {
            return "react";
          }
          if (id.includes("node_modules/react-router")) {
            return "router";
          }
          if (
            id.includes("node_modules/better-auth") ||
            id.includes("node_modules/@better-auth") ||
            id.includes("node_modules/better-call") ||
            id.includes("node_modules/zod")
          ) {
            return "better-auth";
          }
          if (id.includes("node_modules/@simplewebauthn")) {
            return "webauthn";
          }
          return undefined;
        },
      },
    },
  },
});
