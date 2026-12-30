## ADDED Requirements

### Requirement: Define Actions
An app SHALL be able to add its own actions for users and organizations with the `actions` option.

#### Scenario: No actions
- **WHEN** an app does not use the option
- **THEN** no page mentions actions and no extra request is made

#### Scenario: Invalid definition
- **WHEN** two user actions have the same `id`
- **THEN** the app stops at the start and the error names the `id`

#### Scenario: Typed input
- **WHEN** an action has a number field `amount`
- **THEN** `input.amount` is a `number` in TypeScript, and a name that is not a field is an error

### Requirement: Permission to Run
The server SHALL run an action only for admins with one of its roles, and for users in `adminUserIds`.

#### Scenario: Role without permission
- **WHEN** a support admin sends a request for an action with the default roles
- **THEN** it is refused with the same answer as for an unknown action, and the function is not called

#### Scenario: Protected user
- **WHEN** an admin runs an action on a user who has permissions that the admin lacks
- **THEN** it is refused and the function is not called

#### Scenario: Getting an action through a role
- **WHEN** an admin who may not run an action assigns a role that may
- **THEN** the assignment is refused

### Requirement: Availability
An action SHALL be offered only for targets for which its `isAvailable` returns true.

#### Scenario: No longer available
- **WHEN** an action became unavailable after the page was opened
- **THEN** running it is refused and the function is not called

#### Scenario: Error in the check
- **WHEN** `isAvailable` throws
- **THEN** that action is hidden, the error is in the server log, and the rest of the page works

### Requirement: Checked Input
The server SHALL check the input against the fields of the action before it runs.

#### Scenario: Wrong type
- **WHEN** a request sends a text for a number field
- **THEN** it is refused, the message names the field, and the function is not called

#### Scenario: Unknown field
- **WHEN** a request contains a name that is not a field of the action
- **THEN** it is refused

### Requirement: Results and Errors
Admins SHALL see the result of an action, and SHALL NOT see details of unexpected errors.

#### Scenario: Expected problem
- **WHEN** the function returns `{ error: "This user has no payment to refund" }`
- **THEN** the dialog stays open with that text and the typed values

#### Scenario: Unexpected error
- **WHEN** the function throws
- **THEN** the admin sees a general message and the real error is only in the server log

#### Scenario: Success
- **WHEN** the function returns a message
- **THEN** the message is shown and the page shows the current data

### Requirement: Repeated Runs
Every run SHALL have an ID that stays the same when an admin tries again from the same dialog.

#### Scenario: Trying again after a timeout
- **WHEN** a run fails without an answer and the admin tries again
- **THEN** the function receives the same `runId`

### Requirement: Recorded Runs
With the audit log on, every run SHALL be recorded with the admin, the target, the action and its result.

#### Scenario: Values
- **WHEN** an action has the fields `amount` with `audit: true` and `note` without it
- **THEN** the entry contains the value of `amount` and only the name of `note`

#### Scenario: Refused run
- **WHEN** an admin without a role of the action tries to run it
- **THEN** a failed entry is recorded
