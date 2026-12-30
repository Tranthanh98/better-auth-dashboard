## ADDED Requirements

### Requirement: Actions Match Permissions
The dashboard SHALL offer only actions that the admin's role allows in the admin plugin, and the server SHALL check each action regardless of what the dashboard shows.

#### Scenario: Support role
- **WHEN** an admin whose role can list and ban users opens a user
- **THEN** they can ban the user, and see no way to delete them, set a password or impersonate them

#### Scenario: Request without the dashboard
- **WHEN** that admin sends a delete request directly
- **THEN** the server refuses it

### Requirement: Higher Roles Are Protected
The server SHALL refuse an admin's action on a user who has a permission that the admin lacks, unless the app sets `protectHigherRoles` to `false`.

#### Scenario: Password of a full admin
- **WHEN** a support admin with the `set-password` permission sets the password of a full admin
- **THEN** the request is refused and the password does not change

#### Scenario: Admins with the same role
- **WHEN** a full admin acts on another full admin
- **THEN** the result is the same as without this rule

#### Scenario: Shown in the dashboard
- **WHEN** a support admin opens the page of a full admin
- **THEN** the actions they could use on other users are disabled, with the reason

### Requirement: No Raising of Roles
The server SHALL refuse to assign a role with a permission that the admin lacks, for any user and for the admin's own account.

#### Scenario: Make oneself admin
- **WHEN** a support admin with the `set-role` permission gives itself the full admin role
- **THEN** the request is refused and the role does not change

#### Scenario: Create a stronger user
- **WHEN** a support admin with the `create` and `set-role` permissions creates a user with the full admin role
- **THEN** the request is refused and no user is created
