<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Tranthanh98/better-auth-dashboard/master/packages/better-auth-panel/images/icon-dark.png">
    <img alt="" src="https://raw.githubusercontent.com/Tranthanh98/better-auth-dashboard/master/packages/better-auth-panel/images/icon.png" width="72" height="72">
  </picture>
</p>

<h1 align="center">Better Auth Panel</h1>

<p align="center">
  The admin panel and dashboard plugin for <a href="https://better-auth.com">Better Auth</a>.<br>
  Add one line to your config and manage users, organizations and sessions inside your own app.<br>
  No extra server, API key or telemetry.
</p>

<p align="center">
  Previously published as <code>better-auth-admin</code>. <a href="https://github.com/Tranthanh98/better-auth-dashboard/blob/master/docs/upgrade-from-better-auth-admin.md">How to switch</a>
</p>

<p align="center">
  <a href="https://better-auth-panel.bythanh.dev/"><b>Website</b></a> ·
  <a href="https://better-auth-panel.bythanh.dev/install/">Install</a> ·
  <a href="https://better-auth-panel.bythanh.dev/docs/">Docs</a> ·
  <a href="https://better-auth-panel.bythanh.dev/customize/">Customize</a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/better-auth-panel"><img alt="npm version" src="https://img.shields.io/npm/v/better-auth-panel"></a>
  <a href="https://github.com/Tranthanh98/better-auth-dashboard/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Tranthanh98/better-auth-dashboard/actions/workflows/ci.yml/badge.svg?branch=master"></a>
  <a href="https://github.com/Tranthanh98/better-auth-dashboard/blob/master/LICENSE"><img alt="MIT license" src="https://img.shields.io/npm/l/better-auth-panel"></a>
</p>

![Dashboard overview with user figures, a sign-up chart and a world map](https://raw.githubusercontent.com/Tranthanh98/better-auth-dashboard/master/packages/better-auth-panel/images/overview.png)

[Try the live demo](https://better-auth-panel.bythanh.dev/demo/) in your browser with sample data.

> **Coming from 0.1?** Version 0.4 is a rewrite as a Better Auth plugin. Read the [upgrade guide](https://better-auth-panel.bythanh.dev/docs/upgrade/).

## Quick start

You need Better Auth 1.7 or later.

```bash
npm install better-auth-panel
```

```ts
import { betterAuth } from "better-auth";
import { admin, organization } from "better-auth/plugins";
import { adminPanel } from "better-auth-panel/plugin";

export const auth = betterAuth({
  // ...your config
  plugins: [
    admin(), // required
    organization(), // optional
    adminPanel(),
  ],
});
```

Open `/api/auth/dashboard` and sign in. The dashboard helps you [become the first admin](https://better-auth-panel.bythanh.dev/docs/access/#create-the-first-admin).

## Features

- **Users:** search, create, edit, ban, delete, impersonate, bulk actions and CSV export
- **Organizations:** manage every organization with its members, teams and invitations
- **Security:** sessions, two-factor authentication, passkeys, API keys and limited roles for support teams
- **Your data model:** view and edit your `additionalFields`
- **Custom actions:** add buttons and forms on users and organizations backed by your own server functions
- **Custom sections:** show your own key-value fields and tables on users and organizations backed by your own server functions
- **Custom pages:** add searchable, filterable, paginated pages with row actions, CSV export and menu links backed by your own server functions
- **Audit log** (optional): who did what, plus sign-ins and other account events
- **Analytics** (optional): sign-ins, active users, retention and a world map
- **Your look:** logo, accent color, corner radius, light and dark mode

It uses the tables you already have. Only the audit log and analytics add new ones.

## Compatibility

Tested with Better Auth 1.7, on SQLite, PostgreSQL and MySQL, and in Next.js, Hono, Express and Cloudflare Workers.

## Documentation

- [Configuration](https://better-auth-panel.bythanh.dev/docs/configuration/): options, theme and additional fields
- [Custom actions](https://better-auth-panel.bythanh.dev/docs/actions/): add your own buttons and forms on users and organizations
- [Custom sections](https://github.com/Tranthanh98/better-auth-dashboard/blob/master/docs/sections.md): show your own data on users and organizations
- [Custom pages](https://better-auth-panel.bythanh.dev/docs/pages/): add your own pages and links in the menu
- [Access and security](https://better-auth-panel.bythanh.dev/docs/access/): first admin, limited roles and the security model
- [Audit log](https://better-auth-panel.bythanh.dev/docs/audit-log/)
- [Analytics](https://better-auth-panel.bythanh.dev/docs/analytics/)
- [Customize the UI & fork guide](https://github.com/Tranthanh98/better-auth-dashboard/blob/master/docs/customize-ui.md): eject the UI source with `npx better-auth-panel eject-ui` or maintain a fork
- [Changelog](https://github.com/Tranthanh98/better-auth-dashboard/blob/master/CHANGELOG.md) and [roadmap](https://github.com/Tranthanh98/better-auth-dashboard/blob/master/ROADMAP.md)

## Contributing

Bug reports, ideas and pull requests are welcome. Start with the [contributing guide](https://github.com/Tranthanh98/better-auth-dashboard/blob/master/CONTRIBUTING.md) and follow the [code of conduct](https://github.com/Tranthanh98/better-auth-dashboard/blob/master/CODE_OF_CONDUCT.md). Please report security problems [privately](https://github.com/Tranthanh98/better-auth-dashboard/blob/master/SECURITY.md).

## Support the project

If Better Auth Panel saves you time, you can support its development via [GitHub Sponsors](https://github.com/sponsors/Tranthanh98) or [Ko-fi](https://ko-fi.com/thanhtran2412).

## License

[MIT](https://github.com/Tranthanh98/better-auth-dashboard/blob/master/LICENSE)

This is a community project. It is not affiliated with Better Auth.
