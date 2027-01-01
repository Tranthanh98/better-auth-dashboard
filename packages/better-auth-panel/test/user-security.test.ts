import { passkey } from "@better-auth/passkey";
import { twoFactor } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import { adminAc, defaultStatements, userAc } from "better-auth/plugins/admin/access";
import { describe, expect, it } from "vitest";
import { addPasskey, createTotp, enableTwoFactor, signInWithPasskey } from "./authenticators.js";
import { setup, type TestUser } from "./helpers.js";

type App = Awaited<ReturnType<typeof setup>>;
type Options = NonNullable<Parameters<typeof setup>[0]>;

const ac = createAccessControl(defaultStatements);
const roles = {
  admin: adminAc,
  user: userAc,
  support: ac.newRole({ user: ["list", "ban"], session: ["list"] }),
  manager: ac.newRole({ user: ["list", "set-password"], session: ["list"] }),
};

const setupSecurity = (options: Options = {}) =>
  setup({
    admin: { roles, adminRoles: ["admin", "support", "manager"] },
    plugins: [twoFactor(), passkey()],
    dashboard: { auditLog: true },
    ...options,
  });

const change = (app: App, action: string, user: TestUser | undefined, data: Record<string, any>) =>
  app.request("POST", `/admin-dashboard/user/${action}`, { user, data });

const getSecurity = async (app: App, userId: string, viewer = app.admin) => {
  const response = await app.get("/user/summary", viewer, { userId });
  expect(response.status).toBe(200);
  return response.body.security;
};

const signIn = (app: App, user: TestUser, cookie?: string) =>
  app.request("POST", "/sign-in/email", {
    data: { email: user.email, password: "password-123" },
    headers: cookie ? { cookie } : undefined,
  });

const verify = (app: App, user: TestUser, cookie: string, data: Record<string, any>) =>
  app.request("POST", "/two-factor/verify-totp", { user: { ...user, cookie }, data });

/** Codes work once, so later steps use the next one, which is also accepted. */
const nextCode = (secret: string) => createTotp(secret, Date.now() + 30_000);

describe("status", () => {
  it("is empty without the plugins", async () => {
    const app = await setup();
    expect(await getSecurity(app, app.owner.id)).toEqual({ twoFactor: null, passkeys: null });
    const response = await change(app, "disable-two-factor", app.admin, { userId: app.owner.id });
    expect(response).toMatchObject({ status: 400, body: { code: "PLUGIN_MISSING" } });
  });

  it("shows two-factor and passkeys without secrets", async () => {
    const app = await setupSecurity();
    expect(await getSecurity(app, app.owner.id)).toEqual({
      twoFactor: { isEnabled: false, lockedUntil: null },
      passkeys: [],
    });
    // Not finished yet.
    await app.request("POST", "/two-factor/enable", { user: app.owner, data: { password: "password-123" } });
    expect((await getSecurity(app, app.owner.id)).twoFactor.isEnabled).toBe(false);

    const { secret, backupCodes, user } = await enableTwoFactor(app, app.owner);
    const key = await addPasskey(app, user, "Phone");
    const helper = await app.signUp("helper", "support");
    const { body } = await app.get("/user/summary", helper, { userId: user.id });
    expect(body.security).toEqual({
      twoFactor: { isEnabled: true, lockedUntil: null },
      passkeys: [{ id: key.rowId, name: "Phone", createdAt: expect.any(String), isSynced: true }],
    });
    const [row] = await app.query('select secret, "backupCodes" from "twoFactor"');
    const text = JSON.stringify(body);
    for (const value of [secret, row.secret, row.backupCodes, ...backupCodes, key.id, key.publicKey]) {
      expect(text).not.toContain(value);
    }
  });
});

describe("two-factor", () => {
  it("can be turned off for a user who lost their phone", async () => {
    const app = await setupSecurity();
    const { user } = await enableTwoFactor(app, app.owner);
    const pending = await signIn(app, user);
    expect(pending.body.twoFactorRedirect).toBe(true);
    expect((await change(app, "disable-two-factor", app.admin, { userId: user.id })).status).toBe(200);
    expect((await getSecurity(app, user.id)).twoFactor.isEnabled).toBe(false);
    expect(await app.query('select * from "twoFactor"')).toEqual([]);
    expect((await signIn(app, user)).body.token).toBeTruthy();
    // Existing sessions stay.
    expect((await app.request("GET", "/get-session", { user })).body.user.twoFactorEnabled).toBe(false);
    const { entries } = (await app.get("/audit-log", app.admin)).body;
    expect(entries).toMatchObject([
      { action: "user.disable-two-factor", status: "success", targetId: user.id, targetLabel: user.email },
    ]);
  });

  it("forgets trusted devices of this user only", async () => {
    const app = await setupSecurity();
    const other = await app.signUp("other");
    const trust = async (person: TestUser) => {
      const { secret, user } = await enableTwoFactor(app, person);
      const { cookie } = await signIn(app, user);
      const response = await verify(app, user, cookie, { code: nextCode(secret), trustDevice: true });
      expect(response.status).toBe(200);
      const device = response.cookie.split("; ").find((item) => item.includes("trust_device"))!;
      return { user, device };
    };
    const owner = await trust(app.owner);
    const kept = await trust(other);
    expect((await signIn(app, owner.user, owner.device)).body.token).toBeTruthy();
    await change(app, "disable-two-factor", app.admin, { userId: owner.user.id });
    const rows = await app.query("select value from verification where identifier like 'trust-device-%'");
    expect(rows).toEqual([{ value: other.id }]);
    expect((await signIn(app, kept.user, kept.device)).body.token).toBeTruthy();

    const { cookie } = await signIn(app, owner.user);
    await enableTwoFactor(app, { ...owner.user, cookie });
    expect((await signIn(app, owner.user, owner.device)).body.twoFactorRedirect).toBe(true);
  });

  it("can be unlocked after too many wrong codes", async () => {
    const app = await setupSecurity({ plugins: [twoFactor({ accountLockout: { maxFailedAttempts: 3 } })] });
    const { secret, user } = await enableTwoFactor(app, app.owner);
    const { cookie } = await signIn(app, user);
    for (let i = 0; i < 3; i++) await verify(app, user, cookie, { code: "000000" });
    expect((await verify(app, user, cookie, { code: nextCode(secret) })).body.code).toBe("ACCOUNT_TEMPORARILY_LOCKED");
    const { twoFactor: locked } = await getSecurity(app, user.id);
    expect(new Date(locked.lockedUntil).getTime()).toBeGreaterThan(Date.now());

    expect((await change(app, "unlock-two-factor", app.admin, { userId: user.id })).status).toBe(200);
    expect((await getSecurity(app, user.id)).twoFactor).toEqual({ isEnabled: true, lockedUntil: null });
    expect((await verify(app, user, cookie, { code: nextCode(secret) })).status).toBe(200);
  });

  it("updates sessions in secondary storage", async () => {
    const store = new Map<string, string>();
    const app = await setupSecurity({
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
    const { user } = await enableTwoFactor(app, app.owner);
    const response = await change(app, "disable-two-factor", app.admin, { userId: user.id });
    // Trusted devices are only in secondary storage, which cannot be searched.
    expect(response).toMatchObject({ status: 200, body: { hasForgottenDevices: false } });
    expect((await app.request("GET", "/get-session", { user })).body.user.twoFactorEnabled).toBe(false);
    expect((await signIn(app, user)).body.token).toBeTruthy();
  });

  it("forgets trusted devices in secondary storage when storeInDatabase is true", async () => {
    const store = new Map<string, string>();
    const app = await setupSecurity({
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
      auth: { verification: { storeInDatabase: true } },
    });
    const { secret, user } = await enableTwoFactor(app, app.owner);
    const { cookie } = await signIn(app, user);
    const verified = await verify(app, user, cookie, { code: nextCode(secret), trustDevice: true });
    expect(verified.status).toBe(200);
    const device = verified.cookie.split("; ").find((item) => item.includes("trust_device"))!;
    expect((await signIn(app, user, device)).body.token).toBeTruthy();
    expect([...store.keys()].some((key) => key.startsWith("verification:trust-device-"))).toBe(true);

    const response = await change(app, "disable-two-factor", app.admin, { userId: user.id });
    expect(response).toMatchObject({ status: 200, body: { hasForgottenDevices: true } });
    expect([...store.keys()].some((key) => key.startsWith("verification:trust-device-"))).toBe(false);
    expect(await app.query("select value from verification where identifier like 'trust-device-%'")).toEqual([]);

    const { cookie: fresh } = await signIn(app, user);
    await enableTwoFactor(app, { ...user, cookie: fresh });
    expect((await signIn(app, user, device)).body.twoFactorRedirect).toBe(true);
  });

  it.each([
    [undefined, true],
    ["plain", true],
    ["hashed", false],
    [{ default: "hashed", overrides: { "trust-": "plain" } }, true],
    [{ default: "plain", overrides: { "trust-device-": "hashed" } }, false],
  ] as const)("says whether trusted devices were forgotten with storeIdentifier %j", async (storeIdentifier, expected) => {
    const app = await setupSecurity({ auth: { verification: { storeIdentifier } } });
    const { user } = await enableTwoFactor(app, app.owner);
    const response = await change(app, "disable-two-factor", app.admin, { userId: user.id });
    expect(response).toMatchObject({ status: 200, body: { hasForgottenDevices: expected } });
  });

  it.each([true, false])("cannot be changed through the admin plugin (protectHigherRoles: %s)", async (protectHigherRoles) => {
    const app = await setupSecurity({ dashboard: { auditLog: true, protectHigherRoles } });
    const { user } = await enableTwoFactor(app, app.owner);
    const update = (userId: string, data: Record<string, unknown>) =>
      app.request("POST", "/admin/update-user", { user: app.admin, data: { userId, data } });
    for (const userId of [user.id, app.admin.id]) {
      expect(await update(userId, { name: "New", twoFactorEnabled: false })).toMatchObject({
        status: 403,
        body: { code: "TWO_FACTOR_FIELD_PROTECTED" },
      });
    }
    expect((await getSecurity(app, user.id)).twoFactor.isEnabled).toBe(true);
    expect((await update(user.id, { name: "New" })).status).toBe(200);
  });
});

describe("passkeys", () => {
  it("can be deleted, but only through their owner", async () => {
    const app = await setupSecurity();
    const lost = await addPasskey(app, app.owner, "Lost phone");
    const kept = await addPasskey(app, app.owner);
    expect((await signInWithPasskey(app, lost)).status).toBe(200);
    const other = await app.signUp("other");
    const refused = await change(app, "delete-passkey", app.admin, { userId: other.id, passkeyId: lost.rowId });
    expect(refused).toMatchObject({ status: 404, body: { code: "PASSKEY_NOT_FOUND" } });
    expect((await getSecurity(app, app.owner.id)).passkeys).toHaveLength(2);

    const data = { userId: app.owner.id, passkeyId: lost.rowId };
    expect((await change(app, "delete-passkey", app.admin, data)).status).toBe(200);
    expect((await getSecurity(app, app.owner.id)).passkeys).toMatchObject([{ id: kept.rowId, name: null }]);
    expect((await signInWithPasskey(app, lost)).status).toBe(401);
    expect((await signInWithPasskey(app, kept)).status).toBe(200);
    const { entries } = (await app.get("/audit-log", app.admin, { action: "user.delete-passkey" })).body;
    const details = entries.map((entry: any) => [entry.status, entry.details]);
    expect(details).toEqual(
      expect.arrayContaining([
        ["success", { passkey: "Lost phone" }],
        // The name belongs to someone else.
        ["failed", null],
      ])
    );
  });
});

describe("who can change it", () => {
  const actions = ["disable-two-factor", "unlock-two-factor", "delete-passkey"];

  it.each(actions)("%s needs a session, a permission and a weaker user", async (action) => {
    const app = await setupSecurity();
    const [support, manager] = [await app.signUp("support", "support"), await app.signUp("manager", "manager")];
    const data = (user: TestUser) => ({ userId: user.id, passkeyId: "x" });
    const call = async (caller: TestUser | undefined, target: TestUser) => {
      const { status, body } = await change(app, action, caller, data(target));
      return [status, body?.code];
    };
    expect((await call(undefined, app.owner))[0]).toBe(401);
    expect(await call(app.owner, app.owner)).toEqual([403, "DASHBOARD_ACCESS_DENIED"]);
    expect(await call(support, app.owner)).toEqual([403, "USER_SECURITY_DENIED"]);
    expect(await call(manager, app.admin)).toEqual([403, "HIGHER_ROLE_PROTECTED"]);
    expect(await call(app.admin, app.admin)).toEqual([403, "OWN_ACCOUNT"]);
    const allowed = action === "delete-passkey" ? [404, "PASSKEY_NOT_FOUND"] : [200, undefined];
    expect(await call(manager, app.owner)).toEqual(allowed);
    expect((await change(app, action, app.admin, { userId: "missing", passkeyId: "x" })).status).toBe(404);
    expect((await change(app, action, app.admin, { userId: { a: 1 } })).status).toBe(400);
  });

  it("refuses an admin who impersonates the user", async () => {
    const app = await setupSecurity({ admin: { roles, adminRoles: ["admin", "support", "manager"], allowImpersonatingAdmins: true } });
    const target = await app.signUp("second", "admin");
    const { cookie } = await app.request("POST", "/admin/impersonate-user", { user: app.admin, data: { userId: target.id } });
    const response = await change(app, "disable-two-factor", { ...target, cookie }, { userId: target.id });
    expect(response).toMatchObject({ status: 403, body: { code: "OWN_ACCOUNT" } });
  });
});
