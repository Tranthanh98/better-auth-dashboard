# Change: Custom pages and menu links (0.6)

## Why

Admins work with more than users and organizations: payments, support tickets, feature requests. Today they switch between the panel and other tools, or the app builds its own admin pages. With custom pages, the app writes one function that returns data, and the panel shows it as a page.

## What Changes

- A new `pages` option, with the helpers `customPage()` and `menuLink()`.
- `customPage()` adds a page with figures and a table. The app returns the data, the panel draws it in its own style, with search and pagination.
- Table cells can link to a user or an organization in the panel, where custom actions are one click away.
- `menuLink()` adds a link to another address, such as Stripe or the app's own admin page.
- Each page and link says which roles see it. The default is `admin` only.

```ts
import { adminPanel, customPage, menuLink, type PageResult } from "better-auth-panel/plugin";

adminPanel({
  pages: [
    customPage({
      id: "payments",
      label: "Payments",
      roles: ["admin", "support"],
      search: true,
      columns: { customer: "Customer", amount: "Amount", paidAt: "Paid" },
      load: async ({ search, page, pageSize }): Promise<PageResult> => {
        const { items, total, revenue } = await findPayments({ search, page, pageSize });
        return {
          stats: [{ label: "Revenue this month", value: revenue }],
          rows: items.map((payment) => ({
            customer: { text: payment.email, userId: payment.userId },
            amount: `$${payment.amount}`,
            paidAt: payment.createdAt,
          })),
          total,
        };
      },
    }),
    menuLink({ label: "Stripe", href: "https://dashboard.stripe.com" }),
  ],
});
```

Apps that do not use `pages` see no change.

## Out of Scope

- The app's own React components or HTML inside the panel. For that, link to a page of the app with `menuLink()`
- Forms, buttons and charts on custom pages
- Filters, sorting and CSV export of custom tables
- Custom data on the user and organization pages, such as a user's payments: a good next step that can reuse `columns` and `load`

## Impact

- Affected specs: `custom-pages` (new)
- Affected code: `packages/express-adapter/src/plugin/` (new `pages.ts`; `access.ts`, `index.ts`), `client/` (menu, new route), example app, docs, website
- No migration, no new dependency, and no change to the Content Security Policy
