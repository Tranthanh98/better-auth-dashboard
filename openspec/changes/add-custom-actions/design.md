## Context

- The app's functions run on the server, inside the app, so they can use its database, Stripe client or mailer directly. The dashboard UI is prebuilt and can only receive data.
- `additionalFields` already has field types, server checks and form inputs (`custom-fields.ts`, `custom-fields.tsx`).
- Checked with a draft of the types: `input` can be inferred from `fields`. A function that calls the app's own `auth.api` fails with TS7022, because the type of `auth` then depends on itself. An explicit return type fixes it.

## Goals / Non-Goals

- Goals: one short definition per action, typed input, the same protections as built-in actions
- Non-Goals: a workflow engine, a form builder, UI plugins

## Decisions

### 1. A list of actions, made with helpers
`userAction()` and `organizationAction()` return a plain definition. They exist for the types: `input` and the target are typed without generics in the app's code.

| Option | Default | |
| --- | --- | --- |
| `id` | required | Lowercase letters, digits and dashes. Unique among user actions, and among organization actions |
| `label` | required | Text of the button and the dialog's title |
| `description` | none | Shown in the panel and in the dialog |
| `roles` | `["admin"]` | Dashboard roles that may run it. Users in `adminUserIds` always may |
| `destructive` | `false` | Red button |
| `fields` | none | Input to ask for |
| `isAvailable` | always | Whether to offer it for this target |
| `run` | required | The function |

An invalid definition stops the app at the start with a clear error: a wrong or repeated `id`, an empty `label`, an unknown field type, a role that cannot open the dashboard, or `organizationAction()` without the organization plugin. The default role is not checked, because an app may have no `admin` role; then only `adminUserIds` may run the action.

### 2. What the function receives

- `user` or `organization`: the full row from the database, read again for every run
- `input`: the checked values. Optional fields that are left empty are `null`
- `admin`: `{ id, name, email, role }` of the person who runs it
- `runId`: see decision 5
- `context`: Better Auth's context, for apps that need its adapter or logger

It returns nothing, `{ message }` or `{ error }`. Without a message, the dashboard shows "Refund: done".

- `{ error }` is for expected problems. The admin sees the text (`ACTION_REFUSED`, 400).
- A thrown error may contain secrets. The admin sees "The action failed" (`ACTION_FAILED`, 500) and the real error goes to the server log.

Alternative: an `ActionError` class to throw. Rejected, because `instanceof` breaks when an app loads both the ESM and CommonJS builds, and a returned value is easier to type.

### 3. Endpoints

| Endpoint | Needs |
| --- | --- |
| `GET /admin-dashboard/user/actions?userId` | `user: ["list"]` |
| `POST /admin-dashboard/user/run-action` `{ userId, action, input, runId }` | `user: ["list"]`, a role of the action, and the guard for higher roles |
| `GET /admin-dashboard/organization/actions?organizationId` | dashboard access |
| `POST /admin-dashboard/organization/run-action` `{ organizationId, action, input, runId }` | dashboard access, and a role of the action |

- The lists return only what this admin may run on this target: `{ id, label, description, isDestructive, fields }`. For a protected user, the list is empty.
- The session says whether this admin has any user or organization actions, so pages of apps without actions make no extra request.
- `run-action` checks everything again, in this order: role, target, `isAvailable`, input. An unknown action and one that the role may not run give the same answer (`ACTION_NOT_FOUND`, 404), so names do not leak.
- `isAvailable` that throws hides the action and logs the error. It does not break the page.
- Organization actions do not need `organizationManagerRoles`: `roles` is the permission. The docs say so.

### 4. Actions count as permissions
The dashboard refuses to assign a role with more permissions than your own. Actions must be part of that comparison. Otherwise an admin who may not refund, but may assign roles, could give themselves a role that can. `getRolePowers` therefore adds `dashboard:run-user-action:<id>` and `dashboard:run-organization-action:<id>` for each role that may run it.

Result: a user who may run an action that you may not is protected from you, like today for other permissions.

With `protectHigherRoles: false`, none of this applies, as today.

### 5. Running twice
A slow request can be sent again by a person who thinks it failed, and a second refund is real money.

- The button is disabled while the action runs, and the client never retries by itself.
- The dialog makes a `runId` (UUID) when it opens and keeps it when the admin tries again after an error. The app can pass it to Stripe or store it.

The dashboard does not block repeated runs by itself. That needs a table, which would break "no migration by default".

### 6. Fields
Same format as Better Auth's `additionalFields`, limited to `string`, `number`, `boolean`, `date` and a list of allowed texts. As there, a field is required unless `required: false`, and `validator.input` runs on the server.

Extra options: `label` (default: made from the name), `description`, `multiline` for text, and `audit`.

The type checks in `custom-fields.ts` are split from the code that reads Better Auth's options, so both features use one implementation.

### 7. Audit log
- Actions: `user.run-action` and `organization.run-action`, with the target, the action's `id` and the names of filled-in fields.
- Values are not recorded, because they can be personal. `audit: true` on a field records its value, such as the amount of a refund.
- Refused and failed runs are recorded as failed. The text of `{ error }` is not recorded.
- The history shows "Run action", with `action: refund, amount: 20`.

### 8. What admins see
- User and organization page: a panel "Actions", above "Danger zone" on the user page. Each row has the description and a button with the label, like "Danger zone". No panel when there is nothing to run.
- Every action opens a dialog with the description, the inputs and one button named after the action. This also prevents a wrong click.
- Success: the dialog closes, the message is shown and the page loads its data again. Error: the dialog stays open with the message and what was typed.

## Risks / Trade-offs

- **`auth` becomes `any` when `run` calls it without a return type** → every example has `Promise<ActionResult>`, the docs explain the error, and a type test covers both cases
- **An action of the app skips its own rules** → the docs say that `run` has full access and that `roles` is its only permission
- **Slow `isAvailable` delays the panel** → the panel loads separately from the rest of the page
- **UI size**: 226.8 KB of 250 KB today → existing inputs and dialogs are reused; the limit does not change

## Open Questions

- None
