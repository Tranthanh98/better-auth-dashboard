## 1. Server
- [ ] 1.1 Split the type checks in `custom-fields.ts` from reading Better Auth's options, without changing behavior
- [ ] 1.2 `actions.ts`: types, `userAction()`, `organizationAction()`, checks at the start, and the four endpoints
- [ ] 1.3 Actions in `getRolePowers`, the guard for higher roles, and the session
- [ ] 1.4 Audit log entries, with `audit: true` values
- [ ] 1.5 Tests: definitions, roles, `adminUserIds`, protected users, role assignment, availability, every field type, results and errors, `runId`, audit entries, both an app with and without the organization plugin
- [ ] 1.6 Type tests: inferred `input`, and a function that calls `auth.api` with `Promise<ActionResult>`

## 2. UI
- [ ] 2.1 "Actions" panel and dialog, reusing the custom field inputs
- [ ] 2.2 User page and organization page
- [ ] 2.3 Label in the audit log and history
- [ ] 2.4 Browser test: success, expected problem, trying again, and an action hidden for a support admin
- [ ] 2.5 Check at 360, 768 and 1440 px, light and dark, and the size limit of the UI

## 3. Verification and documentation
- [ ] 3.1 Tests on SQLite, PostgreSQL and MySQL, and an action in the smoke apps
- [ ] 3.2 Two actions in the example app, without outside services
- [ ] 3.3 `docs/actions.md`, configuration, access and audit log guides, changelog, roadmap
- [ ] 3.4 Page on the website, and the Customize page
