## ADDED Requirements

### Requirement: Overview Charts
The home page SHALL chart new users, total users and new organizations over 7, 30 or 90 days without requiring a database change.

#### Scenario: Change the range
- **WHEN** an admin selects 90 days
- **THEN** the chart and the figures that depend on the range all use the last 90 days

#### Scenario: Read without a pointer
- **WHEN** an admin chooses the table view
- **THEN** the same values are listed as text

### Requirement: Honest Figures
The dashboard SHALL NOT show sample data as real, and SHALL say when a figure is based on part of the data.

#### Scenario: New app
- **WHEN** the app has no users besides the admin
- **THEN** the panels show real zeros or an empty message

#### Scenario: Too many sessions
- **WHEN** there are more active sessions than the limit
- **THEN** the panel says that it shows a sample

### Requirement: Needs Attention
The home page SHALL list only conditions that are present, that the admin may see and that they can act on, each with a link to the matching records.

#### Scenario: Admin without two-factor
- **WHEN** the app uses the two-factor plugin and an admin has not turned it on
- **THEN** the list shows how many admins that applies to and links to them

#### Scenario: Audit log not allowed
- **WHEN** an admin may not read the audit log
- **THEN** failed admin actions are not mentioned

#### Scenario: Nothing to do
- **WHEN** no condition is present
- **THEN** the panel says that nothing needs attention
