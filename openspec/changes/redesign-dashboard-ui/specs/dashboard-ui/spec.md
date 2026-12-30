## ADDED Requirements

### Requirement: Theme Options
The plugin SHALL let apps set the accent color, logo, corner radius and default color mode, and SHALL reject invalid values when it is created.

#### Scenario: Custom accent
- **WHEN** an app sets `theme.accent` to a valid hex color
- **THEN** charts, primary buttons, the active menu item and focus outlines use it on every page

#### Scenario: Invalid value
- **WHEN** an app sets `theme.accent` to text that is not a hex color
- **THEN** creating the plugin fails with an error that names the option

#### Scenario: No theme
- **WHEN** an app does not set `theme`
- **THEN** the dashboard uses the default look

### Requirement: Color Mode
The dashboard SHALL support light and dark mode, follow the configured default on the first visit and remember the admin's choice.

#### Scenario: First visit
- **WHEN** an admin whose system uses dark mode opens the dashboard for the first time with default options
- **THEN** it opens in dark mode

#### Scenario: Choice remembered
- **WHEN** an admin switches the mode and reloads the page
- **THEN** the chosen mode is used

### Requirement: Quick Search
The dashboard SHALL offer a search for users, organizations and pages from every page, by button and keyboard shortcut.

#### Scenario: Find a user
- **WHEN** an admin presses `⌘K` or `Ctrl K`, types part of an email and chooses the result
- **THEN** that user's page opens

#### Scenario: Organizations not available
- **WHEN** the app does not use the organization plugin
- **THEN** the search returns users and pages only

### Requirement: Confirm Destructive Actions
The dashboard SHALL ask for confirmation, naming the target, before it bans, deletes or signs out a user, removes a member or deletes an organization.

#### Scenario: Ban with a reason
- **WHEN** an admin confirms a ban and enters a reason
- **THEN** the user is banned and the reason is saved with the ban

#### Scenario: Cancel
- **WHEN** an admin closes the confirmation
- **THEN** nothing changes

### Requirement: Impersonation Banner
The dashboard SHALL show who is being impersonated and a way to stop when it is opened during impersonation.

#### Scenario: Stop impersonating
- **WHEN** an admin who impersonates a user opens the dashboard and chooses to stop
- **THEN** the admin's own session is restored and the dashboard opens

### Requirement: Accessible Interface
The dashboard SHALL be usable by keyboard and on a 390 px wide screen, and text SHALL have a contrast of at least 4.5:1 in both modes with the default theme.

#### Scenario: Keyboard only
- **WHEN** an admin uses only the keyboard
- **THEN** they can find a user, open the page and complete a confirmation, with focus always visible
