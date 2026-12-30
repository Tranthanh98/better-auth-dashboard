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
import {
  adminDashboard,
  organizationAction,
  userAction,
  type ActionResult,
} from "better-auth-admin/plugin";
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
      actions: [
        userAction({
          id: "grant-credits",
          label: "Grant credits",
          description: "Adds credits to this user's balance.",
          roles: ["admin", "support"],
          fields: {
            amount: {
              type: "number",
              label: "Credits",
              description: "Between 1 and 1000.",
              audit: true,
            },
            reason: {
              type: ["support", "promotion", "correction"],
              label: "Reason",
              audit: true,
            },
            note: {
              type: "string",
              label: "Internal note",
              multiline: true,
              required: false,
            },
          },
          run: async ({ user, input, context }): Promise<ActionResult> => {
            if (input.amount <= 0 || input.amount > 1000) {
              return { error: "Enter an amount between 1 and 1000 credits" };
            }
            const next = Number(user.credits ?? 0) + input.amount;
            await context.internalAdapter.updateUser(user.id, {
              credits: next,
            });
            return {
              message: `Added ${input.amount} credits (balance: ${next})`,
            };
          },
        }),
        organizationAction({
          id: "reset-seats",
          label: "Reset seats",
          description: "Resets the seat limit back to 5.",
          destructive: true,
          run: async ({
            organization: org,
            context,
          }): Promise<ActionResult> => {
            if (Number(org.seats ?? 5) === 5) {
              return { error: "This organization already has 5 seats" };
            }
            await context.adapter.update({
              model: "organization",
              where: [{ field: "id", value: org.id }],
              update: { seats: 5 },
            });
            return { message: `Reset ${org.name} to 5 seats` };
          },
        }),
      ],
      auditLog: { accountEvents: true },
      analytics: {
        // A real app uses a GeoIP database here, or `countryHeader` behind a CDN.
        getCountry: () => process.env.DEMO_COUNTRY,
      },
    }),
  ],
});
