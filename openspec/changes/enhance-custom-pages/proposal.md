# Change: Filters, row actions and CSV export on custom pages (0.7)

## Why

Custom pages (0.6) let apps display searchable, paginated lists — such as payments, credits or support tickets — but admins still cannot filter by status or plan, act directly on a row (such as refunding a payment or approving a request), or export the filtered table as CSV. Adding `filters`, `rowActions` and `export` turns `customPage()` into a complete, self-hosted internal operations view while keeping the one-function server model.

## What Changes

- **Filters (`filters` on `customPage()`):** declare named filter dropdowns with allowed options. Selected filter values sync with the URL, reset pagination to page 1, and arrive typed in `load({ filters })` (only declared option values or `null`).
- **Row actions (`rowActions` on `customPage()` + `pageRowAction()` helper):** declare typed actions with `fields`, `roles`, `destructive`, `runId` idempotency, and audit logging (reusing the `actions` model). Each row returned by `load` may include `rowId` and an optional `rowActions` list of action IDs available on that row. Running a row action executes on the server and reloads the page on success.
- **CSV export (`export` on `customPage()`):** opt-in (`export: true` or `export: { roles }`) export of matching rows (respecting current `search` and `filters`, up to 10,000 rows), formula-injection safe via `csv.ts`, and recorded in the audit log as `page.export`.

```ts
import {
  adminPanel,
  customPage,
  pageRowAction,
  type ActionResult,
  type PageResult,
} from "better-auth-panel/plugin";

adminPanel({
  pages: [
    customPage({
      id: "payments",
      label: "Payments",
      roles: ["admin", "support"],
      search: "Search by customer or invoice",
      filters: {
        status: { label: "Status", options: ["Paid", "Refunded", "Failed"] as const },
        plan: { label: "Plan", options: ["pro", "enterprise"] as const },
      },
      export: true,
      columns: {
        invoice: "Invoice",
        customer: "Customer",
        amount: "Amount",
        status: "Status",
      },
      rowActions: [
        pageRowAction({
          id: "refund",
          label: "Refund",
          description: "Marks this payment as refunded.",
          roles: ["admin"],
          destructive: true,
          fields: {
            reason: { type: ["duplicate", "requested", "billing-error"], audit: true },
          },
          run: async ({ rowId, input, runId }): Promise<ActionResult> => {
            await refundPayment(rowId, input.reason, { idempotencyKey: runId });
            return { message: `Refunded ${rowId}` };
          },
        }),
      ],
      load: async ({ search, filters, page, pageSize }) => {
        const { items, total } = await findPayments({ search, filters, page, pageSize });
        return {
          rows: items.map((entry) => ({
            rowId: entry.id,
            rowActions: entry.status === "Paid" ? ["refund"] : [],
            invoice: entry.invoice,
            customer: { text: entry.userName, userId: entry.userId },
            amount: `$${entry.amount}`,
            status: entry.status,
          })),
          total,
        };
      },
    }),
  ],
});
```

Existing `customPage()` definitions that do not use `filters`, `rowActions`, or `export` continue to work unchanged.

## Out of Scope

- Page-level (non-row) buttons or bulk selection across custom page rows
- Free-form date-range pickers or multi-select filters (single-select options cover status/plan/type filters cleanly)
- Custom client-side column sorting or inline cell editing

## Impact

- Affected specs: `custom-pages`
- Affected code: `packages/express-adapter/src/plugin/` (`pages.ts`, `actions.ts`, `audit-actions.ts`, `audit-log.ts`, `access.ts`, `index.ts`), `client/` (`custom-actions.tsx`, `pages.$pageId.tsx`, `dashboard-api.ts`), `server/`, `demo/`, `e2e/`, `smoke/`, `docs/`
- No migration, no new dependency, and no change to the Content Security Policy
