import { apiKey } from "@better-auth/api-key";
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
  adminPanel,
  customPage,
  menuLink,
  organizationAction,
  organizationSection,
  pageRowAction,
  userAction,
  userSection,
  type ActionResult,
  type PageResult,
  type SectionResult,
} from "better-auth-panel/plugin";
import { and, desc, eq, ilike, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";

const ac = createAccessControl(defaultStatements);

function hasRole(role: string | null | undefined, target: string) {
  return (role ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .includes(target);
}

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
    apiKey(),
    adminPanel({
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
          run: async ({ user, input, runId }): Promise<ActionResult> => {
            const { amount } = input;
            if (!Number.isInteger(amount) || amount < 1 || amount > 1000) {
              return { error: "Enter a whole number between 1 and 1000" };
            }
            return db.transaction(async (tx) => {
              // The admin can submit the same dialog again after a timeout.
              const [grant] = await tx
                .insert(schema.creditGrant)
                .values({
                  id: runId,
                  userId: user.id,
                  amount,
                  reason: input.reason,
                  note: input.note,
                })
                .onConflictDoNothing()
                .returning();
              if (!grant) return { message: "These credits were already added" };
              // The database adds them, so simultaneous grants both count.
              const [updated] = await tx
                .update(schema.user)
                .set({
                  credits: sql`coalesce(${schema.user.credits}, 0) + ${amount}`,
                })
                .where(eq(schema.user.id, user.id))
                .returning({ credits: schema.user.credits });
              return {
                message: `Added ${amount} credits (balance: ${updated.credits})`,
              };
            });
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
      pages: [
        customPage({
          id: "credits",
          label: "Credits",
          description: "Credit balances for all users.",
          roles: ["admin", "support"],
          search: "Search by name or email",
          filters: {
            plan: {
              label: "Plan",
              options: ["free", "pro", "enterprise"] as const,
            },
          },
          export: true,
          columns: {
            user: "User",
            plan: "Plan",
            credits: "Credits",
            joined: "Joined",
          },
          rowActions: [
            pageRowAction({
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
              run: async ({
                rowId,
                input,
                admin: actingAdmin,
                runId,
              }): Promise<ActionResult> => {
                const { amount } = input;
                if (!Number.isInteger(amount) || amount < 1 || amount > 1000) {
                  return { error: "Enter a whole number between 1 and 1000" };
                }
                return db.transaction(async (tx) => {
                  const [existingUser] = await tx
                    .select({ id: schema.user.id, role: schema.user.role })
                    .from(schema.user)
                    .where(eq(schema.user.id, rowId));
                  if (!existingUser) return { error: "User not found" };
                  if (
                    !hasRole(actingAdmin.role, "admin") &&
                    hasRole(existingUser.role, "admin")
                  ) {
                    return {
                      error: "You cannot change an admin's credits",
                    };
                  }
                  const [grant] = await tx
                    .insert(schema.creditGrant)
                    .values({
                      id: runId,
                      userId: rowId,
                      amount,
                      reason: input.reason,
                      note: input.note,
                    })
                    .onConflictDoNothing()
                    .returning();
                  if (!grant) {
                    return { message: "These credits were already added" };
                  }
                  const [updated] = await tx
                    .update(schema.user)
                    .set({
                      credits: sql`coalesce(${schema.user.credits}, 0) + ${amount}`,
                    })
                    .where(eq(schema.user.id, rowId))
                    .returning({ credits: schema.user.credits });
                  return {
                    message: `Added ${amount} credits (balance: ${updated.credits})`,
                  };
                });
              },
            }),
          ],
          load: async ({
            admin: actingAdmin,
            search,
            filters,
            page,
            pageSize,
          }): Promise<PageResult> => {
            const pattern = search
              ? `%${search.replace(/[\\%_]/g, "\\$&")}%`
              : null;
            const conditions = [];
            if (pattern) {
              conditions.push(
                or(
                  ilike(schema.user.name, pattern),
                  ilike(schema.user.email, pattern)
                )
              );
            }
            if (filters.plan) {
              conditions.push(
                eq(sql<string>`coalesce(${schema.user.plan}, 'free')`, filters.plan)
              );
            }
            const filter =
              conditions.length > 0 ? and(...conditions) : undefined;
            const [users, [summary]] = await Promise.all([
              db
                .select({
                  id: schema.user.id,
                  name: schema.user.name,
                  email: schema.user.email,
                  role: schema.user.role,
                  plan: schema.user.plan,
                  credits: schema.user.credits,
                  createdAt: schema.user.createdAt,
                })
                .from(schema.user)
                .where(filter)
                .orderBy(desc(schema.user.credits), desc(schema.user.createdAt))
                .limit(pageSize)
                .offset((page - 1) * pageSize),
              db
                .select({
                  total: sql<number>`count(*)::int`,
                  totalCredits: sql<number>`coalesce(sum(${schema.user.credits}), 0)::int`,
                  withCredits: sql<number>`count(*) filter (where ${schema.user.credits} > 0)::int`,
                })
                .from(schema.user)
                .where(filter),
            ]);
            return {
              stats: [
                { label: "Total credits", value: summary?.totalCredits ?? 0 },
                {
                  label: "Users with credits",
                  value: summary?.withCredits ?? 0,
                },
              ],
              rows: users.map((u) => ({
                rowId: u.id,
                rowActions:
                  !hasRole(actingAdmin.role, "admin") && hasRole(u.role, "admin")
                    ? []
                    : ["grant-credits"],
                user: { text: u.name || u.email, userId: u.id },
                plan: u.plan ?? "free",
                credits: u.credits ?? 0,
                joined: u.createdAt,
              })),
              total: summary?.total ?? 0,
            };
          },
        }),
        menuLink({
          label: "Better Auth docs",
          href: "https://better-auth.com/docs",
          roles: ["admin", "support"],
        }),
      ],
      sections: [
        userSection({
          id: "credits-history",
          label: "Credit grants",
          description: "Recent credits granted to this user.",
          roles: ["admin", "support"],
          columns: {
            reason: "Reason",
            note: "Note",
            amount: "Credits",
            grantedAt: "Granted",
          },
          empty: "No credits granted yet.",
          load: async ({
            user,
          }): Promise<
            SectionResult<"reason" | "note" | "amount" | "grantedAt">
          > => {
            const grants = await db
              .select({
                amount: schema.creditGrant.amount,
                reason: schema.creditGrant.reason,
                note: schema.creditGrant.note,
                createdAt: schema.creditGrant.createdAt,
              })
              .from(schema.creditGrant)
              .where(eq(schema.creditGrant.userId, user.id))
              .orderBy(desc(schema.creditGrant.createdAt))
              .limit(10);
            return {
              fields: [
                { label: "Current balance", value: Number(user.credits ?? 0) },
                { label: "Recent grants shown", value: grants.length },
              ],
              rows: grants.map((grant) => ({
                reason: grant.reason ?? "—",
                note: grant.note ?? "—",
                amount: grant.amount,
                grantedAt: grant.createdAt,
              })),
            };
          },
        }),
        organizationSection({
          id: "seat-usage",
          label: "Seat usage",
          description: "Members compared to this organization's seat limit.",
          roles: ["admin", "support"],
          load: async ({ organization: org }): Promise<SectionResult> => {
            const [counts] = await db
              .select({ members: sql<number>`count(*)::int` })
              .from(schema.member)
              .where(eq(schema.member.organizationId, org.id));
            const seatLimit = Number(org.seats ?? 5);
            const memberCount = counts?.members ?? 0;
            return {
              fields: [
                {
                  label: "Seats in use",
                  value: `${memberCount} of ${seatLimit}`,
                },
                {
                  label: "Available seats",
                  value: Math.max(seatLimit - memberCount, 0),
                },
              ],
            };
          },
        }),
      ],
      auditLog: {
        accountEvents: true,
        onEntry: (entry) => {
          if (
            entry.action === "user.disable-two-factor" &&
            entry.status === "success"
          ) {
            console.log(
              `[example] 2FA disabled for ${entry.targetLabel ?? entry.targetId} by ${entry.actorLabel}`
            );
          }
        },
      },
      analytics: {
        // A real app uses a GeoIP database here, or `countryHeader` behind a CDN.
        getCountry: () => process.env.DEMO_COUNTRY,
      },
    }),
  ],
});
