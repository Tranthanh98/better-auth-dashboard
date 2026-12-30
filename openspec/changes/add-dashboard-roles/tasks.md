## 1. Server
- [ ] 1.1 Return the admin's permissions from the session endpoint
- [ ] 1.2 Add the target and role rule as a hook, with the `protectHigherRoles` option
- [ ] 1.3 Tests: every covered endpoint, own account, several roles, `adminUserIds`, custom permissions, option off, full admins unaffected, audit log entry
- [ ] 1.4 Test that fails when the admin plugin has an endpoint that nobody reviewed

## 2. UI
- [ ] 2.1 Hide actions, fields and tabs by permission
- [ ] 2.2 Disable actions on protected users, with the reason
- [ ] 2.3 Browser test with a support role

## 3. Verification and documentation
- [ ] 3.1 Tests on SQLite, PostgreSQL and MySQL, and the smoke apps
- [ ] 3.2 Add a support user to the example app
- [ ] 3.3 Document the support role and the rule; update the changelog and roadmap
