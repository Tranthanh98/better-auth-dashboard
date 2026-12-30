# Upgrade from `better-auth-admin`

**Better Auth Admin** (`better-auth-admin`) has been renamed to **Better Auth Panel** (`better-auth-panel`) to avoid confusion with Better Auth's official `admin()` and `dash()` plugins.

Existing apps using `better-auth-admin` continue to work because `better-auth-admin` now re-exports `better-auth-panel`. When you are ready to switch:

## 1. Replace the package

```bash
npm uninstall better-auth-admin
npm install better-auth-panel
```

## 2. Update the import

Change the package name in your Better Auth config, and optionally rename `adminDashboard()` to `adminPanel()`:

```diff
- import { adminDashboard } from "better-auth-admin/plugin";
+ import { adminPanel } from "better-auth-panel/plugin";

  export const auth = betterAuth({
    // ...
    plugins: [
      admin(),
-     adminDashboard(),
+     adminPanel(),
    ],
  });
```

Renaming `adminDashboard()` to `adminPanel()` is optional: `adminDashboard`, `AdminDashboardOptions` and `AdminDashboardPlugin` remain exported as deprecated aliases pointing to the exact same plugin.

## What does not change

Nothing else needs to change:

- **Database:** all table and column names (`adminAuditLog`, `adminMetric`, `adminUserActivity`) are unchanged. No migration is needed.
- **URLs:** the dashboard stays at `/api/auth/dashboard` and its internal endpoints stay under `/admin-dashboard/*`.
- **Options:** every option (`title`, `theme`, `loginUrl`, `auditLog`, `analytics`, `editableFields`, `actions`, etc.) keeps its exact name and behavior. Only the default `title` changes to `"Better Auth Panel"`.
- **Permissions:** plugin ID (`admin-dashboard`), roles and permission names stay the same.
