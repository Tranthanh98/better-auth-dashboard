// An app with an in-memory database. Tests create their own users and
// organizations through /test/*, so they can run at the same time.
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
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
  adminDashboard,
  organizationAction,
  userAction,
} from "better-auth-admin/plugin";
import Database from "better-sqlite3";

const port = Number(process.env.PORT);
const withCustomFields = process.env.CUSTOM_FIELDS === "1";
const withCustomActions = process.env.CUSTOM_ACTIONS === "1";
const actionRuns = [];
const db = new Database(":memory:");
const ac = createAccessControl(defaultStatements);
const roles = {
  admin: adminAc,
  user: userAc,
  support: ac.newRole({
    user: ["list", "get", "update", "ban"],
    session: ["list"],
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
    admin({ ac, roles, adminRoles: ["admin", "support"] }),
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
    adminDashboard({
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
    }),
  ],
};
await (await getMigrations(config)).runMigrations();
const auth = betterAuth(config);

const actions = {
  log: () => log,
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
