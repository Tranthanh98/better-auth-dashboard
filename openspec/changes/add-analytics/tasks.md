## 1. Recording
- [ ] 1.1 Confirm `incrementOne` in Better Auth 1.7.0, and the hooks with secondary storage; adjust the design if either is missing
- [ ] 1.2 Add and validate the `analytics` option; add the tables only when it is on
- [ ] 1.3 Record sign-ins, weekly activity, retention and country; handle user deletion
- [ ] 1.4 Tests: off by default, once per week, parallel requests, impersonation, untrusted header, slow or failing lookup, missing table does not block sign-in, no IP stored

## 2. Reading
- [ ] 2.1 Endpoints for sign-ins, active users, retention and countries
- [ ] 2.2 Last seen in the user list and on the user page
- [ ] 2.3 Tests: permissions, blank days before collection, full weeks only

## 3. UI
- [ ] 3.1 Sign-ins chart, active users and retention
- [ ] 3.2 Convert the borders at build time and load the map on demand
- [ ] 3.3 World map with tooltip, and top countries
- [ ] 3.4 Browser tests, light and dark

## 4. Verification and documentation
- [ ] 4.1 Tests on SQLite, PostgreSQL and MySQL, with Better Auth 1.7.0 and the latest 1.x
- [ ] 4.2 Measure the added time per sign-in, alone and with 50 at once on PostgreSQL
- [ ] 4.3 Turn it on in the example app and the smoke apps
- [ ] 4.4 Document setup per platform, accuracy, stored personal data and map license; update the changelog and roadmap
