## ADDED Requirements

### Requirement: Filter Custom Pages
An app SHALL be able to declare dropdown `filters` on `customPage()` with allowed option values, synced with the browser URL and validated on the server before calling `load`.

#### Scenario: Filter selection and URL sync
- **WHEN** an admin selects `"Refunded"` in a `status` filter on page 2
- **THEN** the URL updates with `status=Refunded`, `page` resets to 1, and `load` receives `{ filters: { status: "Refunded" } }`

#### Scenario: Unknown or undeclared filter value
- **WHEN** a request includes an undeclared filter key or an option value not listed in `filters`
- **THEN** unknown keys are ignored and undeclared values arrive as `null` in `load`

#### Scenario: Invalid filter definition
- **WHEN** a filter uses a reserved key (`"search"`, `"page"`, `"id"`, or `"filters"`), has empty options, or duplicate option values
- **THEN** startup fails with a `BetterAuthError` naming the page and filter

### Requirement: Custom Page Row Actions
An app SHALL be able to define typed `rowActions` on `customPage()` using `pageRowAction()`, reusing the field validation, idempotency, permission, and audit log model of custom actions.

#### Scenario: Run row action and refresh
- **WHEN** an admin clicks a row action button, fills its dialog fields, and submits
- **THEN** `POST /admin-dashboard/page/run-action` validates inputs, calls `run({ rowId, input, admin, runId, context })`, records `page.run-action` in the audit log when enabled, shows the returned message, and reloads the page data

#### Scenario: Per-row action visibility
- **WHEN** a row returned by `load` specifies `rowId` and `rowActions: ["refund"]`
- **THEN** only `"refund"` (if allowed by the admin's role) is offered on that row, and rows with `rowActions: []` or without `rowId` show no action buttons

#### Scenario: Unauthorized or unknown row action
- **WHEN** an admin submits a row action whose page or action does not exist or is not allowed for their role
- **THEN** the server returns `404 PAGE_ACTION_NOT_FOUND` for both cases without calling `run`

#### Scenario: Higher-role protection for row actions
- **WHEN** `protectHigherRoles` is enabled and an admin cannot run a page row action
- **THEN** that admin cannot assign a role that can run it

#### Scenario: Invalid row action definition
- **WHEN** two row actions on the same page share an `id`, a row action lists a role not allowed by its parent page, or `columns` uses reserved keys `"rowId"` or `"rowActions"` when `rowActions` is configured
- **THEN** startup fails with a `BetterAuthError` naming the page and action

### Requirement: Export Custom Page as CSV
An app SHALL be able to enable CSV export on a `customPage()` with `export: true` or `export: { roles }`, exporting rows matching the active `search` and `filters`.

#### Scenario: Filtered CSV export
- **WHEN** an admin exports a custom page with active `search` and `filters`
- **THEN** `GET /admin-dashboard/page/export` returns formula-safe CSV matching the active `search` and `filters`, converts dates to ISO strings and link cells to plain text, and records `page.export` in the audit log when enabled

#### Scenario: Export row cap and truncation
- **WHEN** matching rows exceed `exportLimits.maxRows`
- **THEN** the export stops at the limit and returns `isTruncated: true`

#### Scenario: Export permission and disabled export
- **WHEN** an admin without export permission requests `/admin-dashboard/page/export`, or export is disabled on that page
- **THEN** the server returns `404 PAGE_NOT_FOUND` without calling `load`

#### Scenario: Export requires columns
- **WHEN** a `customPage()` enables `export` without defining `columns`
- **THEN** startup fails with a `BetterAuthError` naming the page
