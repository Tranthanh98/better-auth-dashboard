# better-auth-admin

`better-auth-admin` has been renamed to [`better-auth-panel`](https://www.npmjs.com/package/better-auth-panel) (**Better Auth Panel**).

This package re-exports everything from `better-auth-panel`, so existing apps keep working. To switch to the new package:

```bash
npm uninstall better-auth-admin
npm install better-auth-panel
```

Then update your import and plugin call (two lines):

```diff
- import { adminDashboard } from "better-auth-admin/plugin";
+ import { adminPanel } from "better-auth-panel/plugin";

  plugins: [
    admin(),
-   adminDashboard(),
+   adminPanel(),
  ]
```

It is the exact same plugin. Nothing changes in your database, URLs, options or permissions. See the [upgrade guide](https://github.com/Tranthanh98/better-auth-dashboard/blob/master/docs/upgrade-from-better-auth-admin.md).
