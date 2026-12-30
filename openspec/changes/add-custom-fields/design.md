## Context

Checked in better-auth 1.7.32:
- User fields are in `options.user.additionalFields`. Organization and member fields are in the organization plugin's `schema.organization.additionalFields` and `schema.member.additionalFields`.
- A type is `string`, `number`, `boolean`, `date`, `json`, `string[]`, `number[]`, or a list of allowed texts.
- `/admin/update-user` and `/admin/create-user` write any field without checking its type, `validator` or `input: false`. The adapter turns date texts into dates and runs `transform`.
- `/organization/create` accepts and checks additional fields, except those with `input: false`.

## Decisions

### 1. One module for definitions and checks
`custom-fields.ts` reads the definitions, removes hidden values and checks input. Every endpoint uses it.

| Field | Shown | Editable |
| --- | --- | --- |
| normal | yes | yes |
| `input: false` | yes | only if listed in `editableFields` |
| `returned: false` | no, not even its name | no |
| `bigint: true`, or a type that is not known | yes | no |

`editableFields` with a name that does not exist, or that has `returned: false`, stops the app at the start with a clear error, like the other options.

### 2. Where the data comes from
- The dashboard session returns the definitions: `customFields: { user, organization, member }`, each a list of `{ name, type, options, isRequired, hasDefault, isEditable }`. `type` is `"select"` with `options` for a list of allowed texts. Default values are not sent, only whether there is one.
- The user summary, the organization details and the member list return the values as `customFields: { [name]: value }`, for the defined and visible fields only. Dates are ISO texts.

### 3. Saving

| Endpoint | Needs |
| --- | --- |
| `POST /admin-dashboard/user/update-fields` `{ userId, fields }` | `user: ["update"]`, and the guard for higher roles |
| `POST /admin-dashboard/user/check-fields` `{ fields }` | `user: ["create"]` |
| `POST /admin-dashboard/organization/check-fields` `{ fields }` | organization manager |
| `POST /admin-dashboard/organization/update`, new optional `data.customFields` | organization manager, as today |
| `POST /admin-dashboard/organization/update-member-fields` `{ organizationId, memberId, fields }` | organization manager |

Users are still created through `/admin/create-user`, which has the audit log and role guard, with the values in `data`. Because it checks nothing, the form calls `user/check-fields` first. That is for useful error messages, not for security: an admin who may create users can already send any value to Better Auth's own endpoint. The same is true for `/admin/update-user`, so `editableFields` prevents mistakes but is not a permission. The README says so.

Organizations are still created through Better Auth's `/organization/create` endpoint. That endpoint refuses dates sent as text and ignores `input: false` fields, so the form calls `organization/check-fields` first (so invalid values never create an organization), sends the checked values, and saves any dates or `input: false` fields right after with `/admin-dashboard/organization/update`. If that second request still fails (for example a unique value), the dashboard opens the new organization's page and shows that it was created but some fields could not be saved.

### 4. Checks
- Unknown, hidden and read-only names are refused with the name in the message (`FIELD_NOT_EDITABLE`).
- Types are strict: no text for a number, no `NaN`, a valid date, an allowed option, arrays with the right items. An empty value is `null` and refused for required fields. When creating, a missing required field without a default value is refused.
- `validator.input` of the field runs, and its result is stored. Its message is shown to the admin. An asynchronous validator is awaited.
- `transform` is left to the adapter, so it does not run twice.
- Only changed fields are sent. An error from the database becomes `FIELDS_NOT_SAVED` (400) with a general message, because it may be a value that must be unique. The real error goes to the server log.
- Users are saved with `internalAdapter.updateUser`, which refreshes cached sessions. Organizations keep running the app's `beforeUpdateOrganization` and `afterUpdateOrganization` hooks.

### 5. Audit log
`user.update`, `organization.update` and `organization.update-member` list the names of changed fields, never the values.

### 6. What admins see
- User page, Overview tab: a panel "Custom fields" under "Account", with an "Edit" button that opens a dialog. The same on the organization page. Hidden when there are no fields.
- Members: "Edit fields" in the actions of a member, only when there are member fields.
- Create user and create organization: editable fields below the standard ones. Required ones are marked.
- Labels are made from the name: `companyName` becomes "Company name".
- Inputs: text, number, checkbox (a select with "Not set" when it is optional), date and time, select, one line per item for lists, and a text area for JSON with a clear message when it is not valid.
- Long values wrap, JSON is shown in a monospace block, and links in values are not clickable.

## Risks / Trade-offs

- **A sensitive field without `returned: false` becomes visible to admins** → documented; every admin who can list users can see it
- **Changing a field that another system owns** → `input: false` is read-only unless listed

## Open Questions

- None
