# Better Auth Admin Dashboard

[![npm](https://img.shields.io/npm/v/better-auth-admin)](https://www.npmjs.com/package/better-auth-admin)
![License](https://img.shields.io/npm/l/better-auth-admin)

A self-hosted admin dashboard for [Better Auth](https://better-auth.com). Add one plugin and manage users, sessions and organizations inside your own app. No hosted service, API key or telemetry.

```ts
import { adminDashboard } from "better-auth-admin/plugin";

plugins: [admin(), organization(), adminDashboard()];
// Open /api/auth/dashboard
```

**[Setup, options and security](./packages/express-adapter/README.md)**

![Overview](./packages/express-adapter/images/overview.png)

![Users](./packages/express-adapter/images/users.png)

Light and dark mode, with your own logo, color and corners:

![Overview in dark mode with a custom color](./packages/express-adapter/images/overview-dark.png)

## Development

You need Node.js 20.19 or later, pnpm, and Docker for PostgreSQL.

```bash
pnpm install
cp server/.env.example server/.env   # then set BETTER_AUTH_SECRET
pnpm db:up                           # start PostgreSQL
pnpm server:setup                    # build, create tables, add demo data
pnpm server:dev
```

Open http://localhost:3000/api/auth/dashboard and sign in with the account that `server:setup` printed.

To fill the charts and the world map, run `pnpm db:demo`. It adds 3,000 made-up users and three months of activity to your local database, and resets its analytics. Run it again to bring the dates up to date.

To work on the UI with hot reload, run `pnpm client:dev` next to the server and open http://localhost:5173.

| Command | Purpose |
| --- | --- |
| `pnpm build` | Build the UI and the package |
| `pnpm test` | Run the tests on SQLite (run `pnpm build` first) |
| `pnpm test:postgres` | Run the tests on PostgreSQL |
| `pnpm test:mysql` | Run the tests on MySQL |
| `pnpm test:e2e` | Run the browser tests (first run: `pnpm exec playwright install --only-shell chromium`) |
| `pnpm test:smoke` | Install the packed package in Next.js, Hono, Express and Cloudflare Workers apps and test it (needs PostgreSQL; downloads several hundred MB to a temporary folder) |

| Folder | Content |
| --- | --- |
| `packages/express-adapter` | The npm package: plugin, embedded UI and deprecated Express adapter |
| `client` | The dashboard UI |
| `server` | Example app with Express, Drizzle and PostgreSQL |
| `e2e` | Browser tests |
| `smoke` | Minimal apps that check the packed package |

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for what is planned and what is not.

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Please report security problems [privately](./SECURITY.md).

## License

[MIT](./LICENSE)
