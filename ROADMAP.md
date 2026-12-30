# Roadmap

Goal: the easiest self-hosted admin dashboard for Better Auth, and one you can make your own.

## Principles

Every feature must keep these true:

1. **Self-hosted.** No account, API key, telemetry or call to an outside service.
2. **One line to set up.** `adminDashboard()` works without other options, on any framework.
3. **No migration by default.** Features that need a table or column are opt-in.
4. **Safe by default.** The server checks every permission. The UI only hides what you cannot do.
5. **Easy to change.** Options first, then extension points, then a fork that is simple to maintain.

## 0.2: Foundation

- [x] Better Auth plugin that works on any framework, with an embedded UI
- [x] Manage all organizations, members and invitations
- [x] User search, filters and correct counts
- [x] Tests on SQLite and PostgreSQL, and on Next.js, Hono and Express
- [ ] `LICENSE`, `CHANGELOG.md`, `SECURITY.md` and `CONTRIBUTING.md`
- [ ] Tests on MySQL
- [ ] Browser tests for the main flows
- [ ] Check edge runtimes, starting with Cloudflare Workers

## 0.3: Safe for teams

- [ ] **Audit log**, opt-in with `auditLog: true`. Records who did what, to whom and when, in your own database
  - Admin actions first, then sign-ins and other account events
  - Filters, CSV export and a retention setting that you choose
- [ ] **Dashboard roles**, such as a support role that can view users but not delete them or set passwords. The UI hides actions you cannot use
- [ ] Ask for confirmation, and optionally a reason, before destructive actions

## 0.4: The full picture of a user

- [ ] Linked accounts (Google, GitHub and others), two-factor status and passkeys
- [ ] Organizations that a user belongs to
- [ ] View and edit `additionalFields` of users, organizations and members
- [ ] Sign-up chart. Active users and last seen, opt-in
- [ ] Bulk actions and CSV export for users
- [ ] Teams inside organizations

## 0.5: Make it yours

- [ ] Logo, colors and dark mode through options
- [ ] Custom actions on users and organizations, such as "Refund" or "Resend welcome email"
- [ ] Custom pages and links in the menu
- [ ] A command that copies the UI source into your project, while the server part stays an npm dependency
- [ ] Guide for maintaining a fork
- [ ] Translations

## 1.0: Stable

- [ ] Stable options and extension points, with a clear policy on breaking changes
- [ ] Independent review of the permission checks
- [ ] Documentation site and a public demo that resets itself
- [ ] Remove the deprecated `betterAuthAdmin()` Express adapter

## Ideas

Built when enough people ask for them:

- Subscriptions from the Better Auth Stripe plugin
- API keys, OAuth clients and other official plugins
- Webhooks for audit log events
- View SSO and SCIM connections

## Not planned

- A hosted version
- Sending email or SMS
- Bot detection and abuse protection

Want something sooner? [Open an issue](https://github.com/Tranthanh98/better-auth-dashboard/issues).
