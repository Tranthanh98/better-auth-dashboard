## 1. Server
- [x] 1.1 Share action field validation, execution, serialization, and audit-field helpers between `actions.ts` and `pages.ts`
- [x] 1.2 Add `filters`, `rowActions` (`pageRowAction()`), and `export` options to `customPage()` with startup & `init()` validation and typed `filters` / `rowActions` / `PageRow` inference
- [x] 1.3 Update `GET /admin-dashboard/page` to validate/pass `filters` and return role-filtered `rowMeta`, and update session menu entries with `filters`, `canExport`, and visible `rowActions`
- [x] 1.4 Add `POST /admin-dashboard/page/run-action` and `GET /admin-dashboard/page/export` endpoints, role powers in `getRolePowers()`, and `page.run-action` / `page.export` entries in `audit-actions.ts` & `access.test.ts`
- [x] 1.5 Add comprehensive unit, permission, audit-log, CSV export, and type tests (`pages.test.ts` and `pages.typecheck.ts`)

## 2. UI
- [x] 2.1 Export `ActionDialog` from `custom-actions.tsx`, add `runCustomPageAction` and `exportCustomPage` in `dashboard-api.ts`, and update `MenuEntry` types
- [x] 2.2 Update `pages.$pageId.tsx` with filter selects (URL-synced), Export CSV button + truncation notice, and row-action buttons opening `ActionDialog` with auto-reload on success
- [x] 2.3 Add Playwright E2E tests in `e2e/pages.spec.mjs` (filters + URL back/forward, row action dialog + refresh + audit log, CSV export, role restrictions, phone & dark mode) and visually verify in Orca browser

## 3. Example, Demo, Smoke, and Docs
- [x] 3.1 Add filters, a row action, and CSV export to the example app (`server/`), live demo (`demo/`), and Hono smoke test (`smoke/hono/auth.mjs`, `smoke/run.mjs`)
- [x] 3.2 Update `docs/pages.md`, `docs/audit-log.md`, `README.md`, `ROADMAP.md`, and `CHANGELOG.md` (`docs/access.md` already links to `docs/pages.md#permissions`)
