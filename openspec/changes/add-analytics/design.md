## Context

A spike against better-auth 1.7.32 with SQLite confirmed that:
- a plugin can add `databaseHooks` for session `create` and `update`, and the app's own session hook still runs;
- both hooks receive the request path and headers, including a country header;
- a session made by impersonation has `impersonatedBy` set, so it can be left out;
- the adapter rejects a duplicate value in a `unique` field and has `incrementOne`, an atomic counter update.

The hooks also run with secondary storage (covered by a test). `incrementOne` and `runInBackgroundOrAwait` exist in the published 1.7.0 files; CI runs the tests on that version.

## Goals / Non-Goals

- Goals: useful trends, little stored personal data, no noticeable cost at sign-in, works with every adapter
- Non-Goals: exact audit of each visit, real-time numbers

## Decisions

### 1. Counters, not events
The adapter cannot group rows, and one row per sign-in grows without limit. Counters are cheap to write and read.

`adminMetric`: `key` (unique), `value`

| Key | Counts |
| --- | --- |
| `sign-in:2026-12-30` | new sessions that day |
| `active:2026-12-28` | users active in the week that starts that Monday |
| `retained:2026-11-09:3` | users who signed up in that week and were active 3 weeks later |
| `country:VN` | users whose latest known country is this |
| `started` | the first day of collection |

`adminUserActivity`, one row per user: `userId` (unique), `lastSeenAt`, `activeWeek`, `country` (optional), `version`

- All days and weeks are UTC. Weeks start on Monday.
- A user counts once per week: each change raises `version` and only succeeds if `version` is still the one that was read. So exactly one request sees each change of week or country, and parallel requests do not count twice.
- When a country changes, one counter goes down and the other up. Deleting a user through Better Auth removes the row and lowers the country counter. Users deleted directly in the database leave a small error, which the docs mention.

### 2. What counts as active
A new session, or Better Auth refreshing one. By default a session is refreshed at most once a day, so "last seen" can be about a day old. Sessions without "remember me" are never refreshed. That is accurate enough for weeks but not for days, so the dashboard shows weekly and not daily active users.
- Alternative: record every session check. Rejected because it adds a database write to the app's most frequent request.
- "Sign-ins" counts every new session, including the one created at sign-up. Impersonation is never counted.

### 3. Country is explicit
- No header is trusted by default. Without Cloudflare or Vercel in front, any visitor can send `cf-ipcountry`.
- Only two-letter country codes are kept. `XX` and `T1`, which Cloudflare uses for unknown and Tor, count as unknown.
- `getCountry` receives the IP found by Better Auth's own settings, which is not stored. It may be async; after 1 second or an error the country is unknown.
- `countryHeader` and `getCountry` together are rejected as a configuration error.

### 4. Never get in the way of a sign-in
Every error is logged and ignored. The work goes to the app's background task handler if Better Auth has one configured; otherwise it is awaited, because serverless platforms can stop a process after the response.

### 5. Honest charts
- The page says since when data has been collected. Days before that are blank, not zero.
- Retention shows only weeks of sign-ups that started after collection began, and only full weeks.
- The map says "Country known for 8,907 of 12,847 users".
- Countries too small for the map, such as Singapore, still appear in the list.

### 6. Map
An SVG drawn from Natural Earth 1:110m borders, converted when the package is built, in a separate file that the browser requests only when needed. It counts toward the 250 KB limit. The list beside the map has the same numbers for keyboard and screen reader users. The docs state that borders follow Natural Earth and do not express a position.

## Risks / Trade-offs

- **Counters can drift** after a crash between two writes → acceptable for trends; documented
- **An app forgets the migration** → sign-in still works, errors are logged and the page shows a setup notice. Better Auth's own schema check for Drizzle may still reject requests, as with the audit log
- **Many sign-ins at once compete for one counter row** → measured on PostgreSQL: about 6 ms more per sign-in, 19 ms for the first one of a user in a week. With 50 at once and no password hashing, 360 to 660 sign-ins per second instead of 1,000. No need to split the counter

## Open Questions

- None
