## 1. Standalone UI & Server `ui: false` Support
- [x] 1.1 Update `client/world-map-plugin.ts` to resolve `world-atlas/countries-110m.json` with `createRequire(import.meta.url).resolve(...)`
- [x] 1.2 Add `VITE_BASE_PATH` and `VITE_TITLE` support to `client/app/lib/config.ts`, `client/vite.config.ts`, and `client/.env.example` (applying `document.title` in standalone mode)
- [x] 1.3 Add `ui?: boolean` (default `true`) to `AdminPanelOptions` in `packages/better-auth-panel/src/plugin/index.ts`, validate it in `validateOptions()`, and skip mounting `createUiEndpoints()` when `ui: false`

## 2. UI Template Packaging & `eject-ui` CLI
- [x] 2.1 Create `packages/better-auth-panel/scripts/prepare-ui-template.mjs` to copy the clean allowlisted UI source from `client/` into `dist/ui-template/` and mark `dist/cli.js` executable
- [x] 2.2 Implement `packages/better-auth-panel/src/cli.ts` (`better-auth-panel eject-ui [dir]` with `--auth-url`, `--base-path`, `--title`, `--login-url`, `--force`, `--help`, `--version`, safe target checks, `ejectedFrom` metadata, generated `.env.example` and `README.md`)
- [x] 2.3 Update `packages/better-auth-panel/tsup.config.ts` and `packages/better-auth-panel/package.json` (`bin`, `build` script)

## 3. Tests
- [x] 3.1 Add tests in `packages/better-auth-panel/test/ui.test.ts` verifying `ui: false` disables `/dashboard` and `/dashboard/**` while keeping `/admin-dashboard/session` and API endpoints working, and rejecting non-boolean `ui`
- [x] 3.2 Add tests in `packages/better-auth-panel/test/cli.test.ts` verifying `eject-ui` copies expected files, honors flags (`--auth-url`, `--base-path`, `--title`, `--login-url`), refuses non-empty dirs without `--force`, allows `--force`, rejects file targets, handles `--help`/`--version`/unknown args, and produces a valid TypeScript + Vite build

## 4. Docs & Roadmap
- [x] 4.1 Create `docs/customize-ui.md` covering customization options, `npx better-auth-panel eject-ui`, hosting & `ui: false`, upgrading after eject, and a practical guide for maintaining a fork
- [x] 4.2 Link to `docs/customize-ui.md` from `docs/configuration.md` and `README.md`, check off both items in `ROADMAP.md`, and add an `Unreleased` entry in `CHANGELOG.md`

## 5. Verification
- [x] 5.1 Run `pnpm build`, `pnpm typecheck`, `pnpm --filter client typecheck`, `pnpm --filter demo typecheck`, `pnpm build:demo`, `pnpm test`, `pnpm test:smoke`, and `pnpm test:e2e`
