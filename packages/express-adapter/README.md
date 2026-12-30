# better-auth-admin

A self-hosted admin dashboard for [Better Auth](https://better-auth.com). Add one plugin and manage users, sessions and organizations inside your own app.

- **Your data stays with you.** No hosted service, API key or telemetry.
- **Works where Better Auth works.** Next.js, Hono, Express, Cloudflare Workers and others need no adapter.
- **No migration.** It uses the tables you already have.
- **Free and open source** under the MIT license.

![Organization details](https://raw.githubusercontent.com/Tranthanh98/better-auth-dashboard/master/packages/express-adapter/images/organization.jpg)

> Version 0.2 is in beta. Install it with the `beta` tag.

## Quick start

You need Better Auth 1.7 or later.

```bash
npm install better-auth-admin@beta
```

```ts
import { betterAuth } from "better-auth";
import { admin, organization } from "better-auth/plugins";
import { adminDashboard } from "better-auth-admin/plugin";

export const auth = betterAuth({
  // ...your config
  plugins: [
    admin(), // required
    organization(), // optional
    adminDashboard(),
  ],
});
```

Open `/api/auth/dashboard` and sign in with an admin account. If you use a custom `basePath`, the dashboard is at `<basePath>/dashboard`.

### Create the first admin

Set the role of an existing user in your database:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'you@example.com';
```

## Features

- **Users:** search, filter, create, edit, ban, delete, set a password, impersonate
- **Sessions:** view and revoke
- **Organizations:** view and manage every organization, including those you do not belong to
- **Members and invitations:** change roles, remove members, invite, cancel

Better Auth's own endpoints only return organizations that the caller belongs to. This plugin adds admin endpoints for all of them.

## Options

```ts
adminDashboard({
  title: "Acme Admin",
  loginUrl: "/login",
  organizationManagerRoles: ["admin"],
});
```

| Option | Default | Description |
| --- | --- | --- |
| `title` | `"Better Auth Admin"` | Name shown in the dashboard. |
| `loginUrl` | none | Your login page. Visitors without a session go there with a `callbackURL` query parameter. By default, the dashboard shows an email and password form. |
| `organizationManagerRoles` | `["admin"]` | Roles that can change any organization. Other dashboard admins can only view them. |

Set `loginUrl` if your admins use social login, passkeys or two-factor authentication. The built-in form only supports email and password.

## Security

- Access follows the admin plugin: users with a role in `adminRoles`, or listed in `adminUserIds`.
- The server checks the user's current role in the database on every dashboard request. Removing a role takes effect immediately.
- The user list also needs the `user: ["list"]` permission from the admin plugin.
- Organization changes need a role in `organizationManagerRoles`, or an ID in `adminUserIds`.
- Your `organizationHooks` and organization limits still apply. If the admin is not a member, hooks that expect a `member` receive a temporary one with the owner role.
- The last owner of an organization cannot be removed or demoted.
- The page is public, but contains no user data. It cannot be embedded in a frame and only runs its own scripts.

There is no audit log yet. It is planned for 0.3.

## Upgrade from 0.1

1. Update Better Auth to 1.7 or later.
2. Add `adminDashboard()` to your Better Auth plugins.
3. Open `/api/auth/dashboard` instead of `/admin`.
4. Remove `betterAuthAdmin()` from your Express app.

`betterAuthAdmin()` is deprecated but still serves user management at `/admin`. Without the plugin, organization pages show setup instructions, search covers email only, and the "active" filter and count are not available.

## Compatibility

Automated tests run on Better Auth 1.7.0 and the latest 1.x, with SQLite, PostgreSQL and MySQL. The package is also tested in Next.js, Hono, Express and Cloudflare Workers (local runtime, with `nodejs_compat`).

## License

MIT
