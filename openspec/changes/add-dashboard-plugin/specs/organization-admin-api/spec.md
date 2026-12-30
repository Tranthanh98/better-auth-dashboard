## ADDED Requirements

### Requirement: System-Wide Organization Access
Dashboard admins SHALL be able to list and view every organization, whether or not they are members.

#### Scenario: Admin is not a member
- **WHEN** an admin lists organizations and belongs to none
- **THEN** all organizations are available with their member counts

#### Scenario: Search and pagination
- **WHEN** an admin searches by name or slug and requests a page
- **THEN** the server returns only that page and the total number of matches

#### Scenario: View details
- **WHEN** an admin opens an organization they do not belong to
- **THEN** its details, members and invitations are available
- **AND** the admin's active organization does not change

#### Scenario: Organization plugin disabled
- **WHEN** the app does not use the organization plugin
- **THEN** the dashboard shows how to enable it and the rest of the UI keeps working

### Requirement: Organization Write Authorization
Organization changes SHALL require a role in `organizationManagerRoles`, which defaults to `admin`, or an ID in `adminUserIds`.

#### Scenario: Limited admin role
- **WHEN** a user whose only admin role is `support` tries to delete an organization with default options
- **THEN** the response is 403 and the organization remains

#### Scenario: Invitation IDs for limited roles
- **WHEN** an admin who cannot change organizations lists invitations
- **THEN** invitation IDs are omitted, because an ID works as the invitation link

#### Scenario: Authorized manager
- **WHEN** a user with the `admin` role updates an organization they do not belong to
- **THEN** the change is saved

### Requirement: Organization and Member Management
Authorized managers SHALL be able to update and delete organizations, change member roles, remove members, and create or cancel invitations.

#### Scenario: Delete an organization
- **WHEN** a manager confirms deletion
- **THEN** the organization, its members and its invitations are removed

#### Scenario: Member from another organization
- **WHEN** a request combines an organization ID with a member ID from a different organization
- **THEN** the request is rejected and nothing changes

#### Scenario: Invite a member
- **WHEN** a manager invites an email address with a valid role
- **THEN** a pending invitation is created
- **AND** the app's configured invitation email callback runs

### Requirement: Organization Rules Preserved
Dashboard changes SHALL follow the app's organization plugin configuration, bypassing only the caller's membership check.

#### Scenario: Hook rejects a change
- **WHEN** the app's `beforeDeleteOrganization` hook throws an error
- **THEN** the organization is not deleted and the admin sees the error

#### Scenario: Deletion disabled
- **WHEN** `disableOrganizationDeletion` is enabled
- **THEN** the delete request is rejected

#### Scenario: Last owner
- **WHEN** a manager tries to remove or demote an organization's only owner
- **THEN** the request is rejected

#### Scenario: Duplicate slug
- **WHEN** a manager changes a slug to one already in use
- **THEN** the request is rejected
