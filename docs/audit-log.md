# Audit log

```ts
adminPanel({ auditLog: true });
```

This adds one table, `adminAuditLog`. Create it before you deploy:

```bash
npx auth@latest migrate    # built-in database adapter
npx auth@latest generate   # Drizzle and Prisma: then run your own migration
```

Every change that a dashboard admin makes through the admin plugin or this dashboard is recorded: who, what, to whom, when, from which IP address, and whether it worked. Admins see it on the Audit Log page and on each user and organization, and can export it as CSV.

```ts
adminPanel({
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
| `onEntry` | none | Server callback that runs after each entry is saved. See [Reacting to entries](#reacting-to-entries). |

Good to know:

- Passwords, session tokens and the values of changed profile fields are never stored. For [custom actions](./actions.md#audit-log) and [custom page row actions](./pages.md#row-actions), only the action ID and filled-in field names are stored unless a field sets `audit: true`.
- Entries contain email addresses, IP addresses and ban reasons, and stay after a user is deleted. Set `retentionDays` if your privacy rules require it.
- The IP address comes from the headers of your proxy, as in the rest of Better Auth. If it is missing, check [`advanced.ipAddress`](https://better-auth.com/docs/reference/options).
- Not recorded: what an admin does in your app while impersonating a user, except for account events, and server code that calls `auth.api` without a session.
- Anyone with direct access to your database can change entries.

## Account events

```ts
adminPanel({ auditLog: { accountEvents: true } });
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

## Reacting to entries

Pass `onEntry` to run your own server code after an entry is saved — for example, to notify a user when an admin disables their two-factor authentication, alert Slack on repeated failed sign-ins, or forward entries to a log drain or webhook. The panel itself still sends no emails or network requests.

```ts
adminPanel({
  auditLog: {
    accountEvents: true,
    onEntry: async (entry, { context }) => {
      if (
        entry.action === "user.disable-two-factor" &&
        entry.status === "success" &&
        entry.targetLabel
      ) {
        await sendEmail({
          to: entry.targetLabel,
          subject: "Two-factor authentication was disabled on your account",
          text: `An administrator (${entry.actorLabel}) turned off 2FA on your account.`,
        });
      }

      if (entry.action === "account.sign-in-failed" && entry.attempts === 10) {
        await notifySlack(
          `10 failed sign-ins in the last hour for ${entry.targetLabel ?? "unknown account"}`
        );
      }
    },
  },
});
```

`entry` has the persisted fields (`id`, `createdAt`, `lastAt`, `category`, `action`, `status`, `errorCode`, `actorId`, `actorLabel`, `targetType`, `targetId`, `targetLabel`, `ipAddress`, `userAgent`, `attempts`) with `details` already parsed as `Record<string, unknown> | null`. The second argument `{ context }` gives you Better Auth's `AuthContext` if you need to look up extra data.

Good to know:

- For admin actions, `onEntry` runs once after the action finishes (`status` is `"success"` or `"failed"`), never for the initial `"started"` row.
- For failed sign-ins merged into the same hourly row, `onEntry` runs on each attempt with the updated `attempts` count.
- Errors thrown or rejected by `onEntry` are logged on the server and never fail or alter the admin's or user's request, even when `ignoreErrors: false`.
- `onEntry` runs through Better Auth's [background tasks](https://better-auth.com/docs/reference/options) when configured (such as `waitUntil` on Cloudflare Workers or serverless hosts), so slow email or webhook calls do not delay responses.
- If `auditLog` is disabled (`enabled: false`), `onEntry` does not run.
