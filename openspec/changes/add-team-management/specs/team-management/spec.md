## ADDED Requirements

### Requirement: Show Teams
When the app uses teams, the dashboard SHALL show the teams of an organization and the members of each team.

#### Scenario: Teams are not enabled
- **WHEN** the app does not use teams
- **THEN** no page mentions them, and the team endpoints refuse requests

#### Scenario: Admin who cannot list users
- **WHEN** such an admin opens a team
- **THEN** the members have no names or emails

### Requirement: Change Teams
Admins who can manage organizations SHALL be able to create, rename and delete teams without being a member of the organization.

#### Scenario: Maximum number of teams
- **WHEN** the organization has as many teams as the app allows
- **THEN** creating another one is refused with that reason

#### Scenario: Last team
- **WHEN** an admin deletes the only team and the app does not allow that
- **THEN** the team stays, and the admin sees why

#### Scenario: Pending invitation
- **WHEN** a team is deleted that a pending invitation refers to
- **THEN** the invitation stays valid without that team

### Requirement: Change Team Members
Admins who can manage organizations SHALL be able to add members of the organization to a team and remove them.

#### Scenario: Not a member of the organization
- **WHEN** an admin adds the email of somebody outside the organization
- **THEN** it is refused, without revealing whether the account exists

#### Scenario: Full team
- **WHEN** the team has as many members as the app allows
- **THEN** adding another one is refused, and removing somebody frees the place

### Requirement: Rules of the App
Team changes in the dashboard SHALL run the app's organization hooks for teams and be recorded in the audit log.

#### Scenario: Hook refuses
- **WHEN** `beforeAddTeamMember` throws an error
- **THEN** nobody is added, and the admin sees its message
