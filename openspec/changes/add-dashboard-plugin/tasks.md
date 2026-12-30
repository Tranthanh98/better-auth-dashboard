## 1. Test foundation
- [x] 1.1 Add Vitest and a test helper that creates a Better Auth instance with an admin, a regular user and an organization the admin does not belong to
- [x] 1.2 Add a regression test for the organization listing bug
- [x] 1.3 Add CI for typecheck, tests and build on Better Auth 1.7.0 and latest 1.x

## 2. Plugin core
- [x] 2.1 Add the `better-auth-admin/plugin` export and make Express an optional peer dependency
- [x] 2.2 Validate options and fail at startup if the admin plugin is missing
- [x] 2.3 Implement the shared admin guard and the organization write check
- [x] 2.4 Add a test that every data endpoint uses the guard

## 3. Organization endpoints
- [x] 3.1 List with search, sort, pagination and member counts
- [x] 3.2 View details, with paginated members and invitations
- [x] 3.3 Update and delete
- [x] 3.4 Update member role, remove member, invite, cancel invitation
- [x] 3.5 Run organization hooks and enforce the organization plugin's limits
- [x] 3.6 Test success, 401, 403 and rule violations for each endpoint

## 4. User data endpoints
- [ ] 4.1 Add overview counts computed by the database
- [ ] 4.2 Test counts and paging with more than 1,000 users

## 5. Client
- [ ] 5.1 Move from React Router framework mode to library mode with a runtime basename
- [ ] 5.2 Remove Google Fonts and other external requests
- [ ] 5.3 Reuse the current session, support `loginUrl`, and let the server decide admin access
- [ ] 5.4 Use server-side search, filter, sort and pagination for users
- [ ] 5.5 Use the new endpoints on the overview and organization pages
- [ ] 5.6 Show setup instructions when the dashboard or organization plugin is missing

## 6. Packaging
- [ ] 6.1 Generate the embedded asset module and serve hashed assets with security headers
- [ ] 6.2 Enforce the bundle size budget in CI
- [ ] 6.3 Make the deprecated Express adapter serve the same UI at `/admin`

## 7. Verification and documentation
- [ ] 7.1 Use the plugin in the example server and test the main flows in a browser
- [ ] 7.2 Smoke-test the packed npm tarball in Next.js, Hono and Express apps
- [ ] 7.3 Rewrite the README around self-hosting, with setup, options, security model and 0.1 migration
- [ ] 7.4 Prepare `0.2.0-beta`; publish only after maintainer approval
