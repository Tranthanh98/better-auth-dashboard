import { afterEach, describe, expect, it, vi } from "vitest";
import { setup, type TestUser } from "./helpers.js";

type App = Awaited<ReturnType<typeof setup>>;

/** Codes in the server's log, newest last. */
function getCodes() {
  return vi
    .mocked(console.warn)
    .mock.calls.flatMap(([message]) => String(message).match(/(\w{4}-){3}\w{4}/)?.[0] ?? []);
}

/** The helper's admin becomes a regular user, so the app has none. */
async function setupWithoutAdmin(options: Parameters<typeof setup>[0] = {}) {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const app = await setup(options);
  await app.query('update "user" set role = ?', "user");
  return app;
}

const isAvailable = async (app: App, user: TestUser) =>
  (await app.get("/setup", user)).body.isAvailable;
const complete = (app: App, user: TestUser, code: string) => app.post("/setup/complete", user, { code });
const getRole = async (app: App, user: TestUser) =>
  (await app.query('select role from "user" where id = ?', user.id))[0].role;

async function requestCode(app: App, user: TestUser) {
  const response = await app.post("/setup/code", user);
  expect(response.status).toBe(200);
  expect(response.body).toEqual({ success: true });
  return getCodes().at(-1)!;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("first admin setup", () => {
  it("makes a user admin with the code from the log", async () => {
    const app = await setupWithoutAdmin({ dashboard: { auditLog: true } });
    expect((await app.get("/setup", app.owner)).body).toEqual({ isAvailable: true, role: "admin" });
    expect(getCodes()).toEqual([]);
    const code = await requestCode(app, app.owner);
    // People may type it in another way.
    expect((await complete(app, app.owner, ` ${code.toLowerCase().replaceAll("-", " ")} `)).status).toBe(200);
    expect(await getRole(app, app.owner)).toBe("admin");
    expect((await app.get("/session", app.owner)).status).toBe(200);
    expect(await isAvailable(app, app.admin)).toBe(false);
    const { body } = await app.get("/audit-log", app.owner);
    expect(body.entries).toMatchObject([
      { action: "user.become-first-admin", status: "success", actorId: app.owner.id, details: { role: "admin" } },
    ]);
  });

  it("stores only a hash and never returns the code", async () => {
    const app = await setupWithoutAdmin();
    const code = await requestCode(app, app.owner);
    const stored = JSON.stringify(await app.query("select * from verification"));
    expect(stored).toContain("hash");
    expect(stored).not.toContain(code);
    expect(stored).not.toContain(code.replaceAll("-", ""));
  });

  it("needs a session", async () => {
    const app = await setupWithoutAdmin();
    expect((await app.get("/setup")).status).toBe(401);
    expect((await app.post("/setup/code")).status).toBe(401);
    expect((await app.post("/setup/complete", undefined, { code: "x" })).status).toBe(401);
  });

  it("refuses the code of another account", async () => {
    const app = await setupWithoutAdmin();
    const code = await requestCode(app, app.owner);
    expect((await complete(app, app.admin, code)).status).toBe(400);
    expect(await getRole(app, app.admin)).toBe("user");
    expect((await complete(app, app.owner, code)).status).toBe(200);
  });

  it("allows 5 attempts", async () => {
    const app = await setupWithoutAdmin();
    const code = await requestCode(app, app.owner);
    for (let i = 0; i < 4; i++) expect((await complete(app, app.owner, "wrong")).status).toBe(400);
    expect((await complete(app, app.owner, "wrong")).body.message).toContain("Ask for a new one");
    expect((await complete(app, app.owner, code)).status).toBe(400);
    // Wrong attempts do not allow asking again sooner.
    expect((await app.post("/setup/code", app.owner)).status).toBe(429);
    expect(await getRole(app, app.owner)).toBe("user");
  });

  it("works once", async () => {
    const app = await setupWithoutAdmin();
    const code = await requestCode(app, app.owner);
    const results = await Promise.all([1, 2, 3].map(() => complete(app, app.owner, code)));
    expect(results.filter(({ status }) => status === 200)).toHaveLength(1);
    await app.query('update "user" set role = ?', "user");
    expect((await complete(app, app.owner, code)).status).toBe(400);
  });

  it("writes at most one code per minute, and codes expire", async () => {
    const app = await setupWithoutAdmin();
    const first = await requestCode(app, app.owner);
    expect((await app.post("/setup/code", app.owner)).status).toBe(429);
    expect(getCodes()).toHaveLength(1);
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 2 * 60_000 });
    const second = await requestCode(app, app.owner);
    expect((await complete(app, app.owner, first)).status).toBe(400);
    vi.setSystemTime(Date.now() + 16 * 60_000);
    expect((await complete(app, app.owner, second)).status).toBe(400);
    expect(await getRole(app, app.owner)).toBe("user");
  });

  it("ends when someone else becomes admin", async () => {
    const app = await setupWithoutAdmin();
    const code = await requestCode(app, app.owner);
    await app.query('update "user" set role = ?, banned = ? where id = ?', "support,admin", true, app.admin.id);
    expect(await isAvailable(app, app.owner)).toBe(false);
    expect((await complete(app, app.owner, code)).body.code).toBe("SETUP_UNAVAILABLE");
    expect((await app.post("/setup/code", app.owner)).status).toBe(403);
  });

  it("is not confused by similar role names", async () => {
    const app = await setupWithoutAdmin();
    await app.query('update "user" set role = ? where id = ?', "administrator", app.admin.id);
    expect(await isAvailable(app, app.owner)).toBe(true);
  });

  it("is off with the option, adminUserIds and for banned users", async () => {
    const off = await setupWithoutAdmin({ dashboard: { firstAdminSetup: false } });
    expect((await off.get("/setup", off.owner)).body).toEqual({ isAvailable: false, role: null });
    expect((await off.post("/setup/code", off.owner)).status).toBe(403);
    const byId = await setupWithoutAdmin({ admin: { adminUserIds: ["someone"] } });
    expect(await isAvailable(byId, byId.owner)).toBe(false);
    const banned = await setupWithoutAdmin();
    await banned.query('update "user" set banned = ? where id = ?', true, banned.owner.id);
    expect(await isAvailable(banned, banned.owner)).toBe(false);
  });

  it("is off while impersonating", async () => {
    const app = await setup();
    const { cookie } = await app.request("POST", "/admin/impersonate-user", {
      user: app.admin,
      data: { userId: app.owner.id },
    });
    await app.query('update "user" set role = ?', "user");
    expect(await isAvailable(app, { ...app.owner, cookie })).toBe(false);
    expect(await isAvailable(app, app.owner)).toBe(true);
  });

  it("uses custom admin roles and keeps other roles", async () => {
    const { adminAc, userAc } = await import("better-auth/plugins/admin/access");
    const app = await setupWithoutAdmin({
      admin: { roles: { boss: adminAc, editor: userAc, user: userAc }, adminRoles: ["boss"] },
    });
    await app.query('update "user" set role = ? where id = ?', "user,editor", app.owner.id);
    const code = await requestCode(app, app.owner);
    expect((await complete(app, app.owner, code)).status).toBe(200);
    expect(await getRole(app, app.owner)).toBe("editor,boss");
  });

  it("works with secondary storage and a cookie cache", async () => {
    const store = new Map<string, string>();
    const app = await setupWithoutAdmin({
      session: { cookieCache: { enabled: true, maxAge: 300 } },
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
    const code = await requestCode(app, app.owner);
    expect((await complete(app, app.owner, "wrong")).status).toBe(400);
    const done = await complete(app, app.owner, code);
    expect(done.status).toBe(200);
    // The admin plugin reads the role from the cookie.
    const user = { ...app.owner, cookie: done.cookie };
    expect((await app.request("GET", "/admin/list-users", { user })).status).toBe(200);
  });

  it("notifies auditLog.onEntry when the first admin is created", async () => {
    const received: { action: string; status: string; targetId: string | null }[] =
      [];
    const app = await setupWithoutAdmin({
      dashboard: {
        auditLog: {
          onEntry: (entry) => {
            received.push({
              action: entry.action,
              status: entry.status,
              targetId: entry.targetId,
            });
          },
        },
      },
    });
    const code = await requestCode(app, app.owner);
    expect((await complete(app, app.owner, code)).status).toBe(200);
    expect(received).toEqual([
      {
        action: "user.become-first-admin",
        status: "success",
        targetId: app.owner.id,
      },
    ]);
  });
});
