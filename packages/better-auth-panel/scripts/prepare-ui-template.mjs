// Copies a clean, allowlisted snapshot of `client/` into `dist/ui-template/`
// so `npx better-auth-panel eject-ui` works offline and matches the exact
// package version without affecting server runtime imports.
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const clientDir = join(root, "../../client");
const templateDir = join(root, "dist/ui-template");

rmSync(templateDir, { recursive: true, force: true });
mkdirSync(templateDir, { recursive: true });

const entries = [
  ["app", "app"],
  ["public", "public"],
  ["index.html", "index.html"],
  ["vite.config.ts", "vite.config.ts"],
  ["world-map-plugin.ts", "world-map-plugin.ts"],
  ["tsconfig.json", "tsconfig.json"],
  ["components.json", "components.json"],
  // Stored without a leading dot so npm pack never strips or renames it.
  [".gitignore", "_gitignore"],
];

for (const [from, to] of entries) {
  cpSync(join(clientDir, from), join(templateDir, to), { recursive: true });
}

const clientPkg = JSON.parse(
  readFileSync(join(clientDir, "package.json"), "utf8")
);
const templatePkg = {
  name: "better-auth-panel-ui",
  private: true,
  type: "module",
  scripts: {
    dev: "vite",
    build: "vite build",
    preview: "vite preview",
    typecheck: "tsc --noEmit",
  },
  dependencies: clientPkg.dependencies,
  devDependencies: clientPkg.devDependencies,
};
writeFileSync(
  join(templateDir, "package.json"),
  `${JSON.stringify(templatePkg, null, 2)}\n`
);

const cliPath = join(root, "dist/cli.js");
if (!existsSync(cliPath)) {
  throw new Error(`Expected built CLI at ${cliPath}`);
}
chmodSync(cliPath, 0o755);
