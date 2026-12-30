## ADDED Requirements

### Requirement: Plugin Installation
The package SHALL export an `adminDashboard()` Better Auth plugin from `better-auth-admin/plugin` that needs no framework adapter, API key or database migration.

#### Scenario: Default setup
- **WHEN** an app with base path `/api/auth` adds `adminDashboard()` next to `admin()`
- **THEN** the dashboard is available at `/api/auth/dashboard`

#### Scenario: App without Express
- **WHEN** an app without Express installed imports `better-auth-admin/plugin`
- **THEN** the import succeeds

#### Scenario: Admin plugin missing
- **WHEN** `adminDashboard()` is configured without the Better Auth admin plugin
- **THEN** initialization fails with an error explaining how to add it

### Requirement: Self-Contained UI
The plugin SHALL serve the complete UI from the installed package, without reading files at runtime or contacting third-party services.

#### Scenario: Closed network
- **WHEN** an admin opens the dashboard on a network without internet access
- **THEN** the UI loads and works
- **AND** the browser requests nothing outside the app and its configured auth URL, except user-provided image URLs

#### Scenario: Opening a deep link
- **WHEN** an admin reloads a page such as `/api/auth/dashboard/users/123`
- **THEN** the same page loads

#### Scenario: Custom base path
- **WHEN** the app configures a different Better Auth base path
- **THEN** navigation, assets and API calls use that path without rebuilding the UI

#### Scenario: Unknown asset
- **WHEN** a client requests an asset that does not exist
- **THEN** the plugin returns 404 instead of the HTML page

### Requirement: Admin Access Control
Every dashboard data endpoint SHALL verify on the server that the caller has a current session and is an admin according to the admin plugin's `adminRoles` or `adminUserIds`.

#### Scenario: No session
- **WHEN** a request without a valid session reaches a data endpoint
- **THEN** the response is 401 and contains no dashboard data

#### Scenario: Regular user
- **WHEN** a signed-in non-admin calls a data endpoint
- **THEN** the response is 403 and nothing changes

#### Scenario: Custom or multiple roles
- **WHEN** a user with roles `user,superadmin` calls a data endpoint and `adminRoles` includes `superadmin`
- **THEN** access is granted

#### Scenario: Admin listed by ID
- **WHEN** a user listed in `adminUserIds` calls a data endpoint without an admin role
- **THEN** access is granted

#### Scenario: Admin role removed
- **WHEN** an admin loses the role while a cached session cookie is still valid
- **THEN** the next data request returns 403

### Requirement: Session Reuse
The dashboard SHALL use the app's existing Better Auth session and provide a way to sign in when there is none.

#### Scenario: Already signed in
- **WHEN** an admin signed in through any method, including social login, opens the dashboard
- **THEN** no second login is required

#### Scenario: Login URL configured
- **WHEN** a signed-out visitor opens the dashboard and `loginUrl` is configured
- **THEN** the visitor is redirected there with a same-origin return URL

#### Scenario: Login URL not configured
- **WHEN** a signed-out visitor opens the dashboard without a configured `loginUrl`
- **THEN** the built-in email and password form is shown

### Requirement: Secure Page Delivery
The plugin SHALL serve the UI with headers that block framing and inline script execution, and SHALL escape injected configuration.

#### Scenario: Page embedded in a frame
- **WHEN** another site tries to embed the dashboard
- **THEN** the browser blocks it

#### Scenario: Unsafe text in configuration
- **WHEN** the configured title contains `</script>`
- **THEN** it is shown as text and never executed

### Requirement: Deprecated Express Adapter
The package SHALL keep `betterAuthAdmin()` working at `/admin` in 0.2 and mark it as deprecated.

#### Scenario: Upgrade without the plugin
- **WHEN** an Express user on Better Auth 1.7 upgrades without adding `adminDashboard()`
- **THEN** user management still works at `/admin`
- **AND** organization pages explain how to add the plugin
