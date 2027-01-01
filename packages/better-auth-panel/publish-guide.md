# Publish

1. Set the version in `packages/better-auth-panel/package.json` and `packages/better-auth-admin/package.json` and the date in `CHANGELOG.md`, and push to `master`.
2. When CI passes, push a tag with that version:

```bash
git tag v0.4.1 && git push origin v0.4.1
```

GitHub runs all tests and publishes both `better-auth-panel` and `better-auth-admin`. Versions such as `v0.5.0-beta.0` get the npm tag `beta`, all others `latest`.
