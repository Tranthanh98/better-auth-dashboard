# Change: Add an opt-in audit log of admin actions (0.3)

## Why

Dashboard admins can ban and delete users, set passwords, impersonate accounts and change any organization. Today nothing records who did it. Teams with more than one admin need an answer to "who changed this, and when?", and many need it for compliance.

The official hosted dashboard sells this with 1 to 7 days of retention on its public plans. Here the log lives in the app's own database, for as long as its owner wants.

## What Changes

- Add an `auditLog` option to `adminDashboard()`. It is off by default. `auditLog: true` adds one table, `adminAuditLog`, through Better Auth's normal migration commands.
- Record every change that a dashboard admin makes through the admin plugin or the dashboard, including attempts that fail, whether it comes from this UI or from the app's own code calling the same HTTP endpoints.
- If an entry cannot be written, log an error on the server and let the action continue. `ignoreErrors: false` rejects the action instead.
- Add an Audit Log page with filters and CSV export, and a history section on the user and organization pages.
- Add an optional retention period. By default, entries are kept forever.
- Limit who can read the log with `viewerRoles`, which defaults to `["admin"]`.

Nothing changes for apps that do not turn it on: no table, no hooks, no menu item.

## Out of Scope

- Sign-ins, sign-ups and other account events. The table is designed to hold them, and a later change adds them
- What an admin does while impersonating a user. The start and end are recorded
- Calls from server code without a session, such as `auth.api.createUser()` in a script
- Webhooks, log drains and tamper-proof storage
- Asking for a reason before an action

## Impact

- Affected specs: `audit-log` (new)
- Affected code:
  - `packages/express-adapter/src/plugin/` - options, schema, hooks, endpoints
  - `client/` - Audit Log page, history sections, menu
  - `server/` - example app turns the option on
- Database: one new table, only when enabled
- Depends on `add-dashboard-plugin`
