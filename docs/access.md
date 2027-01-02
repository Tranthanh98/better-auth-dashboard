# Access and security

## Create the first admin

1. Sign up in your app, then open the dashboard with that account.
2. Click **Write a code to the server log**.
3. Copy the code from your terminal or your host's logs into the dashboard.

Only someone who can read your server's log can do this. The code works for 15 minutes and only for the account that asked for it. Once the app has an admin, this page is gone. `firstAdminSetup: false` turns it off.

No code in the log? Better Auth's logger may be off or set to `error`. Set the role in your database instead:

```sql
UPDATE "user" SET role = 'admin' WHERE email = 'you@example.com';
```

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
| `user: list` | Overview, user list, CSV export of users, user pages, user links in custom pages and sections, and the names and emails of organization members and invitations. Every dashboard role needs it |
| `user: create`, `update`, `ban`, `delete`, `impersonate`, `set-password` | The button of the same name. `ban` includes unbanning; bulk actions use the same permissions |
| `user: set-role`, `set-email` | Those fields when editing a user. `set-email` also needs `update` |
| `session: list`, `revoke` | See sessions, and sign users out |

By itself, Better Auth checks what an admin may do, but mostly not to whom: a role with `set-password` could set the password of a full admin and sign in as them. This plugin therefore adds a rule, also for requests that go straight to the admin plugin:

- Admins cannot act on a user who has a permission that they lack, or see that user's sessions.
- Admins cannot assign a role with a permission that they lack, not even to themselves.

Admins with equal permissions can manage each other. Users in `adminUserIds` rank above every role. Permissions that you add to your own access control count too, except those that every new user has, and so do [custom actions](./actions.md#permissions), [custom sections](./sections.md#permissions) and [custom pages](./pages.md#permissions). The rule does not cover server code that calls `auth.api` without a session, or your own endpoints. `protectHigherRoles: false` turns it off.

## Sign-in security

If your app uses the `twoFactor()` or `passkey()` plugin of Better Auth, the user page shows whether two-factor authentication is on and lists the user's passkeys. There is nothing to configure. Admins can:

- **Turn off two-factor authentication** for a user who lost their phone. This deletes the secret and the backup codes. Make sure that the request really comes from the user.
- **Unlock** a user who entered too many wrong codes.
- **Delete a passkey**, for example of a lost device.

Good to know:

- These actions need the `set-password` permission for users, because they are equally powerful. Roles without it only see the status.
- Admins cannot use them on their own account. They change it in your app, which asks for their password.
- The user is not told. Send them an email if your policy requires it — for example with [`auditLog.onEntry`](./audit-log.md#reacting-to-entries).
- Turning off two-factor authentication also forgets the user's trusted devices. This is not possible if your app keeps verification values only in secondary storage or stores them hashed. If the user turns it on again, devices that they trusted before then skip the second step until that trust ends, after 30 days by default. The dashboard shows a warning in that case.
- `/admin/update-user` refuses to change `twoFactorEnabled`, because that would skip these rules. Your own server code can still do it.

## API keys

If your app uses the [`apiKey()`](https://better-auth.com/docs/plugins/api-key) plugin of Better Auth, the user page lists the user's API keys with their status, last use and expiry. There is nothing to configure. Admins can:

- **Disable** a key, and enable it again later.
- **Delete** a key for good.

Good to know:

- **Banning a user does not stop their API keys.** Better Auth ends their sessions, but the keys stay valid. The dashboard points this out on the page of a banned user.
- **Deleting a user does not stop them either,** and the dashboard can then no longer show them. Delete the keys first. The dialog reminds you.
- Changing keys needs the `revoke` permission for sessions, because a key gives access like a session does. Roles without it only see the list. Admins can change their own keys.
- The key itself is never shown, and neither are its metadata and permissions. Only the name and the first characters are, if your app stores them.
- It works wherever the plugin keeps the keys: in the database, in secondary storage or in both. If the dashboard says that a key could not be changed everywhere, the key may still work, so change it in your app.
- **Several configurations with different storage:** avoid combining a configuration that only uses the database with one that uses `fallbackToDatabase`. Listing keys, here or in your app, can then make the plugin cache a key for the wrong configuration, and that copy can stay valid after the key is disabled. The dashboard removes such copies when it changes a key, but it cannot reach or always detect copies in a `customStorage`.
- Keys cannot be created here, because the admin would see the secret and could act as the user. Keys that belong to organizations are not shown.

## Security model

- Access follows the admin plugin: users with a role in `adminRoles`, or listed in `adminUserIds`.
- While the app has no admin, anyone who can read the server's log can become the first one. See [Create the first admin](#create-the-first-admin). Banned admins count, and `adminUserIds` turns it off.
- The server checks the user's current role in the database on every dashboard request. Removing a role takes effect immediately.
- The user list also needs the `user: ["list"]` permission from the admin plugin. Without it, organization pages show members by ID and hide invited emails.
- Admins cannot act on users who can do more than they can. See [Limited roles](#limited-roles).
- Organization changes need a role in `organizationManagerRoles`, or an ID in `adminUserIds`. [Custom actions](./actions.md#permissions) on organizations use their own `roles` option instead.
- Your `organizationHooks` and organization limits still apply. If the admin is not a member, hooks that expect a `member` receive a temporary one with the owner role.
- The overview, including analytics, also needs the `user: ["list"]` permission.
- The last owner of an organization cannot be removed or demoted.
- The page is public, but contains no user data. It cannot be embedded in a frame and only runs its own scripts.
