## 1. Server
- [x] 1.1 `csv.ts` shared with the audit log export
- [x] 1.2 `/admin-dashboard/users/export`, recorded as `user.export`
- [x] 1.3 Tests: filters, additional and hidden fields, formulas, limit, permission, audit log

## 2. UI
- [x] 2.1 Runner for one user after another: progress, stop, 429, 401, network errors
- [x] 2.2 Selection and action bar on the users page, also on a phone
- [x] 2.3 Dialogs with progress and results
- [x] 2.4 "Export CSV" button
- [x] 2.5 Browser tests: ban several, a protected user fails with a reason, delete, waiting after 429, stop, selection rules, export

## 3. Verification and documentation
- [x] 3.1 Tests on SQLite, PostgreSQL and MySQL, and the smoke apps
- [x] 3.2 README, changelog, roadmap
