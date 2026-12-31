## 1. Server
- [x] 1.1 Extract shared cell/column validation and serialization helpers from `pages.ts` into `custom-data.ts`
- [x] 1.2 Add `sections` option, `userSection()` and `organizationSection()` helpers, startup validation, and typed `SectionResult` / `SectionField` / `SectionRow` exports
- [x] 1.3 Add `GET /admin-dashboard/user/sections` and `GET /admin-dashboard/organization/sections` endpoints with target lookup, role checks, optional single-section `id` reload, safe serialization, and per-section error isolation
- [x] 1.4 Expose `sections: { hasUser, hasOrganization }` in the dashboard session response and register section powers in `getRolePowers()`
- [x] 1.5 Add unit, permission, database, and type tests covering every scenario (including `protectHigherRoles` role assignment, link downgrading, and error isolation)

## 2. UI
- [x] 2.1 Extract shared `CellValue` and numeric-column helpers into `client/app/components/custom-data.tsx` and reuse in `pages.$pageId.tsx`
- [x] 2.2 Add `customSections` API methods in `dashboard-api.ts` (using the plain JSON parser) and `CustomSections` component rendering `fields` and `rows` with loading, empty, per-section error, and targeted Retry states
- [x] 2.3 Mount `CustomSections` on the user Overview tab and organization detail page, and reload sections in `refresh()` after edits and custom actions
- [x] 2.4 Add browser E2E tests (desktop & phone, light & dark, action-to-section refresh) and verify UI gzip size stays within budget

## 3. Example, Demo, and Docs
- [x] 3.1 Add a user section (and/or organization section) to the example app (`server/`) and live demo (`demo/`), plus a smoke test check
- [x] 3.2 Add `docs/sections.md` and update `docs/configuration.md`, `docs/access.md`, `README.md`, `CHANGELOG.md`, and `ROADMAP.md`
