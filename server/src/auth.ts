import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin, organization } from "better-auth/plugins";
import { adminDashboard } from "better-auth-admin/plugin";
import { db, schema } from "./db/index.js";

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg", schema }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL || "http://localhost:3000",
  trustedOrigins: [process.env.CORS_ORIGIN || "http://localhost:5173"],
  emailAndPassword: { enabled: true },
  plugins: [
    admin(),
    organization(),
    adminDashboard({
      auditLog: true,
      analytics: {
        // A real app uses a GeoIP database here, or `countryHeader` behind a CDN.
        getCountry: () => process.env.DEMO_COUNTRY,
      },
    }),
  ],
});
