## ADDED Requirements

### Requirement: Opt-In Analytics
The plugin SHALL collect analytics only when the `analytics` option is on, and SHALL need no database change when it is off.

#### Scenario: Default setup
- **WHEN** an app uses `adminDashboard()` without `analytics`
- **THEN** nothing is collected, no table is added and the related panels are not shown

### Requirement: Sign-In and Activity Counts
The plugin SHALL count new sessions per day and active users per week in UTC, and SHALL NOT count impersonation.

#### Scenario: Active twice in a week
- **WHEN** a user signs in on Monday and again on Thursday of the same week
- **THEN** the sign-in count rises on both days and the weekly active count rises by one

#### Scenario: Impersonation
- **WHEN** an admin impersonates a user
- **THEN** no count changes for that user

### Requirement: Weekly Retention
The dashboard SHALL show, for each week of sign-ups, the share of users who were active in each later week, for full weeks since collection began.

#### Scenario: Collection started recently
- **WHEN** analytics was turned on this week
- **THEN** the panel says that retention needs more time instead of showing zeros

### Requirement: Country Source
The plugin SHALL record a country only from the header or function that the app configured, and SHALL NOT store the IP address used to find it.

#### Scenario: Header not configured
- **WHEN** a visitor sends `cf-ipcountry` to an app that did not set `countryHeader`
- **THEN** the header is ignored

#### Scenario: Country unknown
- **WHEN** the configured source returns no valid two-letter code, fails or takes over 1 second
- **THEN** the sign-in continues and the user's last known country is kept

#### Scenario: Both sources set
- **WHEN** an app sets both `countryHeader` and `getCountry`
- **THEN** creating the plugin fails with an error that names both options

### Requirement: World Map
The dashboard SHALL show users by latest known country on a map and in a list when a country source is configured, and SHALL say for how many users the country is known.

#### Scenario: Hover a country
- **WHEN** an admin points at a country
- **THEN** its name and number of users are shown

#### Scenario: No source
- **WHEN** analytics is on without a country source
- **THEN** the other panels are shown and the map is not

### Requirement: Sign-In Not Affected
A failure in analytics SHALL NOT stop or change a sign-in.

#### Scenario: Table missing
- **WHEN** writing a count fails
- **THEN** the user is signed in and the error is logged on the server
