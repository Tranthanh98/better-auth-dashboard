# Publish

```bash
npm login
pnpm package:publish   # from the repository root; uses the npm "beta" tag
```

`prepublishOnly` builds the client, embeds it in the package and builds the package.
