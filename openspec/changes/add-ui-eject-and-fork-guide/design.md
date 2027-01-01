## Context

The dashboard UI in `client/` is already a standalone Vite + React 19 + Tailwind CSS v4 SPA that communicates solely with Better Auth's HTTP endpoints (`/api/auth/admin/*` and `/api/auth/admin-dashboard/*`). During package build, `client/dist/` is embedded into `packages/better-auth-panel/src/generated/ui.ts` (capped at 250 KB gzipped).

To let teams own and modify the UI source while keeping `better-auth-panel` as an npm dependency on the server, we need:
1. A clean way to ship the UI source inside the npm package without impacting runtime imports or the embedded UI budget.
2. A safe, zero-dependency CLI (`npx better-auth-panel eject-ui [dir]`) that scaffolds a self-contained project.
3. A server toggle (`ui: false`) so teams hosting an ejected UI can turn off the built-in `/dashboard` static routes.
4. Standalone subpath (`VITE_BASE_PATH`), title (`VITE_TITLE`), and monorepo-safe asset resolution (`world-map-plugin.ts`).

## Goals / Non-Goals

- **Goals:**
  - `npx better-auth-panel eject-ui [dir]` works offline, with zero extra npm runtime dependencies, and produces a project that type-checks and builds cleanly out of the box.
  - Zero runtime bundle impact on `better-auth-panel` and `better-auth-panel/plugin` (CLI and `dist/ui-template/` are never imported by server code).
  - Embedded UI gzip size remains well under the 250 KB budget.
  - Safe overwrite protection by default (refuses non-empty directories unless `--force` is passed; refuses existing file targets).
  - Clear, practical guide for both ejected UIs and full repository forks.
- **Non-Goals:**
  - Automatic upstream UI merging or diff tooling in the CLI.
  - Supporting Next.js App Router / Remix native route-file embedding (the ejected UI is a clean standalone Vite SPA that can be hosted on any static host or behind the app's reverse proxy).

## Decisions

### 1. Bundle `dist/ui-template/` at build time via `scripts/prepare-ui-template.mjs`
- **Why:** Packaging an allowlisted copy of `client/` inside `dist/ui-template/` (~90 KB gzipped in the npm tarball) avoids network calls at eject time, guarantees 100% version parity with the installed `better-auth-panel` package, and keeps `files: ["dist"]` in `package.json` clean.
- **Allowlist:** Only `app/`, `public/`, `index.html`, `vite.config.ts`, `world-map-plugin.ts`, `tsconfig.json`, `components.json`, `.gitignore`, plus a clean generated `package.json` template derived from `client/package.json` (never `Dockerfile`, `nginx.conf`, `AGENTS.md`, `openspec/`, `.github/`, `dist/`, `node_modules/`).
- **Build ordering:** `pnpm build` runs `pnpm build:ui && tsup && node scripts/prepare-ui-template.mjs`. Because `tsup` runs with `clean: true` on the main config first, `prepare-ui-template.mjs` runs after `tsup` so `dist/ui-template/` is preserved and `dist/cli.js` gets `0o755` permissions.

### 2. Separate `tsup` build entry for `dist/cli.js`
- **Why:** Keeping `cli` in a second config object in `tsup.config.ts` (`entry: { cli: "src/cli.ts" }`, `format: ["esm"]`, `platform: "node"`, `target: "node20"`, `banner: { js: "#!/usr/bin/env node" }`, `clean: false`, `dts: false`, `splitting: false`) guarantees `dist/cli.js` never shares chunks with `dist/plugin.js` (which embeds the UI bundle), and `dist/index.*` / `dist/plugin.*` stay untouched.

### 3. Monorepo-safe `world-atlas` resolution in `client/world-map-plugin.ts`
- **Why:** `new URL("./node_modules/world-atlas/countries-110m.json", import.meta.url)` fails when dependencies are hoisted in a monorepo (`npm`, `pnpm`, `yarn`, `bun`). Using `createRequire(import.meta.url).resolve("world-atlas/countries-110m.json")` works in both standalone projects and hoisted monorepos.

### 4. Standalone `VITE_BASE_PATH` and `VITE_TITLE` support
- **Why:** Ejected UIs are frequently mounted under a subpath (e.g. `/admin`) behind a reverse proxy alongside `/api/auth`. Supporting `VITE_BASE_PATH` in both `client/vite.config.ts` (`base`) and `client/app/lib/config.ts` (`basePath` for `createBrowserRouter`), plus `VITE_TITLE` (also applied to `document.title`), lets users configure subpath and branding via env vars without editing core plumbing.
- Note: When `VITE_BASE_PATH` is unset, `vite.config.ts` defaults to `base: "/"` (matching existing `vite build` output for `embed-ui.mjs`, where `<script src="/assets/...">` is matched by `/<script[^>]+src="[^"]*assets\/([^"]+\.js)"/`).

### 5. Server `ui?: boolean` option on `AdminPanelOptions`
- **Why:** When a team hosts an ejected UI separately, leaving the embedded UI accessible at `/api/auth/dashboard` is confusing and unnecessary. Setting `ui: false` cleanly omits `dashboardPage` and `dashboardRoute` while keeping every `/admin-dashboard/*` API endpoint, role guard, audit log, analytics, custom action, section, and page endpoint intact.

## Risks / Trade-offs

- **Tarball size increase (~90 KB):** Acceptable trade-off to make `npx better-auth-panel eject-ui` work offline and deterministically without GitHub API rate limits; zero impact on server runtime memory or bundle size.
- **Standalone `vite.config.ts` compatibility with `embed-ui.mjs`:** Verified by running `pnpm build` (which runs `client build` + `embed-ui.mjs` + `tsup` + `prepare-ui-template.mjs`) and `pnpm test:smoke` (which packs the real npm tarball and runs it across Next.js, Hono, Express, and Cloudflare Workers).

## Migration Plan

Purely additive. Existing apps continue serving the embedded UI by default (`ui: true`) with no configuration changes.
