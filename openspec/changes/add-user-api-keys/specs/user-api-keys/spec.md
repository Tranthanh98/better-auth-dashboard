## ADDED Requirements

### Requirement: View API keys of a user
The user page SHALL list the user's API keys when the app uses the `apiKey()` plugin. The server SHALL NOT send the key, its hash or its metadata.

#### Scenario: App uses the plugin
- **WHEN** an admin who can list users opens the page of a user with keys
- **THEN** the page SHALL show name, first characters, status, and the dates of creation, last use and expiry

#### Scenario: App does not use the plugin
- **WHEN** the app does not use the `apiKey()` plugin
- **THEN** the page SHALL NOT show the section

#### Scenario: Keys cannot be loaded
- **WHEN** loading the keys fails
- **THEN** the section SHALL show an error with a retry button, and the rest of the page SHALL work

### Requirement: Stop API keys of a user
Admins with the `session: ["revoke"]` permission SHALL be able to disable, enable and delete a user's keys. Changes SHALL take effect in every storage mode of the plugin.

#### Scenario: Disable a key
- **WHEN** an admin disables a key that is stored in secondary storage
- **THEN** verifying the key SHALL fail until it is enabled again

#### Scenario: Delete a key of a banned user
- **WHEN** an admin confirms deleting a key of a banned user
- **THEN** the key SHALL be deleted and verifying it SHALL fail

#### Scenario: Key cannot be changed everywhere
- **WHEN** a copy of the key stays active after the change
- **THEN** the server SHALL answer with 409 instead of success

#### Scenario: Key of another user
- **WHEN** a request names a key that does not belong to the given user
- **THEN** the server SHALL answer with 404 and change nothing

#### Scenario: Missing permission or higher role
- **WHEN** the admin lacks the permission, or the user has more permissions than the admin while `protectHigherRoles` is on
- **THEN** the server SHALL answer with 403 and change nothing

### Requirement: Active keys of banned users
The page of a banned user SHALL point out that active API keys keep working.

#### Scenario: Banned user with an active key
- **WHEN** an admin opens the page of a banned user who has an enabled key
- **THEN** the section SHALL show a notice that the key still works

### Requirement: Audit API key changes
When the audit log is on, disabling, enabling and deleting a key SHALL be recorded with the key's name and first characters only.

#### Scenario: Key deleted
- **WHEN** an admin deletes a key
- **THEN** the audit log SHALL contain `user.delete-api-key` with the admin and the user
