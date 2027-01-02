import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import { worldMap } from "./world-map-plugin";

function normalizeViteBase(value: string | undefined) {
  const trimmed = (value ?? "").trim().replace(/^\/+|\/+$/g, "");
  return trimmed ? `/${trimmed}/` : "/";
}

const rootDir = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, "VITE_");
  return {
    base: normalizeViteBase(env.VITE_BASE_PATH),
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
  };
});
