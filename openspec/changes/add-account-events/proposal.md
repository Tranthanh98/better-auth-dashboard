# Change: Sign-ins and account events in the audit log (0.3)

## Why

The audit log says what admins did, but not what happened to an account. Support and security questions are usually about the second: "was this account broken into?", "when was the password changed?", "why can this user not sign in?"

## What Changes

- Add an `accountEvents` option to `auditLog`. It is off by default.
- Record sign-ins, failed sign-ins, sign-ups, and changes to passwords, email addresses, linked accounts, two-factor authentication and passkeys, and accounts that users delete themselves.
- Combine repeated failed sign-ins, so an attack cannot fill the database.
- Delete account events after 90 days by default. Admin actions keep their own setting.
- Show both kinds on the Audit Log page and in the history of a user, with a filter.
- Add "Accounts with many failed sign-ins" to "Needs attention".
- Fix analytics counting the password step of a two-factor sign-in as a sign-in.

```ts
adminDashboard({
  auditLog: {
    accountEvents: true, // or { successfulSignIns: false, retentionDays: 30 }
  },
});
```

## Out of Scope

- Blocking or slowing down attackers: Better Auth's rate limit does that
- Emails or webhooks about events
- Sign-outs, session refreshes, and requests stopped by the rate limit
- Failed social sign-ins, which end at the provider or without a known account
- Events of organizations that members cause themselves

## Impact

- Affected specs: `account-events` (new)
- Affected code: `packages/express-adapter/src/plugin/` (audit log, analytics, overview), `client/` (Audit Log page, user history, overview), example app, README
- Database: four more columns in `adminAuditLog`. That table has not been released yet, so no published version needs a migration. Later, this would be a breaking change
