import { apiKey } from "@better-auth/api-key";
import { passkey } from "@better-auth/passkey";
import { memoryAdapter } from "better-auth/adapters/memory";
import { betterAuth } from "better-auth/minimal";
import { createAccessControl } from "better-auth/plugins/access";
import { admin } from "better-auth/plugins/admin";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import { bearer } from "better-auth/plugins/bearer";
import { organization } from "better-auth/plugins/organization";
import { twoFactor } from "better-auth/plugins/two-factor";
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
} from "../../packages/better-auth-panel/src/plugin/index.js";
import {
  createSeedData,
  DEMO_ADMIN_ID,
  type DemoDatabase,
  type DemoPayment,
} from "./seed";

const ac = createAccessControl(defaultStatements);

function formatCurrency(amount: number) {
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface DemoRuntime {
  auth: ReturnType<typeof createAuthInstance>;
  db: DemoDatabase;
  payments: DemoPayment[];
  adminToken: string;
}

function createAuthInstance(
  db: DemoDatabase,
  payments: DemoPayment[],
  origin: string
) {
  let nextInvoice = 2081;
  const grantedRuns = new Set<string>();

  return betterAuth({
    database: memoryAdapter(db),
    secret: "better-auth-panel-live-demo-secret-32chars",
    baseURL: origin,
    trustedOrigins: [origin],
    rateLimit: { enabled: false },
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
      bearer(),
      admin({
        ac,
        roles: {
          admin: adminAc,
          user: userAc,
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
            run: async ({
              user,
              input,
              runId,
              context,
            }): Promise<ActionResult> => {
              const { amount } = input;
              if (!Number.isInteger(amount) || amount < 1 || amount > 1000) {
                return { error: "Enter a whole number between 1 and 1000" };
              }
              // A real app keeps these in its database, next to the balance.
              if (grantedRuns.has(runId)) {
                return { message: "These credits were already added" };
              }
              grantedRuns.add(runId);
              try {
                const updated = await context.adapter.incrementOne<{
                  credits: number;
                }>({
                  model: "user",
                  where: [{ field: "id", value: user.id }],
                  increment: { credits: amount },
                });
                return {
                  message: `Added ${amount} credits (balance: ${updated?.credits})`,
                };
              } catch (error) {
                grantedRuns.delete(runId);
                throw error;
              }
            },
          }),
          userAction({
            id: "refund",
            label: "Refund",
            description:
              "Marks the user's latest paid charge as refunded and records a refund entry.",
            destructive: true,
            roles: ["admin"],
            fields: {
              amount: {
                type: "number",
                label: "Amount (USD)",
                description: "Between 1 and 500.",
                audit: true,
              },
              reason: {
                type: ["duplicate", "requested", "billing-error"],
                label: "Reason",
                audit: true,
              },
            },
            run: async ({ user, input }): Promise<ActionResult> => {
              if (input.amount <= 0 || input.amount > 500) {
                return { error: "Enter an amount between $1 and $500" };
              }
              const existing = payments.find(
                (entry) => entry.userId === user.id && entry.status === "Paid"
              );
              if (existing) {
                existing.status = "Refunded";
                existing.amount = input.amount;
                return {
                  message: `Refunded ${formatCurrency(input.amount)} on ${existing.invoice}`,
                };
              }
              const invoice = `INV-${nextInvoice++}`;
              payments.unshift({
                id: `demo-refund-${nextInvoice}`,
                invoice,
                userId: user.id,
                userName: user.name || user.email,
                userEmail: user.email,
                plan: user.plan === "enterprise" ? "enterprise" : "pro",
                amount: input.amount,
                status: "Refunded",
                createdAt: new Date(),
              });
              return {
                message: `Recorded ${formatCurrency(input.amount)} refund (${invoice})`,
              };
            },
          }),
          organizationAction({
            id: "add-seats",
            label: "Add seats",
            description: "Increases the seat limit for this organization.",
            roles: ["admin"],
            fields: {
              seats: {
                type: "number",
                label: "Additional seats",
                description: "Between 1 and 100.",
                audit: true,
              },
            },
            run: async ({
              organization: org,
              input,
              context,
            }): Promise<ActionResult> => {
              if (input.seats <= 0 || input.seats > 100) {
                return { error: "Enter between 1 and 100 seats" };
              }
              const next = Number(org.seats ?? 5) + input.seats;
              await context.adapter.update({
                model: "organization",
                where: [{ field: "id", value: org.id }],
                update: { seats: next },
              });
              return {
                message: `Added ${input.seats} seats to ${org.name} (limit: ${next})`,
              };
            },
          }),
        ],
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            description: "Subscription charges and refunds across accounts.",
            roles: ["admin", "support"],
            search: "Search by customer, email or invoice",
            filters: {
              status: {
                label: "Status",
                options: ["Paid", "Refunded", "Failed"] as const,
              },
              plan: {
                label: "Plan",
                options: ["pro", "enterprise"] as const,
              },
            },
            export: true,
            columns: {
              invoice: "Invoice",
              customer: "Customer",
              plan: "Plan",
              amount: "Amount",
              status: "Status",
              date: "Date",
            },
            rowActions: [
              pageRowAction({
                id: "refund",
                label: "Refund",
                description: "Marks this charge as refunded.",
                destructive: true,
                roles: ["admin"],
                fields: {
                  reason: {
                    type: ["duplicate", "requested", "billing-error"],
                    label: "Reason",
                    audit: true,
                  },
                },
                run: async ({ rowId }): Promise<ActionResult> => {
                  const target = payments.find((entry) => entry.id === rowId);
                  if (!target) return { error: "Payment not found" };
                  if (target.status !== "Paid") {
                    return { error: "Only paid charges can be refunded" };
                  }
                  target.status = "Refunded";
                  return {
                    message: `Refunded ${formatCurrency(target.amount)} on ${target.invoice}`,
                  };
                },
              }),
            ],
            load: async ({
              search,
              filters,
              page,
              pageSize,
            }): Promise<PageResult> => {
              const query = search.toLowerCase();
              const filtered = payments.filter((entry) => {
                if (filters.status && entry.status !== filters.status) {
                  return false;
                }
                if (filters.plan && entry.plan !== filters.plan) {
                  return false;
                }
                if (!query) return true;
                return (
                  entry.userName.toLowerCase().includes(query) ||
                  entry.userEmail.toLowerCase().includes(query) ||
                  entry.invoice.toLowerCase().includes(query) ||
                  entry.plan.toLowerCase().includes(query) ||
                  entry.status.toLowerCase().includes(query)
                );
              });

              let paidRevenue = 0;
              let paidCount = 0;
              let refundedCount = 0;
              let failedCount = 0;
              for (const entry of filtered) {
                if (entry.status === "Paid") {
                  paidRevenue += entry.amount;
                  paidCount++;
                } else if (entry.status === "Refunded") {
                  refundedCount++;
                } else {
                  failedCount++;
                }
              }

              const start = (page - 1) * pageSize;
              const slice = filtered.slice(start, start + pageSize);
              return {
                stats: [
                  { label: "Collected", value: formatCurrency(paidRevenue) },
                  { label: "Paid", value: paidCount },
                  { label: "Refunded", value: refundedCount },
                  { label: "Failed", value: failedCount },
                ],
                rows: slice.map((entry) => ({
                  rowId: entry.id,
                  rowActions: entry.status === "Paid" ? ["refund"] : [],
                  invoice: entry.invoice,
                  customer: { text: entry.userName, userId: entry.userId },
                  plan: entry.plan,
                  amount: formatCurrency(entry.amount),
                  status: entry.status,
                  date: entry.createdAt,
                })),
                total: filtered.length,
              };
            },
          }),
          menuLink({
            label: "Docs",
            href: "https://better-auth-panel.bythanh.dev/docs/",
            roles: ["admin", "support"],
          }),
        ],
        sections: [
          userSection({
            id: "billing",
            label: "Billing",
            description: "Subscription charges and refunds for this user.",
            roles: ["admin", "support"],
            columns: {
              invoice: "Invoice",
              plan: "Plan",
              amount: "Amount",
              status: "Status",
              date: "Date",
            },
            empty: "No charges recorded for this user.",
            load: async ({ user }): Promise<SectionResult> => {
              const userPayments = payments.filter(
                (entry) => entry.userId === user.id
              );
              let paidTotal = 0;
              let refundedCount = 0;
              for (const entry of userPayments) {
                if (entry.status === "Paid") paidTotal += entry.amount;
                else if (entry.status === "Refunded") refundedCount++;
              }
              return {
                fields: [
                  { label: "Total paid", value: formatCurrency(paidTotal) },
                  { label: "Invoices", value: userPayments.length },
                  { label: "Refunded", value: refundedCount },
                ],
                rows: userPayments.slice(0, 10).map((entry) => ({
                  invoice: entry.invoice,
                  plan: entry.plan,
                  amount: formatCurrency(entry.amount),
                  status: entry.status,
                  date: entry.createdAt,
                })),
              };
            },
          }),
          organizationSection({
            id: "seat-usage",
            label: "Seat usage",
            description: "Members compared to this organization's seat limit.",
            roles: ["admin", "support"],
            load: async ({
              organization: org,
              context,
            }): Promise<SectionResult> => {
              const memberCount = await context.adapter.count({
                model: "member",
                where: [{ field: "organizationId", value: org.id }],
              });
              const seatLimit = Number(org.seats ?? 5);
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
        auditLog: { accountEvents: true },
        analytics: {
          getCountry: () => "US",
        },
      }),
    ],
  });
}

export async function createDemoRuntime(
  origin = window.location.origin
): Promise<DemoRuntime> {
  const { db, payments } = createSeedData();
  const auth = createAuthInstance(db, payments, origin);
  const ctx = await auth.$context;
  const session = await ctx.internalAdapter.createSession(DEMO_ADMIN_ID);
  return {
    auth,
    db,
    payments,
    adminToken: session.token,
  };
}
