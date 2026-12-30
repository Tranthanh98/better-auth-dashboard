## 1. Finished sign-ins
- [ ] 1.1 Run a hook after all other plugins, independent of their order
- [ ] 1.2 Move analytics to it; test two-factor sign-ins, trusted devices and both plugin orders

## 2. Recording
- [ ] 2.1 Options and new columns
- [ ] 2.2 Record the events of design decision 2
- [ ] 2.3 Combine failed sign-ins, with a test for parallel attempts
- [ ] 2.4 Separate retention
- [ ] 2.5 Tests: no secrets, unknown accounts, broken table does not affect sign-ins, impersonation

## 3. UI
- [ ] 3.1 Filter on the Audit Log page and in the user history
- [ ] 3.2 "Accounts with many failed sign-ins" in "Needs attention"
- [ ] 3.3 Browser test

## 4. Verification and documentation
- [ ] 4.1 Tests on SQLite, PostgreSQL and MySQL, and the smoke apps
- [ ] 4.2 Measure the cost of a sign-in on PostgreSQL
- [ ] 4.3 Example app and demo data
- [ ] 4.4 README with privacy notes, changelog, roadmap
