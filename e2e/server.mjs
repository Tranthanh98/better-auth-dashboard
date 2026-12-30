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
import { adminAc, defaultStatements, userAc } from "better-auth/plugins/admin/access";
import { adminDashboard } from "better-auth-admin/plugin";
import Database from "better-sqlite3";

const port = Number(process.env.PORT);
const withCustomFields = process.env.CUSTOM_FIELDS === "1";
const db = new Database(":memory:");
const ac = createAccessControl(defaultStatements);
const roles = {
  admin: adminAc,
  user: userAc,
  support: ac.newRole({ user: ["list", "get", "update", "ban"], session: ["list"] }),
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
    }),
  ],
};
await (await getMigrations(config)).runMigrations();
const auth = betterAuth(config);

const actions = {
  log: () => log,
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
  if (request.url.startsWith("/api/auth")) return authHandler(request, response);
  if (!action) return response.end("App home page");
  try {
    let body = "";
    for await (const chunk of request) body += chunk;
    response.end(JSON.stringify(await action(JSON.parse(body))));
  } catch (error) {
    response.writeHead(500).end(String(error));
  }
}).listen(port);
