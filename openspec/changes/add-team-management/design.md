## Context

Checked in better-auth 1.7.0 and 1.7.32:
- Teams exist when the organization plugin has `teams: { enabled: true }`: tables `team` (`name`, `organizationId`, `memberCount`, dates) and `teamMember` (`teamId`, `userId`, `membershipKey`). A `teamMember` refers to the user, not to the membership.
- `/organization/*-team*` require the caller to be a member of the organization with a suitable role; reading team members even requires membership of the team. System admins usually are not members, so the dashboard needs its own endpoints, as it has for organizations.
- `team.memberCount` is not only a display value: it reserves seats when `maximumMembersPerTeam` is set, together with the unique `membershipKey`. It can be 0 for teams from before 1.7.
- `better-auth/plugins/organization` exports `getOrgAdapter`. Its `addTeamMemberWithLimit`, `findOrCreateTeamMember` and `removeTeamMember` keep both values correct.
- Limits: `maximumTeams` and `maximumMembersPerTeam` are a number or a function. The last team cannot be deleted unless `allowRemovingAllTeams` is set.

## Decisions

### 1. Endpoints
All refuse with `TEAMS_NOT_ENABLED` when the app has no teams. Reading needs access to the dashboard like the other organization pages; changes need an organization manager.

| Endpoint | Does |
| --- | --- |
| `GET /admin-dashboard/organization/teams` `organizationId, limit, offset` | Teams by name, with the number of members |
| `GET /admin-dashboard/organization/team` `organizationId, teamId` | One team |
| `GET /admin-dashboard/organization/team-members` `organizationId, teamId, limit, offset` | Members, with user details only for admins who can list users |
| `POST …/create-team` `{ organizationId, name, customFields? }` | |
| `POST …/update-team` `{ organizationId, teamId, data: { name?, customFields? } }` | |
| `POST …/delete-team` `{ organizationId, teamId }` | |
| `POST …/add-team-member` `{ organizationId, teamId, email }` | The user must be a member of the organization |
| `POST …/remove-team-member` `{ organizationId, teamId, userId }` | |

- A team is always looked up with its organization's ID, so an ID from another organization is "not found".
- The number of members is counted from `teamMember`, at most 100 teams at a time, because `memberCount` can be out of date.
- Never return `memberCount` or `membershipKey` as stored.
- The session response tells the UI whether teams are enabled.

### 2. Adding by email
The organization can have thousands of members, and the member list has no search. An email is exact, and inviting works the same way. For admins who can list users, the input suggests the first 100 members of the organization (a native `datalist`). Somebody who is not a member of the organization gives `NOT_A_MEMBER`, with the same message whether or not the account exists. Adding somebody twice succeeds and changes nothing.

### 3. Same rules as Better Auth
- Hooks: `before`/`after` for `CreateTeam`, `UpdateTeam`, `DeleteTeam`, `AddTeamMember` and `RemoveTeamMember`, with the same arguments. In the team member hooks, `user` is the person being added or removed, not the admin. Data returned by the create and update hooks is used.
- `maximumTeams` receives the session of the admin; so does `maximumMembersPerTeam`. Errors have Better Auth's meaning and a clear message.
- Adding and removing go through `getOrgAdapter`, so seats stay correct.
- Deleting runs in one transaction: team members, the team, and the team's ID in pending invitations (`teamId` is a comma-separated list; empty becomes null).
- If the admin's own session has the deleted team active, or they are removed from their active team, `activeTeamId` of that session is cleared, like `activeOrganizationId` today.

### 4. Additional fields
`custom-fields.ts` learns the model `team` (`schema.team.additionalFields`). Creating goes through our own endpoint, so all values are checked and saved in one step, also dates and `input: false` fields listed in `editableFields.team`.

### 5. Audit log
`organization.create-team`, `organization.update-team`, `organization.delete-team`, `organization.add-team-member`, `organization.remove-team-member`. The target is the organization, so they appear in its history. Details: the team's name, the user's email for member changes, and the names of changed fields.

### 6. What admins see
- Organization page: a "Teams" card below "Members" with name, members and creation date, and "Create team". A row opens the team. Hidden when teams are not enabled.
- Team page `/organizations/:orgId/teams/:teamId`: name, ID, dates, custom fields, members with "Remove", "Add member", "Rename" and "Delete". The back link goes to the organization.
- The dialog for removing a member from the organization mentions that they also leave its teams. (They already do.)
- Read-only admins see everything without the buttons.

## Risks / Trade-offs

- **Sessions of other users keep a deleted team as active** → same as in Better Auth
- **Adding by email is slower than ticking names** → works for any size; a search can come later

## Open Questions

- None
