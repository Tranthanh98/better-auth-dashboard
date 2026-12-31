# Custom sections

Show your app's own read-only data right on the user and organization pages — such as a user's subscription, credit balance, recent invoices, or an organization's seat usage. Your `load` function runs on your server, so it can query your database or billing provider directly.

```ts
import {
  adminPanel,
  organizationSection,
  userSection,
  type SectionResult,
} from "better-auth-panel/plugin";
import { desc, eq } from "drizzle-orm";
import { db, schema } from "./db";

adminPanel({
  sections: [
    userSection({
      id: "credits-history",
      label: "Credit grants",
      description: "Recent credits granted to this user.",
      roles: ["admin", "support"],
      columns: {
        reason: "Reason",
        note: "Note",
        amount: "Credits",
        grantedAt: "Granted",
      },
      empty: "No credits granted yet.",
      load: async ({
        user,
      }): Promise<
        SectionResult<"reason" | "note" | "amount" | "grantedAt">
      > => {
        const grants = await db
          .select({
            amount: schema.creditGrant.amount,
            reason: schema.creditGrant.reason,
            note: schema.creditGrant.note,
            createdAt: schema.creditGrant.createdAt,
          })
          .from(schema.creditGrant)
          .where(eq(schema.creditGrant.userId, user.id))
          .orderBy(desc(schema.creditGrant.createdAt))
          .limit(10);
        return {
          fields: [
            { label: "Current balance", value: Number(user.credits ?? 0) },
            { label: "Recent grants shown", value: grants.length },
          ],
          rows: grants.map((grant) => ({
            reason: grant.reason ?? "—",
            note: grant.note ?? "—",
            amount: grant.amount,
            grantedAt: grant.createdAt,
          })),
        };
      },
    }),
    organizationSection({
      id: "seat-usage",
      label: "Seat usage",
      roles: ["admin", "support"],
      load: async ({ organization, context }): Promise<SectionResult> => {
        const memberCount = await context.adapter.count({
          model: "member",
          where: [{ field: "organizationId", value: organization.id }],
        });
        const seatLimit = Number(organization.seats ?? 5);
        return {
          fields: [
            { label: "Seats in use", value: `${memberCount} of ${seatLimit}` },
            { label: "Available seats", value: Math.max(seatLimit - memberCount, 0) },
          ],
        };
      },
    }),
  ],
});
```

Sections appear in the order you list them: on the user page's **Overview** tab (below Sign-in security) and on the organization page (below Actions). Whenever an admin runs a [custom action](./actions.md) or updates the user or organization, the sections reload automatically so updated figures and tables appear right away.

Apps that do not set `sections` see no change and make no extra requests.

## Options

Use `userSection()` for the user page and `organizationSection()` for the organization page.

| Option        | Default         | Description                                                                                        |
| ------------- | --------------- | -------------------------------------------------------------------------------------------------- |
| `id`          | required        | Lowercase letters, digits and dashes. Unique among user sections, and among organization sections. |
| `label`       | required        | Heading of the panel.                                                                              |
| `description` | none            | Helper text shown under the panel heading.                                                         |
| `roles`       | `["admin"]`     | Dashboard roles that may view this section. Users in `adminUserIds` always may.                    |
| `columns`     | none            | Key and heading of each table column, in order.                                                    |
| `empty`       | `"No entries."` | Message shown when `columns` is set and `rows` is empty.                                           |
| `load`        | required        | Function that runs on your server when an admin opens the page.                                    |

Invalid definitions stop the server at startup: an invalid or repeated `id`, an empty `label`, an empty `empty` string, invalid `columns`, an explicit role that cannot open the dashboard, or an `organizationSection()` without Better Auth's organization plugin.

## What `load` receives and returns

- `userSection()` receives `{ user, admin, context }`, where `user` is the full row read fresh from the database.
- `organizationSection()` receives `{ organization, admin, context }`, where `organization` is read fresh and `organization.metadata` is parsed as an object (or `null` when empty or invalid JSON).
- `admin` is `{ id, name, email, role }` of the admin viewing the page.
- `context` is Better Auth's `AuthContext`.

`load` returns:

- **`null` or `undefined`:** hides the section for this user or organization.
- **`{ fields, rows }`** (both optional):
  - `fields`: up to 24 `{ label, value }` pairs shown in a grid at the top of the panel.
  - `rows`: up to 100 objects whose keys match `columns`. TypeScript reports a wrong key when inferred.
- **`{ error }`:** for expected problems, such as a billing provider that is not connected. Shown inside that section's panel with a **Try again** button.

If `load` throws an error, the real error goes only to `context.logger.error` and that section shows `"Could not load this section"` with a **Try again** button. Other sections and the rest of the page still work normally, and clicking **Try again** reloads only the failing section.

## Values and links

Both `fields` values and `rows` cells accept the same safe types as [custom pages](./pages.md):

- Text, numbers, `bigint`, booleans, `Date`, `null` or `undefined`
- `{ text, userId }`: links to a user in the panel (plain text for admins who may not list users)
- `{ text, organizationId }`: links to an organization in the panel (plain text when the organization plugin is not installed)
- `{ text, href }`: an `http(s)` URL (opens in a new tab) or a path in your app starting with `/`

Values are always shown as text, never as HTML. Text that looks like an ISO date stays plain text. Extra row keys not in `columns` are dropped, and invalid values or unsafe links (such as `javascript:`) become empty with a warning in the server log naming the section and field or column.

## Permissions

- `roles` controls who can view a section (default `["admin"]`). Users in `adminUserIds` can always view every section.
- User sections also require `user: ["list"]`, because they live on the user page.
- Organization sections do not require `organizationManagerRoles`: any dashboard admin with one of the section's `roles` may view them.
- **Role assignment and higher-role protection:** each section adds a role power (`dashboard:view-user-section:<id>` or `dashboard:view-organization-section:<id>`), just like [custom actions](./actions.md#permissions) and [custom pages](./pages.md#permissions). When `protectHigherRoles` is enabled (the default), an admin who cannot view a section cannot assign a role that can, and cannot manage users who have that role. As a result, if you give a section only to `support` without listing `admin`, an `admin` without the `support` role can no longer manage `support` users. List `admin` in `roles` as well (for example, `roles: ["admin", "support"]`). See [Limited roles](./access.md#limited-roles).
- Requesting a section by `id` that does not exist or that the admin's role may not view returns the same `404` (`SECTION_NOT_FOUND`), so section names do not leak.
- Opening sections is read-only and is not recorded in the audit log.

## Calling `auth.api` inside `load` (TS7022)

If `load` calls your own `auth.api` inside `betterAuth({ ... })`, TypeScript can report `TS7022` (circular type reference) or infer `auth` as `any`. Add an explicit return type to `load`: `: Promise<SectionResult>` when the section has no `columns`, or `: Promise<SectionResult<"column1" | "column2">>` when it declares `columns` so TypeScript still checks row keys.
