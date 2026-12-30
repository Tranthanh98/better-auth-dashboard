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
  logger: {
    log(level, message) {
      log.push(message);
      console.log(level, message);
    },
  },
  plugins: [
    admin({ ac, roles, adminRoles: ["admin", "support"] }),
    organization(),
    twoFactor(),
    passkey(),
    adminDashboard({ auditLog: { accountEvents: true }, analytics: { countryHeader: "x-test-country" } }),
  ],
};
await (await getMigrations(config)).runMigrations();
const auth = betterAuth(config);

const actions = {
  log: () => log,
  async user({ name, email, password, role = "user" }) {
    const { user } = await auth.api.signUpEmail({ body: { name, email, password } });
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
