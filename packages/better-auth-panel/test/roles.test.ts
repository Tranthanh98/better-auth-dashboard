import { betterAuth } from "better-auth";
import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import { admin, bearer } from "better-auth/plugins";
import { describe, expect, it } from "vitest";
import { guardedActions } from "../src/plugin/role-guard.js";
import { adminPanel } from "../src/plugin/index.js";
import { setup, type TestUser } from "./helpers.js";

const ac = createAccessControl({
  ...defaultStatements,
  project: ["create", "delete"],
});
/** Every permission except "delete", so it is weaker than a full admin. */
const support = ac.newRole({
  user: adminAc.statements.user.filter((action) => action !== "delete"),
  session: ["list", "revoke"],
});
const roles = {
  admin: adminAc,
  user: userAc,
  support,
  helper: ac.newRole({ user: ["list", "ban"], session: [] }),
};
const adminOptions = { roles, adminRoles: ["admin", "support", "helper"] };

type App = Awaited<ReturnType<typeof setup>>;

const setupRoles = (options: Parameters<typeof setup>[0] = {}) =>
  setup({ ...options, admin: { ...adminOptions, ...options.admin } });

const call = (app: App, path: string, user: TestUser | undefined, data = {}) =>
  app.request("POST", `/admin/${path}`, { user, data });

async function getToken(app: App, user: TestUser) {
  const [row] = await app.query(
    'select token from session where "userId" = ?',
    user.id
  );
  return row.token as string;
}

const getRole = async (app: App, user: TestUser) =>
  (await app.query('select role from "user" where id = ?', user.id))[0].role;

/** Every action on a user, without deleting so that all of them can run. */
const createCalls = (id: string, token: string): [string, object][] => [
  ["update-user", { userId: id, data: { name: "Changed" } }],
  ["set-role", { userId: id, role: "user" }],
  ["set-user-password", { userId: id, newPassword: "changed-password" }],
  ["list-user-sessions", { userId: id }],
  ["revoke-user-session", { sessionToken: token }],
  ["revoke-user-sessions", { userId: id }],
  ["ban-user", { userId: id }],
  ["unban-user", { userId: id }],
];

describe("higher roles", () => {
  it("covers every endpoint of the admin plugin", () => {
    // These neither change a user nor return secrets.
    const reviewed = [
      "/admin/get-user",
      "/admin/list-users",
      "/admin/has-permission",
      "/admin/stop-impersonating",
    ];
    const paths = Object.values(admin().endpoints).map(
      (endpoint: any) => endpoint.path
    );
    const guarded = Object.keys(guardedActions).filter((path) =>
      path.startsWith("/admin/")
    );
    expect(paths.sort()).toEqual([...reviewed, ...guarded].sort());
  });

  it("protects full admins from weaker ones", async () => {
    const app = await setupRoles();
    const user = await app.signUp("support", "support");
    const calls = createCalls(app.admin.id, await getToken(app, app.admin));
    for (const [path, data] of [
      ...calls,
      ["impersonate-user", { userId: app.admin.id }],
    ] as const) {
      const response = await call(app, path, user, data);
      expect([path, response.status, response.body?.code]).toEqual([
        path,
        403,
        "HIGHER_ROLE_PROTECTED",
      ]);
    }
    // The endpoint would refuse this one by itself.
    expect(
      (await call(app, "remove-user", user, { userId: app.admin.id })).status
    ).toBe(403);
    // Nothing changed: the admin's password and session still work.
    expect((await app.get("/session", app.admin)).status).toBe(200);
    const signIn = await app.request("POST", "/sign-in/email", {
      data: { email: app.admin.email, password: "password-123" },
    });
    expect(signIn.status).toBe(200);
  });

  it("allows the same actions on users and on equal roles", async () => {
    const app = await setupRoles();
    const user = await app.signUp("support", "support");
    const equal = await app.signUp("equal", "support");
    for (const target of [app.owner, equal]) {
      for (const [path, data] of createCalls(
        target.id,
        await getToken(app, target)
      )) {
        expect([path, (await call(app, path, user, data)).status]).toEqual([
          path,
          200,
        ]);
      }
    }
  });

  it("does not limit full admins", async () => {
    const app = await setupRoles();
    const other = await app.signUp("other", "admin");
    for (const [path, data] of createCalls(
      other.id,
      await getToken(app, other)
    )) {
      expect([path, (await call(app, path, app.admin, data)).status]).toEqual([
        path,
        200,
      ]);
    }
    expect(
      (await call(app, "remove-user", app.admin, { userId: other.id })).status
    ).toBe(200);
  });

  it("also applies to bearer tokens and to roles without dashboard access", async () => {
    const app = await setupRoles({
      plugins: [bearer()],
      admin: { ...adminOptions, adminRoles: ["admin"] },
    });
    const user = await app.signUp("support", "support");
    const response = await app.request("POST", "/admin/ban-user", {
      headers: { authorization: `Bearer ${await getToken(app, user)}` },
      data: { userId: app.admin.id },
    });
    expect(response.body.code).toBe("HIGHER_ROLE_PROTECTED");
    expect(
      (await call(app, "ban-user", user, { userId: app.admin.id })).body.code
    ).toBe("HIGHER_ROLE_PROTECTED");
    expect(
      (await call(app, "ban-user", user, { userId: app.owner.id })).status
    ).toBe(200);
  });

  it("does not trust how an ID is written", async () => {
    const app = await setupRoles();
    const user = await app.signUp("support", "support");
    const response = await call(app, "ban-user", user, {
      userId: [app.admin.id],
    });
    expect(response.body.code).toBe("HIGHER_ROLE_PROTECTED");
  });

  it("uses the current role with secondary storage", async () => {
    const store = new Map<string, string>();
    const app = await setupRoles({
      secondaryStorage: {
        get: (key) => store.get(key) ?? null,
        set: (key, value) => void store.set(key, value),
        delete: (key) => void store.delete(key),
        getAndDelete: (key) => {
          const value = store.get(key) ?? null;
          store.delete(key);
          return value;
        },
        increment: () => 1,
      },
    });
    const user = await app.signUp("support", "support");
    // This session was stored before the user became an admin.
    const promoted = await app.signUp("promoted", "admin");
    const active = [...store.entries()].find(
      ([key]) => key === `active-sessions-${promoted.id}`
    )!;
    const [{ token }] = JSON.parse(active[1]);
    const response = await call(app, "revoke-user-session", user, {
      sessionToken: token,
    });
    expect(response.body.code).toBe("HIGHER_ROLE_PROTECTED");
  });

  it("counts adminUserIds as the highest role", async () => {
    // IDs are only known after sign-up, so the option is changed in place.
    const ids: string[] = [];
    const app = await setupRoles({ admin: { adminUserIds: ids } });
    ids.push(app.owner.id);
    expect(
      (await call(app, "ban-user", app.admin, { userId: app.owner.id })).body
        .code
    ).toBe("HIGHER_ROLE_PROTECTED");
    expect(
      (await call(app, "ban-user", app.owner, { userId: app.admin.id })).status
    ).toBe(200);
  });

  it("compares the app's own permissions, except those of every user", async () => {
    const app = await setupRoles({
      admin: {
        roles: {
          ...roles,
          user: ac.newRole({ project: ["create"] }),
          manager: ac.newRole({ project: ["create", "delete"] }),
        },
      },
    });
    const user = await app.signUp("support", "support");
    const manager = await app.signUp("manager", "manager");
    expect(
      (await call(app, "ban-user", user, { userId: app.owner.id })).status
    ).toBe(200);
    expect(
      (await call(app, "ban-user", user, { userId: manager.id })).status
    ).toBe(403);
  });

  it("protects the power to manage organizations and read the audit log", async () => {
    for (const dashboard of [
      { organizationManagerRoles: ["boss"] },
      { auditLog: { viewerRoles: ["boss"] } },
    ]) {
      const app = await setupRoles({
        dashboard,
        admin: {
          roles: { ...roles, boss: support },
          adminRoles: ["admin", "support", "boss"],
        },
      });
      const user = await app.signUp("support", "support");
      const boss = await app.signUp("boss", "boss");
      expect(
        (await call(app, "ban-user", user, { userId: boss.id })).status
      ).toBe(403);
      expect(
        (await call(app, "ban-user", boss, { userId: user.id })).status
      ).toBe(200);
    }
  });

  it("can be turned off", async () => {
    const app = await setupRoles({ dashboard: { protectHigherRoles: false } });
    const user = await app.signUp("support", "support");
    expect(
      (await call(app, "ban-user", user, { userId: app.admin.id })).status
    ).toBe(200);
    const { body } = await app.get("/session", user);
    expect(body.userRoles).toContain("admin");
  });

  it("leaves unknown users and server code to Better Auth", async () => {
    const app = await setupRoles();
    const user = await app.signUp("support", "support");
    expect(
      (await call(app, "set-role", user, { userId: "missing", role: "user" }))
        .status
    ).not.toBe(403);
    expect(
      (await call(app, "ban-user", undefined, { userId: app.owner.id })).status
    ).toBe(401);
    expect(
      (await call(app, "ban-user", app.owner, { userId: app.admin.id })).status
    ).toBe(403);
  });

  it("records refused actions", async () => {
    const app = await setupRoles({ dashboard: { auditLog: true } });
    const user = await app.signUp("support", "support");
    await call(app, "ban-user", user, { userId: app.admin.id });
    const { body } = await app.get("/audit-log", app.admin);
    expect(body.entries).toMatchObject([
      {
        action: "user.ban",
        status: "failed",
        errorCode: "HIGHER_ROLE_PROTECTED",
        actorId: user.id,
        targetId: app.admin.id,
      },
    ]);
  });

  it("works when two instances share their plugins", async () => {
    const plugins = [admin(adminOptions), adminPanel()];
    const secret = "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d";
    const [first, second] = [
      betterAuth({ plugins, secret }),
      betterAuth({ plugins, secret }),
    ];
    await Promise.all([first.$context, second.$context]);
    const { banUser } = (plugins[0] as any).endpoints;
    const { use } = banUser.options;
    expect(new Set(use).size).toBe(use.length);
  });
});

describe("assigning roles", () => {
  it("refuses a role with more permissions", async () => {
    const app = await setupRoles();
    const user = await app.signUp("support", "support");
    const refused: [string, object][] = [
      ["set-role", { userId: user.id, role: "admin" }],
      ["set-role", { userId: app.owner.id, role: ["user", "admin"] }],
      ["update-user", { userId: user.id, data: { role: "admin" } }],
      ["update-user", { userId: app.owner.id, data: { role: ["admin"] } }],
      [
        "create-user",
        {
          email: "a@example.com",
          name: "A",
          password: "password-123",
          role: "admin",
        },
      ],
      [
        "create-user",
        {
          email: "a@example.com",
          name: "A",
          password: "password-123",
          data: { role: "admin" },
        },
      ],
    ];
    for (const [path, data] of refused) {
      const response = await call(app, path, user, data);
      expect([path, response.status, response.body.code]).toEqual([
        path,
        403,
        "ROLE_NOT_ASSIGNABLE",
      ]);
    }
    expect(await getRole(app, user)).toBe("support");
    expect(await getRole(app, app.owner)).toBe("user");
    expect(
      await app.query('select id from "user" where email = ?', "a@example.com")
    ).toEqual([]);
  });

  it("allows roles with the same or fewer permissions", async () => {
    const app = await setupRoles();
    const user = await app.signUp("support", "support");
    for (const role of ["helper", "support", "user"]) {
      expect(
        (await call(app, "set-role", user, { userId: app.owner.id, role }))
          .status
      ).toBe(200);
    }
    const created = await call(app, "create-user", user, {
      email: "a@example.com",
      name: "A",
      password: "password-123",
      role: "helper",
    });
    expect(created.status).toBe(200);
  });
});

describe("what the dashboard shows", () => {
  it("returns the permissions and assignable roles of the admin", async () => {
    const app = await setupRoles();
    const helper = await app.signUp("helper", "helper");
    expect((await app.get("/session", helper)).body).toMatchObject({
      permissions: { user: ["list", "ban"], session: [] },
      userRoles: ["user", "helper"],
    });
    const { body } = await app.get("/session", app.admin);
    expect(body.permissions.user).toEqual(
      expect.arrayContaining(["create", "delete", "set-password"])
    );
    expect(body.userRoles).toEqual(Object.keys(roles));
  });

  it("returns what is not possible with a user", async () => {
    const app = await setupRoles();
    const user = await app.signUp("support", "support");
    const other = await app.signUp("other", "admin");
    const getSummary = async (viewer: TestUser, userId: string) =>
      (await app.get("/user/summary", viewer, { userId })).body;
    expect(await getSummary(user, app.admin.id)).toMatchObject({
      isProtected: true,
      canImpersonate: false,
    });
    expect(await getSummary(user, app.owner.id)).toMatchObject({
      isProtected: false,
      canImpersonate: true,
    });
    // Better Auth does not let admins impersonate each other by default.
    expect(await getSummary(app.admin, other.id)).toMatchObject({
      isProtected: false,
      canImpersonate: false,
    });
    const open = await setupRoles({
      admin: { allowImpersonatingAdmins: true },
    });
    const target = await open.signUp("other", "admin");
    const { body } = await open.get("/user/summary", open.admin, {
      userId: target.id,
    });
    expect(body.canImpersonate).toBe(true);
  });
});
