# Contributing

Bug reports, ideas and pull requests are welcome. For a larger feature, open an issue first so we can agree on the approach. The [roadmap](./ROADMAP.md) shows what is planned and the principles every feature must follow.

## Setup

See [Development](./README.md#development) in the README.

## Before you open a pull request

```bash
pnpm build
pnpm test
pnpm test:e2e    # first run: pnpm exec playwright install --only-shell chromium
```

GitHub also runs the tests on PostgreSQL and MySQL, and on Next.js, Hono, Express and Cloudflare Workers.

- Add a test for each fix or feature. For a new endpoint, also test that people without permission are denied.
- Check permissions on the server. Hiding a button is not enough.
- Do not call outside services, and do not require a migration unless the feature is opt-in.
