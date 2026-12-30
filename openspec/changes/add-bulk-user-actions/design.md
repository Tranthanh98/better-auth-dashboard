## Context

Checked in better-auth 1.7.32:
- `/admin/ban-user`, `/admin/unban-user`, `/admin/revoke-user-sessions` and `/admin/remove-user` each act on one user. They check the permission, run the app's database hooks, and carry the dashboard's role guard and audit log.
- Rate limiting is on in production: 100 requests in 10 seconds for each path and IP address by default. A refused request gets status 429 with the seconds to wait in `X-Retry-After`.

## Decisions

### 1. The browser calls the existing endpoints, one user after another
There is no bulk endpoint. Permissions, protection of higher roles, hooks and one audit entry per user work without new security code. A long request cannot time out on serverless hosts, and progress and stopping come for free. It is slower than one request, which is fine for 100 users.

- On 429, wait for `X-Retry-After` seconds (10 if it is missing) and repeat that user. After three refusals in a row, stop.
- After 401, or when the network fails, stop. The remaining users stay selected.
- Any other error belongs to that user: record it and go on.
- Closing the page stops the work. The browser asks before leaving while it runs.

### 2. Selection
- A checkbox in each row and one in the header for the current page. The rest of the row still opens the user.
- The selection stays when changing page or sorting, and is cleared when the search or filter changes, so nobody acts on users that they no longer see in the list.
- At most 100. When it is full, the other checkboxes are disabled with an explanation.
- The admin's own account cannot be selected.
- Checkboxes appear only with the plugin, and only for admins with at least one of the permissions below.

### 3. Actions
A bar above the table shows "12 selected", the actions and "Clear".

| Action | Needs | Dialog |
| --- | --- | --- |
| Ban | `user: ["ban"]` | The same reason and duration as for one user |
| Unban | `user: ["ban"]` | Confirm |
| Sign out everywhere | `session: ["revoke"]` | Confirm |
| Delete | `user: ["delete"]` | Type the number of users to confirm |

Every dialog lists the emails (scrolls when long). While it runs, the dialog shows "34 of 100" and "Stop". At the end it shows how many succeeded and each failure with its reason. Only the failed and unprocessed users stay selected, so trying again is one click.

Users who already have the wanted state are not skipped: the list may be old, and the endpoints accept it. Banning them again changes the reason and end date, which the dialog says when some are already banned.

### 4. Export
`GET /admin-dashboard/users/export` takes `search`, `status`, `sortBy` and `sortDirection` like the list, and needs `user: ["list"]`: the same data can be read page by page.

- Columns: `id, name, email, emailVerified, role, banned, banReason, banExpires, createdAt, updatedAt`, then the visible additional fields in the order of their definition. A field whose name equals a standard column is left out. Fields with `returned: false` are never included.
- Dates are ISO texts; lists and JSON are JSON.
- The response has the form of the audit log export: `{ csv, rows, isTruncated }`. The CSV helper, including the protection against spreadsheet formulas, moves to `csv.ts`, and the client's download function to `lib/`. Both exports use them.
- The page says when only the first 10,000 were exported.
- Audit log: `user.export`, with the number of rows, the search text and the status, never the content.

## Risks / Trade-offs

- **An admin exports personal data** → they can already read it; now it is recorded
- **The browser is closed halfway** → finished users stay changed, and the audit log shows which

## Open Questions

- None
