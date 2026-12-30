## ADDED Requirements

### Requirement: First Admin Setup
The dashboard SHALL let a signed-in user become the first admin with a code from the server's log, as long as the app has no admin.

#### Scenario: New app
- **WHEN** a user of an app without admins opens the dashboard, asks for a code and enters the one from the server's log
- **THEN** they become admin and the dashboard opens

#### Scenario: Opening the page
- **WHEN** a user opens the page but does not ask for a code
- **THEN** nothing is written to the log

### Requirement: Setup Ends With the First Admin
The setup SHALL NOT be available when a user has an admin role, even if that user is banned, when `adminUserIds` is set, or when `firstAdminSetup` is `false`.

#### Scenario: App with an admin
- **WHEN** a regular user opens the dashboard of an app that has an admin
- **THEN** they see "Access denied"

#### Scenario: Admin added in the meantime
- **WHEN** a user has a valid code and someone else becomes admin before it is entered
- **THEN** the code is refused

### Requirement: Limited Codes
A code SHALL work once, for 15 minutes, and only for the account that asked for it, and SHALL NOT be returned to the browser.

#### Scenario: Code of another account
- **WHEN** a user enters a code that was written for a different account
- **THEN** it is refused and their role does not change

#### Scenario: Guessing
- **WHEN** a user enters 5 wrong codes
- **THEN** the current code stops working

#### Scenario: Repeated requests
- **WHEN** a user asks for codes several times within a minute
- **THEN** the log gets only one
