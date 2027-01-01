## ADDED Requirements

### Requirement: Audit log entry callback option
The `auditLog` option SHALL accept an optional `onEntry` server callback (`(entry, ctx) => void | Promise<void>`) that runs after each audit log entry is persisted.

#### Scenario: Invalid `onEntry` value fails at startup
- **WHEN** `adminPanel({ auditLog: { onEntry: "not-a-function" as any } })` or `adminPanel({ auditLog: { enabled: false, onEntry: 123 as any } })` is configured
- **THEN** plugin initialization SHALL throw a `BetterAuthError` stating that `auditLog.onEntry` must be a function

#### Scenario: Disabled audit log does not invoke `onEntry`
- **WHEN** `adminPanel({ auditLog: { enabled: false, onEntry } })` is configured and an admin performs an action
- **THEN** `onEntry` SHALL NOT be called

### Requirement: Admin action entry delivery
When `auditLog.onEntry` is configured, it SHALL be called once after each recorded admin action finishes and its audit log row is updated to `"success"` or `"failed"`, and SHALL NOT be called for the initial `"started"` write.

#### Scenario: Successful admin action including post-action result fields
- **WHEN** an admin disables two-factor authentication for a user or creates a new user
- **THEN** `onEntry` SHALL be called once with `category: "admin"`, `status: "success"`, `errorCode: null`, the persisted `id`, `actorId`, `actorLabel`, merged `targetType`/`targetId`/`targetLabel` (including values populated by `describeResult`), parsed `details` (`Record<string, unknown> | null`), `Date` instances for `createdAt` and `lastAt`, `attempts: 1`, and `{ context }`

#### Scenario: Failed admin action
- **WHEN** an admin attempts a recorded action that fails with an `APIError`
- **THEN** `onEntry` SHALL be called once with `status: "failed"` and the persisted `errorCode`

#### Scenario: Unrecorded or failed-to-persist action does not call `onEntry`
- **WHEN** a non-admin calls an admin endpoint or writing/updating the audit log row fails
- **THEN** `onEntry` SHALL NOT be called

### Requirement: Account event and failed sign-in entry delivery
When both `auditLog.accountEvents` and `auditLog.onEntry` are enabled, `onEntry` SHALL be called after each persisted account event and after each created or incremented failed sign-in entry.

#### Scenario: Account event recorded
- **WHEN** a user signs up, signs in, changes password, or changes two-factor settings
- **THEN** `onEntry` SHALL be called with `category: "account"`, `status: "success"`, parsed `details`, and the user's `actorId`/`actorLabel`/`targetId`/`targetLabel`

#### Scenario: Repeated failed sign-in attempts expose updated count
- **WHEN** a user fails password sign-in multiple times within the same hour
- **THEN** `onEntry` SHALL be called for each failed attempt with `action: "account.sign-in-failed"`, `status: "failed"`, and the persisted `attempts` count (`1`, then `2`, etc.)

### Requirement: Callback error isolation and background execution
Errors thrown or rejected by `auditLog.onEntry` SHALL NEVER fail or alter the underlying admin or user request, and admin-action invocations SHALL use Better Auth's `context.runInBackgroundOrAwait(...)`.

#### Scenario: Synchronous throw or async rejection with `ignoreErrors: false`
- **WHEN** `auditLog` is configured with `ignoreErrors: false` and `onEntry` throws synchronously or returns a rejected promise
- **THEN** the admin or user request SHALL still succeed normally, the audit log entry SHALL remain persisted, and the error SHALL be logged via `context.logger.error`

#### Scenario: Background task handler integration
- **WHEN** the Better Auth app configures `advanced.backgroundTasks.handler`
- **THEN** admin-action `onEntry` execution SHALL be passed to that background handler instead of blocking the response
