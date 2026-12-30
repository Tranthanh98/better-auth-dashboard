# Change: Custom actions on users and organizations (0.5)

## Why

Support teams need more than what Better Auth knows: refund a payment, resend a welcome email, change a plan. Today an app must build its own admin page for that. With custom actions, the app adds a button to the dashboard and writes only the function behind it.

## What Changes

- A new `actions` option, with the helpers `userAction()` and `organizationAction()`.
- The user and organization pages get an "Actions" panel with the app's buttons.
- An action can ask for input. The dashboard makes the form and the server checks every value.
- Each action says which roles may run it. The default is `admin` only.
- An action can hide itself, for example when a user has nothing to refund.
- Runs are recorded in the audit log, when it is on.

```ts
import { adminDashboard, userAction, type ActionResult } from "better-auth-admin/plugin";

adminDashboard({
  actions: [
    userAction({
      id: "refund",
      label: "Refund",
      description: "Returns money from the last payment.",
      roles: ["admin", "support"],
      destructive: true,
      fields: {
        amount: { type: "number", audit: true },
        reason: { type: ["duplicate", "fraud", "other"], required: false },
      },
      isAvailable: ({ user }) => Boolean(user.stripeCustomerId),
      run: async ({ user, input, runId }): Promise<ActionResult> => {
        const payment = await findLastPayment(user.id);
        if (!payment) return { error: "This user has no payment to refund" };
        await refund(payment.id, input.amount, { idempotencyKey: runId });
        return { message: `Refunded $${input.amount}` };
      },
    }),
  ],
});
```

Apps that do not use `actions` see no change.

## Out of Scope

- Running an action on many users at once
- Actions on members, teams and sessions, or without a target
- Custom pages and menu links: a separate change in 0.5
- Progress of long jobs: the action starts the job and returns a message
- The app's own React components inside the dashboard

## Impact

- Affected specs: `custom-actions` (new)
- Affected code: `packages/express-adapter/src/plugin/` (new `actions.ts`; `access.ts`, `role-guard.ts`, `audit-actions.ts`, `custom-fields.ts`, `index.ts`), `client/` (user and organization pages), example app, docs, website
- No migration and no new dependency
