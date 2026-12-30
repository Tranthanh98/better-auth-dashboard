## ADDED Requirements

### Requirement: Opt-In Audit Log
The plugin SHALL record admin actions only when the `auditLog` option is on, and SHALL need no database change when it is off.

#### Scenario: Default setup
- **WHEN** an app uses `adminDashboard()` without `auditLog`
- **THEN** the plugin adds no table and the dashboard shows no audit log

#### Scenario: Turned on
- **WHEN** an app sets `auditLog: true` and runs Better Auth's migration
- **THEN** the `adminAuditLog` table exists and admin actions are recorded

### Requirement: Recorded Actions
The plugin SHALL record every change a dashboard admin requests through the admin plugin's or the dashboard's HTTP endpoints, with the action, actor, target, time, result, IP address and user agent.

#### Scenario: Successful action
- **WHEN** an admin bans a user with a reason
- **THEN** a `user.ban` entry names the admin, the user and the reason, with status `success`

#### Scenario: Action not allowed
- **WHEN** an admin with a limited role tries to delete a user and is rejected
- **THEN** a `user.delete` entry is recorded with status `failed`

#### Scenario: Deleted target
- **WHEN** an admin deletes a user
- **THEN** the entry still shows the user's email after the deletion

#### Scenario: Impersonation
- **WHEN** an admin starts and then stops impersonating a user
- **THEN** both entries name the admin as the actor

#### Scenario: Caller is not an admin
- **WHEN** a visitor or regular user calls an admin endpoint
- **THEN** the request is rejected as before and nothing is recorded

### Requirement: Log Failures
The plugin SHALL write an entry before the action runs. If that fails, it SHALL log an error on the server and continue by default, or reject the action when `ignoreErrors` is `false`.

#### Scenario: Log unavailable by default
- **WHEN** the entry cannot be written, for example because the table is missing
- **THEN** the action completes and the server logs an error

#### Scenario: Log unavailable in strict mode
- **WHEN** the entry cannot be written and `ignoreErrors` is `false`
- **THEN** the action is rejected with `AUDIT_LOG_UNAVAILABLE` and nothing changes

#### Scenario: Interrupted action
- **WHEN** the server stops after the entry is written but before the result is saved
- **THEN** the entry remains and the dashboard shows its result as unknown

### Requirement: No Secrets in the Log
The plugin SHALL store only the details listed for each action, and SHALL NOT store passwords, tokens or complete request bodies.

#### Scenario: Password change
- **WHEN** an admin sets a user's password
- **THEN** the entry records who did it and for whom, and contains no password

#### Scenario: Profile change
- **WHEN** an admin changes a user's custom fields
- **THEN** the entry contains the names of the changed fields and not their values

### Requirement: Reading the Log
The plugin SHALL let admins with a role in `viewerRoles`, or an ID in `adminUserIds`, view, filter and export the log. No endpoint SHALL change or delete entries.

#### Scenario: Filter
- **WHEN** a viewer filters by actor and date
- **THEN** only matching entries are shown, newest first, with a correct total

#### Scenario: Admin without a viewer role
- **WHEN** a dashboard admin without a viewer role requests the log
- **THEN** the response is 403 and the dashboard does not show the page

#### Scenario: Export
- **WHEN** a viewer exports the log
- **THEN** a CSV file with the filtered entries is downloaded, cells that start a formula are escaped, and the export is recorded

### Requirement: Retention
The plugin SHALL keep entries forever by default, and SHALL hide and eventually delete entries older than `retentionDays` when it is set.

#### Scenario: Expired entry
- **WHEN** `retentionDays` is 90 and an entry is 91 days old
- **THEN** it is not shown or exported, and later admin activity deletes it

#### Scenario: Cleanup fails
- **WHEN** deleting expired entries fails
- **THEN** the admin action that triggered it still succeeds
