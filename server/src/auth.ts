import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin, organization, twoFactor } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import { adminDashboard } from "better-auth-admin/plugin";
import { db, schema } from "./db/index.js";

const ac = createAccessControl(defaultStatements);

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg", schema }),
  secret: process.env.BETTER_AUTH_SECRET,
  baseURL: process.env.BETTER_AUTH_URL || "http://localhost:3000",
  trustedOrigins: [process.env.CORS_ORIGIN || "http://localhost:5173"],
  emailAndPassword: { enabled: true },
  user: {
    additionalFields: {
      company: { type: "string", required: false },
      plan: {
        type: ["free", "pro", "enterprise"],
        required: false,
        defaultValue: "free",
        input: false,
      },
      credits: {
        type: "number",
        required: false,
        defaultValue: 0,
        input: false,
      },
    },
  },
  plugins: [
    admin({
      ac,
      roles: {
        admin: adminAc,
        user: userAc,
        // Can help users, but not delete them, set passwords or change roles.
        support: ac.newRole({
          user: ["list", "get", "ban"],
          session: ["list", "revoke"],
        }),
      },
      adminRoles: ["admin", "support"],
    }),
    organization({
      teams: { enabled: true },
      schema: {
        organization: {
          additionalFields: {
            industry: { type: "string", required: false },
            seats: {
              type: "number",
              required: false,
              defaultValue: 5,
              input: false,
            },
          },
        },
        member: {
          additionalFields: {
            department: { type: "string", required: false },
          },
        },
        team: {
          additionalFields: {
            description: { type: "string", required: false },
          },
        },
      },
    }),
    twoFactor(),
    passkey(),
    adminDashboard({
      editableFields: {
        user: ["plan", "credits"],
        organization: ["seats"],
      },
      auditLog: { accountEvents: true },
      analytics: {
        // A real app uses a GeoIP database here, or `countryHeader` behind a CDN.
        getCountry: () => process.env.DEMO_COUNTRY,
      },
    }),
  ],
});
