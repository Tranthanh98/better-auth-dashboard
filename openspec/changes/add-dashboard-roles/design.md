## Context

Better Auth 1.7 checks one permission per action: `user` has `create`, `list`, `get`, `update`, `set-role`, `ban`, `impersonate`, `delete`, `set-password`, `set-email` and `set-phone`; `session` has `list` and `revoke`. IDs in `adminUserIds` pass every check. Only impersonation also looks at the target.

The dashboard already checks `user: list`, `organizationManagerRoles` and `auditLog.viewerRoles` on the server.

## Goals / Non-Goals

- Goals: one place to define roles, a UI that matches it, no way to climb to a higher role
- Non-Goals: replacing Better Auth's access control

## Decisions

### 1. Reuse the admin plugin's roles
The session endpoint returns the permissions of the current admin, computed with the same roles that Better Auth uses. The UI hides what is missing. The server stays the only real check.
- Alternative: a `roles` option in `adminDashboard()`. Rejected: two lists that can disagree are a security risk.

### 2. What the UI does
| Missing permission | Effect |
| --- | --- |
| `user: create` | no "Create user" |
| `user: update` | no "Edit"; without `set-email` or `set-role`, only those fields are missing |
| `user: set-password`, `impersonate`, `ban`, `delete` | that button is missing |
| `session: list` | no Sessions tab |
| `session: revoke` | no "Sign out" buttons |

Actions that the role allows but the target forbids are shown disabled with the reason, because they work for other users. This replaces the current rule in the UI, which only looks for a role named `admin`.

An empty danger zone is not shown.

### 3. The server rule
Middleware on these admin plugin endpoints: update, set role, create, ban, unban, delete, set password, impersonate, list sessions and revoke sessions.
- **Not a `before` hook:** hooks do not see each other's changes, so requests with a bearer token look like they have no session and would skip the rule. Middleware runs after all hooks. The audit log had the same gap and now uses middleware too.
- **Listing sessions** is covered because the response contains session tokens, which are enough to sign in in apps with the bearer plugin.
- **Target:** refused if the target has any permission that the caller lacks. Equal roles may manage each other, as today.
- **Role:** refused if a role being assigned has any permission that the caller lacks. This covers "set role", "create user" and the role inside "update user".
- Callers in `adminUserIds` pass. Targets in `adminUserIds` count as having every permission.
- Changing one's own account stays possible within the same limits, so nobody can raise their own role.
- Permissions are compared, not role names, so custom roles work without configuration. Permissions that apps add to their own `ac` are compared too, except those of the default role: every new user has them.
- Being able to open the dashboard and manage organizations or read the audit log are powers as well. A target with one of these that the caller lacks is protected.
- If the target does not exist, the rule does nothing and Better Auth answers as usual.

Refused attempts are recorded as failed in the audit log.

### 4. On by default
The rule closes a hole that few people expect, and full admins are not affected. `protectHigherRoles: false` restores Better Auth's own behavior.

### 5. What it cannot cover
Server code that calls `auth.api` without a session, the app's own endpoints, and direct database access. The docs say so.

## Risks / Trade-offs

- **An app relies on a limited role that manages full admins** → changelog entry and the option
- **Better Auth adds a new admin endpoint** → a test lists the plugin's endpoints and fails until the new one is reviewed

## Open Questions

- None
