## Context

- The dashboard follows the admin plugin: roles in `adminRoles`, or IDs in `adminUserIds`.
- Better Auth's logger shows warnings by default, but hides `info` messages. Apps can turn it off.
- Better Auth can store short-lived values in its `verification` table or in secondary storage, on every supported database.

## Goals / Non-Goals

- Goals: from install to an open dashboard without touching the database, on every framework
- Goals: only someone who can read the server's log can become admin
- Non-Goals: account recovery

## Decisions

### 1. Prove access to the server with a code from its log
Whoever can read the server's log runs the app. A stranger who signs up first cannot.
- Alternative: the first user to sign up or open the dashboard becomes admin. Rejected: on a public app that may be anyone.
- Alternative: a command. Rejected for the reasons in the proposal.
- Alternative: an option with the admin's email. Rejected: apps that do not verify emails would hand the role to whoever signs up with that address first.

### 2. When it is offered
All of these must be true, and the server checks them again when the code is entered:
- `firstAdminSetup` is not `false`.
- `adminUserIds` is empty.
- No user has a role in `adminRoles`. Banned admins count as admins, so banning the only one does not open the setup again.
- The visitor is signed in, not banned, and not impersonated.

### 3. The code
- Random, at least 80 bits, and written in groups that are easy to copy.
- Works only for the account that asked for it, once, for 15 minutes. Only a hash is stored.
- Not derived from the app's secret: a code from an old log would work again, and anyone could compute it in an app that still uses the default secret.
- After 5 wrong attempts a new code is needed, which still takes the minute of decision 4.

### 4. Asking for a code is a separate step
Opening the page logs nothing. The person clicks "Write a code to the server log". One account gets at most one code per minute, so visitors cannot flood the log. The entry is a warning with the account's email, the code and how long it works.

### 5. The role
`admin` if it is in `adminRoles`, otherwise the first role in that list. The page names the role before it is given. Other roles of the user are kept, except the default role, which adds nothing.

### 6. Afterwards
The dashboard opens at once. With the audit log on, an entry records who became the first admin.

### 7. If no code appears
The page says that the log may be turned off and links to the SQL command in the README.

## Risks / Trade-offs

- **Anyone signed in learns that the app has no admin yet** → they cannot use it, and it ends with the first admin
- **People who can read the log but should not be admins**, such as users of a shared log service → only until the first admin exists; the option turns it off
- **Two people finish at the same moment** → both had a code from the log, so both are trusted
- **Apps with many users** → the search for an admin runs only for signed-in visitors without access, and stops at the first match

## Open Questions

- None
