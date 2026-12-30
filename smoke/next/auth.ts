import { betterAuth } from "better-auth";
import { admin, organization } from "better-auth/plugins";
import {
  adminDashboard,
  userAction,
  type ActionResult,
} from "better-auth-admin/plugin";
import pg from "pg";

// run.mjs sets DATABASE_URL, BETTER_AUTH_URL and BETTER_AUTH_SECRET.
export const auth = betterAuth({
  database: new pg.Pool({ connectionString: process.env.DATABASE_URL }),
  emailAndPassword: { enabled: true },
  plugins: [
    admin(),
    organization(),
    adminDashboard({
      auditLog: true,
      analytics: true,
      actions: [
        userAction({
          id: "ping",
          label: "Ping",
          fields: { note: { type: "string", audit: true } },
          run: async ({ user, input }): Promise<ActionResult> => ({
            message: `${user.email}: ${input.note}`,
          }),
        }),
      ],
    }),
  ],
});
