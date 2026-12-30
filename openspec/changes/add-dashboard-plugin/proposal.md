# Change: Add a self-hosted dashboard plugin for Better Auth (0.2)

## Why

The dashboard is a client-only SPA, so it can only do what Better Auth's public endpoints allow. For organizations this is broken: `/organization/list` returns only organizations the caller belongs to, and `/organization/get-full-organization` answers 403 for non-members. In a test against better-auth 1.7.32, a system admin got an empty list and a 403 for an organization that exists.

A server-side plugin fixes this, works on any framework Better Auth runs on, and keeps the project fully open source: no hosted service, API key or telemetry.

## What Changes

- Add `adminDashboard()`, a Better Auth plugin exported from `better-auth-admin/plugin`. It serves the UI at `<auth base path>/dashboard`, for example `/api/auth/dashboard`.
- Add admin endpoints to list, view, update and delete every organization, and to manage its members and invitations.
- Embed the UI in the npm package, with no file reads at runtime and no external requests such as Google Fonts.
- Reuse the app's existing session, and accept every role in `adminRoles` and every ID in `adminUserIds`.
- Move user search, filter, sort, pagination and overview counts to the server, removing the 1,000-user cap.
- Add automated tests and CI.
- Deprecate `betterAuthAdmin()` (Express). It keeps working at `/admin` for user management.
- **BREAKING**: organization pages require the new plugin. Without it they show setup instructions instead of a partial list.
- **BREAKING**: the minimum supported Better Auth version becomes 1.7.

## Out of Scope

- Audit log (0.3), the first feature that needs a database table
- Read-only/support roles, `additionalFields`, custom actions (0.4)
- Teams, SSO, SCIM, email/SMS, abuse detection
- Creating an organization on behalf of another user

## Impact

- Affected specs: `dashboard-plugin`, `organization-admin-api`, `dashboard-data-access` (all new)
- Affected code:
  - `packages/express-adapter/` - plugin source, build, exports, deprecated Express adapter
  - `client/` - build output, routing, auth context, user, overview and organization pages
  - `server/` - example app uses the plugin
  - `.github/workflows/` - CI
- Database: no new tables or migrations
- Related active changes: `implement-admin-dashboard` and `add-organization-management` are not archived. This change replaces their client-side data fetching.
