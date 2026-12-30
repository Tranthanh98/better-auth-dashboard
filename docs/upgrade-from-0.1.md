# Upgrade from 0.1

1. Update Better Auth to 1.7 or later.
2. Add `adminDashboard()` to your Better Auth plugins.
3. Open `/api/auth/dashboard` instead of `/admin`.
4. Remove `betterAuthAdmin()` from your Express app.

`betterAuthAdmin()` is deprecated but still serves user management at `/admin`. Without the plugin, organization pages show setup instructions, search covers email only, and the "active" filter and count are not available.
