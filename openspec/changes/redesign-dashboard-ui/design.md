## Context

The UI is embedded in the npm package, 125.3 KB gzipped today with a limit of 250 KB. It must work offline, under the app's own path and with the existing content security policy.

## Goals / Non-Goals

- Goals: easy to scan, easy to re-brand, easy to fork, accessible by keyboard, no new table
- Non-Goals: a widget builder, a theme editor, copying another product's screens

## Decisions

### 1. shadcn/ui, copied into the repository
Many developers know it, and forks own the code. Only components in use are added.

### 2. One set of CSS variables
Every color, border and radius comes from a variable with a light and a dark value. `theme` overrides them:

| Option | Default | |
| --- | --- | --- |
| `accent` | `#2563eb` | Charts, active menu item and focus. When set, primary buttons use it too |
| `logo` | none | URL of an image from the app itself |
| `radius` | `0` | Pixels, 0 to 12 |
| `defaultMode` | `"system"` | `"light"`, `"dark"` or `"system"` |

- The existing `title` option stays the product name.
- Values are validated when the plugin is created. `accent` must be a hex color and `logo` a same-origin path or an `https` URL, because both reach the page. The current content security policy already allows such images.
- Text on the accent is black or white, whichever has more contrast.

### 3. Charts are plain SVG and HTML
The charts are bars, a line and two heatmaps. Recharts, which shadcn/ui charts use, would take a large part of the size budget for these. Each chart has a tooltip, a text summary and a table view.

### 4. Fonts
The system font stack. The mockup uses Geist; embedding it costs size, and loading it from a font service breaks the "no outside calls" rule. Revisit if the result looks weak.

### 5. Counting without `GROUP BY`
Better Auth's database adapter has `count` and `findMany`, but no grouping, and the plugin must work with every adapter.
- One query reads only `createdAt` of users in the last 180 days, up to 50,000 rows, and the server groups them. It feeds the chart, the comparison and the heatmap.
- Above that limit, the server counts each day or week separately and leaves out the heatmap.
- Sign-in methods are counted per provider configured in the app. Browsers come from active sessions, up to 10,000, and the panel says when it is a sample.
- Apps that keep sessions only in secondary storage do not see session figures.
- A result is cached in memory for 5 minutes per process only if its query took longer than 500 ms, so small apps always see current figures. All admins who can open the overview see the same data. Failed admin actions depend on the audit log permission and are never cached.
- An app can also have linked accounts from providers that it no longer uses. They are shown together as "Other".

### 6. "Needs attention" stays short
An item appears only if it is above zero, can be acted on and links to the matching list. With none, the panel says that all is clear.

| Item | Needs |
| --- | --- |
| Admins without two-factor | two-factor plugin |
| Failed admin actions, 24 hours | `auditLog`, and permission to read it |
| Sign-ups at least 3 times the daily average of the 4 weeks before, and at least 20. Not shown below 28 sign-ups in those weeks | |
| Invitations that expire within 24 hours (Better Auth's default lifetime is 48 hours) | organization plugin |
| Bans that end within 7 days | |

Unverified emails are left out: in most apps that number is always large, so people learn to ignore the panel. It stays a filter on the Users page.

### 7. Components that respect the content security policy
The page allows no inline style sheets. Radix adds one to lock scrolling behind its dialog overlay and modal menus, so the dialog uses a plain overlay with a CSS rule, menus are not modal, and selects are the browser's own.

### 8. New endpoints
`/overview` and `/attention` replace `/stats`. `/user/summary` returns the sign-in methods and organizations of a user. All three need the `user: ["list"]` permission.

## Risks / Trade-offs

- **Large change to working screens** → move page by page; browser tests must pass after each page
- **Bundle size** → the 250 KB limit stays and is checked in every build
- **Overview queries on large databases** → row limits and a cache; measured with 100,000 users on PostgreSQL: about 0.45 seconds, without a cache

## Open Questions

- None
