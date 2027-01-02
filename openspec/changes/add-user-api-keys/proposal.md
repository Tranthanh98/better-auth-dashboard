# Change: API keys of a user

## Why

Apps with Better Auth's `apiKey()` plugin have no way to see or stop a user's keys without writing code. This matters most when a key leaks, or when a user is banned: a ban ends their sessions, but their API keys keep working.

## What Changes

- Show an "API keys" section on the user page when the app uses the `apiKey()` plugin: name, first characters, status, and when the key was created, last used and expires.
- Let admins disable, enable and delete a key.
- Show a notice on banned users who still have active keys.
- Record these actions in the audit log, and refuse them for users with more permissions than the admin.

There is no new option and no migration.

## Out of Scope

- Creating keys for a user: the admin would see the secret and could act as the user
- Keys that belong to organizations (`references: "organization"`)
- Editing names, permissions, rate limits or expiry
- Disabling keys automatically when a user is banned
- A list of all keys in the app: the plugin can only list by owner when keys are in secondary storage

## Impact

- Affected specs: `user-api-keys` (new)
- Affected code: `packages/better-auth-panel/src/plugin/` (new `api-keys.ts`, access, role guard, audit actions), `client/` (user page, API client, audit labels), `demo/`, `server/`, `e2e/`, docs
- Tests, demo and example server need `@better-auth/api-key` as a development dependency. Apps that use this package do not install it
