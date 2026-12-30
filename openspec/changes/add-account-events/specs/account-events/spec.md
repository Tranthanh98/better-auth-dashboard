## ADDED Requirements

### Requirement: Opt-In Account Events
The audit log SHALL record account events only when the app turns on `accountEvents`.

#### Scenario: Audit log without account events
- **WHEN** an app sets `auditLog: true` and a user signs in
- **THEN** no entry is written for the sign-in

#### Scenario: Turned on
- **WHEN** an app turns on `accountEvents` and a user changes their password
- **THEN** the log shows the time, user, IP address and browser, but no password

### Requirement: Completed Sign-Ins
The log and the analytics SHALL count a sign-in only when the request ends with a new session.

#### Scenario: Two-factor authentication
- **WHEN** a user enters the right password but not the second factor
- **THEN** no successful sign-in is recorded or counted

#### Scenario: Second factor passed
- **WHEN** the user then enters the right code
- **THEN** exactly one sign-in is recorded and counted

### Requirement: Limited Failed Sign-Ins
Repeated failed sign-ins SHALL be combined into one entry per account and hour, and into one entry per hour for all unknown accounts.

#### Scenario: Attack on one account
- **WHEN** 1,000 sign-ins to an account fail within one clock hour, many at the same time
- **THEN** the log has one entry with 1,000 attempts

#### Scenario: Unknown accounts
- **WHEN** someone tries many email addresses that have no account
- **THEN** one entry per hour counts them, and the addresses are not stored

### Requirement: No Effect on Users
A failure to record an account event SHALL NOT change the result of the user's request.

#### Scenario: Log unavailable
- **WHEN** the audit log table is missing and a user signs in
- **THEN** the sign-in succeeds and the server logs an error, even with `ignoreErrors: false`

### Requirement: Separate Retention
Account events SHALL be deleted after 90 days unless the app sets another period, without affecting admin actions.

#### Scenario: Old sign-in
- **WHEN** a sign-in is older than the period
- **THEN** it is no longer shown, while admin actions of the same age are

### Requirement: Reading Account Events
Admins who can read the audit log SHALL be able to see admin actions and account events separately, for the whole app and for one user.

#### Scenario: Many failed sign-ins
- **WHEN** an account has at least 10 failed sign-ins in 24 hours
- **THEN** the overview lists it under "Needs attention" and links to the entries
