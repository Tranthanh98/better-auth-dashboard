## ADDED Requirements

### Requirement: Sign-In Security Status
The user page SHALL show the two-factor status and the passkeys of a user when the app uses the matching plugin, without anything that helps to sign in as the user.

#### Scenario: Plugins in use
- **WHEN** an admin opens a user with two-factor authentication and one passkey
- **THEN** both are shown, and the response contains no secret, backup code, public key or credential ID

#### Scenario: Plugins not in use
- **WHEN** the app uses neither plugin
- **THEN** the section is not shown

### Requirement: Turn Off Two-Factor Authentication
An admin who may set passwords SHALL be able to turn off two-factor authentication of a user.

#### Scenario: Lost phone
- **WHEN** an admin turns it off for a user
- **THEN** the user can sign in without a second step, and the secret and backup codes are deleted

#### Scenario: Set up again
- **WHEN** the user later turns it on again
- **THEN** devices that were trusted before need the second step, if verification values are in the database and not hashed

### Requirement: Unlock Two-Factor Authentication
An admin who may set passwords SHALL be able to end the lock after too many wrong codes, without turning two-factor authentication off.

#### Scenario: Locked user
- **WHEN** an admin unlocks a user
- **THEN** the user can enter a correct code at once

### Requirement: Delete Passkeys
An admin who may set passwords SHALL be able to delete a passkey of a user.

#### Scenario: Passkey of someone else
- **WHEN** a request names a passkey that belongs to a different user
- **THEN** it is refused and nothing is deleted

### Requirement: Protected Security Actions
These actions SHALL be recorded in the audit log and refused on users with more permissions and on the admin's own account.

#### Scenario: Own account
- **WHEN** an admin tries to turn off their own two-factor authentication in the dashboard
- **THEN** the request is refused
