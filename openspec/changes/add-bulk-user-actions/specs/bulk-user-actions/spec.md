## ADDED Requirements

### Requirement: Select Several Users
The users page SHALL let admins select up to 100 users across pages, except themselves.

#### Scenario: Changing the filter
- **WHEN** an admin changes the search or filter
- **THEN** the selection is cleared

### Requirement: Act on Selected Users
Admins SHALL be able to ban, unban, sign out and delete the selected users, limited by the same permissions and protections as for one user.

#### Scenario: Protected user
- **WHEN** the selection contains a user with more permissions than the admin
- **THEN** that user is unchanged and listed with the reason, and the others are processed

#### Scenario: Delete
- **WHEN** an admin wants to delete the selected users
- **THEN** they must type the number of users first

#### Scenario: Rate limit
- **WHEN** the server refuses a request because there were too many
- **THEN** the dashboard waits as long as the server asks and continues

#### Scenario: Stop
- **WHEN** an admin stops a running action
- **THEN** no further user is changed, and the unprocessed users stay selected

### Requirement: Export Users
Admins who can list users SHALL be able to export the users that match the current search and filter as CSV.

#### Scenario: Hidden field
- **WHEN** an additional field has `returned: false`
- **THEN** the file contains neither its name nor its values

#### Scenario: Formula in a name
- **WHEN** a user's name starts with `=`
- **THEN** a spreadsheet shows it as text

#### Scenario: Recorded
- **WHEN** an admin exports users
- **THEN** the audit log shows who did it, how many rows, and with which filter
