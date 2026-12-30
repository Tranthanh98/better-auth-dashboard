## Context

- The UI is prebuilt and its Content Security Policy only allows its own scripts and no frames. The app's code runs on the server.
- Custom actions (0.5) set the pattern: definitions made with helpers, `roles`, a server function, checked results.
- Better Auth's browser client turns ISO date texts into `Date` objects, which broke action messages once.

## Goals / Non-Goals

- Goals: a useful page from one function, on every framework, with permissions checked by the panel
- Non-Goals: a page builder, a plugin system for the UI

## Decisions

### 1. Data, not components
Three ways to add a page were compared:

| | Work for the app | Permissions | Works with an API-only server |
| --- | --- | --- | --- |
| **Data from a function** (chosen) | One function | Checked by the panel | Yes |
| The app's page in a frame | A whole page, plus its own frame headers | The app must check them itself, easy to forget | No |
| The app's React components in the panel | A build step, and versions that must match | Mixed | No |

Data covers the common case, a searchable list. For anything else, `menuLink()` opens the app's own page. Frames can be added later without changing this design.

### 2. Options

`customPage()`:

| Option | Default | |
| --- | --- | --- |
| `id` | required | Lowercase letters, digits and dashes, unique. Part of the address: `/pages/<id>` |
| `label` | required | Text in the menu and title of the page |
| `description` | none | Text below the title |
| `roles` | `["admin"]` | Dashboard roles that may open it. Users in `adminUserIds` always may |
| `search` | `false` | Shows a search field. `true`, or its placeholder text |
| `columns` | none | Key and heading of each table column, in order |
| `load` | required | The function |

`menuLink()`: `label`, `href` and `roles`. `href` is an `http(s)` URL or a path of the app that starts with `/`. Other sites open in a new tab.

`roles` hides a link, but does not protect the page behind it. The docs say so.

An invalid definition stops the app at the start with a clear error, like for actions.

### 3. What `load` receives and returns

It receives `{ admin, search, page, pageSize, context }`. `search` is trimmed text, empty when there is none, and at most 200 characters. `page` starts at 1 and `pageSize` is 25.

It returns `{ stats, rows, total }`, all optional, or `{ error }`:

- `stats`: up to 6 figures `{ label, value }`
- `rows`: one object per row, with the keys of `columns`. TypeScript reports a wrong key
- `total`: number of all rows. Without it, there is no pagination
- `{ error }`: a text for the admin. A thrown error may contain secrets, so the admin sees "Could not load this page" and the real error goes to the server log

A cell is a text, number, boolean, `Date` or nothing, or a link:

- `{ text, userId }` and `{ text, organizationId }` open the page in the panel. An admin who may not see users gets plain text
- `{ text, href }` follows the same rules as `menuLink()`

Values are always shown as text, never as HTML. The server checks the result and turns it into plain data: keys that are not in `columns` are dropped, so a full database row does not leak fields. More than 100 rows are cut, with a warning in the log. An invalid cell, such as an object or a `javascript:` link, is shown as empty, with a warning that names the column.

### 4. Endpoint and menu
`GET /admin-dashboard/page?id&search&page` checks the role on every request. An unknown page and one that the role may not open give the same answer (`PAGE_NOT_FOUND`, 404).

The session lists the pages and links that this admin may see, in the order of the option. They follow the built-in tabs. The menu already scrolls sideways on small screens.

Dates are sent with a type marker and read with the plain JSON parser from custom actions, so a text that looks like a date stays text.

### 5. Pages count as permissions
Each page adds a power `dashboard:view-page:<id>` to its roles, like actions do. Otherwise an admin who cannot open "Payments" could give a role that can to another account of theirs. Links add none.

Consequence, same as for actions: if a page is only for `support`, an `admin` without `support` may no longer change support users. The docs recommend to list `admin` too.

### 6. Not recorded
Opening a page is not written to the audit log. Opening built-in pages is not either.

## Risks

- `load` is slow: the page shows the loading state, and a new search ignores older answers. There is no timeout, because the app's server has its own.
- UI size: 228 of 250 KB are used. The page reuses the existing table, search and pagination. Limit for this change: 3 KB.
