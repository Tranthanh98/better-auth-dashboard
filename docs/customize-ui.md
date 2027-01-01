# Customize the UI and maintain a fork

Better Auth Panel gives you three levels of customization. Start with the lightest one that fits your needs:

| Level | Best for | Maintenance cost |
| --- | --- | --- |
| **1. Options & extension points** | Brand colors/logo, custom buttons (`actions`), read-only panels (`sections`), custom tables (`pages`), and audit callbacks (`auditLog.onEntry`) | None — upgrade `better-auth-panel` normally |
| **2. Eject the UI (`eject-ui`)** | Custom layouts, design systems, React widgets, copy/translations, or embedding into your own frontend — while keeping the server plugin as an npm dependency | Low — server security fixes come from npm; pull upstream UI diffs only when you want them |
| **3. Full fork** | Custom server endpoints, permission rules, or deep changes to how the plugin interacts with Better Auth | Medium — rebase or merge upstream releases onto your fork branch |

---

## Eject the UI (`npx better-auth-panel eject-ui`)

If you want to own the React UI source without maintaining a fork of the backend plugin, copy the UI into your project:

```bash
npx better-auth-panel eject-ui
```

By default this creates `admin-ui/` with a standalone Vite + React + Tailwind CSS v4 + shadcn/ui project. You can also choose the target directory and pre-fill `.env.example`:

```bash
npx better-auth-panel eject-ui apps/admin-ui \
  --auth-url /api/auth \
  --base-path /admin \
  --title "Acme Admin" \
  --login-url /login
```

### CLI flags

| Flag | Default | Description |
| --- | --- | --- |
| `[dir]` | `admin-ui` | Target directory for the ejected UI project. |
| `--auth-url <url>` | `http://localhost:3000` | Better Auth server URL (cross-origin) or same-origin base path (such as `/api/auth`). |
| `--base-path <path>` | *(empty)* | Mount path if hosted under a subpath (such as `/admin`). Sets both Vite's `base` and React Router's `basename`. |
| `--title <title>` | `Better Auth Panel` | Title shown in the header and browser tab. |
| `--login-url <url>` | *(empty)* | Your app's login page. Leave empty to use the built-in email/password form. |
| `-f, --force` | `false` | Overwrite files in an existing non-empty directory. |

### Run and build

```bash
cd admin-ui
npm install
cp .env.example .env
npm run dev
```

For production, `npm run build` outputs a static SPA in `dist/`. Serve `index.html` for client-side routes (standard SPA fallback).

### Server configuration

Keep `adminPanel()` mounted in your Better Auth server — your ejected UI talks to the exact same `/admin-dashboard/*` endpoints, so `protectHigherRoles`, `auditLog`, `analytics`, `editableFields`, `actions`, `sections`, and `pages` all continue working.

1. **Disable the built-in embedded UI (recommended once your own UI is live):**

   ```ts
   adminPanel({
     ui: false,
     // keep your auditLog, actions, sections, pages, etc.
   });
   ```

   `ui: false` turns off `/api/auth/dashboard` and `/api/auth/dashboard/**` while leaving all `/admin-dashboard/*` API endpoints active.

2. **Origins and cookies:**
   - **Same origin (simplest):** host the built UI on the same origin as your app (for example at `/admin` with `VITE_BASE_PATH=/admin` and `VITE_AUTH_API_URL=/api/auth`), or proxy `/api/auth` in development. No CORS setup is needed.
   - **Separate origin:**
     1. Set `VITE_AUTH_API_URL=https://api.example.com`.
     2. Add the UI's origin (and `http://localhost:5173` for local dev) to Better Auth's `trustedOrigins`.
     3. Configure CORS on your server to allow the UI's origin **with credentials** (`Access-Control-Allow-Origin` + `Access-Control-Allow-Credentials: true`) — this is separate from Better Auth's `trustedOrigins`. For example, in Express (see [`server/src/index.ts`](../server/src/index.ts)):
        ```ts
        app.use(
          cors({
            origin: process.env.CORS_ORIGIN || "http://localhost:5173",
            credentials: true,
          })
        );
        ```
     4. Make sure Better Auth session cookies are configured for cross-subdomain/cross-origin use if the UI and API are on different origins.

### Upgrading after ejecting

The ejected `package.json` records which version you copied from:

```json
{
  "betterAuthPanel": {
    "ejectedFrom": "0.8.0"
  }
}
```

- **Server upgrades (`npm update better-auth-panel`)** work like any normal dependency and immediately bring permission fixes, database fixes, and server improvements.
- **Pulling upstream UI changes:** compare `client/` between your `ejectedFrom` tag and the newer release tag:

  ```bash
  git clone --depth=1 --branch v0.8.0 https://github.com/Tranthanh98/better-auth-dashboard.git
  # or view the diff on GitHub:
  # https://github.com/Tranthanh98/better-auth-dashboard/compare/v0.8.0...v0.9.0
  ```

  Look only at `client/app/` changes relevant to you (for example new UI for a new server feature), port them into your ejected directory, and update `betterAuthPanel.ejectedFrom` to the version you synced to.

---

## Guide for maintaining a fork

If you need changes inside the server plugin itself (custom middleware, extra built-in endpoints, or deep changes to `packages/better-auth-panel/`), maintain a clean fork of the repository.

### 1. Keep `master` untouched and work on a dedicated branch

```bash
git clone https://github.com/<you>/better-auth-dashboard.git
cd better-auth-dashboard
git remote add upstream https://github.com/Tranthanh98/better-auth-dashboard.git
git checkout -b custom
```

Never commit directly to `master`. Keep `master` as a clean mirror of `upstream/master` so every sync has a clear base.

### 2. Isolate your changes

- Put custom styles in `client/app/app.css` (CSS variables) rather than scattering overrides across UI primitives.
- Keep new routes/components/endpoints in separate files and wire them with minimal 1–2 line imports into existing files (`client/app/main.tsx`, `packages/better-auth-panel/src/plugin/index.ts`).
- Keep commits small and topical (one commit per customization) so rebasing onto new upstream releases is predictable.

### 3. Sync with upstream releases

```bash
git fetch upstream
git checkout master
git merge --ff-only upstream/master
git checkout custom
git rebase master   # or `git merge master` if you prefer merge commits
```

Before deploying your updated fork, run the built-in verification suite:

```bash
pnpm install
pnpm build
pnpm typecheck
pnpm test
pnpm exec playwright install --only-shell chromium
pnpm test:e2e
```

If you changed database queries or audit log/analytics code, also verify on PostgreSQL and MySQL:

```bash
pnpm db:up
pnpm test:postgres
pnpm test:mysql
pnpm test:smoke
```

### 4. Consume your fork

- **Private npm registry / GitHub Packages:** bump `packages/better-auth-panel/package.json` to an internal scope or prerelease version (for example `0.9.0-acme.1`), run `pnpm --filter better-auth-panel build`, and publish from `packages/better-auth-panel/`.
- **Tarball / vendored package:** run `pnpm --filter better-auth-panel build && (cd packages/better-auth-panel && npm pack)` and install the resulting `.tgz` in your app.
