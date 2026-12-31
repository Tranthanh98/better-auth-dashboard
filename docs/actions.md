# Custom actions

Add your own buttons to the user and organization pages, such as refunding a payment, resending a welcome email or changing a plan. Your functions run on your server, so they can call your database, mailer or billing client directly.

```ts
import {
  adminPanel,
  organizationAction,
  userAction,
  type ActionResult,
} from "better-auth-panel/plugin";

adminPanel({
  actions: [
    userAction({
      id: "refund",
      label: "Refund",
      description: "Returns money from the last payment.",
      roles: ["admin", "support"],
      destructive: true,
      fields: {
        amount: { type: "number", label: "Amount (USD)", audit: true },
        reason: { type: ["duplicate", "fraud", "other"], required: false },
        note: { type: "string", multiline: true, required: false },
      },
      isAvailable: ({ user }) => Boolean(user.stripeCustomerId),
      run: async ({ user, input, runId }): Promise<ActionResult> => {
        const payment = await findLastPayment(user.id);
        if (!payment) return { error: "This user has no payment to refund" };
        await refund(payment.id, input.amount, { idempotencyKey: runId });
        return { message: `Refunded $${input.amount}` };
      },
    }),
    organizationAction({
      id: "sync-billing",
      label: "Sync billing",
      run: async ({ organization }): Promise<ActionResult> => {
        await syncCustomer(organization.id);
        return { message: `Synced ${organization.name}` };
      },
    }),
  ],
});
```

Apps that do not set `actions` see no change and make no extra requests.

## Options

Use `userAction()` for the user page and `organizationAction()` for the organization page.

| Option        | Default     | Description                                                                                      |
| ------------- | ----------- | ------------------------------------------------------------------------------------------------ |
| `id`          | required    | Lowercase letters, digits and dashes. Unique among user actions, and among organization actions. |
| `label`       | required    | Text of the button and the dialog title.                                                         |
| `description` | none        | Shown in the Actions panel and in the dialog.                                                    |
| `roles`       | `["admin"]` | Dashboard roles that may run it. Users in `adminUserIds` always may.                             |
| `destructive` | `false`     | Uses the destructive button style.                                                               |
| `fields`      | none        | Input to ask for before running. See [Fields](#fields).                                          |
| `isAvailable` | always      | Function returning a boolean (or promise) that decides whether to offer the action for a target. |
| `run`         | required    | Function that runs on your server when the admin submits the dialog.                             |

Invalid definitions stop the server at startup: an invalid or repeated `id`, an empty `label`, an unsupported field type, an explicit role that cannot open the dashboard, or an `organizationAction()` without Better Auth's organization plugin.

If `isAvailable` throws, the action is hidden, the error is written to the server log and the rest of the page still works.

## Fields

Fields use the same format as Better Auth's `additionalFields`, limited to `string`, `number`, `boolean`, `date` and a list of allowed texts (such as `["duplicate", "fraud", "other"]`). Every field is required unless `required: false`. Empty text is refused on required `string` fields and becomes `null` on optional ones.

| Option            | Default   | Description                                                                    |
| ----------------- | --------- | ------------------------------------------------------------------------------ |
| `type`            | required  | `"string"`, `"number"`, `"boolean"`, `"date"` or a non-empty array of strings. |
| `label`           | from name | Text above the input.                                                          |
| `description`     | none      | Helper text under the input.                                                   |
| `required`        | `true`    | Set to `false` to allow leaving it empty (arrives as `null`).                  |
| `multiline`       | `false`   | For `"string"` fields only: shows a multi-line text area.                      |
| `audit`           | `false`   | Record the field's value in the audit log instead of only its name.            |
| `validator.input` | none      | Standard Schema validator (such as Zod), checked on the server.                |

The server checks every value before calling `run`, and refuses unknown fields. TypeScript infers `input` from `fields`.

## What `run` receives

- `user` or `organization`: the full row from the database, read fresh for every run. `organization.metadata` is parsed as an object (or `null` when empty or invalid JSON).
- `input`: the checked values. Optional fields left empty are `null`. `date` fields arrive as `Date` objects.
- `admin`: `{ id, name, email, role }` of the admin who ran the action.
- `runId`: a UUID for this dialog session. See [Running twice](#running-twice).
- `context`: Better Auth's `AuthContext`, for apps that need `context.adapter`, `context.internalAdapter` or `context.logger`.

`isAvailable` receives `{ user, admin, context }` or `{ organization, admin, context }`.

## Results and errors

`run` returns nothing, `{ message }` or `{ error }`:

- **Nothing or `{ message }`:** the dialog closes, the message is shown (or `"<label>: done"` without one) and the page reloads its data and actions list.
- **`{ error }`:** for expected problems, such as a missing payment. The server responds with HTTP 400 (`ACTION_REFUSED`) and the dialog stays open with that text and what the admin typed.
- **Thrown error:** any thrown error, including a Better Auth `APIError`, may contain secrets. The admin sees `"The action failed"` (HTTP 500, `ACTION_FAILED`) and the real error goes only to `context.logger.error`.

## Permissions

- `roles` is the only permission for an action. `run` runs directly in your app with full server access, so check anything else you need inside `run` or `isAvailable`.
- Organization actions do not require `organizationManagerRoles`: any dashboard admin with one of the action's `roles` (or in `adminUserIds`) may run it.
- User actions also require `user: ["list"]`, because they live on the user page.
- Unknown actions and actions that an admin's role may not run return the same 404 response (`ACTION_NOT_FOUND`), so names do not leak.
- **Protected users and role assignment:** actions count as role permissions. An admin cannot run a user action on a user who has permissions (including actions) that the admin lacks, and cannot assign a role that can run an action they cannot. See [Limited roles](./access.md#limited-roles).

## Running twice

A slow request can be submitted again if an admin thinks it failed. The dashboard disables the button while the action runs and never retries automatically.

When the dialog opens, it creates a v4 UUID (`runId`) and keeps the same `runId` if the admin tries again after an error. Pass `runId` as an idempotency key to payment providers or store it yourself when an action must not run twice. If a provider refuses the key because the input changed, close the dialog and open it again: that makes a new `runId`.

```ts
userAction({
  id: "charge",
  label: "Charge",
  run: async ({ user, runId }): Promise<ActionResult> => {
    await chargeCustomer(user.id, { idempotencyKey: runId });
    return { message: "Charged" };
  },
});
```

If the action changes a number, such as a balance, let the database add to it. Reading `user.credits` and writing back the sum loses one of two changes that happen at the same time. "Grant credits" in [`server/src/auth.ts`](../server/src/auth.ts) does both: it stores the `runId` and adds the credits in one transaction.

## Audit log

When the [audit log](./audit-log.md) is on, every attempt is recorded as `user.run-action` or `organization.run-action` with the admin, target, action `id` and the names of filled-in fields.

- Field values are not stored by default, because they may contain personal data. Add `audit: true` to a field to record its value (for example, the refund amount).
- Reserved audit detail names (`action`, `fields`, `from`, `to`, `impersonatedBy`) cannot use `audit: true`.
- Refused and failed runs are recorded as `failed` with their error code (`ACTION_NOT_FOUND`, `HIGHER_ROLE_PROTECTED`, `ACTION_UNAVAILABLE`, `ACTION_REFUSED` or `ACTION_FAILED`). The text of `{ error }` is never written to the log.

## Calling `auth.api` inside `run` (TS7022)

If `run` calls your own `auth.api` inside `betterAuth({ ... })`, TypeScript can report `TS7022` (circular type reference) or infer `auth` as `any`. Add an explicit `: Promise<ActionResult>` return type to `run`:

```ts
export const auth = betterAuth({
  // ...
  plugins: [
    admin(),
    adminPanel({
      actions: [
        userAction({
          id: "send-password-reset",
          label: "Send password reset",
          run: async ({ user }): Promise<ActionResult> => {
            await auth.api.requestPasswordReset({
              body: { email: user.email },
            });
            return { message: "Email sent" };
          },
        }),
      ],
    }),
  ],
});
```

Endpoints that need a signed-in admin, such as those of the admin plugin, refuse this kind of call, because `run` passes no session. Use `context.internalAdapter` instead, for example `context.internalAdapter.deleteUserSessions(user.id)`.
