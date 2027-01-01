# Configuration

## Options

```ts
adminPanel({
  title: "Acme Admin",
  loginUrl: "/login",
  organizationManagerRoles: ["admin"],
});
```

| Option | Default | Description |
| --- | --- | --- |
| `ui` | `true` | Serve the built-in dashboard UI at `/dashboard`. Set to `false` when hosting your own UI (such as after [`eject-ui`](./customize-ui.md)) while keeping all `/admin-dashboard/*` API endpoints active. |
| `title` | `"Better Auth Panel"` | Name shown in the dashboard. |
| `theme` | none | Logo, colors and shape. See [Theme](#theme). |
| `loginUrl` | none | Your login page. Visitors without a session go there with a `callbackURL` query parameter. By default, the dashboard shows an email and password form. |
| `organizationManagerRoles` | `["admin"]` | Roles that can change any organization. Other dashboard admins can only view them. |
| `firstAdminSetup` | `true` | While there is no admin, a signed-in user can become the first one with a code from the server's log. |
| `protectHigherRoles` | `true` | Admins cannot act on users who can do more than they can. See [Limited roles](./access.md#limited-roles). |
| `auditLog` | `false` | Records what admins do, and optionally sign-ins and other account events. See [Audit log](./audit-log.md). |
| `analytics` | `false` | Counts sign-ins, active users and countries. See [Analytics](./analytics.md). |
| `editableFields` | none | Additional fields with `input: false` that admins may change. See [Additional fields](#additional-fields). |
| `actions` | none | Custom actions on users and organizations, made with `userAction()` and `organizationAction()`. See [Custom actions](./actions.md). |
| `sections` | none | Custom read-only sections on users and organizations, made with `userSection()` and `organizationSection()`. See [Custom sections](./sections.md). |
| `pages` | none | Custom pages and menu links, made with `customPage()` and `menuLink()`. See [Custom pages](./pages.md). |

Set `loginUrl` if your admins use social login, passkeys or two-factor authentication. The built-in form only supports email and password.

## Theme

```ts
adminPanel({
  title: "Acme Admin",
  theme: {
    accent: "#7c3aed",
    logo: "/logo.svg",
    radius: 8,
    defaultMode: "system",
  },
});
```

| Option | Default | Description |
| --- | --- | --- |
| `accent` | `"#2563eb"` | Hex color of charts, active menu items and focus outlines. If you set it, primary buttons use it too. It is made darker or lighter where it would be hard to see. |
| `logo` | none | Image next to the title and in the browser tab: a path in your app or an `https` URL. |
| `radius` | `0` | Corner radius in pixels, from 0 to 12. |
| `defaultMode` | `"system"` | `"light"`, `"dark"` or `"system"`. Each admin can switch it. |

For deeper UI changes, copy the UI source into your project with `npx better-auth-panel eject-ui` while keeping the server plugin as an npm dependency, or maintain a fork. See [Customize the UI and maintain a fork](./customize-ui.md). The UI uses [shadcn/ui](https://ui.shadcn.com) conventions, and all colors are CSS variables in `app/app.css`.

## Additional fields

If your app defines `additionalFields` on users, organizations, members or teams, the dashboard shows them on the user, organization and team pages, on member rows and in the forms for new users, organizations and teams.

Fields with `input: false` are read-only by default. To let admins change specific ones in the dashboard, list them in `editableFields`:

```ts
adminPanel({
  editableFields: {
    user: ["plan", "credits"],
    organization: ["seats"],
    member: ["department"],
    team: ["costCenter"],
  },
});
```

Good to know:

- **Hidden fields:** fields with `returned: false` are never sent to the browser, not even their names. Any field without `returned: false` is visible to every admin who can view that user or organization.
- **Validation:** types, required fields and `validator.input` (sync or async) are checked by the server before saving. Changes are recorded in the audit log with the field names only, never the values.
- **Not a permission boundary:** `editableFields` prevents mistakes in the dashboard, but an admin who can create or update users can still send any field directly to Better Auth's `/admin/create-user` or `/admin/update-user` endpoints.
- **Read-only types:** fields with `bigint: true` or an unknown type are shown, but cannot be edited in the dashboard.
- **Creating organizations:** organizations cannot be created in the dashboard when the app has a required organization field without a default value that is a `date` or has `input: false`, because Better Auth's create endpoint does not accept it.
