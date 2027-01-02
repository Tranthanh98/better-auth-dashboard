# Changelog

## Unreleased

### Added

- API keys on the user page for apps with Better Auth's `apiKey()` plugin: status, last use and expiry, with disable, enable and delete wherever the plugin stores keys, with [one exception](./docs/access.md#api-keys) for apps that mix storage types. Changes need the `session: ["revoke"]` permission, follow `protectHigherRoles` and are recorded in the audit log. Banned users with active keys are pointed out, because a ban does not stop their keys.

## 0.9.0 (2027-01-02)

### Added

- `npx better-auth-panel eject-ui [dir]` CLI command that copies a standalone Vite + React + Tailwind CSS v4 + shadcn/ui copy of the dashboard UI into your project while keeping the `better-auth-panel` server plugin as an npm dependency, with `--auth-url`, `--base-path`, `--title`, `--login-url` and `--force` flags.
- `ui?: boolean` option on `adminPanel()` (`ui: false` disables the embedded `/dashboard` static routes while keeping all `/admin-dashboard/*` API endpoints active).
- Standalone `VITE_BASE_PATH` and `VITE_TITLE` environment variable support in the UI, monorepo-safe `world-atlas` resolution in `world-map-plugin.ts`, and the UI customization & fork maintenance guide (`docs/customize-ui.md`).

## 0.8.0 (2027-01-01)

### Added

- `auditLog.onEntry` server callback invoked after each completed admin action, account event, or failed sign-in entry is persisted, with parsed `details`, typed built-in action names (`AuditLogActionName`), error isolation, and Better Auth `backgroundTasks` support.

## 0.7.0 (2027-01-01)

### Added

- Custom sections on users and organizations with the `sections` option and the `userSection()` and `organizationSection()` helpers: key-value `fields`, typed `columns` and `rows`, dynamic hiding via `null`, per-section `roles` with role-assignment protection, error isolation with targeted single-section retry, and automatic refresh after edits and custom actions.
- Custom page `filters`, `rowActions` (`pageRowAction()`) and CSV `export`: URL-synced dropdown filters with server-side option validation, typed per-row action dialogs with `runId` idempotency and `page.run-action` audit entries, formula-safe filtered CSV export recorded as `page.export`, and per-action/export role powers for `protectHigherRoles`.

### Fixed

- CSV exports on the users and audit log pages now use the current search input even before the search debounce finishes.

## 0.6.1 (2026-12-31)

### Security

- `/admin/update-user` no longer changes `twoFactorEnabled` for requests with a session. It skipped the checks for turning off two-factor authentication and left the secret and trusted devices behind. Use the dashboard or `/admin-dashboard/user/disable-two-factor`. Server code without a session is not affected.
- The audit log records the role of a new user also when it was sent as `data.role`.
- Turning off two-factor authentication warns the admin when the app stores trusted devices where they cannot be removed.

### Fixed

- Two admins who remove or demote different owners at the same moment can no longer leave an organization without an owner.
- Members and team members whose user no longer exists can be removed. Hooks do not run for them.
- Lists show every row once when many rows have the same date or name, for example after an import.
- Custom fields with text that looks like a date are shown and saved unchanged.
- Organizations with a relative logo path can be edited.
- Canceling the last invitation of a page shows the previous page instead of an empty list.
- The example's "Grant credits" action adds credits in the database and ignores repeated requests. Run `pnpm --filter server db:push` for its new table.

### Changed

- Smaller package: the UI is 212.3 KB gzipped instead of 230.1 KB, and the CommonJS build no longer contains it twice.

## 0.6.0 (2026-12-31)

### Added

- Custom pages and menu links with the `pages` option and the `customPage()` and `menuLink()` helpers: figures, searchable and paginated tables, links to users, organizations and external or app addresses, per-page `roles` with higher-role protection, and server-side result checking.

## 0.5.0 (2026-12-30)

### Added

- Custom actions on users and organizations with the `actions` option and the `userAction()` and `organizationAction()` helpers: typed input fields, per-action `roles`, `isAvailable` checks, `runId` for idempotency, higher-role protection and audit log entries with opt-in `audit: true` field values.

### Changed

- Renamed the product to **Better Auth Panel** and the npm package to `better-auth-panel`. The main plugin function is now `adminPanel()` (with `AdminPanelOptions` and `AdminPanelPlugin`), and the default title is `"Better Auth Panel"`. `adminDashboard()` remains exported as a deprecated alias, and `better-auth-admin` continues to work by re-exporting `better-auth-panel`. Nothing changes in the database, URLs, options or permissions. See [Upgrade from `better-auth-admin`](./docs/upgrade-from-better-auth-admin.md).

## 0.4.1 (2026-12-30)

No code changes. The npm page now links to the new website, https://better-auth-admin.bythanh.dev, and has sponsor links.

## 0.4.0 (2026-12-30)

The first stable release since 0.1. It has everything from 0.4.0-beta.0 below, plus:

- New icon in the dashboard header and the browser tab. If you set `theme.logo`, your logo is used in both places.

## 0.4.0-beta.0 (2026-12-30)

The first release since 0.1. The dashboard is now a Better Auth plugin. See [Upgrade from 0.1](./docs/upgrade-from-0.1.md).

### Added

- `adminDashboard()` plugin from `better-auth-admin/plugin`. It serves the dashboard at `/api/auth/dashboard` on any framework that Better Auth supports.
- View and manage every organization, including those the admin does not belong to.
- User search by name and email, status filters and statistics for all users.
- `loginUrl` option to use your own login page.
- `organizationManagerRoles` option to choose who can change organizations.
- Redesigned interface with light and dark mode, a top menu and a layout for phones.
- Overview page with user growth, sign-up times, sign-in methods, active sessions and a list of things that need attention.
- Optional analytics: sign-ins, weekly active users, retention, last seen and a world map. Turn it on with `analytics`. It adds the `adminMetric` and `adminUserActivity` tables.
- `theme` option for the accent color, logo, corner radius and default color mode.
- Quick search for users, organizations and pages with `⌘K` or `Ctrl K`.
- Become the first admin in the dashboard, with a code from your server's log instead of SQL.
- Limited roles, such as support: the dashboard only shows what a role allows.
- Sign-in methods and organizations on the user page, and ban durations.
- Two-factor status and passkeys on the user page. Admins can turn off or unlock two-factor authentication and delete passkeys, for example when a user lost their phone.
- View and edit `additionalFields` of users, organizations, members and teams, with an `editableFields` option for fields that have `input: false`.
- Manage teams inside organizations when teams are enabled in Better Auth's organization plugin: list, create, rename and delete teams, add and remove team members, run team hooks, enforce limits and record changes in the audit log.
- Bulk actions on the users page: select up to 100 users across pages to ban, unban, sign out everywhere or delete them, with progress, stopping and per-user failure reasons.
- Export matching users as CSV (up to 10,000 rows), including visible `additionalFields`, recorded in the audit log as `user.export`.
- Confirmation before banning, deleting or signing out a user, removing a member and deleting an organization.
- A way to stop impersonating a user from the dashboard.
- Optional audit log of admin actions, with filters, CSV export, retention and a history on each user and organization. Turn it on with `auditLog: true`. It adds the `adminAuditLog` table.
- Optional account events in the audit log: sign-ins, failed sign-ins, and changes to passwords, emails and other ways to sign in. Turn them on with `auditLog: { accountEvents: true }`.

### Changed

- Better Auth 1.7 or later is required.
- Express is now optional.
- **Stricter checks for limited admin roles.** Admins can no longer act on users who have permissions that they lack, or assign such a role. This also applies to the admin plugin's own endpoints. Admins with the same role are not affected, but only users in `adminUserIds` can act on each other. Set `protectHigherRoles: false` to turn it off.
- Admins can ban and delete other admins in the dashboard without changing their role first.

### Deprecated

- `betterAuthAdmin()`. It still works, but its organization pages need the new plugin. See [Upgrade from 0.1](./docs/upgrade-from-0.1.md).
