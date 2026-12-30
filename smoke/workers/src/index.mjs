import { betterAuth } from "better-auth";
import { admin, organization } from "better-auth/plugins";
import { adminPanel, userAction } from "better-auth-panel/plugin";
import pg from "pg";

export default {
  async fetch(request, env, ctx) {
    // Workers cannot share database connections between requests.
    const database = new pg.Pool({
      connectionString: env.DATABASE_URL,
      max: 2,
    });
    const auth = betterAuth({
      database,
      baseURL: env.BETTER_AUTH_URL,
      secret: env.BETTER_AUTH_SECRET,
      emailAndPassword: { enabled: true },
      plugins: [
        admin(),
        organization(),
        adminPanel({
          auditLog: true,
          analytics: { countryHeader: "cf-ipcountry" },
          actions: [
            userAction({
              id: "ping",
              label: "Ping",
              fields: { note: { type: "string", audit: true } },
              run: async ({ user, input }) => ({
                message: `${user.email}: ${input.note}`,
              }),
            }),
          ],
        }),
      ],
    });
    const response = await auth.handler(request);
    ctx.waitUntil(database.end());
    return response;
  },
};
