## Context

This is the first feature that writes to its own table, so its shape is hard to change after release.

A spike against better-auth 1.7.32 with SQLite confirmed that:
- a plugin's `schema` creates the table and indexes through the normal migration;
- plugin `before` and `after` hooks see every `/admin/*` and `/admin-dashboard/*` call, including rejected ones, with the result in `ctx.context.returned`;
- a value returned by the `before` hook reaches the `after` hook;
- an error in the `before` hook can stop the action: the user was not deleted;
- after impersonation starts, the acting session is still the admin's;
- hooks also run for requests without a session and for server calls without headers.

## Goals / Non-Goals

- Goals: record every admin change, never get in the way of admin work by default, no secrets in the log, no cost for apps that do not use it
- Non-Goals: a general event system, protection against someone with direct database access

## Decisions

### 1. Opt-in
`auditLog?: boolean | AuditLogOptions`, default `false`. "No migration" stays true for the default setup.

| Option | Default | |
| --- | --- | --- |
| `enabled` | `true` | Lets apps switch the log per environment |
| `ignoreErrors` | `true` | See decision 2 |
| `retentionDays` | none | Entries are kept forever |
| `viewerRoles` | `["admin"]` | Who can read the log |

### 2. Record before the action, complete it afterwards
The `before` hook inserts an entry with status `started`. The `after` hook sets it to `success` or `failed`.
- If the insert fails, the action continues without an entry, and the error is written to the app's Better Auth logger. The maintainer chose this default: a broken log must not stop admin work. The Audit Log page also shows an error if the table cannot be read, so a missing table is noticed.
- With `ignoreErrors: false`, the action is rejected with `AUDIT_LOG_UNAVAILABLE` instead, for apps that must not have unrecorded changes.
- If the process stops in between, or the second write fails, the entry stays `started` and the UI shows "Result unknown". The action is not rolled back.
- Alternative: one write after the action. Rejected because a crash or a database error would leave a change with no record.
- Cost: two small writes per admin change. Reads are not recorded.

### 3. Only record dashboard admins
An entry is written only if the caller passes the same check as the dashboard. Otherwise any visitor could fill the table by calling an admin endpoint. An admin whose role does not allow the action is recorded as `failed`.
The check is extracted from the access middleware, so there is one definition of "admin".

### 4. A fixed list of actions, each with its own allowed details
A map from endpoint path to action name (such as `user.ban`), target and details. Request bodies are never copied, because they contain passwords and session tokens.

| Action | Details |
| --- | --- |
| `user.create` | role |
| `user.update` | names of the changed fields; for the role, old and new value |
| `user.set-role` | old and new role |
| `user.ban` | reason, expiry |
| `user.unban`, `user.delete`, `user.set-password` | none |
| `user.impersonate`, `user.stop-impersonating` | none |
| `user.revoke-session`, `user.revoke-sessions` | none |
| `organization.create`, `organization.delete` | none |
| `organization.update` | names of the changed fields |
| `organization.update-member-role` | member, old and new role |
| `organization.remove-member` | member |
| `organization.invite`, `organization.cancel-invitation` | email, role |
| `audit-log.export` | filters |

A test lists every changing endpoint of the admin plugin and the dashboard, and fails if one is missing from the map. That catches new endpoints in later Better Auth versions.

### 5. Table `adminAuditLog`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Better Auth's ID generation |
| `createdAt` | date | indexed |
| `action` | string | |
| `status` | string | `started`, `success`, `failed` |
| `errorCode` | string, optional | for `failed` |
| `actorId` | string, optional | indexed; optional so later changes can record events without an actor |
| `actorLabel` | string, optional | email when it happened |
| `targetType` | string, optional | `user` or `organization` |
| `targetId` | string, optional | indexed |
| `targetLabel` | string, optional | email or organization name when it happened |
| `ipAddress` | string, optional | Better Auth's own IP detection, following the app's settings |
| `userAgent` | string, optional | |
| `details` | string, optional | JSON |

There are no foreign keys: entries must survive the deletion of the user they describe. Labels are copied for the same reason.

### 6. Reading
- `GET /admin-dashboard/audit-log`: filter by action, status, actor, target and date; newest first; at most 100 per page.
- `GET /admin-dashboard/audit-log/export`: the same filters as CSV, at most 10,000 rows, and it says when rows are left out. Cells that a spreadsheet would run as a formula are escaped.
- Both need a role in `viewerRoles` or an ID in `adminUserIds`. Support staff in `adminRoles` do not see the log by default.
- No endpoint changes or deletes entries.

### 7. Retention without a scheduler
The package cannot assume a cron job. With `retentionDays` set, about 1 in 100 recorded actions also deletes expired entries, after the action, and a failure there is only logged. Expired entries are never shown, even before they are deleted.
- Alternative: a timer. Rejected because serverless platforms and Workers do not keep one running.

## Risks / Trade-offs

- **Changes can go unrecorded while the log is broken** → logged as an error on the server; `ignoreErrors: false` prevents it
- **Personal data (emails, IPs) outlives a deleted user** → documented, with `retentionDays` as the control
- **Database admins can edit entries** → documented; tamper-proof storage is out of scope
- **Drift when Better Auth adds admin endpoints** → the completeness test runs on 1.7.0 and the latest 1.x
- **Drizzle and Prisma users must add the table to their schema** → document `npx auth@latest generate`

## Migration Plan

1. Set `auditLog: true`.
2. Run `npx auth@latest migrate`, or `generate` for Drizzle and Prisma.
3. Deploy. Turning it off stops recording and hides the page; the table stays until the owner drops it.

## Open Questions

None. The maintainer confirmed: continue when the log fails by default, keep entries forever by default, and only `admin` can read the log by default.
