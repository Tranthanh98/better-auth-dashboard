import { passkey } from "@better-auth/passkey";
import { bearer, emailOTP, twoFactor, username } from "better-auth/plugins";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  adminPanel,
  type AuditLogHookEntry,
  type AuditLogOptions,
} from "../src/plugin/index.js";
import {
  addPasskey,
  createTotp,
  readSecret,
  signInWithPasskey,
} from "./authenticators.js";
import { setup, type TestUser } from "./helpers.js";

type App = Awaited<ReturnType<typeof setup>>;
type Options = NonNullable<Parameters<typeof setup>[0]>;

const PASSWORD = "password-123";
const START = Date.UTC(2026, 9, 7, 12, 10);

/** An app with an empty log, and helpers for its endpoints. */
async function setupEvents(
  accountEvents: AuditLogOptions["accountEvents"] = true,
  { dashboard, ...options }: Options = {}
) {
  const app = await setup({
    ...options,
    dashboard: {
      auditLog: { accountEvents, ignoreErrors: false },
      ...dashboard,
    },
  });
  await app.query('delete from "adminAuditLog"');
  const post = (
    path: string,
    data: Record<string, any> = {},
    user?: TestUser,
    headers?: Record<string, string>
  ) => app.request("POST", path, { data, user, headers });
  const signIn = (
    email: string,
    password = PASSWORD,
    headers?: Record<string, string>
  ) => post("/sign-in/email", { email, password }, undefined, headers);
  const getEvents = async (query = {}) => {
    const response = await app.get("/audit-log", app.admin, {
      category: "account",
      ...query,
    });
    expect(response.status).toBe(200);
    return response.body.entries as Record<string, any>[];
  };
  /** Sorted by name, because entries can have the same time. */
  const getActions = async () =>
    (await getEvents()).map((entry) => entry.action).sort();
  const getEvent = async (action: string) => {
    const entries = await getEvents({ action });
    expect(entries).toHaveLength(1);
    return entries[0];
  };
  return { ...app, post, signIn, getEvents, getActions, getEvent };
}

const google = {
  socialProviders: {
    google: {
      clientId: "id",
      clientSecret: "secret",
      verifyIdToken: async () => true,
      getUserInfo: async (token: any) => {
        const email = token.idToken as string;
        const user = { email, name: "G", emailVerified: true };
        return { user, data: { ...user, sub: `google-${email}` } as any };
      },
    },
  },
  account: { accountLinking: { enabled: true, trustedProviders: ["google"] } },
} satisfies Options["auth"];

function useStore() {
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

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("options", () => {
  it("is off unless it is turned on", async () => {
    const app = await setup({ dashboard: { auditLog: true } });
    expect((await app.get("/session", app.admin)).body.hasAccountEvents).toBe(
      false
    );
    const { body } = await app.get("/audit-log", app.admin, {
      category: "account",
    });
    expect(body.total).toBe(0);
  });

  it("rejects an invalid retention", () => {
    expect(() =>
      adminPanel({ auditLog: { accountEvents: { retentionDays: 0 } } })
    ).toThrow("adminPanel: auditLog.accountEvents.retentionDays");
  });
});

describe("sign-ins", () => {
  it("records sign-ups and sign-ins, separate from admin actions", async () => {
    const app = await setupEvents();
    expect((await app.get("/session", app.admin)).body.hasAccountEvents).toBe(
      true
    );
    const user = await app.signUp("new");
    expect(
      (await app.signIn(user.email, PASSWORD, { "user-agent": "Browser" }))
        .status
    ).toBe(200);
    expect(await app.getActions()).toEqual([
      "account.sign-in",
      "account.sign-up",
    ]);
    expect([
      await app.getEvent("account.sign-in"),
      await app.getEvent("account.sign-up"),
    ]).toMatchObject([
      {
        action: "account.sign-in",
        details: { method: "email" },
        targetId: user.id,
        actorLabel: user.email,
        userAgent: "Browser",
      },
      {
        action: "account.sign-up",
        details: { method: "email" },
        targetId: user.id,
        status: "success",
      },
    ]);
    expect((await app.getEvents())[0]).not.toHaveProperty("mergeKey");
    expect((await app.get("/audit-log", app.admin)).body.total).toBe(0);
  });

  it("can leave out successful sign-ins", async () => {
    const app = await setupEvents({ successfulSignIns: false });
    await app.signIn(app.owner.email);
    await app.signIn(app.owner.email, "wrong-password");
    expect(await app.getActions()).toEqual(["account.sign-in-failed"]);
  });

  it.each(["before", "after"])(
    "waits for the second factor, with the dashboard %s its plugin",
    async (position) => {
      vi.useFakeTimers({ toFake: ["Date"], now: START });
      const app = await setupEvents(true, {
        plugins: position === "after" ? [twoFactor()] : [],
        lastPlugins: position === "before" ? [twoFactor()] : [],
        dashboard: { analytics: true },
      });
      const countSignIns = async () =>
        Number(
          (
            await app.query(
              'select value from "adminMetric" where "key" like ?',
              "sign-in:%"
            )
          )[0].value
        );
      const before = await countSignIns();

      const enabled = await app.post(
        "/two-factor/enable",
        { password: PASSWORD },
        app.owner
      );
      const secret = readSecret(enabled.body.totpURI);
      const verified = await app.post(
        "/two-factor/verify-totp",
        { code: createTotp(secret) },
        app.owner
      );
      expect(verified.status).toBe(200);
      // Turning it on replaces the session, which is not a sign-in.
      expect(await countSignIns()).toBe(before);
      expect(await app.getActions()).toEqual(["account.enable-two-factor"]);

      const step = await app.signIn(app.owner.email);
      expect(step.body.twoFactorRedirect).toBe(true);
      expect(await countSignIns()).toBe(before);
      expect(await app.getActions()).toHaveLength(1);

      const pending = { ...app.owner, cookie: step.cookie };
      expect(
        (await app.post("/two-factor/verify-totp", { code: "000000" }, pending))
          .status
      ).toBe(401);
      vi.setSystemTime(START + 60_000);
      const done = await app.post(
        "/two-factor/verify-totp",
        { code: createTotp(secret) },
        pending
      );
      expect(done.status).toBe(200);
      expect(await countSignIns()).toBe(before + 1);
      expect(await app.getEvent("account.sign-in")).toMatchObject({
        details: { method: "two-factor" },
        targetId: app.owner.id,
      });
      expect(await app.getEvent("account.sign-in-failed")).toMatchObject({
        details: { method: "two-factor" },
        targetId: app.owner.id,
      });

      const signedIn = { ...app.owner, cookie: done.cookie };
      expect(
        (
          await app.post(
            "/two-factor/disable",
            { password: PASSWORD },
            signedIn
          )
        ).status
      ).toBe(200);
      expect(await app.getActions()).toContain("account.disable-two-factor");
    }
  );

  it("counts a sign-in from a trusted device at once", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: START });
    const app = await setupEvents(true, { plugins: [twoFactor()] });
    const enabled = await app.post(
      "/two-factor/enable",
      { password: PASSWORD },
      app.owner
    );
    const secret = readSecret(enabled.body.totpURI);
    await app.post(
      "/two-factor/verify-totp",
      { code: createTotp(secret) },
      app.owner
    );
    const step = await app.signIn(app.owner.email);
    vi.setSystemTime(START + 60_000);
    const pending = { ...app.owner, cookie: step.cookie };
    const code = createTotp(secret);
    const trusted = await app.post(
      "/two-factor/verify-totp",
      { code, trustDevice: true },
      pending
    );
    const device = trusted.cookie
      .split("; ")
      .find((cookie) => cookie.includes("trust_device"));
    expect(device).toBeTruthy();
    const { body } = await app.signIn(app.owner.email, PASSWORD, {
      cookie: device!,
    });
    expect(body.twoFactorRedirect).toBeFalsy();
    const signIns = await app.getEvents({ action: "account.sign-in" });
    expect(signIns.map((entry) => entry.details.method).sort()).toEqual([
      "email",
      "two-factor",
    ]);
  });

  it("counts a two-factor sign-in once with secondary storage", async () => {
    const app = await setupEvents(true, {
      plugins: [twoFactor()],
      secondaryStorage: useStore(),
    });
    await app.query(
      'update "user" set "twoFactorEnabled" = ? where id = ?',
      true,
      app.owner.id
    );
    expect((await app.signIn(app.owner.email)).body.twoFactorRedirect).toBe(
      true
    );
    expect(await app.getActions()).toEqual([]);
  });

  it("combines failed sign-ins per account and hour, also in parallel", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: START });
    const app = await setupEvents();
    await Promise.all(
      Array.from({ length: 12 }, () =>
        app.signIn(app.owner.email.toUpperCase(), "wrong-password")
      )
    );
    vi.setSystemTime(START + 60_000);
    await app.signIn(app.owner.email, "wrong-password", {
      "user-agent": "Latest",
    });
    await app.signIn(app.admin.email, "wrong-password");
    const entries = await app.getEvents({ targetId: app.owner.id });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      status: "failed",
      attempts: 13,
      userAgent: "Latest",
      errorCode: "INVALID_EMAIL_OR_PASSWORD",
    });
    expect(
      new Date(entries[0].lastAt).getTime() -
        new Date(entries[0].createdAt).getTime()
    ).toBeGreaterThanOrEqual(59_000);
    vi.setSystemTime(START + 3_600_000);
    await app.signIn(app.owner.email, "wrong-password");
    expect(await app.getEvents({ targetId: app.owner.id })).toHaveLength(2);

    // Only the owner has at least 10.
    const { body } = await app.get("/attention", app.admin);
    expect(body.items).toContainEqual({ type: "failed-sign-ins", count: 1 });
    expect(body.items.map((item: any) => item.type)).not.toContain(
      "failed-actions"
    );
  });

  it("counts attempts on unknown accounts together, without what was typed", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: START });
    const app = await setupEvents(true, { plugins: [username()] });
    for (const name of ["a", "b", "c"])
      await app.signIn(`${name}-secret@example.com`, "typed-password");
    await app.post("/sign-in/username", {
      username: "nobody_secret",
      password: "typed-password",
    });
    const entries = await app.getEvents();
    expect(entries).toMatchObject([
      { attempts: 4, targetId: null, actorLabel: null },
    ]);
    const stored = JSON.stringify(
      await app.query('select * from "adminAuditLog"')
    );
    expect(stored).not.toMatch(/secret|typed/);
  });

  it("ignores input that is not an attempt", async () => {
    const app = await setupEvents();
    await app.post("/sign-in/email", { email: "not an email", password: "x" });
    await app.post("/sign-in/email", { email: { a: 1 } });
    await app.post("/sign-in/email", {
      email: app.owner.email,
      password: PASSWORD,
      callbackURL: "https://evil.example",
    });
    expect(await app.getActions()).toEqual([]);
  });

  it("records refused banned users, email codes and social sign-ins", async () => {
    let code = "";
    const app = await setupEvents(true, {
      plugins: [
        emailOTP({ sendVerificationOTP: async ({ otp }) => void (code = otp) }),
      ],
      auth: google,
    });
    const { email, id } = app.owner;
    // Better Auth removes the password when a code proves an unverified email.
    await app.query('update "user" set "emailVerified" = ?', true);
    await app.post("/email-otp/send-verification-otp", {
      email,
      type: "sign-in",
    });
    await app.post("/sign-in/email-otp", {
      email,
      otp: "000000" === code ? "111111" : "000000",
    });
    await app.post("/sign-in/email-otp", { email, otp: code });
    const social = (token: string) =>
      app.post("/sign-in/social", { provider: "google", idToken: { token } });
    // The mocked provider reads the email from the token.
    expect((await social(email)).status).toBe(200);
    expect((await social("fresh@example.com")).status).toBe(200);
    await app.query('update "user" set banned = ? where id = ?', true, id);
    expect((await app.signIn(email)).status).toBe(403);
    const entries = (await app.getEvents()).map(({ action, details }) => [
      action,
      details,
    ]);
    expect(entries).toEqual(
      expect.arrayContaining([
        ["account.sign-in-failed", expect.anything()],
        ["account.sign-in", { method: "email-otp" }],
        ["account.sign-in", { method: "google" }],
        ["account.link", { provider: "google" }],
        ["account.sign-up", { method: "google" }],
      ])
    );
    expect(entries).toHaveLength(5);
    expect((await app.getEvents({ status: "failed" }))[0]).toMatchObject({
      attempts: 2,
      errorCode: "BANNED_USER",
    });
  });
});

describe("account changes", () => {
  it("records passwords without storing them, and no extra sign-ins", async () => {
    let token = "";
    const app = await setupEvents(true, {
      plugins: [bearer()],
      auth: {
        emailAndPassword: {
          enabled: true,
          sendResetPassword: async (data) => void (token = data.token),
        },
      },
    });
    const change = {
      currentPassword: PASSWORD,
      newPassword: "changed-password",
      revokeOtherSessions: true,
    };
    await app.post(
      "/change-password",
      { ...change, currentPassword: "wrong-password" },
      app.owner
    );
    expect(await app.getActions()).toEqual([]);
    const [{ token: session }] = await app.query(
      'select token from session where "userId" = ?',
      app.owner.id
    );
    expect(
      (
        await app.post("/change-password", change, undefined, {
          authorization: `Bearer ${session}`,
        })
      ).status
    ).toBe(200);
    await app.post("/request-password-reset", { email: app.owner.email });
    expect(
      (
        await app.post("/reset-password", {
          token,
          newPassword: "reset-password",
        })
      ).status
    ).toBe(200);
    expect(
      (
        await app.post("/reset-password", {
          token,
          newPassword: "reset-password",
        })
      ).status
    ).toBe(400);
    expect(await app.getActions()).toEqual([
      "account.change-password",
      "account.reset-password",
    ]);
    for (const entry of await app.getEvents())
      expect(entry.targetId).toBe(app.owner.id);
    const stored = JSON.stringify(
      await app.query('select * from "adminAuditLog"')
    );
    expect(stored).not.toMatch(/changed-password"|"reset-password"/);
    expect(stored).not.toContain(token);
  });

  it("records email changes with and without confirmation", async () => {
    let token = "";
    const app = await setupEvents(true, {
      auth: {
        user: {
          changeEmail: { enabled: true, updateEmailWithoutVerification: true },
        },
        emailVerification: {
          sendVerificationEmail: async (data) => void (token = data.token),
        },
      },
    });
    const { owner } = app;
    expect(
      (
        await app.post(
          "/change-email",
          { newEmail: "second@example.com" },
          owner
        )
      ).status
    ).toBe(200);
    await app.query(
      'update "user" set "emailVerified" = ? where id = ?',
      true,
      owner.id
    );
    expect(
      (
        await app.post(
          "/change-email",
          { newEmail: "third@example.com" },
          owner
        )
      ).status
    ).toBe(200);
    expect(await app.getActions()).toHaveLength(1);
    await app.request("GET", "/verify-email", { user: owner, data: { token } });
    const entries = await app.getEvents();
    expect(entries).toHaveLength(2);
    expect(entries.map(({ action, details }) => [action, details])).toEqual(
      expect.arrayContaining([
        [
          "account.change-email",
          { fromEmail: owner.email, toEmail: "second@example.com" },
        ],
        [
          "account.change-email",
          { fromEmail: "second@example.com", toEmail: "third@example.com" },
        ],
      ])
    );
  });

  it("records unlinking and deleting an account", async () => {
    const app = await setupEvents(true, {
      auth: { ...google, user: { deleteUser: { enabled: true } } },
    });
    await app.query('update "user" set "emailVerified" = ?', true);
    await app.post("/sign-in/social", {
      provider: "google",
      idToken: { token: app.owner.email },
    });
    const [{ id: accountId }] = await app.query(
      'select id from account where "providerId" = ?',
      "google"
    );
    expect(
      (await app.post("/unlink-account", { accountId }, app.owner)).status
    ).toBe(200);
    expect(
      (await app.post("/delete-user", { password: PASSWORD }, app.owner)).status
    ).toBe(200);
    expect(await app.getEvent("account.unlink")).toMatchObject({
      details: { provider: "google" },
    });
    expect(await app.getEvent("account.delete")).toMatchObject({
      targetId: app.owner.id,
      targetLabel: app.owner.email,
    });
  });

  it("records passkeys", async () => {
    const app = await setupEvents(true, { plugins: [passkey()] });
    const key = await addPasskey(app, app.owner, "Phone");
    expect((await signInWithPasskey(app, key)).status).toBe(200);
    expect(
      (await app.post("/passkey/delete-passkey", { id: "missing" }, app.owner))
        .status
    ).not.toBe(200);
    expect(
      (await app.post("/passkey/delete-passkey", { id: key.rowId }, app.owner))
        .status
    ).toBe(200);
    expect(await app.getActions()).toEqual([
      "account.add-passkey",
      "account.delete-passkey",
      "account.sign-in",
    ]);
    expect(await app.getEvent("account.sign-in")).toMatchObject({
      details: { method: "passkey" },
      targetId: app.owner.id,
    });
  });

  it("records a passkey that is added without a session", async () => {
    let userId = "";
    const app = await setupEvents(true, {
      plugins: [
        passkey({
          registration: {
            requireSession: false,
            resolveUser: async () => ({ id: userId, name: "Owner" }),
          },
        }),
      ],
    });
    userId = app.owner.id;
    await addPasskey(app, { ...app.owner, cookie: "none=1" });
    expect(await app.getEvent("account.add-passkey")).toMatchObject({
      targetId: userId,
    });
  });

  it("does not repeat admin actions, and marks impersonation", async () => {
    const app = await setupEvents();
    await app.post(
      "/admin/create-user",
      { email: "a@example.com", name: "A", password: PASSWORD },
      app.admin
    );
    await app.post(
      "/admin/set-user-password",
      { userId: app.owner.id, newPassword: PASSWORD },
      app.admin
    );
    const { cookie } = await app.post(
      "/admin/impersonate-user",
      { userId: app.owner.id },
      app.admin
    );
    expect(await app.getActions()).toEqual([]);
    const change = {
      currentPassword: PASSWORD,
      newPassword: "changed-password",
    };
    expect(
      (await app.post("/change-password", change, { ...app.owner, cookie }))
        .status
    ).toBe(200);
    expect((await app.getEvents())[0].details).toEqual({
      impersonatedBy: app.admin.id,
    });
  });
});

describe("safety", () => {
  it("never affects users, even in strict mode", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const app = await setupEvents();
    await app.query('drop table "adminAuditLog"');
    expect((await app.signIn(app.owner.email)).status).toBe(200);
    expect((await app.signIn(app.owner.email, "wrong-password")).status).toBe(
      401
    );
    expect((await app.signUp("new")).id).toBeTruthy();
    expect(vi.mocked(console.error).mock.calls.flat().join()).toContain(
      "Could not write an account event"
    );
  });

  it("keeps account events and admin actions for different times", async () => {
    const app = await setupEvents({ retentionDays: 30 });
    await app.signIn(app.owner.email);
    await app.post("/admin/ban-user", { userId: app.owner.id }, app.admin);
    await app.query(
      'update "adminAuditLog" set "createdAt" = ?',
      new Date(Date.now() - 31 * 86_400_000)
    );
    expect(await app.getEvents()).toEqual([]);
    expect((await app.get("/audit-log", app.admin)).body.total).toBe(1);
    vi.spyOn(Math, "random").mockReturnValue(0);
    await app.signIn(app.admin.email);
    const rows = await app.query('select category from "adminAuditLog"');
    expect(rows.map((row) => row.category).sort()).toEqual([
      "account",
      "admin",
    ]);
  });

  it("invokes onEntry for account events and repeated failed sign-ins with updated attempts", async () => {
    const received: AuditLogHookEntry[] = [];
    const app = await setupEvents(true, {
      dashboard: {
        auditLog: {
          accountEvents: true,
          ignoreErrors: false,
          onEntry: (entry) => {
            received.push(entry);
          },
        },
      },
    });
    received.length = 0;

    expect((await app.signIn(app.owner.email)).status).toBe(200);
    expect((await app.signIn(app.owner.email, "wrong-password")).status).toBe(
      401
    );
    expect((await app.signIn(app.owner.email, "wrong-password")).status).toBe(
      401
    );
    expect(
      (await app.signIn("nobody@example.com", "wrong-password")).status
    ).toBe(401);

    expect(
      received.map((entry) => [entry.action, entry.status, entry.attempts])
    ).toEqual([
      ["account.sign-in", "success", 1],
      ["account.sign-in-failed", "failed", 1],
      ["account.sign-in-failed", "failed", 2],
      ["account.sign-in-failed", "failed", 1],
    ]);

    const [signInEntry, fail1, fail2, unknownFail] = received;
    expect(signInEntry).toMatchObject({
      category: "account",
      actorId: app.owner.id,
      actorLabel: app.owner.email,
      targetType: "user",
      targetId: app.owner.id,
      targetLabel: app.owner.email,
      details: { method: "email" },
    });
    expect(signInEntry.createdAt).toBeInstanceOf(Date);
    expect(signInEntry.lastAt).toBeInstanceOf(Date);

    // Repeated failures in the same hour share the same entry id and increment attempts.
    expect(fail2.id).toBe(fail1.id);
    expect(fail2.attempts).toBe(2);
    expect(fail2.actorId).toBe(app.owner.id);
    expect(fail2.details).toEqual({ method: "email" });

    // Changing the user's email mid-hour still reports the persisted row's labels on merged attempts.
    const renamedEmail = "renamed-owner@example.com";
    await app.query(
      'update "user" set email = ? where id = ?',
      renamedEmail,
      app.owner.id
    );
    expect((await app.signIn(renamedEmail, "wrong-password")).status).toBe(401);
    const fail3 = received.at(-1)!;
    expect(fail3.id).toBe(fail1.id);
    expect(fail3.attempts).toBe(3);
    expect(fail3.actorLabel).toBe(app.owner.email);
    expect(fail3.targetLabel).toBe(app.owner.email);

    expect(unknownFail).toMatchObject({
      action: "account.sign-in-failed",
      actorId: null,
      actorLabel: null,
      targetType: null,
      targetId: null,
      targetLabel: null,
      attempts: 1,
    });
  });

  it("isolates onEntry errors on account events without affecting users", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = await setupEvents(true, {
      dashboard: {
        auditLog: {
          accountEvents: true,
          ignoreErrors: false,
          onEntry: async () => {
            throw new Error("slack unreachable");
          },
        },
      },
    });
    expect((await app.signIn(app.owner.email)).status).toBe(200);
    expect((await app.signIn(app.owner.email, "wrong-password")).status).toBe(
      401
    );
    expect(await app.getActions()).toEqual([
      "account.sign-in",
      "account.sign-in-failed",
    ]);
    const logged = errorLog.mock.calls.flat().map(String).join(" ");
    expect(logged).toContain('auditLog.onEntry failed for "account.sign-in"');
    expect(logged).toContain(
      'auditLog.onEntry failed for "account.sign-in-failed"'
    );
  });
});
