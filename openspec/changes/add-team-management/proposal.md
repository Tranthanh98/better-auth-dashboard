# Change: Manage teams inside organizations (0.4)

## Why

Better Auth's organization plugin can split an organization into teams. The dashboard does not show them, and Better Auth's own endpoints only work for members of the organization. An admin who wants to move somebody to another team has to open the database.

## What Changes

- Show the teams of an organization with their number of members.
- Create, rename and delete teams.
- Add members of the organization to a team, and remove them.
- Show and edit the `additionalFields` of teams, with `editableFields.team` like the other models.
- Run the app's team hooks, respect its limits, and record every change in the audit log.

Nothing changes for apps that do not use teams.

## Out of Scope

- Inviting somebody directly into a team
- Teams on the user page and in the global search
- Moving a team to another organization

## Impact

- Affected specs: `team-management` (new)
- Affected code: new `team-endpoints.ts`, `custom-fields.ts`, `access.ts`, audit log; organization page and a new team page; example app, README
- No migration and no new dependency
