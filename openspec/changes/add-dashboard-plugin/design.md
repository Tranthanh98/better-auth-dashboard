## Context

Users install one npm package and run everything inside their own app. The maintainer operates no infrastructure.

A spike against better-auth 1.7.32 with the memory adapter confirmed that:
- a plugin can serve HTML with custom headers at `/dashboard` and at the wildcard `/dashboard/**:path`;
- `/dashboard/` with a trailing slash returns 404;
- `ctx.context.getPlugin("organization")` exposes the app's `organizationHooks`;
- `ctx.context.adapter` can list, sort, page and count organizations.

## Goals / Non-Goals

- Goals: one-line setup, any framework, correct data for system admins, no migration, safe by default
- Non-Goals: audit log, fine-grained dashboard roles, a hosted version

## Decisions

### 1. Plugin in the existing package, on a subpath
`better-auth-admin/plugin` exports `adminDashboard`. The root entry imports Express, so exporting the plugin there would break Next.js or Hono apps. Express becomes an optional peer dependency.
- Alternative: a new package. Rejected because it would lose existing installs and split the documentation.

### 2. UI built as a plain Vite SPA and embedded as strings
The client moves from React Router framework mode to library mode (`createBrowserRouter`). Framework mode fixes the basename and asset URLs at build time, while the auth base path is only known at runtime. All pages already fetch data in the browser, so no server rendering is lost.
The build creates a module containing the JS and CSS. The plugin serves them as external files at content-hashed URLs with immutable caching. The HTML shell is not cached and carries runtime configuration as escaped JSON.
- Alternative: read files from disk. Rejected because bundlers and edge runtimes often lack them.
- Alternative: load the UI from a CDN. Rejected because it breaks on closed networks and adds a supply-chain risk.

### 3. One guard for every data endpoint
Data endpoints live under `/admin-dashboard/*`, separate from UI routes. Each uses one shared middleware that:
1. reads the session with the cookie cache disabled, so a demoted or banned admin loses access immediately;
2. returns 401 without a session;
3. returns 403 unless the user ID is in `adminUserIds` or one of the user's comma-separated roles is in `adminRoles`.

The HTML shell and assets are public and contain no user data. A test enumerates the plugin's endpoints and fails if a data endpoint skips the guard.

### 4. Organization writes need a second check
Apps may put a limited role such as `support` in `adminRoles`. Better Auth restricts that role's user permissions, but nothing limits it on the new organization endpoints. Writes are therefore limited to `organizationManagerRoles`, which defaults to `["admin"]`, plus `adminUserIds`. Reads only need decision 3.

### 5. Preserve the organization plugin's rules
Writes bypass the caller's membership check and nothing else. They keep:
- `organizationHooks` before/after callbacks, with the system admin as the acting user
- `disableOrganizationDeletion`, slug uniqueness, valid roles, membership limits
- protection against removing or demoting the last owner

Better Auth's internal organization adapter is not a public export, so the plugin uses `ctx.context.adapter`. Contract tests cover the behavior we reproduce.

### 6. Session reuse with a login fallback
On the same origin, the UI uses the current session. Without one, it redirects to the optional `loginUrl` with a return URL, or shows the built-in email/password form. Social login works through the app's own login page.

## Risks / Trade-offs

- **Privilege escalation through the new endpoints** → single guard, separate write check, denial tests for every endpoint
- **Drift from Better Auth's organization logic** → contract tests, CI on both 1.7.0 and the latest 1.x
- **Larger server bundle from embedded assets** → 250 KB gzipped budget enforced in CI; replace the measured baseline if it proves unrealistic
- **Strict app-level CSP** → no inline scripts; configuration is non-executable JSON; the plugin sends its own CSP
- **Clickjacking** → `frame-ancestors 'none'` and `X-Frame-Options: DENY`

## Migration Plan

1. Release `0.2.0-beta` on the npm `beta` tag and try it in the example app.
2. Existing Express users can upgrade and keep `/admin`. Adding the plugin restores organization pages.
3. Release 0.2.0 with a migration section in the README. Remove `betterAuthAdmin()` no earlier than 0.4.

Rollback: pin 0.1.7. There are no database changes to undo.

## Open Questions

None blocking. Defaults chosen for review: UI path `/dashboard`, `organizationManagerRoles: ["admin"]`, minimum Better Auth 1.7.
