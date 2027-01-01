# Change: Add `eject-ui` CLI, `ui: false` server option, and fork maintenance guide

## Why

Teams using Better Auth Panel often want to customize the dashboard UI beyond `theme` and server-side extension points (`actions`, `sections`, `pages`) — for example, integrating their own design system, changing layouts, or adding bespoke React widgets — while still keeping the security-critical server plugin (`protectHigherRoles`, audit log, permission checks, Better Auth compatibility) as a normal npm dependency. Others who need deeper server changes also lack a clear guide for maintaining a fork cleanly across upstream releases.

## What Changes

- **CLI command (`npx better-auth-panel eject-ui [dir]`):**
  - Expose a zero-dependency Node CLI binary (`bin.better-auth-panel` -> `./dist/cli.js`) in `better-auth-panel`.
  - Package a clean, allowlisted copy of the standalone UI source (`dist/ui-template/`) at build time (~90 KB compressed, never loaded by server runtime imports, zero impact on the 250 KB embedded UI budget).
  - Copy a complete, immediately runnable Vite + React + Tailwind v4 + shadcn/ui project into `[dir]` (default `admin-ui`), recording the ejected version (`betterAuthPanel.ejectedFrom`) and supporting `--auth-url`, `--base-path`, `--title`, `--login-url`, `--force`, `--help`, and `--version`.
- **Server option (`adminPanel({ ui: false })`):**
  - Add an optional `ui?: boolean` (default `true`) option to `AdminPanelOptions` (validated at startup).
  - When `ui: false`, omit `/dashboard` and `/dashboard/**` static UI endpoints while keeping all `/admin-dashboard/*` API endpoints, middleware, audit log, analytics, actions, sections, and pages active.
- **Standalone UI enhancements (`client/`):**
  - Support `VITE_BASE_PATH` (both in `client/app/lib/config.ts` and `client/vite.config.ts`) and `VITE_TITLE` (applied to `document.title`) in standalone builds.
  - Fix `client/world-map-plugin.ts` to resolve `world-atlas/countries-110m.json` via `createRequire(import.meta.url).resolve(...)` so hoisted monorepos (npm/pnpm/yarn/bun) build cleanly.
- **Documentation & Fork Guide:**
  - Add `docs/customize-ui.md` covering the customization ladder (options -> `eject-ui` -> full fork), hosting/CORS/same-origin proxy setup, disabling the embedded UI (`ui: false`), upgrading after ejecting, and maintaining a fork cleanly.
  - Link from `docs/configuration.md` and `README.md`, and update `ROADMAP.md` and `CHANGELOG.md`.

## Out of Scope

- Interactive TUI prompts or third-party CLI frameworks (keep CLI zero-dependency using Node's built-in `parseArgs`).
- Automatic 3-way code merging / automated codemods for ejected UIs.
- Adding a CLI binary to the deprecated `better-auth-admin` wrapper package.

## Impact

- Affected specs: `ui-customization` (new)
- Affected code:
  - `packages/better-auth-panel/package.json` — add `bin`, wire `prepare-ui-template.mjs` into `build`
  - `packages/better-auth-panel/tsup.config.ts` — add separate ESM Node CLI build (`dist/cli.js`) without touching `index`/`plugin` chunks
  - `packages/better-auth-panel/src/cli.ts` — CLI implementation (`eject-ui`, `--help`, `--version`)
  - `packages/better-auth-panel/scripts/prepare-ui-template.mjs` — copies clean allowlisted UI source from `client/` into `dist/ui-template/`
  - `packages/better-auth-panel/src/plugin/index.ts` — add `ui?: boolean` option + validation
  - `client/world-map-plugin.ts`, `client/vite.config.ts`, `client/app/lib/config.ts`, `client/.env.example`
  - `packages/better-auth-panel/test/ui.test.ts` — tests for `ui: false` and `ui` validation
  - `packages/better-auth-panel/test/cli.test.ts` — CLI tests (eject, flags, overwrite guard, standalone `tsc` + `vite build` smoke verification)
  - `docs/customize-ui.md`, `docs/configuration.md`, `README.md`, `ROADMAP.md`, `CHANGELOG.md`
