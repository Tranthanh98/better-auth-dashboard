## 1. Server
- [x] 1.1 Return the admin's permissions from the session endpoint
- [x] 1.2 Add the target and role rule as endpoint middleware, with the `protectHigherRoles` option
- [x] 1.3 Tests: every covered endpoint, own account, several roles, `adminUserIds`, custom permissions, option off, full admins unaffected, audit log entry
- [x] 1.4 Test that fails when the admin plugin has an endpoint that nobody reviewed

## 2. UI
- [x] 2.1 Hide actions, fields and tabs by permission
- [x] 2.2 Disable actions on protected users, with the reason
- [x] 2.3 Browser test with a support role

## 3. Verification and documentation
- [x] 3.1 Tests on SQLite, PostgreSQL and MySQL, and the smoke apps
- [x] 3.2 Add a support user to the example app
- [x] 3.3 Document the support role and the rule; update the changelog and roadmap
