# Change: Two-factor authentication and passkeys of a user (0.4)

## Why

"I lost my phone and cannot sign in" is a common support request for an app with two-factor authentication. Better Auth has no endpoint for an admin to help: today it takes changes in two database tables. The dashboard also does not show whether an account is protected at all.

## What Changes

- Show on the user page whether two-factor authentication is on, whether it is locked after too many wrong codes, and the user's passkeys.
- Let admins turn off two-factor authentication for a user, unlock it, and delete a passkey.
- Record these actions in the audit log, and refuse them for users with more permissions than the admin.
- Refuse them on the admin's own account, so a stolen admin session cannot remove its own second factor here.

There is no new option and no migration. The section appears when the app uses the `twoFactor()` or `passkey()` plugin.

## Out of Scope

- Setting up two-factor authentication or a passkey for a user: only the user has the device
- Showing or creating backup codes: whoever sees them could sign in as the user
- Forcing users to turn on two-factor authentication
- Telling the user by email: the dashboard does not send any

## Impact

- Affected specs: `user-security` (new)
- Affected code: `packages/express-adapter/src/plugin/` (user endpoints, role guard, audit actions), `client/` (user page), README
- Tests need `@better-auth/passkey` as a development dependency. Apps that use this package do not install it
