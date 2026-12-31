import { betterAuth } from "better-auth";
import { admin, organization } from "better-auth/plugins";
import {
  adminPanel,
  customPage,
  menuLink,
  pageRowAction,
  userAction,
  userSection,
} from "better-auth-panel/plugin";
import pg from "pg";

// run.mjs sets DATABASE_URL, BETTER_AUTH_URL and BETTER_AUTH_SECRET.
export const auth = betterAuth({
  database: new pg.Pool({ connectionString: process.env.DATABASE_URL }),
  emailAndPassword: { enabled: true },
  plugins: [
    admin(),
    organization(),
    adminPanel({
      auditLog: true,
      analytics: true,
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
      pages: [
        customPage({
          id: "directory",
          label: "Directory",
          search: true,
          filters: {
            role: { label: "Role", options: ["admin", "user"] },
          },
          export: true,
          columns: { email: "Email", name: "Name" },
          rowActions: [
            pageRowAction({
              id: "ping-row",
              label: "Ping",
              fields: { note: { type: "string", audit: true } },
              run: async ({ rowId, input }) => ({
                message: `${rowId}: ${input.note}`,
              }),
            }),
          ],
          load: async ({ search, filters, page, pageSize, context }) => {
            const where = [];
            if (search) {
              where.push({
                field: "email",
                operator: "contains",
                value: search,
                mode: "insensitive",
              });
            }
            if (filters.role) {
              where.push({
                field: "role",
                operator: "eq",
                value: filters.role,
              });
            }
            const [users, total] = await Promise.all([
              context.adapter.findMany({
                model: "user",
                where,
                limit: pageSize,
                offset: (page - 1) * pageSize,
                sortBy: { field: "email", direction: "asc" },
              }),
              context.adapter.count({ model: "user", where }),
            ]);
            return {
              stats: [{ label: "Matched users", value: total }],
              rows: users.map((user) => ({
                rowId: user.id,
                email: { text: user.email, userId: user.id },
                name: user.name,
              })),
              total,
            };
          },
        }),
        menuLink({ label: "App home", href: "/" }),
      ],
      sections: [
        userSection({
          id: "account-summary",
          label: "Account summary",
          load: async ({ user }) => ({
            fields: [
              { label: "Email", value: user.email },
              { label: "Verified", value: Boolean(user.emailVerified) },
            ],
          }),
        }),
      ],
    }),
  ],
});
