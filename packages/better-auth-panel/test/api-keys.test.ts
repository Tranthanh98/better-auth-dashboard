import { apiKey } from "@better-auth/api-key";
import { createAuthEndpoint } from "better-auth/api";
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, userAc } from "better-auth/plugins/admin/access";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { setup, type TestUser } from "./helpers.js";

type App = Awaited<ReturnType<typeof setup>>;
type Options = NonNullable<Parameters<typeof setup>[0]>;

const ac = createAccessControl(defaultStatements);
const roles = {
  admin: adminAc,
  user: userAc,
  viewer: ac.newRole({ user: ["list"], session: ["list"] }),
  support: ac.newRole({ user: ["list"], session: ["list", "revoke"] }),
  outsider: ac.newRole({ session: ["list", "revoke"] }),
};

const setupKeys = (options: Options = {}) =>
  setup({
    admin: { roles, adminRoles: ["admin", "viewer", "support", "outsider"] },
    plugins: [apiKey({ enableSessionForAPIKeys: true, enableMetadata: true })],
    dashboard: { auditLog: true },
    ...options,
  });

function createStorage() {
  const store = new Map<string, string>();
  return {
    get: (key: string) => store.get(key) ?? null,
    set: (key: string, value: string) => void store.set(key, value),
    delete: (key: string) => void store.delete(key),
    getAndDelete: (key: string) => {
      const value = store.get(key) ?? null;
      store.delete(key);
      return value;
    },
    increment: () => 1,
  };
}

const createKey = async (app: App, user: TestUser, data: Record<string, unknown> = {}) => {
  const response = await app.request("POST", "/api-key/create", { user, data });
  expect(response.status).toBe(200);
  return response.body as { id: string; key: string; start: string };
};

/** Uses the key like a script would. */
const works = async (app: App, key: string) => {
  const { body } = await app.request("GET", "/get-session", { headers: { "x-api-key": key } });
  return Boolean(body?.user);
};

const list = (app: App, user: TestUser, viewer: TestUser | undefined = app.admin) =>
  app.get("/user/api-keys", viewer, { userId: user.id });

const change = (app: App, action: string, caller: TestUser | undefined, userId: string, keyId: string) =>
  app.post(`/user/${action}-api-key`, caller, { userId, keyId });

describe("list", () => {
  it("is off without the plugin", async () => {
    const app = await setup();
    expect((await app.get("/session", app.admin)).body.hasApiKeys).toBe(false);
    expect(await list(app, app.owner)).toMatchObject({ status: 400, body: { code: "PLUGIN_MISSING" } });
  });

  it("shows the newest keys first, without secrets", async () => {
    const app = await setupKeys();
    const old = await createKey(app, app.owner, { name: "Old", metadata: { note: "private-note" } });
    await app.query('update apikey set "createdAt" = ?', new Date(Date.now() - 86_400_000));
    const fresh = await createKey(app, app.owner, { expiresIn: 172_800 });
    await createKey(app, app.admin, { name: "Mine" });
    expect(await works(app, old.key)).toBe(true);

    expect((await app.get("/session", app.admin)).body.hasApiKeys).toBe(true);
    const { status, body } = await list(app, app.owner);
    expect(status).toBe(200);
    const date = expect.any(String);
    expect(body).toEqual({
      apiKeys: [
        { id: fresh.id, name: null, start: fresh.start, isEnabled: true, createdAt: date, expiresAt: date, lastUsedAt: null },
        { id: old.id, name: "Old", start: old.start, isEnabled: true, createdAt: date, expiresAt: null, lastUsedAt: date },
      ],
      total: 2,
      active: 2,
    });
    const rows = await app.query("select * from apikey");
    const text = JSON.stringify(body);
    for (const value of [old.key, fresh.key, "private-note", ...rows.map((row) => row.key)]) {
      expect(text).not.toContain(value);
    }
  });

  it("leaves out keys of organizations", async () => {
    const app = await setupKeys({
      plugins: [apiKey([{ configId: "user" }, { configId: "org", references: "organization" }])],
    });
    const mine = await createKey(app, app.owner, { configId: "user" });
    await createKey(app, app.owner, { configId: "org", organizationId: app.org.id });
    expect((await list(app, app.owner)).body).toMatchObject({ total: 1, apiKeys: [{ id: mine.id }] });
  });
});

describe("changes", () => {
  const modes: [string, Options, Record<string, unknown>][] = [
    ["the database", {}, {}],
    [
      "several configurations",
      {
        plugins: [
          apiKey([
            { configId: "web", enableSessionForAPIKeys: true, apiKeyHeaders: "x-web-key" },
            { configId: "cli", enableSessionForAPIKeys: true },
          ]),
        ],
      },
      { configId: "cli" },
    ],
    [
      "secondary storage",
      {
        plugins: [apiKey({ enableSessionForAPIKeys: true, storage: "secondary-storage" })],
        secondaryStorage: createStorage(),
      },
      {},
    ],
    [
      "secondary storage and the database",
      {
        plugins: [apiKey({ enableSessionForAPIKeys: true, storage: "secondary-storage", fallbackToDatabase: true })],
        secondaryStorage: createStorage(),
      },
      {},
    ],
    [
      "custom storage",
      {
        plugins: [
          apiKey({ enableSessionForAPIKeys: true, storage: "secondary-storage", customStorage: createStorage() }),
        ],
      },
      {},
    ],
  ];

  it.each(modes)("take effect with keys in %s", async (_, options, data) => {
    const app = await setupKeys(options);
    const { id, key } = await createKey(app, app.owner, data);
    const kept = await createKey(app, app.owner, data);
    expect(await works(app, key)).toBe(true);

    expect((await change(app, "disable", app.admin, app.owner.id, id)).status).toBe(200);
    expect(await works(app, key)).toBe(false);
    expect((await list(app, app.owner)).body).toMatchObject({ total: 2, active: 1 });

    expect((await change(app, "enable", app.admin, app.owner.id, id)).status).toBe(200);
    expect(await works(app, key)).toBe(true);

    expect((await change(app, "delete", app.admin, app.owner.id, id)).status).toBe(200);
    expect(await works(app, key)).toBe(false);
    expect(await works(app, kept.key)).toBe(true);
    expect((await list(app, app.owner)).body).toMatchObject({ total: 1, apiKeys: [{ id: kept.id }] });
  });

  /** Other endpoints of the app look keys up without naming a configuration. */
  const verify = async (key: string, app: App) => {
    const { body } = await app.request("GET", "/test/verify", { data: { key } });
    return body.valid as boolean;
  };
  const verifier = (plugin: any) => ({
    id: "test-verify",
    endpoints: {
      testVerify: createAuthEndpoint(
        "/test/verify",
        { method: "GET", query: z.object({ key: z.string() }) },
        async (ctx) => ctx.json(await plugin.endpoints.verifyApiKey({ context: ctx.context, body: ctx.query }))
      ),
    },
  });
  const mixed = (custom: boolean) => {
    const storage = createStorage();
    const plugin = apiKey([
      {
        configId: "default",
        storage: "secondary-storage",
        fallbackToDatabase: true,
        ...(custom && { customStorage: storage }),
      },
      { configId: "cli", storage: "database" },
    ]);
    return { options: { plugins: [plugin, verifier(plugin)], ...(!custom && { secondaryStorage: storage }) } };
  };

  it.each(["disable", "delete"])("%s also reaches copies that the plugin cached for another configuration", async (action) => {
    const { options } = mixed(false);
    const app = await setupKeys(options as Options);
    const { id, key } = await createKey(app, app.owner, { configId: "cli" });
    await list(app, app.owner);
    expect(await verify(key, app)).toBe(true);
    expect((await change(app, action, app.admin, app.owner.id, id)).status).toBe(200);
    expect(await verify(key, app)).toBe(false);
    expect((await list(app, app.owner)).body.active).toBe(0);
    expect(await verify(key, app)).toBe(false);
  });

  it("say so when a cached copy cannot be reached", async () => {
    const { options } = mixed(true);
    const app = await setupKeys(options as Options);
    const { id } = await createKey(app, app.owner, { configId: "cli" });
    await list(app, app.owner);
    expect(await change(app, "disable", app.admin, app.owner.id, id)).toMatchObject({
      status: 409,
      body: { code: "API_KEY_NOT_CHANGED" },
    });
  });

  it.each(["disable", "delete"])("%s works for keys of a configuration that was removed", async (action) => {
    const plugin = apiKey();
    const app = await setupKeys({ plugins: [plugin, verifier(plugin) as any] });
    const { id, key } = await createKey(app, app.owner);
    await app.query('update apikey set "configId" = ?', "removed");
    expect(await verify(key, app)).toBe(true);
    expect((await change(app, action, app.admin, app.owner.id, id)).status).toBe(200);
    expect(await verify(key, app)).toBe(false);
  });

  it.each(["disable", "delete"])("%s keeps other keys that are only in secondary storage", async (action) => {
    const plugin = apiKey([
      { configId: "default", storage: "secondary-storage" },
      { configId: "cli", storage: "database" },
    ]);
    const app = await setupKeys({ plugins: [plugin, verifier(plugin) as any], secondaryStorage: createStorage() });
    const stored = await createKey(app, app.owner, { configId: "cli" });
    const other = await createKey(app, app.owner);
    expect((await change(app, action, app.admin, app.owner.id, stored.id)).status).toBe(200);
    expect((await list(app, app.owner)).body.apiKeys.map((item: any) => item.id)).toContain(other.id);
    expect((await change(app, "disable", app.admin, app.owner.id, other.id)).status).toBe(200);
    expect(await verify(other.key, app)).toBe(false);
  });

  it("reach keys beyond the 100 that the plugin lists", async () => {
    const app = await setupKeys();
    const old = await createKey(app, app.owner, { name: "Old" });
    await app.query('update apikey set "createdAt" = ?', new Date(Date.now() - 86_400_000));
    for (let i = 0; i < 100; i++) {
      await app.query(
        'insert into apikey (id, "configId", "referenceId", "key", enabled, "createdAt", "updatedAt") values (?, ?, ?, ?, ?, ?, ?)',
        `key-${i}`, "default", app.owner.id, `hash-${i}`, false, new Date(), new Date()
      );
    }
    const { body } = await list(app, app.owner);
    expect(body).toMatchObject({ total: 101, active: 1 });
    expect(body.apiKeys.at(-1).id).toBe(old.id);
    expect((await change(app, "disable", app.admin, app.owner.id, old.id)).status).toBe(200);
    expect(await works(app, old.key)).toBe(false);
    expect((await change(app, "delete", app.admin, app.owner.id, old.id)).status).toBe(200);
    expect((await list(app, app.owner)).body).toMatchObject({ total: 100, active: 0 });
  });

  it("list the newest keys first across storages", async () => {
    const app = await setupKeys({
      plugins: [
        apiKey([
          { configId: "web" },
          { configId: "cli", storage: "secondary-storage", customStorage: createStorage() },
        ]),
      ],
    });
    const old = await createKey(app, app.owner, { configId: "web" });
    await app.query('update apikey set "createdAt" = ?', new Date(Date.now() - 86_400_000));
    const fresh = await createKey(app, app.owner, { configId: "cli" });
    const { body } = await list(app, app.owner);
    expect(body.apiKeys.map((item: any) => item.id)).toEqual([fresh.id, old.id]);
  });

  it("are not made by deleting the user, so the key keeps working", async () => {
    const plugin = apiKey();
    const app = await setupKeys({ plugins: [plugin, verifier(plugin) as any] });
    const { key } = await createKey(app, app.owner);
    const response = await app.request("POST", "/admin/remove-user", { user: app.admin, data: { userId: app.owner.id } });
    expect(response.status).toBe(200);
    expect(await verify(key, app)).toBe(true);
  });

  it("stop keys of a banned user, which a ban does not", async () => {
    const app = await setupKeys();
    const { id, key } = await createKey(app, app.owner);
    await app.request("POST", "/admin/ban-user", { user: app.admin, data: { userId: app.owner.id } });
    expect(await works(app, key)).toBe(true);
    expect((await list(app, app.owner)).body.active).toBe(1);
    expect((await change(app, "delete", app.admin, app.owner.id, id)).status).toBe(200);
    expect(await works(app, key)).toBe(false);
  });

  it("do not sign the admin in as the user", async () => {
    const app = await setupKeys();
    const { id } = await createKey(app, app.owner);
    const sessions = await app.query("select id from session");
    const response = await app.request("POST", "/admin-dashboard/user/disable-api-key", {
      user: app.admin,
      data: { userId: app.owner.id, keyId: id },
    });
    expect(response.cookie).toBe("");
    expect(await app.query("select id from session")).toEqual(sessions);
    expect((await app.request("GET", "/get-session", { user: app.admin })).body.user.id).toBe(app.admin.id);
  });

  it("are recorded with the name and first characters", async () => {
    const app = await setupKeys();
    const { id, start, key } = await createKey(app, app.owner, { name: "CI" });
    for (const action of ["disable", "enable", "delete"]) {
      expect((await change(app, action, app.admin, app.owner.id, id)).status).toBe(200);
    }
    // The name belongs to someone else.
    const foreign = await createKey(app, app.owner, { name: "Foreign" });
    await change(app, "delete", app.admin, app.admin.id, foreign.id);
    const { entries } = (await app.get("/audit-log", app.admin)).body;
    const success = { status: "success", targetId: app.owner.id, targetLabel: app.owner.email, details: { apiKey: "CI", start } };
    expect(entries).toHaveLength(4);
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "user.disable-api-key", ...success }),
        expect.objectContaining({ action: "user.enable-api-key", ...success }),
        expect.objectContaining({ action: "user.delete-api-key", ...success }),
        expect.objectContaining({ action: "user.delete-api-key", status: "failed", details: null }),
      ])
    );
    expect(JSON.stringify(entries)).not.toContain(key);
  });
});

describe("who can change them", () => {
  it.each(["disable", "enable", "delete"])("%s needs a session, a permission and a weaker user", async (action) => {
    const app = await setupKeys();
    const [viewer, support] = [await app.signUp("viewer", "viewer"), await app.signUp("support", "support")];
    const own = await createKey(app, app.owner);
    const admins = await createKey(app, app.admin);
    const call = async (caller: TestUser | undefined, target: TestUser, keyId: string) => {
      const { status, body } = await change(app, action, caller, target.id, keyId);
      return [status, body?.code];
    };
    expect((await call(undefined, app.owner, own.id))[0]).toBe(401);
    expect(await call(app.owner, app.owner, own.id)).toEqual([403, "DASHBOARD_ACCESS_DENIED"]);
    expect(await call(viewer, app.owner, own.id)).toEqual([403, "API_KEYS_DENIED"]);
    expect(await call(support, app.admin, admins.id)).toEqual([403, "HIGHER_ROLE_PROTECTED"]);
    // Naming a weaker user does not help to reach the admin's key.
    expect(await call(support, app.owner, admins.id)).toEqual([404, "API_KEY_NOT_FOUND"]);
    expect(await works(app, admins.key)).toBe(true);
    expect(await works(app, own.key)).toBe(true);
    expect((await change(app, action, app.admin, "missing", own.id)).status).toBe(404);
    expect(await call(support, app.owner, own.id)).toEqual([200, undefined]);
    expect(await call(app.admin, app.admin, admins.id)).toEqual([200, undefined]);
  });

  it("seeing them needs the permission to list users", async () => {
    const app = await setupKeys();
    const [viewer, outsider] = [await app.signUp("viewer", "viewer"), await app.signUp("outsider", "outsider")];
    expect((await list(app, app.owner, viewer)).status).toBe(200);
    expect(await list(app, app.owner, outsider)).toMatchObject({ status: 403, body: { code: "USER_LIST_DENIED" } });
    expect((await app.get("/user/api-keys", undefined, { userId: app.owner.id })).status).toBe(401);
  });
});
