# better-auth-admin

A self-hosted admin dashboard for [Better Auth](https://better-auth.com). Add one plugin and manage users, sessions and organizations inside your own app.

- **Your data stays with you.** No hosted service, API key or telemetry.
- **Works where Better Auth works.** Next.js, Hono, Express, Cloudflare Workers and others need no adapter.
- **No migration.** It uses the tables you already have. Only the optional audit log and analytics add some.
- **Free and open source** under the MIT license.

![Overview with user figures, a sign-up chart and a list of things that need attention](https://raw.githubusercontent.com/Tranthanh98/better-auth-dashboard/master/packages/express-adapter/images/overview.png)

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

Open `/api/auth/dashboard` and sign in. The first time, the dashboard helps you [become the first admin](#create-the-first-admin). If you use a custom `basePath`, the dashboard is at `<basePath>/dashboard`.

### Create the first admin

1. Sign up in your app, then open the dashboard with that account.
2. Click **Write a code to the server log**.
3. Copy the code from your terminal or your host's logs into the dashboard.

Only someone who can read your server's log can do this. The code works for 15 minutes and only for the account that asked for it. Once the app has an admin, this page is gone. `firstAdminSetup: false` turns it off.

No code in the log? Better Auth's logger may be off or set to `error`. Set the role in your database instead:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'you@example.com';
```

## Features

- **Overview:** user growth, sign-in methods, active sessions and a short list of things that need your attention
- **Users:** search, filter, create, edit, ban, delete, set a password, impersonate, bulk actions and CSV export
- **Additional fields:** view and edit `additionalFields` on users, organizations, members and teams
- **Sign-in security:** see who uses two-factor authentication and passkeys, and help users who lost their phone
- **Sessions:** view and revoke
- **Organizations:** view and manage every organization, including those you do not belong to
- **Members, teams and invitations:** change roles, remove members, manage teams and their members, invite, cancel
- **Audit log (optional):** see which admin did what, and when
- **Analytics (optional):** sign-ins, weekly active users, retention, last seen and a world map of your users
- **Quick search:** press `⌘K` or `Ctrl K` to find a user, organization or page
- **Your look:** light and dark mode, your logo, color and corner radius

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
| `theme` | none | Logo, colors and shape. See [Theme](#theme). |
| `loginUrl` | none | Your login page. Visitors without a session go there with a `callbackURL` query parameter. By default, the dashboard shows an email and password form. |
| `organizationManagerRoles` | `["admin"]` | Roles that can change any organization. Other dashboard admins can only view them. |
| `firstAdminSetup` | `true` | While there is no admin, a signed-in user can become the first one with a code from the server's log. |
| `protectHigherRoles` | `true` | Admins cannot act on users who can do more than they can. See [Limited roles](#limited-roles). |
| `auditLog` | `false` | Records what admins do, and optionally sign-ins and other account events. See [Audit log](#audit-log). |
| `analytics` | `false` | Counts sign-ins, active users and countries. See [Analytics](#analytics). |
| `editableFields` | none | Additional fields with `input: false` that admins may change. See [Additional fields](#additional-fields). |

Set `loginUrl` if your admins use social login, passkeys or two-factor authentication. The built-in form only supports email and password.

## Limited roles

Give your support team the dashboard without the power to delete users or set passwords. Define the role once, in the admin plugin. The dashboard only shows what the role allows, and the server checks every action.

```ts
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, userAc } from "better-auth/plugins/admin/access";

const ac = createAccessControl(defaultStatements);

admin({
  ac,
  roles: {
    admin: adminAc,
    user: userAc,
    support: ac.newRole({
      user: ["list", "get", "ban"],
      session: ["list", "revoke"],
    }),
  },
  adminRoles: ["admin", "support"], // who can open the dashboard
});
```

| Permission | Allows |
| --- | --- |
| `user: list` | Overview, user list, CSV export of users, user pages, and the names and emails of organization members and invitations. Every dashboard role needs it |
| `user: create`, `update`, `ban`, `delete`, `impersonate`, `set-password` | The button of the same name. `ban` includes unbanning; bulk actions use the same permissions |
| `user: set-role`, `set-email` | Those fields when editing a user. `set-email` also needs `update` |
| `session: list`, `revoke` | See sessions, and sign users out |

By itself, Better Auth checks what an admin may do, but mostly not to whom: a role with `set-password` could set the password of a full admin and sign in as them. This plugin therefore adds a rule, also for requests that go straight to the admin plugin:

- Admins cannot act on a user who has a permission that they lack, or see that user's sessions.
- Admins cannot assign a role with a permission that they lack, not even to themselves.

Admins with equal permissions can manage each other. Users in `adminUserIds` rank above every role. Permissions that you add to your own access control count too, except those that every new user has. The rule does not cover server code that calls `auth.api` without a session, or your own endpoints. `protectHigherRoles: false` turns it off.

## Sign-in security

If your app uses the `twoFactor()` or `passkey()` plugin of Better Auth, the user page shows whether two-factor authentication is on and lists the user's passkeys. There is nothing to configure. Admins can:

- **Turn off two-factor authentication** for a user who lost their phone. This deletes the secret and the backup codes. Make sure that the request really comes from the user.
- **Unlock** a user who entered too many wrong codes.
- **Delete a passkey**, for example of a lost device.

Good to know:

- These actions need the `set-password` permission for users, because they are equally powerful. Roles without it only see the status.
- Admins cannot use them on their own account. They change it in your app, which asks for their password.
- The user is not told. Send them an email if your policy requires it.
- Turning off two-factor authentication also forgets the user's trusted devices. This is not possible if your app keeps verification values only in secondary storage or stores them hashed. If the user turns it on again, devices that they trusted before then skip the second step until that trust ends, after 30 days by default.

## Additional fields

If your app defines `additionalFields` on users, organizations, members or teams, the dashboard shows them on the user, organization and team pages, on member rows and in the forms for new users, organizations and teams.

Fields with `input: false` are read-only by default. To let admins change specific ones in the dashboard, list them in `editableFields`:

```ts
adminDashboard({
  editableFields: {
    user: ["plan", "credits"],
    organization: ["seats"],
    member: ["department"],
    team: ["costCenter"],
  },
});
```

Good to know:

- **Hidden fields:** fields with `returned: false` are never sent to the browser, not even their names. Any field without `returned: false` is visible to every admin who can view that user or organization.
- **Validation:** types, required fields and `validator.input` (sync or async) are checked by the server before saving. Changes are recorded in the audit log with the field names only, never the values.
- **Not a permission boundary:** `editableFields` prevents mistakes in the dashboard, but an admin who can create or update users can still send any field directly to Better Auth's `/admin/create-user` or `/admin/update-user` endpoints.
- **Read-only types:** fields with `bigint: true` or an unknown type are shown, but cannot be edited in the dashboard.
- **Creating organizations:** organizations cannot be created in the dashboard when the app has a required organization field without a default value that is a `date` or has `input: false`, because Better Auth's create endpoint does not accept it.

## Theme

```ts
adminDashboard({
  title: "Acme Admin",
  theme: {
    accent: "#7c3aed",
    logo: "/logo.svg",
    radius: 8,
    defaultMode: "system",
  },
});
```

| Option | Default | Description |
| --- | --- | --- |
| `accent` | `"#2563eb"` | Hex color of charts, active menu items and focus outlines. If you set it, primary buttons use it too. It is made darker or lighter where it would be hard to see. |
| `logo` | none | Image next to the title: a path in your app or an `https` URL. |
| `radius` | `0` | Corner radius in pixels, from 0 to 12. |
| `defaultMode` | `"system"` | `"light"`, `"dark"` or `"system"`. Each admin can switch it. |

For deeper changes, fork the repository. The UI uses [shadcn/ui](https://ui.shadcn.com) conventions, and all colors are CSS variables in `client/app/app.css`.

## Audit log

```ts
adminDashboard({ auditLog: true });
```

This adds one table, `adminAuditLog`. Create it before you deploy:

```bash
npx auth@latest migrate    # built-in database adapter
npx auth@latest generate   # Drizzle and Prisma: then run your own migration
```

Every change that a dashboard admin makes through the admin plugin or this dashboard is recorded: who, what, to whom, when, from which IP address, and whether it worked. Admins see it on the Audit Log page and on each user and organization, and can export it as CSV.

```ts
adminDashboard({
  auditLog: {
    retentionDays: 365,
    viewerRoles: ["admin", "auditor"],
  },
});
```

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Turn the log on or off, for example per environment. |
| `ignoreErrors` | `true` | If an entry cannot be written, log an error on the server and let the action continue. Set to `false` to reject the action instead. |
| `retentionDays` | none | Hide older entries and delete them over time. By default, entries are kept forever. |
| `viewerRoles` | `["admin"]` | Roles that can read and export the log. They also need dashboard access. |
| `accountEvents` | `false` | Also record [account events](#account-events). |

Good to know:

- Passwords, session tokens and the values of changed profile fields are never stored.
- Entries contain email addresses, IP addresses and ban reasons, and stay after a user is deleted. Set `retentionDays` if your privacy rules require it.
- The IP address comes from the headers of your proxy, as in the rest of Better Auth. If it is missing, check [`advanced.ipAddress`](https://better-auth.com/docs/reference/options).
- Not recorded: what an admin does in your app while impersonating a user, except for account events, and server code that calls `auth.api` without a session.
- Anyone with direct access to your database can change entries.

### Account events

```ts
adminDashboard({ auditLog: { accountEvents: true } });
```

This also records what happens to every user's account:

- sign-ups, completed sign-ins and failed sign-ins
- password changes and resets, email changes, and deleted accounts
- linked sign-in methods, two-factor authentication and passkeys

Admins see the events on the Audit Log page and in the history of each user. The overview warns about accounts with at least 10 failed sign-ins in 24 hours.

| Option | Default | Description |
| --- | --- | --- |
| `successfulSignIns` | `true` | Set to `false` to record only failed sign-ins, for apps with many users. |
| `retentionDays` | `90` | Hide older events and delete them over time. Admin actions follow `auditLog.retentionDays`. |

Good to know:

- **Privacy:** the log then holds the email address, IP address, browser and sign-in times of all your users, also for up to `retentionDays` after they delete their account. Mention this in your privacy policy.
- Failed sign-ins of one account within an hour share an entry, with the number of attempts and the latest IP address. All accounts that do not exist share one entry per hour, and what was typed is not stored. An attack cannot fill your database this way.
- With two-factor authentication, a sign-in counts once the second step is done. Wrong codes count as failed sign-ins.
- Failed sign-ins are recorded for passwords (email, username or phone number), email codes and two-factor codes. Failed attempts with social providers, magic links, phone codes, passkeys and other plugins are not recorded.
- Recording never fails or changes a user's request, even with `ignoreErrors: false`. It adds one database write, which does not delay the response if you set up Better Auth's [background tasks](https://better-auth.com/docs/reference/options).

## Analytics

```ts
adminDashboard({ analytics: true });
```

This adds two small tables, `adminMetric` and `adminUserActivity`. Create them with the same commands as for the [audit log](#audit-log). Figures are collected from then on: earlier days stay blank, and retention needs about three weeks.

The world map needs to know where a country comes from. Choose one:

```ts
// Cloudflare
adminDashboard({ analytics: { countryHeader: "cf-ipcountry" } });

// Vercel
adminDashboard({ analytics: { countryHeader: "x-vercel-ip-country" } });

// Your own server, with a GeoIP database of your choice
adminDashboard({ analytics: { getCountry: (ip) => lookup(ip) } });
```

Only set `countryHeader` if all traffic goes through that CDN. Otherwise visitors can send the header themselves.

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Turn collection on or off, for example per environment. |
| `countryHeader` | none | Request header with a two-letter country code. |
| `getCountry` | none | Function that returns the two-letter country code of an IP address. It can be async and is given up after 1 second. |

Good to know:

- **What is stored:** daily and weekly totals and, for each user, the latest activity and country. IP addresses are not stored. This is personal data, so mention it in your privacy policy.
- **What counts:** every new session is a sign-in. A user is active when a session is created or refreshed, which Better Auth does at most once a day by default. "Last seen" can therefore be about a day old. Impersonation is not counted.
- **Days and weeks** are in UTC, and weeks start on Monday.
- **A failure never blocks a sign-in.** It is logged on the server.
- **Deleted users** are removed from the country figures if you delete them through Better Auth, but not if you delete them directly in the database.
- **Borders** come from [Natural Earth](https://www.naturalearthdata.com) and are not a statement on any territory.

## Security

- Access follows the admin plugin: users with a role in `adminRoles`, or listed in `adminUserIds`.
- While the app has no admin, anyone who can read the server's log can become the first one. See [Create the first admin](#create-the-first-admin). Banned admins count, and `adminUserIds` turns it off.
- The server checks the user's current role in the database on every dashboard request. Removing a role takes effect immediately.
- The user list also needs the `user: ["list"]` permission from the admin plugin. Without it, organization pages show members by ID and hide invited emails.
- Admins cannot act on users who can do more than they can. See [Limited roles](#limited-roles).
- Organization changes need a role in `organizationManagerRoles`, or an ID in `adminUserIds`.
- Your `organizationHooks` and organization limits still apply. If the admin is not a member, hooks that expect a `member` receive a temporary one with the owner role.
- The overview, including analytics, also needs the `user: ["list"]` permission.
- The last owner of an organization cannot be removed or demoted.
- The page is public, but contains no user data. It cannot be embedded in a frame and only runs its own scripts.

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
