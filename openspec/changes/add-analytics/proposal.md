# Change: Add opt-in analytics: sign-ins, active users, retention and countries

## Why

Better Auth deletes a session at sign-out, and an expired one when it is next used. Its tables therefore cannot answer "how many people signed in last week?", "do new users come back?" or "where are our users?". Competing dashboards show these charts, and the maintainer wants them, above all the world map.

## What Changes

- Add an `analytics` option to `adminDashboard()`. It is off by default. `analytics: true` adds two small tables through Better Auth's normal migration commands.
- Record sign-ins and weekly activity from then on, as counts. No event log and no IP addresses.
- Add a sign-ins chart, active users, weekly retention and last seen on the Users page.
- Add a world map and a list of top countries when the app says where a country comes from: a header from its CDN, or its own lookup function.
- When analytics is off, none of these panels is shown.

```ts
adminDashboard({ analytics: true })
adminDashboard({ analytics: { countryHeader: "cf-ipcountry" } })        // Cloudflare
adminDashboard({ analytics: { countryHeader: "x-vercel-ip-country" } }) // Vercel
adminDashboard({ analytics: { getCountry: (ip) => lookup(ip) } })       // your own server
```

## Out of Scope

- A GeoIP database in the package, or calls to a GeoIP service
- Cities, regions, devices and per-user location history
- Filling in data from before it was turned on
- Failed sign-ins and a list of single sign-ins, which belong in the audit log

## Impact

- Affected specs: `analytics` (new)
- Affected code: `packages/express-adapter/src/plugin/` (option, schema, session hooks, endpoints), `client/` (charts, map), example app, smoke apps
- Database: two new tables, only when enabled
- Map data: Natural Earth borders from `world-atlas` (ISC), about 38 KB gzipped, embedded in the package and loaded only when the map is shown
- Depends on `redesign-dashboard-ui`
- Privacy: stores each user's latest country and last activity. The docs must say so
