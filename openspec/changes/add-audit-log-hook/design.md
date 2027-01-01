## Context

`createAuditLogRecorder` in `packages/express-adapter/src/plugin/audit-log.ts` writes entries in three places:

1. **Admin actions (`category: "admin"`):** `start()` inserts a `"started"` row before the endpoint runs, and the `after` middleware updates that row to `"success"` or `"failed"` with `describeResult` output (target ID/label, merged details, or `errorCode`). `first-admin.ts` also calls `recorder.start(ctx, "user.become-first-admin", ...)` and flows through the same `after` hook.
2. **Account events (`category: "account"`):** `recordAccountEvent()` inserts a `"success"` row inside `account-events.ts`'s `context.runInBackgroundOrAwait(...)`.
3. **Failed sign-ins (`category: "account"`):** `recordFailedSignIn()` increments an existing hourly merged row via `context.adapter.incrementOne(...)` or inserts a new `"failed"` row on a unique `mergeKey` (handling concurrent races).

## Goals / Non-Goals

- **Goals:**
  - Fire `onEntry` once per completed admin action and once per recorded account event / failed sign-in attempt, only after the DB write succeeds.
  - Provide a clean, normalized `AuditLogHookEntry` with parsed `details`, real `Date` instances, and strongly typed autocomplete for every built-in action name.
  - Zero extra DB queries on the hot path and zero impact on the embedded UI bundle.
  - Never fail or alter admin/user requests if `onEntry` throws, even when `ignoreErrors: false`.
  - Work reliably across Node.js, serverless, Cloudflare Workers, SQLite, PostgreSQL, and MySQL.
- **Non-Goals:**
  - Firing on `"started"` entries (they are crash-recovery placeholders, not completed events).
  - Running when `auditLog` is disabled.
  - Allowing `onEntry` to mutate or suppress the stored audit log row.

## Decisions

### 1. Callback signature: `(entry: AuditLogHookEntry, ctx: AuditLogEntryContext) => void | Promise<void>`
- **Why:** Most handlers only inspect `entry` (e.g., `onEntry: async (entry) => { if (entry.action === "user.disable-two-factor" && entry.status === "success") ... }`). Passing `{ context }` as the second argument keeps the common case terse while allowing handlers to look up additional records via `context.internalAdapter` or `context.adapter`, and keeping `ctx` as an object makes it extensible without breaking callers.
- **Alternatives considered:** Single object `({ entry, context })` — slightly more verbose for the 90% case where `context` is unused.

### 2. Construct `AuditLogHookEntry` from persisted data without an extra `findOne` query
- **Admin actions:** Store the created columns (`id`, `createdAt`, `lastAt`, `attempts`, `actorId`, `actorLabel`, `targetType`, `targetId`, `targetLabel`, `ipAddress`, `userAgent`, `details`) in the per-request `started` `WeakMap` instead of only `{ id, action, details }`. In `after`, merge `mergedResult` / `error` right after `adapter.update(...)` succeeds, producing the exact persisted shape with `details` already cleaned (omitting `undefined`/`null`, or `null` when empty) and cloned so mutating `entry.details` in user code cannot affect internal state.
- **Account events:** Construct directly from the created row ID + columns just written.
- **Failed sign-ins:** Capture the `AuditLogEntry` returned by `adapter.incrementOne(...)` or `adapter.create(...)` (with race fallback to `incrementOne`) so `id`, `createdAt`, `lastAt`, and the incremented `attempts` count are always accurate across all DB adapters. Coerce `createdAt`/`lastAt` via `toDate()` in case an adapter returns serialized timestamps.

### 3. Execution timing & error isolation
- **Admin actions:** Invoke `await ctx.context.runInBackgroundOrAwait(invokeOnEntry(config.onEntry, hookEntry, ctx.context))` in `after` only after `adapter.update(...)` succeeds, and outside the DB-update catch block so callback errors log `[admin-dashboard] auditLog.onEntry failed for "<action>"` rather than claiming the audit log write failed.
- **Account events & failed sign-ins:** `account-events.ts` already wraps `record(...)` in `context.runInBackgroundOrAwait(...)`, so `recordAccountEvent` and `recordFailedSignIn` directly `await invokeOnEntry(...)` after persistence succeeds, keeping all background work inside the same `waitUntil` lifecycle.
- **Error isolation:** `invokeOnEntry` wraps `await onEntry(entry, { context })` in `try/catch` and logs to `context.logger.error`. Both synchronous throws and rejected promises are swallowed safely regardless of `ignoreErrors`.

### 4. Built-in action name typing
- Export `AuditLogActionName` as a union of every built-in admin action (including `"user.become-first-admin"`) and account event name, plus `(string & {})` so future or custom action names remain assignable without breaking TypeScript strict checks while giving IDE autocomplete.

## Risks / Trade-offs

- **Slow `onEntry` without `backgroundTasks` configured:** When Better Auth's `advanced.backgroundTasks.handler` is not configured, `runInBackgroundOrAwait` awaits the promise (matching how Better Auth handles `sendVerificationEmail`, `account-events.ts`, and `analytics.ts`). Document this clearly and recommend Better Auth's `advanced.backgroundTasks` for slow external calls on serverless/edge runtimes.
- **Adapter return differences on `incrementOne`:** Better Auth's `incrementOne` returns the updated row on SQLite, Postgres, MySQL, and memory adapters (already relied upon by Better Auth's two-factor plugin and our `analytics.ts`). Coercing `createdAt`/`lastAt` with `toDate()` and `attempts` with `Number(...)` guards against dialect serialization differences, and we will test across SQLite, PostgreSQL, and MySQL.

## Migration Plan

Additive, opt-in option only. No database migration, no breaking changes.
