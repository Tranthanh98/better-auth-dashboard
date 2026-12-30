# Change: Set up the first admin in the dashboard (0.3)

## Why

The dashboard takes one line to add, but nobody can open it until a user has the admin role. Better Auth has no way to give the first one, so the README asks people to run SQL by hand. Anyone who skips that step only sees "Access denied", with no hint about what to do. It is the hardest part of the setup, and everyone goes through it.

## What Changes

- If the app has no admin yet, a signed-in user sees "No admin yet" instead of "Access denied".
- They ask for a code. The server writes it to its own log, and entering it makes them admin.
- Once there is an admin, this turns itself off.
- Add a `firstAdminSetup` option, on by default, to turn it off.
- Keep the SQL command in the README as the alternative.

No new table, package or required option.

## Out of Scope

- A command-line tool. It would have to load the app's TypeScript config, path aliases and environment, and reach databases such as Cloudflare D1
- Creating an account: people sign up in their app as usual
- Recovering access when the only admin is banned or lost their password
- Inviting more admins: the first one can change roles in the dashboard

## Impact

- Affected specs: `first-admin-setup` (new)
- Affected code: `packages/express-adapter/src/plugin/` (two endpoints, option), `client/` (page for people without access), README
- Database: none. Codes use Better Auth's own `verification` storage
- **Security:** a new way to become admin. See the design for its limits
