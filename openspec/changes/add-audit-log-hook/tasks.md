## 1. Server Option, Types & Validation
- [x] 1.1 Add `AuditLogActionName`, `AuditLogCategory`, `AuditLogEntryStatus`, `AuditLogHookEntry`, `AuditLogEntryContext`, `AuditLogEntryHandler`, and `AuditLogOptions.onEntry` in `packages/express-adapter/src/plugin/audit-log.ts`
- [x] 1.2 Validate `auditLog.onEntry` in `resolveAuditLogOptions()` (throw `BetterAuthError` if provided and not a function, including when `enabled: false`)
- [x] 1.3 Export the new public types from `packages/express-adapter/src/plugin/index.ts`

## 2. Recorder Hook Invocation & Normalization
- [x] 2.1 Expand the `started` `WeakMap` payload in `createAuditLogRecorder()` and build normalized `AuditLogHookEntry` in `after` after `adapter.update()` succeeds (including `describeResult` target/details merges and `user.become-first-admin`)
- [x] 2.2 Invoke `onEntry` via `ctx.context.runInBackgroundOrAwait(...)` in `after`, isolated from DB error handling and `deleteExpiredEntries`
- [x] 2.3 Invoke `onEntry` in `recordAccountEvent()` and `recordFailedSignIn()` with normalized `Date` values, parsed `details`, and updated `attempts` count after persistence succeeds
- [x] 2.4 Catch synchronous throws and async rejections inside `invokeOnEntry()` and log via `context.logger.error` without failing the request (even with `ignoreErrors: false`)

## 3. Tests
- [x] 3.1 Add unit/integration tests in `packages/express-adapter/test/audit-log.test.ts` covering startup validation, admin success/failed entries, `describeResult` target/details merge, `user.disable-two-factor`, `user.become-first-admin`, custom action & page action entries, error isolation (sync & async with `ignoreErrors: false`), and `advanced.backgroundTasks` integration
- [x] 3.2 Add account-event and failed sign-in `onEntry` tests (including incremented `attempts` on merged hourly failures) in `packages/express-adapter/test/account-events.test.ts`
- [x] 3.3 Add TypeScript type tests in `packages/express-adapter/test/audit-log.typecheck.ts` verifying `onEntry` inference, `AuditLogActionName` autocomplete, and `better-auth-admin` re-exports

## 4. Docs & Example
- [x] 4.1 Document `auditLog.onEntry` (including 2FA-disabled email and failed sign-in alert examples, background tasks note, and error-isolation behavior) in `docs/audit-log.md`
- [x] 4.2 Link from the two-factor user-notification note in `docs/access.md` to `docs/audit-log.md`
- [x] 4.3 Add a concise `onEntry` example to `server/src/auth.ts`, check off the item in `ROADMAP.md`, and add an `Unreleased` entry in `CHANGELOG.md`

## 5. Verification
- [x] 5.1 Run `pnpm build`, `pnpm typecheck`, `demo` + `server` `tsc --noEmit`, `pnpm test`, `pnpm test:postgres`, `pnpm test:mysql`, and `pnpm test:smoke`
