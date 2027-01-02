// An app with an in-memory database. Tests create their own users and
// organizations through /test/*, so they can run at the same time.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { apiKey } from "@better-auth/api-key";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { toNodeHandler } from "better-auth/node";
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
} from "better-auth-panel/plugin";
import Database from "better-sqlite3";

const port = Number(process.env.PORT);
const withCustomFields = process.env.CUSTOM_FIELDS === "1";
const withCustomActions = process.env.CUSTOM_ACTIONS === "1";
const withCustomPages = process.env.CUSTOM_PAGES === "1";
const withCustomSections = process.env.CUSTOM_SECTIONS === "1";
const actionRuns = [];
const pageState = {
  failOnce: null,
  delayPaymentsMs: 0,
  linkedUser: null,
  linkedOrg: null,
  refundedIds: [],
};
const sectionState = {
  failFlaky: null,
  hideConditional: true,
  linkedOrg: null,
};
const db = new Database(":memory:");
const ac = createAccessControl(defaultStatements);
const roles = {
  admin: adminAc,
  user: userAc,
  support: ac.newRole({
    user: ["list", "get", "update", "ban"],
    session: ["list"],
  }),
  ...(withCustomPages && {
    auditor: ac.newRole({ user: [], session: [] }),
  }),
};
/** What a developer would see in the terminal. */
const log = [];
const config = {
  baseURL: `http://localhost:${port}`,
  secret: randomUUID() + randomUUID(),
  database: db,
  emailAndPassword: { enabled: true },
  rateLimit: { enabled: false },
  ...(withCustomFields && {
    user: {
      additionalFields: {
        companyName: { type: "string", required: true },
        plan: {
          type: ["free", "pro", "enterprise"],
          defaultValue: "free",
          input: false,
        },
        internalId: { type: "string", input: false, required: false },
        tags: { type: "string[]", required: false },
        meta: { type: "json", required: false },
        secretNote: {
          type: "string",
          returned: false,
          required: false,
          defaultValue: "never-show-this",
        },
      },
    },
  }),
  ...(withCustomActions && {
    user: {
      additionalFields: {
        credits: {
          type: "number",
          required: false,
          defaultValue: 0,
          input: false,
        },
      },
    },
  }),
  logger: {
    log(level, message) {
      log.push(message);
      console.log(level, message);
    },
  },
  plugins: [
    admin({
      ac,
      roles,
      adminRoles: withCustomPages
        ? ["admin", "support", "auditor"]
        : ["admin", "support"],
    }),
    organization(
      withCustomFields
        ? {
            teams: { enabled: true },
            schema: {
              organization: {
                additionalFields: {
                  industry: { type: "string", required: false },
                  seats: {
                    type: "number",
                    input: false,
                    defaultValue: 5,
                    validator: {
                      input: {
                        "~standard": {
                          version: 1,
                          vendor: "test",
                          validate: (value) =>
                            typeof value === "number" && value >= 1
                              ? { value }
                              : {
                                  issues: [
                                    { message: "Seats must be at least 1" },
                                  ],
                                },
                        },
                      },
                    },
                  },
                  code: {
                    type: "string",
                    required: false,
                    input: false,
                    unique: true,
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
                  costCenter: {
                    type: "string",
                    required: false,
                    input: false,
                  },
                },
              },
            },
          }
        : withCustomActions
          ? {
              schema: {
                organization: {
                  additionalFields: {
                    seats: {
                      type: "number",
                      required: false,
                      defaultValue: 5,
                      input: false,
                    },
                  },
                },
              },
            }
          : undefined
    ),
    twoFactor(),
    passkey(),
    apiKey({ enableSessionForAPIKeys: true }),
    adminPanel({
      auditLog: { accountEvents: true },
      analytics: { countryHeader: "x-test-country" },
      ...(withCustomFields && {
        editableFields: {
          user: ["plan"],
          organization: ["seats", "code"],
          team: ["costCenter"],
        },
      }),
      ...(withCustomActions && {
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
                description: "Must be greater than 0.",
                audit: true,
              },
              reason: {
                type: ["support", "promotion", "other"],
                label: "Reason",
                required: false,
              },
              note: {
                type: "string",
                label: "Note",
                multiline: true,
                required: false,
              },
              notify: {
                type: "boolean",
                label: "Send receipt",
              },
              expiresAt: {
                type: "date",
                label: "Expires at",
                required: false,
              },
            },
            run: async ({ user, input, runId, context }) => {
              actionRuns.push({
                action: "grant-credits",
                userId: user.id,
                runId,
              });
              if (input.amount <= 0) {
                return { error: "Credits must be greater than zero" };
              }
              const next = Number(user.credits ?? 0) + input.amount;
              await context.internalAdapter.updateUser(user.id, {
                credits: next,
              });
              return { message: `Added ${input.amount} credits` };
            },
          }),
          userAction({
            id: "reset-credits",
            label: "Reset credits",
            description: "Resets the user's credits back to zero.",
            destructive: true,
            run: async ({ user, runId, context }) => {
              actionRuns.push({
                action: "reset-credits",
                userId: user.id,
                runId,
              });
              await context.internalAdapter.updateUser(user.id, {
                credits: 0,
              });
            },
          }),
          userAction({
            id: "partial-fail",
            label: "Partial fail",
            description: "Updates credits before throwing.",
            fields: {
              note: {
                type: "string",
                label: "Note",
                required: false,
              },
            },
            isAvailable: ({ user }) => Number(user.credits ?? 0) === 0,
            run: async ({ user, context }) => {
              await context.internalAdapter.updateUser(user.id, {
                credits: 77,
              });
              throw new Error("boom-after-user-update");
            },
          }),
          userAction({
            id: "date-text",
            label: "Schedule window",
            description: "2026-01-31T10:00:00.000Z",
            fields: {
              window: {
                type: ["2026-01-31T10:00:00.000Z", "2026-02-01T12:00:00.000Z"],
                label: "Window",
              },
            },
            run: async ({ input }) => {
              if (input.window === "2026-02-01T12:00:00.000Z") {
                return { error: input.window };
              }
              return { message: input.window };
            },
          }),
          organizationAction({
            id: "add-seats",
            label: "Add seats",
            description: "Increases the seat limit for this organization.",
            roles: ["admin", "support"],
            fields: {
              seats: {
                type: "number",
                label: "Extra seats",
                audit: true,
              },
            },
            run: async ({ organization: org, input, runId, context }) => {
              actionRuns.push({
                action: "add-seats",
                organizationId: org.id,
                runId,
              });
              if (input.seats <= 0) {
                return { error: "Enter at least 1 seat" };
              }
              const next = Number(org.seats ?? 5) + input.seats;
              await context.adapter.update({
                model: "organization",
                where: [{ field: "id", value: org.id }],
                update: { seats: next },
              });
              return { message: `Seat limit is now ${next}` };
            },
          }),
          organizationAction({
            id: "purge-cache",
            label: "Purge cache",
            description: "Clears cached billing state.",
            destructive: true,
            run: async ({ organization: org }) => ({
              message: `Purged cache for ${org.name}`,
            }),
          }),
          organizationAction({
            id: "org-partial-fail",
            label: "Partial org fail",
            description: "Updates seats before throwing.",
            isAvailable: ({ organization: org }) =>
              Number(org.seats ?? 5) === 5,
            run: async ({ organization: org, context }) => {
              await context.adapter.update({
                model: "organization",
                where: [{ field: "id", value: org.id }],
                update: { seats: 42 },
              });
              throw new Error("boom-after-org-update");
            },
          }),
        ],
      }),
      ...(withCustomPages && {
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            description: "Recent payments and balances.",
            roles: ["admin", "support", "auditor"],
            search: "Search by customer",
            filters: {
              status: {
                label: "Status",
                options: [
                  { value: "paid", label: "Paid" },
                  { value: "refunded", label: "Refunded" },
                ],
              },
            },
            export: { roles: ["admin"] },
            columns: {
              customer: "Customer",
              amount: "Amount",
              paidAt: "Paid",
              note: "Note",
              org: "Organization",
              receipt: "Receipt",
            },
            rowActions: [
              pageRowAction({
                id: "refund",
                label: "Refund",
                description: "Marks this payment as refunded.",
                roles: ["admin"],
                destructive: true,
                fields: {
                  reason: {
                    type: ["duplicate", "requested"],
                    label: "Reason",
                    audit: true,
                  },
                },
                run: async ({ rowId, input }) => {
                  if (pageState.refundedIds.includes(rowId)) {
                    return { error: "Already refunded" };
                  }
                  pageState.refundedIds.push(rowId);
                  return { message: `Refunded ${rowId} (${input.reason})` };
                },
              }),
              pageRowAction({
                id: "flag",
                label: "Flag",
                roles: ["admin", "support"],
                run: async ({ rowId }) => ({
                  message: `Flagged ${rowId}`,
                }),
              }),
            ],
            load: async ({ search, filters, page, pageSize }) => {
              if (pageState.delayPaymentsMs > 0) {
                await new Promise((resolve) =>
                  setTimeout(resolve, pageState.delayPaymentsMs)
                );
              }
              if (pageState.failOnce === "throw") {
                pageState.failOnce = null;
                throw new Error("SECRET_PAYMENT_PROVIDER_KEY");
              }
              if (pageState.failOnce === "expected") {
                pageState.failOnce = null;
                return { error: "Stripe is not connected" };
              }
              const all = Array.from({ length: 30 }, (_, index) => {
                const n = index + 1;
                const isFirst = n === 1;
                const id = `pay-${n}`;
                const status =
                  n % 5 === 0 || pageState.refundedIds.includes(id)
                    ? "refunded"
                    : "paid";
                return {
                  id,
                  status,
                  name: isFirst
                    ? (pageState.linkedUser?.email ?? "alice-01@example.com")
                    : `customer-${String(n).padStart(2, "0")}@example.com`,
                  userId: isFirst ? (pageState.linkedUser?.id ?? null) : null,
                  amount: n * 100,
                  paidAt: new Date(Date.UTC(2026, 0, Math.min(n, 28), 10, 0)),
                  note:
                    n === 1
                      ? "2026-01-31T10:00:00.000Z"
                      : n === 2
                        ? "<b>Hi</b>"
                        : `Invoice #${n}`,
                  org:
                    isFirst && pageState.linkedOrg
                      ? {
                          text: pageState.linkedOrg.name,
                          organizationId: pageState.linkedOrg.id,
                        }
                      : "—",
                  receipt:
                    n === 1
                      ? { text: "Stripe", href: "https://dashboard.stripe.com" }
                      : { text: "App", href: "/" },
                };
              });
              const filtered = all.filter((row) => {
                if (filters.status && row.status !== filters.status) {
                  return false;
                }
                if (!search) return true;
                return (
                  row.name.toLowerCase().includes(search.toLowerCase()) ||
                  row.note.toLowerCase().includes(search.toLowerCase())
                );
              });
              const start = (page - 1) * pageSize;
              const slice = filtered.slice(start, start + pageSize);
              return {
                stats: [
                  { label: "Total payments", value: filtered.length },
                  { label: "Revenue", value: "$46,500" },
                  { label: "Active customers", value: 18 },
                ],
                rows: slice.map((item) => ({
                  rowId: item.id,
                  rowActions:
                    item.status === "paid" ? ["refund", "flag"] : ["flag"],
                  customer: item.userId
                    ? { text: item.name, userId: item.userId }
                    : item.name,
                  amount: item.amount,
                  paidAt: item.paidAt,
                  note: item.note,
                  org: item.org,
                  receipt: item.receipt,
                })),
                total: filtered.length,
              };
            },
          }),
          menuLink({
            label: "Stripe",
            href: "https://dashboard.stripe.com",
            roles: ["admin", "support"],
          }),
          menuLink({
            label: "App home",
            href: "/",
            roles: ["admin", "support"],
          }),
          customPage({
            id: "notes",
            label: "Notes",
            description: "Wide operational report.",
            roles: ["admin", "support"],
            search: true,
            columns: {
              title: "Title",
              owner: "Owner",
              region: "Region",
              status: "Status",
              entries: "Entries",
              updated: "Updated",
            },
            load: async ({ search }) => {
              const items = [
                {
                  title: "Quarterly review",
                  owner: "ops-team@example.com",
                  region: "North America & Europe",
                  status: "Completed without issues",
                  entries: 1234,
                  updated: new Date("2026-02-10T15:30:00.000Z"),
                },
                {
                  title: "Billing reconciliation",
                  owner: "finance@example.com",
                  region: "Asia Pacific",
                  status: "Pending verification",
                  entries: 56,
                  updated: new Date("2026-02-11T09:15:00.000Z"),
                },
              ];
              const filtered = search
                ? items.filter((item) =>
                    item.title.toLowerCase().includes(search.toLowerCase())
                  )
                : items;
              return {
                stats: [{ label: "Notes", value: filtered.length }],
                rows: filtered,
                total: filtered.length,
              };
            },
          }),
          customPage({
            id: "admin-only",
            label: "Admin only",
            columns: { secret: "Secret" },
            load: async () => ({
              rows: [{ secret: "Top secret" }],
            }),
          }),
        ],
      }),
      ...(withCustomSections && {
        sections: [
          userSection({
            id: "billing",
            label: "Billing summary",
            description: "Plan, credits and recent charges.",
            roles: ["admin", "support"],
            columns: {
              invoice: "Invoice",
              amount: "Amount",
              note: "Note",
              org: "Organization",
            },
            load: async ({ user }) => ({
              fields: [
                { label: "Balance", value: `${Number(user.credits ?? 0)} cr` },
                { label: "Date text", value: "2026-01-31T10:00:00.000Z" },
                { label: "Stripe", value: { text: "Open Stripe", href: "https://dashboard.stripe.com" } },
              ],
              rows: [
                {
                  invoice: "INV-1001",
                  amount: 49,
                  note: "<b>Plain</b>",
                  org: sectionState.linkedOrg
                    ? {
                        text: sectionState.linkedOrg.name,
                        organizationId: sectionState.linkedOrg.id,
                      }
                    : "—",
                },
              ],
            }),
          }),
          userSection({
            id: "conditional",
            label: "Conditional",
            roles: ["admin", "support"],
            load: async () =>
              sectionState.hideConditional
                ? null
                : { fields: [{ label: "Visible", value: true }] },
          }),
          userSection({
            id: "flaky",
            label: "Flaky service",
            roles: ["admin", "support"],
            load: async () => {
              if (sectionState.failFlaky === "throw") {
                sectionState.failFlaky = null;
                throw new Error("SECRET_SECTION_DB_KEY");
              }
              if (sectionState.failFlaky === "expected") {
                sectionState.failFlaky = null;
                return { error: "Billing is unavailable" };
              }
              return { fields: [{ label: "Service status", value: "Healthy" }] };
            },
          }),
          userSection({
            id: "empty-tickets",
            label: "Support tickets",
            roles: ["admin", "support"],
            columns: { subject: "Subject" },
            empty: "No open tickets.",
            load: async () => ({ rows: [] }),
          }),
          userSection({
            id: "admin-only-section",
            label: "Admin internal",
            load: async () => ({
              fields: [{ label: "Internal flag", value: "Admin secret" }],
            }),
          }),
          organizationSection({
            id: "usage",
            label: "Seat usage",
            description: "Workspace seats and quota.",
            roles: ["admin", "support"],
            load: async ({ organization: org }) => ({
              fields: [
                { label: "Seat quota", value: `${Number(org.seats ?? 5)} seats` },
                { label: "Workspace", value: org.name },
              ],
            }),
          }),
        ],
      }),
    }),
  ],
};
await (await getMigrations(config)).runMigrations();
const auth = betterAuth(config);

const actions = {
  log: () => log,
  pageState: (next) => {
    Object.assign(pageState, next);
    return pageState;
  },
  sectionState: (next) => {
    Object.assign(sectionState, next);
    return sectionState;
  },
  actionRuns: ({ targetId }) =>
    actionRuns.filter(
      (entry) => entry.userId === targetId || entry.organizationId === targetId
    ),
  async user({ name, email, password, role = "user" }) {
    const { user } = await auth.api.signUpEmail({
      body: {
        name,
        email,
        password,
        ...(withCustomFields && { companyName: "Default Co" }),
      },
    });
    db.prepare("update user set role = ? where id = ?").run(role, user.id);
    return user;
  },
  async organization({ name, slug, ownerId, memberIds = [] }) {
    const created = await auth.api.createOrganization({
      body: { name, slug, userId: ownerId },
    });
    for (const userId of memberIds) {
      await auth.api.addMember({
        body: { userId, organizationId: created.id, role: "member" },
      });
    }
    return created;
  },
};

const authHandler = toNodeHandler(auth);
createServer(async (request, response) => {
  const action = actions[request.url.match(/^\/test\/(\w+)$/)?.[1]];
  if (request.url.startsWith("/api/auth"))
    return authHandler(request, response);
  if (!action) return response.end("App home page");
  try {
    let body = "";
    for await (const chunk of request) body += chunk;
    response.end(JSON.stringify(await action(JSON.parse(body))));
  } catch (error) {
    response.writeHead(500).end(String(error));
  }
}).listen(port);
