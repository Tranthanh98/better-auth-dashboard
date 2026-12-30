## 1. Recording
- [ ] 1.1 Add and validate the `auditLog` option; add the table schema only when it is on
- [ ] 1.2 Extract the admin check from the access middleware for reuse
- [ ] 1.3 Add the action map with targets, labels and allowed details
- [ ] 1.4 Add the `before` and `after` hooks
- [ ] 1.5 Add retention
- [ ] 1.6 Tests: every action, failures, no secrets, log failures with both `ignoreErrors` values, non-admins not recorded, off by default, completeness of the map

## 2. Reading
- [ ] 2.1 Add the list endpoint with filters and pagination
- [ ] 2.2 Add CSV export
- [ ] 2.3 Tests: permissions, filters, formula escaping, expired entries

## 3. UI
- [ ] 3.1 Audit Log page with filters and export; hidden when off or not allowed
- [ ] 3.2 History on the user and organization pages
- [ ] 3.3 Browser tests

## 4. Verification and documentation
- [ ] 4.1 Run the tests on SQLite, PostgreSQL and MySQL, with Better Auth 1.7.0 and the latest 1.x
- [ ] 4.2 Turn it on in the example app (Drizzle) and the smoke apps
- [ ] 4.3 Document setup, recorded actions, limits and personal data; update the changelog and roadmap
