## ADDED Requirements

### Requirement: Show Additional Fields
The dashboard SHALL show the additional fields of users, organizations and members, except fields with `returned: false`.

#### Scenario: Hidden field
- **WHEN** a field has `returned: false`
- **THEN** neither its name nor its value is in any response of the dashboard

#### Scenario: No additional fields
- **WHEN** the app defines none
- **THEN** no page mentions custom fields

### Requirement: Edit Additional Fields
Admins with permission to update the record SHALL be able to change editable fields, and the server SHALL check every value.

#### Scenario: Wrong type
- **WHEN** a request sets a number field to a text
- **THEN** it is refused, the message names the field, and nothing is saved

#### Scenario: Validator of the app
- **WHEN** the app's validator refuses a value
- **THEN** the admin sees the message of the validator

### Requirement: Read-Only Fields
Fields with `input: false` SHALL be read-only in the dashboard unless the app lists them in `editableFields`.

#### Scenario: Listed field
- **WHEN** an app lists `plan` and an admin changes it
- **THEN** the new value is saved

#### Scenario: Unknown name
- **WHEN** `editableFields` contains a name that is not an additional field
- **THEN** the app stops at the start with an error that names it

### Requirement: Required Fields When Creating
The forms for new users and organizations SHALL ask for editable additional fields.

#### Scenario: Required field without a default
- **WHEN** an admin creates a user and leaves it empty
- **THEN** the form says which field is missing, and no user is created

### Requirement: Recorded Without Values
Changes SHALL be recorded in the audit log with the names of the fields and without their values.

#### Scenario: Changed plan
- **WHEN** an admin changes `plan`
- **THEN** the entry says that `plan` changed, but not its value
