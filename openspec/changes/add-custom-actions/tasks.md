## 1. Server
- [x] 1.1 Split the type checks in `custom-fields.ts` from reading Better Auth's options, without changing behavior
- [x] 1.2 `actions.ts`: types, `userAction()`, `organizationAction()`, checks at the start, and the four endpoints
- [x] 1.3 Actions in `getRolePowers`, the guard for higher roles, and the session
- [x] 1.4 Audit log entries, with `audit: true` values
- [x] 1.5 Tests: definitions, roles, `adminUserIds`, protected users, role assignment, availability, every field type, results and errors, `runId`, audit entries, both an app with and without the organization plugin
- [x] 1.6 Type tests: inferred `input`, and a function that calls `auth.api` with `Promise<ActionResult>`

## 2. UI
- [x] 2.1 "Actions" panel and dialog, reusing the custom field inputs
- [x] 2.2 User page and organization page
- [x] 2.3 Label in the audit log and history
- [x] 2.4 Browser test: success, expected problem, trying again, and an action hidden for a support admin
- [x] 2.5 Check at 360, 768 and 1440 px, light and dark, and the size limit of the UI

## 3. Verification and documentation
- [x] 3.1 Tests on SQLite, PostgreSQL and MySQL, and an action in the smoke apps
- [x] 3.2 Two actions in the example app, without outside services
- [x] 3.3 `docs/actions.md`, configuration, access and audit log guides, changelog, roadmap
- [x] 3.4 Page on the website, and the Customize page
