# Change: Add `auditLog.onEntry` server callback

## Why

Today, Better Auth Panel records every admin action and optional account event in `adminAuditLog`, but apps have no built-in way to react to entries as they happen. For example, [docs/access.md](../../../docs/access.md) notes that when an admin turns off two-factor authentication for a user, the user is not notified and the app must send an email if its policy requires it. Teams also want to send Slack/Discord alerts (such as when failed sign-ins reach a threshold), forward entries to external log sinks, or fire custom webhooks — while keeping the panel self-hosted and zero-email.

A small server-side callback on `auditLog` (`onEntry`) gives apps an immediate, type-safe extension point without introducing webhook queues, retry storage, signing secrets, or email delivery into the core package.

## What Changes

- Add an optional `onEntry` callback to `AuditLogOptions` (`auditLog: { onEntry: (entry, ctx) => void | Promise<void> }`), validated at plugin startup.
- Export public TypeScript types for the callback and its payload (`AuditLogActionName`, `AuditLogCategory`, `AuditLogEntryStatus`, `AuditLogHookEntry`, `AuditLogEntryContext`, `AuditLogEntryHandler`) from `better-auth-panel/plugin` (and re-exported by `better-auth-admin/plugin`).
- Invoke `onEntry` after each audit log entry finishes being persisted:
  - For admin actions (`category: "admin"`): once in the `after` hook after the entry is finalized as `"success"` or `"failed"` (never on the initial `"started"` write), with the merged post-action `target` and `details`.
  - For account events (`category: "account"`, when `accountEvents` is enabled): after each recorded account event and after each created or incremented failed sign-in entry (including the updated `attempts` count).
- Deliver normalized, parsed fields (`details` as `Record<string, unknown> | null`, `createdAt`/`lastAt` as `Date` instances, `attempts` as `number`) and `{ context: AuthContext }`.
- Isolate callback errors completely: synchronous throws and rejected promises are caught and logged via `context.logger.error`, and never fail or alter the HTTP response (even when `ignoreErrors: false`).
- Schedule admin-action `onEntry` calls through Better Auth's `context.runInBackgroundOrAwait(...)` so apps using `advanced.backgroundTasks` (e.g. Cloudflare Workers `waitUntil`) do not delay admin responses.
- Document `auditLog.onEntry` in `docs/audit-log.md`, cross-link from `docs/access.md` (two-factor disable note), and update `ROADMAP.md` and `CHANGELOG.md`.

## Out of Scope

- Running `onEntry` when `auditLog` is disabled (`auditLog: false` or `{ enabled: false }`).
- Built-in email/SMS sending, webhook HTTP delivery, retries, or dead-letter queues.
- UI changes in the dashboard client (no bundle size impact).
- Database schema changes (uses existing `adminAuditLog` table unchanged).

## Impact

- Affected specs: `audit-log`
- Affected code:
  - `packages/express-adapter/src/plugin/audit-log.ts` — option validation, entry normalization, hook invocation
  - `packages/express-adapter/src/plugin/index.ts` — public type exports
  - `packages/express-adapter/test/audit-log.test.ts` — unit/integration tests across SQLite, PostgreSQL, and MySQL
  - `packages/express-adapter/test/account-events.test.ts` — account event and failed sign-in `onEntry` tests
  - `packages/express-adapter/test/audit-log.typecheck.ts` — type inference and action-name autocomplete checks
  - `docs/audit-log.md`, `docs/access.md`, `ROADMAP.md`, `CHANGELOG.md`, `server/src/auth.ts`
