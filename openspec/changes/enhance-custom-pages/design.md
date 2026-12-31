## Context

- `customPage()` (0.6) already provides `search`, `columns`, typed `rows`, `stats`, pagination (`page`, `pageSize`), `roles`, and safe cell serialization (`custom-data.ts`).
- `actions.ts` (0.5) already implements `ActionField`, `validateFields`, `validateFieldValue`, `ActionResult`, `runId` UUID idempotency, `RESERVED_AUDIT_FIELD_NAMES`, `ActionDialog` on the client, and audit logging.
- `csv.ts` and `user-endpoints.ts` already implement formula-safe CSV generation (`toCsv`, `exportLimits.maxRows = 10_000`) and `user.export` audit logging.

## Goals / Non-Goals

- Goals: add `filters`, `rowActions`, and `export` to `customPage()` with full TypeScript inference, strict server-side permission checks, audit logging for mutations and exports, backwards compatibility, and minimal UI bundle growth.
- Non-Goals: bulk multi-row selection on custom pages, page-level toolbar actions, or custom client components.

## Decisions

### 1. Filters (`filters` option)

`filters` is a record mapping each filter key to `{ label?: string; options: readonly (string | { value: string; label: string })[] }`:
- Startup validation:
  - Up to 6 filters per page, up to 50 options per filter.
  - Filter keys must match `CUSTOM_ID_PATTERN` (`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`) and must not be reserved query names `"search"`, `"page"`, `"id"`, or `"filters"`.
  - Options must be a non-empty array with non-empty unique `value` strings and non-empty `label` strings.
  - `label` defaults to a readable form of the key (`formatFieldLabel` equivalent).
- Runtime handling:
  - Client sends active filters as a JSON-encoded `filters` query parameter on `GET /admin-dashboard/page` and `GET /admin-dashboard/page/export`, and stores each active filter directly in the browser URL as `?<filterKey>=<value>` (resetting `page` to 1 when changed).
  - Server parses `filters` safely (plain JSON object with `Object.hasOwn`) and builds a typed `filters` object containing **only** declared filter keys, where each value is either an exact declared option `value` or `null`. Unknown keys or undeclared option values become `null` (stale bookmarks never break the page, and arbitrary user strings never reach `load`).
  - `load` receives `{ admin, search, filters, page, pageSize, context }`. Pages without `filters` receive `{}`.
  - TypeScript infers `filters` values as the union of each filter's option values `| null`.

### 2. Row actions (`rowActions` option and `pageRowAction()` helper)

`pageRowAction()` mirrors `userAction()` / `organizationAction()` with:
- `id`: `CUSTOM_ID_PATTERN`, unique within the page
- `label`, `description?`, `destructive?`, `fields?` (exact same `ActionField` types, validation, `audit: true`, and Standard Schema validators as `actions.ts`)
- `roles?`: defaults to the parent page's `roles`. At `init()`, every explicit role must be in `adminRoles` AND must be allowed by the parent page's `roles` (so a row action cannot be configured for a role that cannot open the page).
- `run`: `({ rowId, input, admin, runId, context }) => ActionResult | Promise<ActionResult>`

Row metadata & response shape (backwards-compatible):
- When a page declares `rowActions`, `columns` cannot declare keys named `"rowId"` or `"rowActions"` (checked at startup).
- Each row returned by `load` may include `rowId?: string` (trimmed non-empty string, max 200 chars) and optional `rowActions?: readonly string[]`.
  - If `rowId` is omitted or invalid, the row has no actions.
  - If `rowActions` is omitted on a row with a valid `rowId`, all row actions permitted for the viewing admin's role are shown on that row.
  - If `rowActions` is provided, only listed action IDs that are both declared on the page and permitted for the viewing admin's role are shown (in the page's action order or row's order, deduplicated).
- `GET /admin-dashboard/page` keeps `rows: Record<string, SerializedPageCell>[]` unchanged and adds `rowMeta?: Array<{ id: string; actions: string[] } | null>` only when the page has visible row actions for this admin.
- Session menu entry for a page includes `filters`, `canExport`, and `rowActions` (serialized metadata of only the row actions permitted for this admin, using the exact same `CustomAction` shape as `actions.ts`).

Execution endpoint:
- `POST /admin-dashboard/page/run-action` (guarded by `access` middleware)
- Body: `{ page: string, action: string, rowId: string (min 1, max 200), input?: Record<string, unknown>, runId: uuid }`
- Permission check: must satisfy both `canViewPage(powers, page.id)` and `canRunPageRowAction(powers, page.id, action.id)`. Unknown/forbidden page or action all return identical `404 PAGE_ACTION_NOT_FOUND` without calling `run`.
- Role power: `dashboard:run-page-action:<pageId>:<actionId>` registered in `getRolePowers()` for `protectHigherRoles`.
- Audit log: recorded as `page.run-action` with `details: { page, action, rowId, ...auditFields }`.
- Note for apps (documented in `docs/pages.md`): `rowActions` in `load` controls UI visibility only; `run` must still verify on the server that `rowId` exists and is eligible before mutating.

### 3. CSV export (`export` option)

- `export?: boolean | { roles?: string[] }` (default `false`).
- Startup validation: `export` requires `columns` to be defined (throws `BetterAuthError` if enabled without `columns`). If `export.roles` is set, every role must be in `adminRoles` and allowed by the parent page's `roles` (checked at `init()`).
- Role power: when `export` has explicit `roles` narrower than the page's `roles` (or always when `export` is enabled), register `dashboard:export-page:<pageId>` in `getRolePowers()` so an admin who cannot export a page cannot assign a role that can.
- Endpoint: `GET /admin-dashboard/page/export?id=<pageId>&search=<...>&filters=<...>` (guarded by `access` middleware).
  - Returns `404 PAGE_NOT_FOUND` if the page does not exist, export is disabled, or the admin lacks permission.
  - Fetches rows by calling `pageDef.load({ admin, search, filters, page, pageSize: 100, context })` iteratively starting at `page = 1` up to `exportLimits.maxRows` (default 10,000, max 100 iterations):
    - Stops early if `rows.length === 0`, `rows.length < pageSize`, `total === null` (non-paginated page: stops after page 1 to avoid infinite loops), or `collected.length >= total` or `collected.length > maxRows`.
    - Sets `isTruncated = true` if `total !== null && total > maxRows`, or if more than `maxRows` rows were yielded, or if the 100-page safety cap was reached with more rows remaining.
  - Sanitizes every row with `sanitizeRows`, converts cells to CSV values (Date → ISO string, link objects → `cell.text`, boolean → `true`/`false`, null → `""`), and builds CSV with `toCsv()` (formula-injection safe).
  - Records `page.export` in `admin_audit_log` with `details: { page, search, filters, rows }`.
  - Returns `{ csv, rows, isTruncated }` matching `/admin-dashboard/users/export`.

### 4. Shared server & client reuse

- Extract `validateActionFields`, `validateActionInput`, `executeAction`, `describeActionAuditFields`, and `serializeAction` helpers from `actions.ts` so `pages.ts` reuses the exact same field validation, `runId` handling, and audit field extraction without duplication.
- Export `ActionDialog` from `client/app/components/custom-actions.tsx` so `pages.$pageId.tsx` renders row-action dialogs with zero duplicate form code.
- Reuse CSV blob download logic (tiny shared helper in `client/app/lib/utils.ts` or `dashboard-api.ts`) between `users.index.tsx`, `audit-log.tsx`, and `pages.$pageId.tsx`.

## Risks / Trade-offs

- **Non-paginated `load` during export:** If an app ignores `page` and returns rows without `total`, stopping after page 1 prevents duplicate/infinite loops. Document this clearly in `docs/pages.md`.
- **UI bundle size:** Reusing `ActionDialog`, `Select`, and `Button` keeps bundle growth under ~2 KB gzipped.
