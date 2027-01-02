# Roadmap

Goal: the easiest self-hosted admin dashboard for Better Auth, and one you can make your own.

## Principles

Every feature must keep these true:

1. **Self-hosted.** No account, API key, telemetry or call to an outside service.
2. **One line to set up.** `adminPanel()` works without other options, on any framework.
3. **No migration by default.** Features that need a table or column are opt-in.
4. **Safe by default.** The server checks every permission. The UI only hides what you cannot do.
5. **Easy to change.** Options first, then extension points, then a fork that is simple to maintain.

## 0.2: Foundation

- [x] Better Auth plugin that works on any framework, with an embedded UI
- [x] Manage all organizations, members and invitations
- [x] User search, filters and correct counts
- [x] Tests on SQLite, PostgreSQL and MySQL
- [x] Tests on Next.js, Hono, Express and Cloudflare Workers
- [x] Browser tests for the main flows
- [x] `LICENSE`, `CHANGELOG.md`, `SECURITY.md` and `CONTRIBUTING.md`

## 0.3: Safe for teams

- [x] **Audit log** of admin actions, opt-in with `auditLog: true`, in your own database, with filters, CSV export and a retention setting
- [x] **First admin without SQL:** open the dashboard and enter a code from your server's log
- [x] Sign-ins and other account events in the audit log, opt-in, with a warning about accounts under attack
- [x] **Dashboard roles**, such as a support role that can view users but not delete them or set passwords. The UI hides actions you cannot use, and nobody can act on a higher role
- [x] Ask for confirmation before destructive actions, with an optional reason for bans

## 0.4: The full picture of a user

- [x] Linked accounts (Google, GitHub and others) and organizations of a user
- [x] Two-factor status and passkeys, with help for users who lost their phone
- [x] View and edit `additionalFields` of users, organizations, members and teams
- [x] Overview with sign-up charts and a list of things that need attention
- [x] Sign-ins, active users, retention and a world map, opt-in
- [x] Bulk actions and CSV export for users
- [x] Teams inside organizations

## 0.5: Make it yours

- [x] Logo, colors and dark mode through options
- [x] Custom actions on users and organizations, such as "Refund" or "Resend welcome email"
- [x] Custom sections on users and organizations, such as billing summaries, credit ledgers and seat usage
- [x] Custom pages and links in the menu, with filters, row actions and CSV export
- [x] Server callback after each audit log entry (`auditLog.onEntry`) for security emails, alerts and custom webhooks
- [x] A command that copies the UI source into your project, while the server part stays an npm dependency
- [x] Guide for maintaining a fork

## Next

- [x] API keys on the user page: see, disable and delete them, when the app uses Better Auth's `apiKey()` plugin
- [ ] Smoke tests for Fastify and Elysia

## 1.0: Stable

- [ ] Stable options and extension points, with a clear policy on breaking changes
- [ ] Independent review of the permission checks
- [x] Documentation site
- [x] Public demo that resets itself
- [ ] Remove the deprecated `betterAuthAdmin()` Express adapter

## After 1.0: Mobile app

- [ ] A phone app for everyday admin work, connected directly to your own app. Not designed yet: [tell us what you would use it for](https://github.com/Tranthanh98/better-auth-dashboard/issues)

## Ideas

Built when enough people ask for them:

- Subscriptions from the Better Auth Stripe plugin
- Translations
- API keys of organizations, OAuth clients and other official plugins
- Webhooks for audit log events
- View SSO and SCIM connections
- Verified support and smoke tests for Convex (`@convex-dev/better-auth`) and NestJS

## Not planned

- A hosted version
- Sending email or SMS
- Bot detection and abuse protection

Want something sooner? [Open an issue](https://github.com/Tranthanh98/better-auth-dashboard/issues).
