## ADDED Requirements

### Requirement: Server-Side User Listing
The user list SHALL search, filter, sort and paginate on the server across all users.

#### Scenario: More than 1,000 users
- **WHEN** an app has 1,500 users
- **THEN** an admin can reach every user through pagination or search

#### Scenario: Combined search and filter
- **WHEN** an admin searches by email and filters by banned status
- **THEN** results and total include only users matching both conditions

#### Scenario: Search changes
- **WHEN** an admin changes the search or filter while on a later page
- **THEN** the list returns to the first page

### Requirement: Accurate Overview Counts
Overview statistics SHALL be calculated by the database across all users, without sending user records to the browser.

#### Scenario: Large user base
- **WHEN** an app has 1,500 users, including 200 banned users
- **THEN** the overview shows 1,500 total and 200 banned
