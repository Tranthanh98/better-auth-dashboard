## ADDED Requirements

### Requirement: Define Custom Sections
An app SHALL be able to add custom read-only sections to the user and organization pages with the `sections` option using `userSection()` and `organizationSection()`.

#### Scenario: Not used
- **WHEN** an app does not configure `sections`
- **THEN** the user and organization pages show no custom sections and make no extra section requests

#### Scenario: Order preserved
- **WHEN** an app defines multiple `userSection()` entries
- **THEN** visible sections appear on the user page in the order defined

#### Scenario: Invalid definition
- **WHEN** two sections for the same target share an `id`, a section has an empty `label`, an explicit role is not in `adminRoles`, or an `organizationSection()` is defined without the organization plugin
- **THEN** startup fails with a `BetterAuthError` naming the section

#### Scenario: Typed rows
- **WHEN** a `load` function returns a row containing a key not declared in `columns`
- **THEN** TypeScript reports a compile-time error

### Requirement: Permission to View Sections
The server SHALL return a section only to admins with one of its allowed roles (default `["admin"]`) or users in `adminUserIds`, and SHALL treat sections as role powers for `protectHigherRoles`.

#### Scenario: Role without permission
- **WHEN** a support admin opens a user page and a section uses the default `["admin"]` roles
- **THEN** that section's `load` function is not called and the section is omitted from the response

#### Scenario: Direct request for hidden or unknown section
- **WHEN** an admin requests a section by `id` that does not exist or that their role may not view
- **THEN** the server returns `404 SECTION_NOT_FOUND` for both cases without calling `load`

#### Scenario: User section requires listing users
- **WHEN** an admin without `user: ["list"]` permission requests user sections
- **THEN** the server refuses the request with `403`

#### Scenario: Organization section does not require manager role
- **WHEN** a support admin who is not in `organizationManagerRoles` has a role allowed by an `organizationSection()`
- **THEN** the admin can view that section on the organization page

#### Scenario: Role escalation blocked
- **WHEN** `protectHigherRoles` is enabled and an admin who cannot view a section tries to assign a role that can view it
- **THEN** the role assignment is refused

### Requirement: Load and Render Section Data
Each permitted section SHALL run its `load` function with a fresh database record of the target and render its fields and table in the style of the panel.

#### Scenario: Fields and table together
- **WHEN** `load` returns both `fields` and `rows` for a section with `columns`
- **THEN** the panel displays the key-value fields and the table with matching columns

#### Scenario: Hide section dynamically
- **WHEN** `load` returns `null` or `undefined`
- **THEN** the section is omitted from the response and not rendered on the page

#### Scenario: Empty table
- **WHEN** a section declares `columns` and `load` returns an empty `rows` array
- **THEN** the panel shows the configured `empty` text (or `"No entries."` by default)

#### Scenario: Refresh after custom action
- **WHEN** an admin runs a custom action on the user or organization page and it succeeds
- **THEN** the page reloads its custom sections so updated data is shown immediately

#### Scenario: Cell links respect permissions
- **WHEN** a field or table cell contains `{ text, userId }` and the viewing admin cannot list users
- **THEN** the server downgrades that cell to plain text

#### Scenario: Text that looks like a date or HTML
- **WHEN** a field or table cell is `"2026-01-31T10:00:00.000Z"` or `"<b>Hi</b>"`
- **THEN** the UI displays that exact text as plain text

### Requirement: Safe Results and Error Isolation
The server SHALL sanitize section results and isolate failures so one failing section never breaks other sections or the rest of the page.

#### Scenario: Extra fields stripped
- **WHEN** a row includes keys that are not declared in `columns`
- **THEN** those keys are omitted from the response

#### Scenario: Unsafe link dropped
- **WHEN** a field or cell contains `{ text: "Click", href: "javascript:alert(1)" }`
- **THEN** the value is serialized as empty and the server logs a warning naming the section and field or column

#### Scenario: Expected error in one section
- **WHEN** section A returns `{ error: "Billing is unavailable" }` and section B succeeds
- **THEN** section B renders normally and section A shows `"Billing is unavailable"` with a Retry button that reloads section A

#### Scenario: Unexpected error in one section
- **WHEN** section A throws an Error with internal details and section B succeeds
- **THEN** section B renders normally, section A shows `"Could not load this section"` with a Retry button, and the real error is written only to the server log

#### Scenario: Large results capped
- **WHEN** `load` returns more than 24 `fields` or more than 100 `rows`
- **THEN** the server truncates to the limit and logs a warning naming the section
