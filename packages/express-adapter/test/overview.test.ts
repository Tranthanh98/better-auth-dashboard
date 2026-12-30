import { randomUUID } from "node:crypto";
import { twoFactor } from "better-auth/plugins";
import { describe, expect, it } from "vitest";
import { createBuckets, getBrowser } from "../src/plugin/overview.js";
import { setup } from "./helpers.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
type App = Awaited<ReturnType<typeof setup>>;

async function addUser(app: App, values: Record<string, string | boolean | Date> = {}) {
  const id = randomUUID();
  const createdAt = new Date();
  const row = {
    id,
    name: "Added",
    email: `${id}@many.example`,
    emailVerified: true,
    createdAt,
    updatedAt: createdAt,
    role: "user",
    ...values,
  };
  const columns = Object.keys(row).map((name) => `"${name}"`);
  await app.query(
    `insert into "user" (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`,
    ...Object.values(row)
  );
  return id;
}

async function getAttention(app: App, user = app.admin) {
  const { status, body } = await app.get("/attention", user);
  expect(status).toBe(200);
  return Object.fromEntries(
    body.items.map((item: { type: string; count: number }) => [item.type, item.count])
  );
}

describe("overview", () => {
  it.each([7, 30, 90])("splits %i days without gaps", (days) => {
    const end = Date.UTC(2026, 11, 31);
    const buckets = createBuckets(days, end);
    expect(buckets[0].from).toBe(end - days * DAY);
    expect(buckets.at(-1)!.to).toBe(end);
    buckets.slice(1).forEach((bucket, index) => expect(bucket.from).toBe(buckets[index].to));
    expect(buckets).toHaveLength(days === 90 ? 13 : days);
  });

  it("counts sign-ups in the range and the one before", async () => {
    const app = await setup();
    for (const age of [0, 1, 6, 8, 13, 20, 100, 400]) {
      await addUser(app, { createdAt: new Date(Date.now() - age * DAY) });
    }
    const week = (await app.get("/overview", app.admin, { days: 7 })).body;
    // Two users come from the setup.
    expect(week.users.total).toBe(10);
    expect(week.users.created).toMatchObject({ current: 5, previous: 2 });
    expect(week.users.created.points).toHaveLength(7);
    expect(week.users.created.points.at(-1)).toMatchObject({
      count: 3,
      to: `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`,
    });
    const quarter = (await app.get("/overview", app.admin, { days: 90 })).body;
    expect(quarter.users.created).toMatchObject({ current: 8, previous: 1 });
    expect(quarter.heatmap.flat().reduce((sum: number, n: number) => sum + n, 0)).toBe(8);
    expect(quarter.organizations).toMatchObject({ total: 1, created: { current: 1 } });
    expect((await app.get("/overview", app.admin, { days: 12 })).status).toBe(400);
  });

  it("counts sign-in methods and active sessions", async () => {
    const app = await setup();
    await app.query(
      `insert into account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt") values (?, 'x', 'retired', ?, ?, ?)`,
      randomUUID(),
      app.owner.id,
      new Date(),
      new Date()
    );
    await app.query('update session set "expiresAt" = ? where "userId" = ?', new Date(Date.now() - DAY), app.owner.id);
    const { body } = await app.get("/overview", app.admin);
    expect(body.signInMethods).toEqual([
      { id: "credential", count: 2 },
      { id: "other", count: 1 },
    ]);
    expect(body.sessions).toEqual({
      total: 1,
      isSample: false,
      browsers: [{ name: "Other", count: 1 }],
    });
  });

  it("works without the organization plugin", async () => {
    const app = await setup({ organization: false });
    const { status, body } = await app.get("/overview", app.admin);
    expect(status).toBe(200);
    expect(body.organizations).toBeNull();
    expect(await getAttention(app)).toEqual({});
    const summary = await app.get("/user/summary", app.admin, { userId: app.owner.id });
    expect(summary.body).toEqual({
      isProtected: false,
      canImpersonate: true,
      security: { twoFactor: null, passkeys: null },
      customFields: {},
      activity: null,
      signInMethods: ["credential"],
      organizations: null,
    });
  });

  it("recognizes browsers", () => {
    const chrome = "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0 Safari/537.36";
    expect(getBrowser(chrome)).toBe("Chrome");
    expect(getBrowser(`${chrome} Edg/143.0`)).toBe("Edge");
    expect(getBrowser("Mozilla/5.0 (iPhone) Version/26.0 Mobile Safari/604.1")).toBe("Safari");
    expect(getBrowser("curl/8.7")).toBe("Other");
    expect(getBrowser(null)).toBe("Other");
  });

  it("returns the organizations and sign-in methods of a user", async () => {
    const app = await setup();
    const { body } = await app.get("/user/summary", app.admin, { userId: app.owner.id });
    expect(body.signInMethods).toEqual(["credential"]);
    expect(body.organizations).toMatchObject([{ id: app.org.id, name: "Acme", role: "owner" }]);
  });
});

describe("needs attention", () => {
  it("is empty when there is nothing to do", async () => {
    expect(await getAttention(await setup())).toEqual({});
  });

  it("finds admins without two-factor", async () => {
    const app = await setup({
      plugins: [twoFactor()],
      admin: { adminRoles: ["admin"] },
    });
    await addUser(app, { role: "user,admin" });
    await addUser(app, { role: "admin", twoFactorEnabled: true });
    await addUser(app, { role: "admin", banned: true });
    await addUser(app, { role: "administrator-assistant" });
    expect(await getAttention(app)).toEqual({ "admins-without-two-factor": 2 });
    const list = (status: string, search?: string) =>
      app.get("/users", app.admin, { status, ...(search && { search }) });
    expect((await list("admins-without-two-factor")).body.total).toBe(2);
    expect((await list("admins")).body.total).toBe(3);
    expect((await list("admins", "ADMIN@")).body.users).toMatchObject([{ id: app.admin.id }]);
  });

  it("does not mention two-factor without its plugin", async () => {
    const app = await setup();
    const { status, body } = await app.get("/users", app.admin, { status: "admins-without-two-factor" });
    expect(status).toBe(200);
    expect(body.total).toBe(0);
  });

  it("finds bans and invitations that end soon", async () => {
    const app = await setup();
    await addUser(app, { banned: true, banExpires: new Date(Date.now() + 2 * DAY) });
    await addUser(app, { banned: true, banExpires: new Date(Date.now() + 20 * DAY) });
    await addUser(app, { banned: true, banExpires: new Date(Date.now() - DAY) });
    await app.addInvitation("later", app.org.id, app.owner.id);
    await app.addInvitation("soon", app.org.id, app.owner.id);
    await app.query('update invitation set "expiresAt" = ? where id = ?', new Date(Date.now() + 40 * HOUR), "later");
    await app.query('update invitation set "expiresAt" = ? where id = ?', new Date(Date.now() + 5 * HOUR), "soon");
    await app.createOrganization(app.owner, "Quiet");
    expect(await getAttention(app)).toEqual({ "bans-ending": 1, "invitations-expiring": 1 });
    expect((await app.get("/users", app.admin, { status: "bans-ending" })).body.total).toBe(1);
    const expiring = await app.get("/organizations", app.admin, { invitations: "expiring" });
    expect(expiring.body.organizations).toMatchObject([{ id: app.org.id }]);
    const other = await app.get("/organizations", app.admin, { invitations: "expiring", search: "quiet" });
    expect(other.body.total).toBe(0);
  });

  it("notices an unusual number of sign-ups", async () => {
    const app = await setup();
    for (let i = 0; i < 28; i++) {
      await addUser(app, { createdAt: new Date(Date.now() - (i + 1.5) * DAY) });
    }
    expect(await getAttention(app)).toEqual({});
    for (let i = 0; i < 20; i++) await addUser(app);
    expect(await getAttention(app)).toEqual({ "sign-up-spike": 22 });
  });

  it.each([
    { viewerRoles: ["admin"], expected: { "failed-actions": 1 } },
    { viewerRoles: ["auditor"], expected: {} },
  ])("mentions failed actions to $viewerRoles only", async ({ viewerRoles, expected }) => {
    const app = await setup({ dashboard: { auditLog: { viewerRoles } } });
    const failed = await app.request("POST", "/admin/ban-user", {
      user: app.admin,
      data: { userId: app.admin.id },
    });
    expect(failed.status).toBeGreaterThanOrEqual(400);
    expect(await getAttention(app)).toEqual(expected);
  });
});
