import { afterEach, describe, expect, it, vi } from "vitest";
import { adminPanel, type AnalyticsOptions } from "../src/plugin/index.js";
import { setup, type TestUser } from "./helpers.js";

type App = Awaited<ReturnType<typeof setup>>;
/** A Wednesday. */
const START = Date.UTC(2026, 9, 7, 12);
const DAY = 86_400_000;

function travelTo(time: number) {
  vi.useFakeTimers({ toFake: ["Date"], now: time });
}
afterEach(() => void vi.useRealTimers());

function signIn(app: App, user: TestUser, headers?: Record<string, string>) {
  return app.request("POST", "/sign-in/email", {
    data: { email: user.email, password: "password-123" },
    headers,
  });
}

async function getCounters(app: App): Promise<Record<string, number>> {
  const rows = await app.query('select "key", value from "adminMetric"');
  return Object.fromEntries(
    rows
      .filter((row) => row.key !== "started")
      .map((row) => [row.key, Number(row.value)])
  );
}

const withCountry = (
  analytics: AnalyticsOptions = { countryHeader: "cf-ipcountry" }
) => setup({ dashboard: { analytics } });

describe("recording", () => {
  it("is off by default", async () => {
    const plugin = adminPanel() as any;
    expect(plugin.schema).toBeUndefined();
    expect(plugin.endpoints.dashboardGetAnalytics).toBeUndefined();
    const app = await setup();
    expect((await app.get("/session", app.admin)).body.analytics).toBeNull();
    expect((await app.get("/analytics", app.admin)).status).toBe(404);
    expect(
      (await app.get("/users", app.admin)).body.users[0]
    ).not.toHaveProperty("lastSeenAt");
    expect(
      (adminPanel({ analytics: { enabled: false } }) as any).schema
    ).toBeUndefined();
  });

  it.each([
    [
      { countryHeader: "cf-ipcountry", getCountry: () => "VN" },
      /^adminPanel:.*countryHeader.*getCountry/,
    ],
    [{ countryHeader: "not a header" }, /^adminPanel:.*countryHeader/],
    [{ getCountry: "VN" as any }, /^adminPanel:.*getCountry/],
  ])("rejects invalid options", (analytics, message) => {
    expect(() => adminPanel({ analytics })).toThrow(message);
  });

  it("counts sign-ins per day, and users once per week", async () => {
    travelTo(START);
    const app = await setup({ dashboard: { analytics: true } });
    await signIn(app, app.owner);
    travelTo(START + DAY);
    await signIn(app, app.owner);
    expect(await getCounters(app)).toEqual({
      "sign-in:2026-10-07": 3,
      "sign-in:2026-10-08": 1,
      "active:2026-10-05": 2,
    });

    // The next Monday, and three weeks after sign-up.
    travelTo(Date.UTC(2026, 9, 12));
    await signIn(app, app.owner);
    travelTo(Date.UTC(2026, 9, 26));
    await signIn(app, app.owner);
    expect(await getCounters(app)).toMatchObject({
      "active:2026-10-12": 1,
      "active:2026-10-26": 1,
      "retained:2026-10-05:1": 1,
      "retained:2026-10-05:3": 1,
    });
  });

  it("counts a refreshed session as activity but not as a sign-in", async () => {
    travelTo(START);
    const app = await setup({ dashboard: { analytics: true } });
    travelTo(START + 6 * DAY);
    await app.request("GET", "/get-session", { user: app.owner });
    const counters = await getCounters(app);
    expect(counters["active:2026-10-12"]).toBe(1);
    expect(counters).not.toHaveProperty("sign-in:2026-10-13");
  });

  it("does not count twice when requests arrive together", async () => {
    travelTo(START);
    const app = await withCountry();
    travelTo(START + 7 * DAY);
    const responses = await Promise.all(
      Array.from({ length: 4 }, () =>
        signIn(app, app.owner, { "cf-ipcountry": "VN" })
      )
    );
    expect(responses.map((response) => response.status)).toEqual([
      200, 200, 200, 200,
    ]);
    expect(await getCounters(app)).toMatchObject({
      "sign-in:2026-10-14": 4,
      "active:2026-10-12": 1,
      "retained:2026-10-05:1": 1,
      "country:VN": 1,
    });
  });

  it("does not count impersonation", async () => {
    const app = await setup({ dashboard: { analytics: true } });
    await app.query('delete from "adminUserActivity"');
    const before = await getCounters(app);
    const response = await app.request("POST", "/admin/impersonate-user", {
      user: app.admin,
      data: { userId: app.owner.id },
    });
    expect(response.status).toBe(200);
    expect(await getCounters(app)).toEqual(before);
    expect(await app.query('select * from "adminUserActivity"')).toEqual([]);
  });

  it("works when sessions are only in secondary storage", async () => {
    const values = new Map<string, string>();
    const app = await setup({
      dashboard: { analytics: true },
      secondaryStorage: {
        get: (key) => values.get(key) ?? null,
        set: (key, value) => void values.set(key, value),
        delete: (key) => void values.delete(key),
        getAndDelete: (key) => {
          const value = values.get(key) ?? null;
          values.delete(key);
          return value;
        },
        increment: (key) => {
          const value = Number(values.get(key) ?? 0) + 1;
          values.set(key, String(value));
          return value;
        },
      },
    });
    const { body } = await app.get("/analytics", app.admin);
    expect(body.signIns.current).toBe(2);
  });

  it("never blocks a sign-in", async () => {
    const app = await setup({ dashboard: { analytics: true } });
    await app.query('drop table "adminMetric"');
    await app.query('drop table "adminUserActivity"');
    expect((await signIn(app, app.owner)).status).toBe(200);
    const response = await app.get("/analytics", app.admin);
    expect(response.status).toBe(500);
    expect(response.body.code).toBe("ANALYTICS_UNAVAILABLE");
    expect((await app.get("/users", app.admin)).status).toBe(200);
  });
});

describe("countries", () => {
  it("follows a user who moves, and forgets a deleted one", async () => {
    const app = await withCountry();
    await signIn(app, app.owner, { "cf-ipcountry": "vn" });
    await signIn(app, app.admin, { "cf-ipcountry": "VN" });
    await signIn(app, app.owner, { "cf-ipcountry": "DE" });
    // Unknown, Tor and nonsense keep the last known country.
    for (const value of ["XX", "T1", "Germany"]) {
      await signIn(app, app.owner, { "cf-ipcountry": value });
    }
    const getCountries = async () =>
      (await app.get("/analytics", app.admin)).body.countries;
    expect(await getCountries()).toEqual([
      { code: "DE", count: 1 },
      { code: "VN", count: 1 },
    ]);
    const summary = await app.get("/user/summary", app.admin, {
      userId: app.owner.id,
    });
    expect(summary.body.activity.country).toBe("DE");

    await app.request("POST", "/admin/remove-user", {
      user: app.admin,
      data: { userId: app.owner.id },
    });
    expect(await getCountries()).toEqual([{ code: "VN", count: 1 }]);
    expect(await app.query('select * from "adminUserActivity"')).toHaveLength(
      1
    );
  });

  it("ignores country headers that are not configured", async () => {
    const app = await setup({ dashboard: { analytics: true } });
    await signIn(app, app.owner, { "cf-ipcountry": "VN" });
    expect((await app.get("/analytics", app.admin)).body.countries).toBeNull();
    expect((await app.get("/session", app.admin)).body.analytics).toEqual({
      hasCountries: false,
    });
    expect(Object.keys(await getCounters(app)).join()).not.toContain("country");
  });

  it("asks getCountry and does not store the address", async () => {
    const getCountry = vi.fn(async () => "JP");
    const app = await withCountry({ getCountry });
    await signIn(app, app.owner, { "x-forwarded-for": "203.0.113.24" });
    expect(getCountry).toHaveBeenCalledWith("203.0.113.24");
    expect((await getCounters(app))["country:JP"]).toBeGreaterThan(0);
    const rows = [
      ...(await app.query('select * from "adminMetric"')),
      ...(await app.query('select * from "adminUserActivity"')),
    ];
    expect(JSON.stringify(rows)).not.toContain("203.0.113");
  });

  it.each([
    ["fails", () => Promise.reject(new Error("offline"))],
    ["is too slow", () => new Promise<string>(() => {})],
  ])("continues when getCountry %s", async (_, lookup) => {
    let isBroken = false;
    const app = await withCountry({
      getCountry: () => (isBroken ? lookup() : null),
    });
    isBroken = true;
    expect((await signIn(app, app.owner)).status).toBe(200);
    expect((await app.get("/analytics", app.admin)).body).toMatchObject({
      signIns: { current: 3 },
      countries: [],
    });
  });
});

describe("reading", () => {
  it("leaves out times before collection began", async () => {
    travelTo(START);
    const app = await setup({ dashboard: { analytics: true } });
    const { body } = await app.get("/analytics", app.admin, { days: 7 });
    expect(body.startedAt).toBe("2026-10-07T00:00:00.000Z");
    expect(body.signIns.points.map((point: any) => point.count)).toEqual([
      null,
      null,
      null,
      null,
      null,
      null,
      2,
    ]);
    expect(body.signIns.previous).toBeNull();
    expect(body.activeUsers).toHaveLength(12);
    expect(body.activeUsers.slice(-2).map((week: any) => week.count)).toEqual([
      null,
      2,
    ]);
    expect(body.retention).toEqual([]);
  });

  it("answers before anything was recorded", async () => {
    const app = await setup({ dashboard: { analytics: true } });
    await app.query('delete from "adminMetric"');
    const { status, body } = await app.get("/analytics", app.admin);
    expect(status).toBe(200);
    expect(body).toMatchObject({
      startedAt: null,
      signIns: { current: 0 },
      retention: [],
    });
  });

  it("shows retention for full weeks of sign-ups after the start", async () => {
    travelTo(START);
    const app = await setup({ dashboard: { analytics: true } });
    travelTo(START + 7 * DAY);
    const first = await app.signUp("first");
    await app.signUp("second");
    travelTo(START + 14 * DAY);
    await signIn(app, first);
    travelTo(START + 21 * DAY);
    const admin = {
      ...app.admin,
      cookie: (await signIn(app, app.admin)).cookie,
    };
    const { body } = await app.get("/analytics", admin);
    // The week of October 5 had already begun, so its sign-ups are incomplete.
    expect(body.retention).toEqual([
      { from: "2026-10-12T00:00:00.000Z", users: 2, active: [1] },
    ]);
    travelTo(START + 28 * DAY);
    admin.cookie = (await signIn(app, app.admin)).cookie;
    expect((await app.get("/analytics", admin)).body.retention).toEqual([
      { from: "2026-10-12T00:00:00.000Z", users: 2, active: [1, 0] },
      { from: "2026-10-19T00:00:00.000Z", users: 0, active: [0] },
    ]);
  });

  it("returns when users were last active", async () => {
    travelTo(START);
    const app = await setup({ dashboard: { analytics: true } });
    const { body } = await app.get("/users", app.admin);
    expect(body.users.map((user: any) => user.lastSeenAt)).toEqual([
      "2026-10-07T12:00:00.000Z",
      "2026-10-07T12:00:00.000Z",
    ]);
  });
});
