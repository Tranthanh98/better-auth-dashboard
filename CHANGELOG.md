# Changelog

## 0.3.0 (not released yet)

### Added

- Optional audit log of admin actions, with filters, CSV export, retention and a history on each user and organization. Turn it on with `auditLog: true`. It adds the `adminAuditLog` table.

## 0.2.0-beta.0 (not released yet)

### Added

- `adminDashboard()` plugin from `better-auth-admin/plugin`. It serves the dashboard at `/api/auth/dashboard` on any framework that Better Auth supports.
- View and manage every organization, including those the admin does not belong to.
- User search by name and email, status filters and statistics for all users.
- `loginUrl` option to use your own login page.
- `organizationManagerRoles` option to choose who can change organizations.

### Changed

- Better Auth 1.7 or later is required.
- Express is now optional.

### Deprecated

- `betterAuthAdmin()`. It still works, but its organization pages need the new plugin. See [Upgrade from 0.1](./packages/express-adapter/README.md#upgrade-from-01).
