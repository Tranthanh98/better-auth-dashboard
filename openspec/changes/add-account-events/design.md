## Context

A spike against better-auth 1.7.32 showed:
- A failed sign-in reaches `after` hooks as `INVALID_EMAIL_OR_PASSWORD`, the same for a wrong password and an unknown email. There is no session, and the email is only in the request.
- With two-factor authentication, the password step creates a session, runs the session database hooks, and then deletes the session in the two-factor plugin's `after` hook. A log based on session creation would report a sign-in by someone who never passed the second step. The analytics have this fault today: the counter went from 2 to 3 without a completed sign-in.
- `newSession` is only reliable after the two-factor plugin's hook, and hooks run in the order of the app's plugins.

## Goals / Non-Goals

- Goals: answer "what happened to this account?", a size limit that holds under attack, no effect on sign-ins
- Non-Goals: intrusion detection, a general event system

## Decisions

### 1. Opt-in within the audit log
`accountEvents?: boolean | { successfulSignIns?: boolean; retentionDays?: number }`, default `false`. An app that wants to log admins should not start storing the behavior of all its users by accident.

| Option | Default | |
| --- | --- | --- |
| `successfulSignIns` | `true` | `false` keeps only failed ones, for apps with many sign-ins |
| `retentionDays` | `90` | Separate from the retention of admin actions |

### 2. Events

| Action | Details |
| --- | --- |
| `account.sign-in` | method, such as `email`, `google` or `passkey` |
| `account.sign-in-failed` | method, number of attempts |
| `account.sign-up` | method |
| `account.change-password`, `account.reset-password` | none |
| `account.change-email` | old and new address |
| `account.link`, `account.unlink` | provider |
| `account.enable-two-factor`, `account.disable-two-factor` | none |
| `account.add-passkey`, `account.delete-passkey` | none |
| `account.delete` | none |

Passwords, codes and tokens are never stored. The user is both actor and target, so the existing filters work. Events while an admin impersonates the user carry `impersonatedBy`.

### 3. Record when the request is finished
Events are recorded after every other plugin's hook, wherever the app placed `adminDashboard()`. A sign-in counts only if the request ends with a new session, so the password step of a two-factor sign-in does not. Wrong two-factor codes count as failed sign-ins of that account. Analytics use the same rule.

### 4. Failed sign-ins have a fixed limit
Anyone can cause these, so they must not create a row each.
- **Known account:** one row per account and hour, with the number of attempts, and the latest IP address and browser.
- **Unknown account:** one row per hour for all of them together, with the number of attempts. What was typed is not stored: people sometimes type their password in the email field.

The most that an attack can add is one row per existing account and hour, plus 24 a day. Counting uses a unique key and an atomic increment, as in the analytics, so parallel attempts are not lost.
- Alternative: one row per IP address. Rejected because an attacker can use very many.
- Alternative: one row per attempt with a cap. Rejected because an attacker could fill the cap to hide.

### 5. New columns

| Field | Purpose |
| --- | --- |
| `category` | `admin` or `account`, for filters, retention and the count of failed admin actions |
| `attempts` | how often it happened |
| `lastAt` | time of the latest attempt |
| `mergeKey` | unique; the account and hour for failed sign-ins, a random value for all other entries, because some databases allow only one empty value in a unique column |

### 6. Never in the way of users
Recording an event cannot fail or change a sign-in, even with `ignoreErrors: false`, which stays about admin actions. Errors go to the server log. Where the app has set up Better Auth's background tasks, recording does not delay the response. Known and unknown accounts take the same steps, so the response time does not tell whether an account exists.

### 7. What admins see
- Audit Log page: "Admin actions" and "Account events", with admin actions first.
- User page: the History tab shows both, with the same filter.
- "Needs attention": accounts with at least 10 failed sign-ins in 24 hours. It opens the filtered log.
- Reading still needs a role in `viewerRoles`.

## Risks / Trade-offs

- **More personal data:** times, IP addresses and browsers of all users → off by default, 90 days, documented for the privacy policy
- **Large apps write a row per sign-in** → `successfulSignIns: false`, and the cost is measured before release
- **Entries outlive a deleted user** → at most for `retentionDays`, documented
- **Plugins with their own sign-in endpoints** → recognized by the new session, with the endpoint's name as the method
- **Failed attempts through unknown plugins are missed** → documented list of supported methods

## Open Questions

- None
