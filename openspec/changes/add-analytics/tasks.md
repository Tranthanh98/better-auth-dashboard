## 1. Recording
- [x] 1.1 Confirm `incrementOne` in Better Auth 1.7.0, and the hooks with secondary storage; adjust the design if either is missing
- [x] 1.2 Add and validate the `analytics` option; add the tables only when it is on
- [x] 1.3 Record sign-ins, weekly activity, retention and country; handle user deletion
- [x] 1.4 Tests: off by default, once per week, parallel requests, impersonation, untrusted header, slow or failing lookup, missing table does not block sign-in, no IP stored

## 2. Reading
- [x] 2.1 Endpoints for sign-ins, active users, retention and countries
- [x] 2.2 Last seen in the user list and on the user page
- [x] 2.3 Tests: permissions, blank days before collection, full weeks only

## 3. UI
- [x] 3.1 Sign-ins chart, active users and retention
- [x] 3.2 Convert the borders at build time and load the map on demand
- [x] 3.3 World map with tooltip, and top countries
- [x] 3.4 Browser tests, light and dark

## 4. Verification and documentation
- [x] 4.1 Tests on SQLite, PostgreSQL and MySQL, with Better Auth 1.7.0 and the latest 1.x
- [x] 4.2 Measure the added time per sign-in, alone and with 50 at once on PostgreSQL
- [x] 4.3 Turn it on in the example app and the smoke apps
- [x] 4.4 Document setup per platform, accuracy, stored personal data and map license; update the changelog and roadmap
