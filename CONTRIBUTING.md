# Contributing

Thank you for helping. Bug reports, ideas and pull requests are welcome, and everyone is expected to follow the [code of conduct](./CODE_OF_CONDUCT.md).

- **Found a bug?** [Open an issue](https://github.com/Tranthanh98/better-auth-dashboard/issues) with the versions of `better-auth` and `better-auth-panel`, your framework and database, and the steps to reproduce it.
- **Found a security problem?** Do not open an issue. [Report it privately](./SECURITY.md).
- **Planning a larger feature?** Open an issue first, so we can agree on the approach. The [roadmap](./ROADMAP.md) shows what is planned and the principles that every feature must follow.

## Set up the project

You need Node.js 20.19 or later, pnpm, and Docker for PostgreSQL.

```bash
pnpm install
cp server/.env.example server/.env   # then set BETTER_AUTH_SECRET
pnpm db:up                           # start PostgreSQL
pnpm server:setup                    # build, create tables, add an admin
pnpm server:dev
```

Open http://localhost:3000/api/auth/dashboard and sign in with the account that `server:setup` printed.

- `pnpm db:demo` adds 3,000 made-up users and three months of activity to your local database, and resets its analytics.
- `pnpm client:dev`, next to the running server, serves the UI with hot reload at http://localhost:5173.
- `pnpm dev:demo` runs the standalone in-browser demo with sample data at http://localhost:5180, with no database or server needed.

| Folder | Content |
| --- | --- |
| `packages/better-auth-panel` | The `better-auth-panel` npm package: plugin, embedded UI and deprecated Express adapter |
| `packages/better-auth-admin` | Compatibility package that re-exports `better-auth-panel` under the old name |
| `client` | The dashboard UI |
| `server` | Example app with Express, Drizzle and PostgreSQL |
| `docs` | Documentation for users |
| `e2e` | Browser tests |
| `smoke` | Small apps that check the packed package |

## Run the tests

Run `pnpm build` first.

| Command | Tests |
| --- | --- |
| `pnpm test` | The package on SQLite |
| `pnpm test:postgres`, `pnpm test:mysql` | The same tests on other databases |
| `pnpm test:e2e` | The UI in a browser. First run: `pnpm exec playwright install --only-shell chromium` |
| `pnpm test:smoke` | The packed package in Next.js, Hono, Express and Cloudflare Workers. Needs PostgreSQL and downloads several hundred MB |

`pnpm test` and `pnpm test:e2e` are enough for most changes. GitHub runs all of them.

## Open a pull request

1. Keep it to one topic, and explain why the change is needed.
2. Add a test for each fix or feature. For a new endpoint, also test that people without permission are denied.
3. Check permissions on the server. Hiding a button is not enough.
4. Do not call outside services, and do not require a migration unless the feature is opt-in.
5. Update `docs/` and `CHANGELOG.md` if users will notice the change.

By contributing, you agree that your work is released under the [MIT license](./LICENSE).
