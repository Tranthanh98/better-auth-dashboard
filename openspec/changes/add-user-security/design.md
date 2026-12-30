## Context

Checked in better-auth 1.7.32 and @better-auth/passkey 1.7.32:
- `user.twoFactorEnabled` decides whether a sign-in needs a second step. The `twoFactor` table holds the secret, the backup codes and `lockedUntil`.
- After 10 wrong codes, Better Auth locks the second step for 15 minutes by default. The app can change both.
- Better Auth's endpoints to turn it off or delete a passkey only work for the signed-in user.
- "Trust this device" is a row in `verification`, whose name starts with `trust-device-` and whose value is the user's ID. It stays when two-factor authentication is turned off.

## Goals / Non-Goals

- Goals: solve the lost phone in a few clicks, never expose anything that helps someone sign in as the user
- Non-Goals: a complete replacement of the user's own security settings

## Decisions

### 1. Where it is
A "Sign-in security" panel on the Overview tab of the user page:

| Row | Shows | Action |
| --- | --- | --- |
| Two-factor | On, Off, or Locked until a time | Turn off, Unlock |
| Passkeys | name, date added, synced or on one device | Delete |

A row is hidden when the app does not use its plugin. The data comes with the user summary, in the same request.

### 2. Which permission
The actions need `user: ["set-password"]`. Setting a password and removing the second factor are equally powerful, so an app that already limits one limits the other. Support roles without it see the status only.
- Alternative: a new permission. Rejected because it only exists in roles that the app changes, so nobody would have it after an update.

The existing guard for higher roles applies. Admins cannot use the actions on their own account; they use the app's own settings, which ask for their password. While impersonating, the impersonated account counts as their own.

### 3. Turning off two-factor authentication
1. Set `twoFactorEnabled` to `false` through Better Auth, which also updates cached sessions.
2. Delete the row with the secret and backup codes.
3. Delete the trusted devices. Otherwise an old or stolen device would skip the second step after the user sets it up again.

Sessions stay, because a lost phone is not an attack. The dialog says that the account is then only protected by its other sign-in methods, and suggests "Sign out everywhere" if the phone was stolen.

Trusted devices cannot be found when the app keeps verification values only in secondary storage, or stores them hashed. They then end by themselves, after 30 days by default. This is documented.

### 4. Unlock
Clears the lock and the number of wrong codes, and nothing else. Shown only while the lock is active.

### 5. Passkeys
Only the ID, name, dates and whether it is synced are sent to the browser, never the public key or credential ID. The dialog warns when the user has no other way to sign in. The passkey must belong to the user in the request, because the role guard checks that user.

### 6. Audit log

| Action | Details |
| --- | --- |
| `user.disable-two-factor` | none |
| `user.unlock-two-factor` | none |
| `user.delete-passkey` | name of the passkey |

## Risks / Trade-offs

- **Someone tricks support into removing the second factor** → separate confirmation, audit log, and the permission is limited to roles that can already set passwords
- **Plugins change their tables** → tests run with the real plugins on every supported database

## Open Questions

- None
