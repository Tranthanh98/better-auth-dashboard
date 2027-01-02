## ADDED Requirements

### Requirement: Disable embedded UI on the server
`AdminPanelOptions` SHALL accept an optional `ui?: boolean` option (defaulting to `true`) so apps hosting an ejected or custom UI can turn off the built-in `/dashboard` static routes while keeping all `/admin-dashboard/*` API endpoints active.

#### Scenario: `ui: false` omits embedded UI endpoints but keeps API endpoints
- **WHEN** `adminPanel({ ui: false })` is configured
- **THEN** `GET /api/auth/dashboard` and `GET /api/auth/dashboard/users` SHALL return `404`
- **AND** `GET /api/auth/admin-dashboard/session` and all other `/admin-dashboard/*` API endpoints SHALL continue working normally

#### Scenario: Invalid `ui` option fails at startup
- **WHEN** `adminPanel({ ui: "false" as any })` is configured
- **THEN** plugin creation SHALL throw a `BetterAuthError` stating that `ui` must be a boolean

### Requirement: Standalone UI subpath, title, and monorepo-safe build
The standalone UI source in `client/` SHALL support `VITE_BASE_PATH` and `VITE_TITLE` environment variables and resolve `world-atlas` via standard Node module resolution so ejected projects work at root or subpath and inside hoisted monorepos.

#### Scenario: Standalone configuration honors `VITE_BASE_PATH` and `VITE_TITLE`
- **WHEN** the UI runs standalone without a server-injected `#better-auth-admin-config` script and `VITE_BASE_PATH="/admin/"` and `VITE_TITLE="Acme Admin"` are set
- **THEN** `config.basePath` SHALL be `"/admin"`, `config.title` SHALL be `"Acme Admin"`, and `document.title` SHALL be updated to `"Acme Admin"`

#### Scenario: World map plugin resolves `world-atlas` in hoisted workspaces
- **WHEN** Vite builds the UI where `world-atlas` is hoisted to a parent `node_modules` directory
- **THEN** `world-map-plugin.ts` SHALL resolve `world-atlas/countries-110m.json` via `createRequire(import.meta.url).resolve(...)` without failing

### Requirement: `eject-ui` CLI command
The `better-auth-panel` npm package SHALL provide a `better-auth-panel` CLI binary supporting `eject-ui [dir]` that copies a clean, self-contained standalone UI project into the target directory while leaving the server plugin as an npm dependency.

#### Scenario: Eject UI into a new directory with custom flags
- **WHEN** a user runs `better-auth-panel eject-ui my-admin --auth-url /api/auth --base-path /admin --title "Acme Admin" --login-url /login`
- **THEN** the CLI SHALL create `my-admin/` containing `app/`, `public/`, `index.html`, `vite.config.ts`, `world-map-plugin.ts`, `tsconfig.json`, `components.json`, `.gitignore`, `package.json` (recording `betterAuthPanel.ejectedFrom` matching the package version), `.env.example` populated with the provided flags, and a standalone `README.md`
- **AND** the copied project SHALL exclude monorepo-only files (`Dockerfile`, `nginx.conf`, `AGENTS.md`, `openspec/`, `.github/`, `dist/`, `node_modules/`)

#### Scenario: Refuse to overwrite a non-empty directory without `--force`
- **WHEN** the target directory already contains files and `--force` is not passed
- **THEN** the CLI SHALL exit with a non-zero status code and a clear error message without modifying existing files

#### Scenario: Allow overwriting with `--force` and reject file targets
- **WHEN** `--force` is passed on a non-empty directory
- **THEN** the CLI SHALL write the UI files into that directory
- **AND** when the target path is an existing file (even with `--force`), the CLI SHALL exit with a non-zero status code

#### Scenario: Help, version, and invalid arguments
- **WHEN** `--help` or `--version` is passed
- **THEN** the CLI SHALL print usage information or the package version and exit with status `0`
- **AND** when an unknown command, unknown option, or invalid `--auth-url`/`--base-path` is passed, the CLI SHALL print an error and exit with a non-zero status code

### Requirement: UI customization and fork maintenance documentation
The documentation SHALL include a guide (`docs/customize-ui.md`) explaining when to use options vs `eject-ui` vs a full fork, how to configure `ui: false` and `trustedOrigins`/same-origin proxying for an ejected UI, how to track upstream UI changes after ejecting, and how to maintain a fork cleanly.

#### Scenario: Documentation links from configuration and README
- **WHEN** a developer reads `docs/configuration.md` or `README.md`
- **THEN** they SHALL find a direct link to `docs/customize-ui.md` covering both `eject-ui` and fork maintenance
