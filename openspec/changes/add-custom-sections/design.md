## Context

- Custom actions (`actions.ts`) established target-scoped helpers (`userAction()`, `organizationAction()`), fresh database target reads (`ActionUser`, `ActionOrganization`), session hints (`actions: { hasUser, hasOrganization }`), and role-power enforcement.
- Custom pages (`pages.ts`) established typed `columns` + `rows`, safe cell serialization (`PageCell`, `PageCellLink`, `isSafeHref`, plain-JSON `{ type: "date", value }` markers), and error isolation (`{ error }` vs thrown error).
- `add-custom-pages/proposal.md` explicitly noted custom data on user and organization pages as the natural next step reusing `columns` and `load`.

## Goals / Non-Goals

- Goals: show app-owned data on user and organization pages with one server function, zero migrations, strict permission enforcement, and minimal UI bundle growth.
- Non-Goals: in-section pagination/search, custom React components, per-row mutations inside sections (covered separately when enhancing custom pages).

## Decisions

### 1. Options and helpers

`userSection()` and `organizationSection()` share the same option shape, differing only in target (`"user"` vs `"organization"`) and `load` context:

| Option | Default | Notes |
| --- | --- | --- |
| `id` | required | Lowercase letters, digits and dashes (`/^[a-z0-9]+(?:-[a-z0-9]+)*$/`). Unique per target type (`user` and `organization` namespaces are separate, matching `actions`). |
| `label` | required | Heading of the panel. |
| `description` | none | Helper text under the panel heading. |
| `roles` | `["admin"]` | Dashboard roles that may view this section. Users in `adminUserIds` always may. |
| `columns` | none | Key and heading of each table column, in order. |
| `empty` | `"No entries."` | Message shown when `columns` is defined and `rows` is empty. |
| `load` | required | Runs on your server when an admin opens the user or organization page. |

Startup validation stops the app with a `BetterAuthError` on:
- invalid or duplicate `id` within the same target type
- empty `label` or non-string `description` / `empty`
- invalid `roles`, or at `init()` an explicit role that is not in `adminRoles`
- invalid `columns` keys or labels
- missing `load` function
- any `organizationSection()` when Better Auth's `organization` plugin is not installed

### 2. What `load` receives and returns

- `userSection` receives `{ user, admin, context }` where `user` is `ActionUser` (read fresh from the database, once per request) and `admin` is `{ id, name, email, role }`.
- `organizationSection` receives `{ organization, admin, context }` where `organization` is `ActionOrganization` (read fresh with parsed `metadata`).

`load` returns:
- `null` or `undefined` (or `void`): hides the section for this target without an extra `isAvailable` round-trip.
- `{ fields?, rows? }`:
  - `fields`: array of `{ label: string; value: PageCell }`, up to 24 entries (extra entries truncated with a server log warning). Unlike `PageStat`, `value` supports all safe cell types (text, number, bigint, boolean, `Date`, links to users/organizations/`href`, or `null`/`undefined`).
  - `rows`: array of `PageRow<K>` matching `columns`, up to 100 rows (extra rows truncated with a server log warning). Extra keys not in `columns` are stripped.
- `{ error: string }`: expected error displayed inside that section's panel with a Retry button.
- Thrown error: logged via `context.logger.error` and returned as a generic message (`"Could not load this section"`) inside that section's panel without breaking other sections or the rest of the page.

### 3. Shared cell serialization module

Extract cell types, `isSafeHref()`, `validateColumns()`, `serializeCell()`, and `serializeRows()` from `pages.ts` into `packages/express-adapter/src/plugin/custom-data.ts`. Both `pages.ts` and `sections.ts` import from it so link sanitization, date encoding, and warning logs stay identical.

On the client, extract `CellValue` and numeric-column detection from `client/app/routes/dashboard/pages.$pageId.tsx` into `client/app/components/custom-data.tsx` so `pages.$pageId.tsx` and `custom-sections.tsx` reuse the same renderer.

### 4. Endpoints and batching

- Session includes `sections: { hasUser: boolean; hasOrganization: boolean }` reflecting whether the signed-in admin can view at least one section for each target (mirrors `actions: { hasUser, hasOrganization }`). When `false`, the client makes zero section requests.
- Endpoints:
  - `GET /admin-dashboard/user/sections?userId=<id>[&id=<sectionId>]` (guarded by `access` + `listUsersMiddleware`)
  - `GET /admin-dashboard/organization/sections?organizationId=<id>[&id=<sectionId>]` (guarded by `access`, registered only when organization plugin is present; does not require `organizationManagerRoles`, matching `organizationAction()`)
- When `id` is omitted:
  - Reads the target once (`404 USER_NOT_FOUND` / `404 ORGANIZATION_NOT_FOUND` if missing).
  - Runs all sections permitted for the admin's roles in parallel (`Promise.all`), preserving configured order.
  - Omits sections that returned `null`/`undefined`.
  - Isolates errors per section: each returned entry is either `{ id, label, description, empty, columns, fields, rows }` or `{ id, label, description, error }`.
- When `id` is provided (used by a single section's Retry button):
  - Checks permission for that `id`. Unknown `id` and forbidden `id` return the same `404 SECTION_NOT_FOUND` so section names do not leak.
  - Loads only that one section and returns `{ sections: [...] }` (empty array if `load` returned `null`).

### 5. Permissions and `protectHigherRoles`

- Each section registers a power in `getRolePowers()`:
  - `dashboard:view-user-section:<id>`
  - `dashboard:view-organization-section:<id>`
- Consequence: an admin who cannot view a section cannot assign a role that can view it (preventing privilege escalation via role assignment).
- Viewing a user's sections on a higher-role user is allowed (read-only), consistent with viewing that user's profile, custom fields, and audit history.
- Cell links with `userId` downgrade to plain text when `!access.canListUsers`; `organizationId` links downgrade to plain text when the organization plugin is absent.
- Viewing sections is not recorded in the audit log, matching built-in pages and `customPage()`.

### 6. UI placement and refresh

- **User detail page (`Overview` tab):** rendered in the main column below `UserSecurity` (full main-column width so tables fit comfortably alongside the `Actions` panel on the right).
- **Organization detail page:** rendered below `ActionsPanel` and above `Members` so admins see business/billing context without scrolling past long member lists.
- **Auto-refresh:** `refresh()` on both pages reloads custom sections, so running a custom action (such as "Grant credits") immediately reflects the updated balance and ledger.
- **Loading & error states:** while initial sections load, show a compact loading placeholder; on a whole-endpoint failure show an inline error with Retry; on a per-section failure show the error inside that section's `Panel` with a Retry button that reloads only that section.

## Risks / Trade-offs

- **One slow section delays the initial batch response:** All permitted sections run in parallel via `Promise.all`, so latency is bounded by the slowest section rather than their sum, while keeping page load to a single HTTP request (important for serverless/Workers) and preventing hidden (`null`) sections from flashing.
- **UI bundle size:** Reusing `Panel`, `Table`, and a shared `CellValue` component keeps bundle growth under ~2.5 KB gzipped.
