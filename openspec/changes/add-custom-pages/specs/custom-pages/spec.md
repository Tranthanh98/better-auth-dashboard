## ADDED Requirements

### Requirement: Define Pages and Links
An app SHALL be able to add pages and links to the menu with the `pages` option.

#### Scenario: Not used
- **WHEN** an app does not use the option
- **THEN** the menu has only the built-in entries and no extra request is made

#### Scenario: Order
- **WHEN** an app defines a page, a link and another page
- **THEN** the menu shows them in this order after the built-in entries

#### Scenario: Invalid definition
- **WHEN** two pages have the same `id`, or a link has a `javascript:` address
- **THEN** the app stops at the start and the error names the entry

#### Scenario: Typed rows
- **WHEN** a row contains a key that is not in `columns`
- **THEN** TypeScript reports an error

### Requirement: Permission to Open
The server SHALL return a page only to admins with one of its roles, and to users in `adminUserIds`.

#### Scenario: Role without permission
- **WHEN** a support admin requests a page with the default roles
- **THEN** the answer is the same as for an unknown page, the function is not called, and the menu does not show the page

#### Scenario: Getting a page through a role
- **WHEN** an admin who may not open a page assigns a role that may
- **THEN** the assignment is refused

### Requirement: Show Data
A custom page SHALL show the figures and rows that the app's function returns, in the style of the panel.

#### Scenario: Search and pagination
- **WHEN** an admin searches and goes to page 2
- **THEN** the function receives the text and the page number, and the address of the page contains both

#### Scenario: Link to a user
- **WHEN** a cell has a `userId`
- **THEN** it opens the page of that user, and is plain text for admins who may not see users

#### Scenario: No rows
- **WHEN** the function returns no rows
- **THEN** the page says that nothing was found

#### Scenario: Text that looks like a date or HTML
- **WHEN** a cell is the text `2026-01-31T10:00:00.000Z` or `<b>Hi</b>`
- **THEN** exactly that text is shown

### Requirement: Safe Results
The server SHALL send only values that belong to the page, and SHALL NOT show details of unexpected errors.

#### Scenario: Extra fields
- **WHEN** a row contains a field that is not in `columns`
- **THEN** it is not part of the response

#### Scenario: Unsafe link
- **WHEN** a cell has the address `javascript:alert(1)`
- **THEN** the cell is empty and the server log names the column

#### Scenario: Unexpected error
- **WHEN** the function throws
- **THEN** the page shows a general message with a button to try again, and the error is only in the server log

#### Scenario: Expected problem
- **WHEN** the function returns `{ error: "Stripe is not connected" }`
- **THEN** the page shows that text
