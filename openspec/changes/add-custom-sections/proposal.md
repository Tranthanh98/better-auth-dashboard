# Change: Custom sections on users and organizations (0.7)

## Why

Custom actions (0.5) let admins trigger app logic from a user or organization page, and custom pages (0.6) show top-level lists. What is still missing is the app's own read-only data right on the user or organization page — such as a user's subscription, credit balance, recent payments, or an organization's usage. Today an admin opens a user to click "Refund" or "Grant credits" without seeing the user's current balance or payment history.

## What Changes

- A new `sections` option on `adminPanel()`, with the helpers `userSection()` and `organizationSection()`.
- Each section runs a `load` function on your server and returns key-value `fields`, typed table `rows`, both, or `null` to hide itself for that user or organization.
- Sections appear as panels on the user Overview tab and the organization page, in the order defined, and reload automatically after a custom action or edit succeeds.
- Fields and table cells reuse the same safe value types as `customPage()` (text, numbers, booleans, `Date`, links to users, organizations, or safe `http(s)` / `/` URLs).
- Each section declares which `roles` may see it (default `["admin"]`), and counts as a role power for `protectHigherRoles`.

```ts
import {
  adminPanel,
  organizationSection,
  userSection,
  type SectionResult,
} from "better-auth-panel/plugin";

adminPanel({
  sections: [
    userSection({
      id: "billing",
      label: "Billing",
      description: "Subscription and recent payments.",
      roles: ["admin", "support"],
      columns: { invoice: "Invoice", amount: "Amount", paidAt: "Paid" },
      load: async ({ user }): Promise<SectionResult<"invoice" | "amount" | "paidAt">> => {
        const sub = await findSubscription(user.id);
        const payments = await findRecentPayments(user.id);
        return {
          fields: [
            { label: "Plan", value: sub?.plan ?? "Free" },
            { label: "Status", value: sub?.status ?? "None" },
            {
              label: "Stripe",
              value: sub
                ? { text: sub.customerId, href: `https://dashboard.stripe.com/customers/${sub.customerId}` }
                : null,
            },
          ],
          rows: payments.map((payment) => ({
            invoice: payment.number,
            amount: `$${payment.amount}`,
            paidAt: payment.createdAt,
          })),
        };
      },
    }),
    organizationSection({
      id: "usage",
      label: "Usage",
      load: async ({ organization }) => {
        const usage = await getOrganizationUsage(organization.id);
        if (!usage) return null;
        return {
          fields: [
            { label: "Seats used", value: `${usage.seats} / ${usage.limit}` },
            { label: "API calls (30d)", value: usage.apiCalls },
          ],
        };
      },
    }),
  ],
});
```

Apps that do not use `sections` see no change and make no extra requests.

## Out of Scope

- Custom React components or raw HTML inside sections
- Search, sorting, pagination or inline editing inside a section (use `customPage()` for large searchable tables and `actions` for mutations)
- Custom sections on the main Overview page, teams or members
- Recording section views in the audit log

## Impact

- Affected specs: `custom-sections` (new)
- Affected code: `packages/express-adapter/src/plugin/` (new `sections.ts` and shared cell helper extracted from `pages.ts`; `access.ts`, `index.ts`), `client/` (shared cell renderer, `custom-sections.tsx`, user and organization detail pages), example app, live demo, docs
- No migration, no new dependency, and no change to the Content Security Policy
