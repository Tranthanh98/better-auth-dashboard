# Change: View and edit additional fields (0.4)

## Why

Most apps add their own fields to Better Auth, such as `plan`, `company` or `credits`. The dashboard does not show them, so admins still open the database for everyday questions. Creating a user even fails when the app has a required field without a default value.

## What Changes

- Show the `additionalFields` of users, organizations and members.
- Edit them with an input that matches their type, checked by the server.
- Ask for them when creating a user or an organization.
- Fields that users may not set themselves (`input: false`) are read-only, unless the app lists them in a new `editableFields` option.
- Fields with `returned: false` are never sent to the browser.

```ts
adminDashboard({
  // Fields with `input: false` that admins may change
  editableFields: { user: ["plan", "credits"], organization: ["seats"] },
});
```

## Out of Scope

- Columns, filters and sorting by additional fields in lists
- Fields that other plugins add, such as `username` and `phoneNumber`
- Additional fields of sessions, accounts, invitations and teams
- Member fields while inviting someone: they are edited afterwards

## Impact

- Affected specs: `custom-fields` (new)
- Affected code: `packages/express-adapter/src/plugin/`, `client/` (user, organization and create pages), example app, README
- No migration and no new dependency
