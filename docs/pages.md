# Custom pages and menu links

Add your own pages to the dashboard with figures and a searchable, paginated table — such as payments, credits or support tickets — or add links to other tools and your app's own admin pages. Your `load` function runs on your server, so it can query your database or billing provider directly.

```ts
import {
  adminPanel,
  customPage,
  menuLink,
  type PageResult,
} from "better-auth-panel/plugin";
import { desc, ilike, or, sql } from "drizzle-orm";
import { db, schema } from "./db";

adminPanel({
  pages: [
    customPage({
      id: "credits",
      label: "Credits",
      description: "Credit balances for all users.",
      roles: ["admin", "support"],
      search: "Search by name or email",
      columns: {
        user: "User",
        plan: "Plan",
        credits: "Credits",
        joined: "Joined",
      },
      load: async ({ search, page, pageSize }): Promise<PageResult> => {
        const pattern = search
          ? `%${search.replace(/[\\%_]/g, "\\$&")}%`
          : null;
        const filter = pattern
          ? or(
              ilike(schema.user.name, pattern),
              ilike(schema.user.email, pattern)
            )
          : undefined;
        const [users, [summary]] = await Promise.all([
          db
            .select({
              id: schema.user.id,
              name: schema.user.name,
              email: schema.user.email,
              plan: schema.user.plan,
              credits: schema.user.credits,
              createdAt: schema.user.createdAt,
            })
            .from(schema.user)
            .where(filter)
            .orderBy(desc(schema.user.credits), desc(schema.user.createdAt))
            .limit(pageSize)
            .offset((page - 1) * pageSize),
          db
            .select({
              total: sql<number>`count(*)::int`,
              totalCredits: sql<number>`coalesce(sum(${schema.user.credits}), 0)::int`,
            })
            .from(schema.user)
            .where(filter),
        ]);
        return {
          stats: [
            { label: "Total credits", value: summary?.totalCredits ?? 0 },
          ],
          rows: users.map((user) => ({
            user: { text: user.name || user.email, userId: user.id },
            plan: user.plan ?? "free",
            credits: user.credits ?? 0,
            joined: user.createdAt,
          })),
          total: summary?.total ?? 0,
        };
      },
    }),
    menuLink({
      label: "Stripe",
      href: "https://dashboard.stripe.com",
      roles: ["admin", "support"],
    }),
  ],
});
```

Entries appear in the menu in the order you list them, after the built-in tabs. Apps that do not set `pages` see no change and make no extra requests.

## Options

### `customPage()`

| Option        | Default     | Description                                                               |
| ------------- | ----------- | ------------------------------------------------------------------------- |
| `id`          | required    | Lowercase letters, digits and dashes, unique. Used in `/pages/<id>`.      |
| `label`       | required    | Text in the menu and title of the page.                                   |
| `description` | none        | Text shown below the title.                                               |
| `roles`       | `["admin"]` | Dashboard roles that may open it. Users in `adminUserIds` always may.     |
| `search`      | `false`     | Shows a search field. Pass `true`, or its placeholder text.               |
| `columns`     | none        | Key and heading of each table column, in order.                           |
| `load`        | required    | Function that runs on your server when an admin opens or searches the page. |

### `menuLink()`

| Option  | Default     | Description                                                              |
| ------- | ----------- | ------------------------------------------------------------------------ |
| `label` | required    | Text in the menu.                                                        |
| `href`  | required    | An `http(s)` URL, or a path in your app starting with `/`.               |
| `roles` | `["admin"]` | Dashboard roles that see the link. Users in `adminUserIds` always see it. |

Links to other sites open in a new tab with `rel="noopener noreferrer"`. A path starting with `/` leaves the panel as a normal link.

`roles` on `menuLink()` only hides the link in the menu; it does not protect the target page. Always check permissions on the target page itself.

Invalid definitions stop the server at startup: an invalid or repeated `id`, an empty `label`, an unsafe `href` (such as `javascript:`, `data:`, `//host` or `/\host`), or an explicit role that cannot open the dashboard.

## What `load` receives and returns

`load` receives `{ admin, search, page, pageSize, context }`:

- `admin`: `{ id, name, email, role }` of the admin viewing the page.
- `search`: trimmed search text, at most 200 characters, or `""` when empty or when `search` is off.
- `page`: whole number starting at `1`.
- `pageSize`: always `25`.
- `context`: Better Auth's `AuthContext`, for apps that need `context.adapter`, `context.internalAdapter` or `context.logger`.

It returns `{ stats, rows, total }` (all optional) or `{ error }`:

- `stats`: up to 6 figures `{ label, value }` where `value` is a string, number or `bigint`.
- `rows`: one object per row with the keys of `columns`. TypeScript reports a wrong column key when `load`'s return type is inferred. Extra fields are dropped by the server, and more than 100 rows are cut with a warning in the log.
- `total`: total number of matching rows (a whole number `>= 0`). Without it, pagination is hidden.
- `{ error }`: a message for the admin, shown with a **Try again** button. Any thrown error (including a Better Auth `APIError`) may contain secrets, so the admin sees `"Could not load this page"` and the real error goes only to `context.logger.error`.

### Cell values

Each cell can be:

- A string, number, `bigint` (shown as text), boolean (`Yes` / `No`), `Date`, `null` or `undefined`.
- `{ text, userId }`: links to that user's page in the panel. For an admin without `user: ["list"]`, the server sends plain text without the ID.
- `{ text, organizationId }`: links to that organization's page in the panel.
- `{ text, href }`: follows the same safe-address rules as `menuLink()`.

Strings are always rendered as plain text — never as HTML, and never turned into a date. Numbers are right-aligned with tabular digits. Invalid values (such as `NaN`, `Infinity`, an invalid `Date`, an arbitrary object or an unsafe `href`) become empty cells with one warning per column in the server log.

## Permissions

- The server checks the admin's role on every request. Unknown pages and pages that a role may not open return the same 404 response (`PAGE_NOT_FOUND`), and `load` is not called.
- **Role assignment and higher-role protection:** each custom page adds a role power (`dashboard:view-page:<id>`), just like [custom actions](./actions.md#permissions). An admin who cannot open a page cannot assign a role that can. As a result, if you give a page only to `support` without listing `admin`, an `admin` without the `support` role can no longer manage `support` users. List `admin` in `roles` as well (for example, `roles: ["admin", "support"]`). Menu links add no power.
- Opening a custom page is not written to the audit log.

## Calling `auth.api` inside `load` (TS7022)

If `load` calls your own `auth.api` inside `betterAuth({ ... })`, TypeScript can report `TS7022` (circular type reference) or infer `auth` as `any`. Add an explicit `: Promise<PageResult>` return type to `load`:

```ts
export const auth = betterAuth({
  // ...
  plugins: [
    admin(),
    adminPanel({
      pages: [
        customPage({
          id: "recent-users",
          label: "Recent users",
          columns: { email: "Email", name: "Name" },
          load: async ({ page, pageSize }): Promise<PageResult> => {
            const listed = await auth.api.listUsers({
              query: { limit: pageSize, offset: (page - 1) * pageSize },
              headers: new Headers(),
            });
            return {
              rows: listed.users.map((user) => ({
                email: { text: user.email, userId: user.id },
                name: user.name,
              })),
              total: listed.total,
            };
          },
        }),
      ],
    }),
  ],
});
```
