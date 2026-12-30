# Analytics

```ts
adminDashboard({ analytics: true });
```

This adds two small tables, `adminMetric` and `adminUserActivity`. Create them with the same commands as for the [audit log](./audit-log.md). Figures are collected from then on: earlier days stay blank, and retention needs about three weeks.

The world map needs to know where a country comes from. Choose one:

```ts
// Cloudflare
adminDashboard({ analytics: { countryHeader: "cf-ipcountry" } });

// Vercel
adminDashboard({ analytics: { countryHeader: "x-vercel-ip-country" } });

// Your own server, with a GeoIP database of your choice
adminDashboard({ analytics: { getCountry: (ip) => lookup(ip) } });
```

Only set `countryHeader` if all traffic goes through that CDN. Otherwise visitors can send the header themselves.

| Option | Default | Description |
| --- | --- | --- |
| `enabled` | `true` | Turn collection on or off, for example per environment. |
| `countryHeader` | none | Request header with a two-letter country code. |
| `getCountry` | none | Function that returns the two-letter country code of an IP address. It can be async and is given up after 1 second. |

Good to know:

- **What is stored:** daily and weekly totals and, for each user, the latest activity and country. IP addresses are not stored. This is personal data, so mention it in your privacy policy.
- **What counts:** every new session is a sign-in. A user is active when a session is created or refreshed, which Better Auth does at most once a day by default. "Last seen" can therefore be about a day old. Impersonation is not counted.
- **Days and weeks** are in UTC, and weeks start on Monday.
- **A failure never blocks a sign-in.** It is logged on the server.
- **Deleted users** are removed from the country figures if you delete them through Better Auth, but not if you delete them directly in the database.
- **Borders** come from [Natural Earth](https://www.naturalearthdata.com) and are not a statement on any territory.
