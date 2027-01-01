import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import { admin, bearer } from "better-auth/plugins";
import { afterEach, describe, expect, it, vi } from "vitest";
import { auditActions } from "../src/plugin/audit-actions.js";
import { adminPanel, type AuditLogOptions } from "../src/plugin/index.js";
import { setup, type TestUser } from "./helpers.js";

const SECRET = "new-secret-password";
const ac = createAccessControl(defaultStatements);

type App = Awaited<ReturnType<typeof setup>>;

function setupLog(auditLog: true | AuditLogOptions = true, options = {}) {
  return setup({ ...options, dashboard: { auditLog } });
}

async function getEntries(app: App, query: Record<string, any> = {}) {
  const response = await app.get("/audit-log", app.admin, query);
  expect(response.status).toBe(200);
  return response.body.entries as Record<string, any>[];
}

const call = (app: App, path: string, user: TestUser | undefined, data = {}) =>
  app.request("POST", path, { user, data });

afterEach(() => void vi.restoreAllMocks());

describe("turning the audit log on", () => {
  it.each([undefined, false, { enabled: false }])(
    "is off with %o",
    async (auditLog) => {
      const app = await setup({ dashboard: { auditLog } });
      expect((await app.get("/session", app.admin)).body.canViewAuditLog).toBe(
        false
      );
      expect((await app.get("/audit-log", app.admin)).status).toBe(404);
      await expect(
        app.query('select id from "adminAuditLog"')
      ).rejects.toThrow();
      const plugin = adminPanel({ auditLog }) as Record<string, any>;
      expect(plugin.schema).toBeUndefined();
      expect(plugin.hooks).toBeUndefined();
    }
  );

  it("rejects invalid options", () => {
    for (const auditLog of [
      { retentionDays: 0 },
      { retentionDays: NaN },
      { viewerRoles: [""] },
    ]) {
      expect(() => adminPanel({ auditLog })).toThrow(/^adminPanel: auditLog/);
    }
  });
});

describe("recording", () => {
  it("knows every endpoint that changes something", () => {
    const readOnly = [
      "/admin/list-user-sessions",
      "/admin/has-permission",
      "/admin-dashboard/user/check-fields",
      "/admin-dashboard/organization/check-fields",
    ];
    // Its user is not an admin yet, so it writes its own entry.
    const setup = [
      "/admin-dashboard/setup/code",
      "/admin-dashboard/setup/complete",
    ];
    const { endpoints } = adminPanel({ auditLog: true }) as any;
    const paths = [
      ...Object.values(admin().endpoints),
      ...Object.values(endpoints),
    ]
      .map((endpoint: any) => ({
        path: endpoint.path,
        method: endpoint.options.method,
      }))
      .filter(
        ({ path, method }) =>
          method !== "GET" && ![...readOnly, ...setup].includes(path)
      )
      .map(({ path }) => path);
    expect(paths.length).toBeGreaterThan(15);
    expect(Object.keys(auditActions)).toEqual(expect.arrayContaining(paths));
  });

  it("records user actions without secrets", async () => {
    const app = await setupLog();
    const user = await app.signUp("user");
    const userId = user.id;
    const send = async (path: string, data: object) => {
      const response = await call(app, `/admin${path}`, app.admin, data);
      expect(response.status, path).toBe(200);
      return response.body;
    };
    const created = await send("/create-user", {
      email: "new@example.com",
      name: "New",
      password: SECRET,
      role: "user",
    });
    await send("/update-user", {
      userId,
      data: { name: "Renamed", email: user.email },
    });
    await send("/set-role", { userId, role: ["user", "admin"] });
    await send("/set-role", { userId, role: "user" });
    await send("/set-user-password", { userId, newPassword: SECRET });
    await send("/ban-user", { userId, banReason: "Spam", banExpiresIn: 60 });
    await send("/unban-user", { userId });
    const { sessions } = await send("/list-user-sessions", { userId });
    expect(sessions).toEqual([]);
    const other = await app.signUp("other");
    const [session] = (await send("/list-user-sessions", { userId: other.id }))
      .sessions;
    await send("/revoke-user-session", { sessionToken: session.token });
    await send("/revoke-user-sessions", { userId });
    await send("/remove-user", { userId });

    const entries = (await getEntries(app)).reverse();
    expect(
      entries.map((entry) => [entry.action, entry.targetLabel, entry.details])
    ).toEqual([
      ["user.create", "new@example.com", { role: "user" }],
      ["user.update", user.email, { fields: ["name"] }],
      ["user.set-role", user.email, { from: "user", to: "user,admin" }],
      ["user.set-role", user.email, { from: "user,admin", to: "user" }],
      ["user.set-password", user.email, null],
      ["user.ban", user.email, { reason: "Spam", expiresInSeconds: 60 }],
      ["user.unban", user.email, null],
      ["user.revoke-session", other.email, null],
      ["user.revoke-sessions", user.email, null],
      ["user.delete", user.email, null],
    ]);
    expect(entries[0].targetId).toBe(created.user.id);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        status: "success",
        actorId: app.admin.id,
        actorLabel: app.admin.email,
        targetType: "user",
      });
    }
    const stored = JSON.stringify(
      await app.query('select * from "adminAuditLog"')
    );
    expect(stored).not.toContain(SECRET);
    expect(stored).not.toContain(session.token);
  });

  it("records the role of a new user wherever it was sent", async () => {
    const app = await setupLog();
    const send = (name: string, data: object) =>
      call(app, "/admin/create-user", app.admin, { email: `${name}@example.com`, name, password: SECRET, ...data });
    expect((await send("one", { role: "admin" })).status).toBe(200);
    expect((await send("two", { data: { role: "admin" } })).body.user.role).toBe("admin");
    const { entries } = (await app.get("/audit-log", app.admin)).body;
    expect(entries.map((entry: any) => entry.details)).toEqual([{ role: "admin" }, { role: "admin" }]);
  });

  it("records organization actions", async () => {
    const app = await setupLog();
    const user = await app.signUp("user");
    const memberId = await app.addMember(app.org.id, user.id);
    const organizationId = app.org.id;
    const send = async (path: string, data = {}) => {
      const response = await app.post(`/organization${path}`, app.admin, {
        organizationId,
        ...data,
      });
      expect(response.status, path).toBe(200);
      return response.body;
    };
    await send("/update", { data: { name: "Renamed", slug: "acme" } });
    await send("/update-member-role", { memberId, role: "admin" });
    await send("/remove-member", { memberId });
    await send("/invite", { email: "x@example.com", role: "member" });
    const [invitation] = await app.query("select id from invitation");
    await send("/cancel-invitation", { invitationId: invitation.id });
    await send("/delete");
    const own = await app.createOrganization(app.admin, "Own");

    const entries = (await getEntries(app)).reverse();
    expect(
      entries.map((entry) => [
        entry.action,
        entry.targetId,
        entry.targetLabel,
        entry.details,
      ])
    ).toEqual([
      ["organization.update", organizationId, "Acme", { fields: ["name"] }],
      [
        "organization.update-member-role",
        organizationId,
        "Renamed",
        { member: user.email, from: "member", to: "admin" },
      ],
      [
        "organization.remove-member",
        organizationId,
        "Renamed",
        { member: user.email },
      ],
      [
        "organization.invite",
        organizationId,
        "Renamed",
        { email: "x@example.com", role: "member" },
      ],
      [
        "organization.cancel-invitation",
        organizationId,
        "Renamed",
        { email: "x@example.com", role: "member" },
      ],
      ["organization.delete", organizationId, "Renamed", null],
      ["organization.create", own.id, "Own", null],
    ]);
  });

  it("names the admin when impersonation starts and stops", async () => {
    const app = await setupLog();
    const user = await app.signUp("user");
    const started = await call(app, "/admin/impersonate-user", app.admin, {
      userId: user.id,
    });
    const impersonated = { ...user, cookie: started.cookie };
    expect(
      (await call(app, "/admin/stop-impersonating", impersonated)).status
    ).toBe(200);
    const entries = await getEntries(app);
    expect(entries.map((entry) => entry.action)).toEqual([
      "user.stop-impersonating",
      "user.impersonate",
    ]);
    for (const entry of entries) {
      expect(entry).toMatchObject({
        actorId: app.admin.id,
        targetId: user.id,
        status: "success",
      });
    }
  });

  it("records actions with a bearer token", async () => {
    const app = await setupLog(true, { plugins: [bearer()] });
    const [{ token }] = await app.query(
      'select token from session where "userId" = ?',
      app.admin.id
    );
    const response = await app.request("POST", "/admin/ban-user", {
      headers: { authorization: `Bearer ${token}` },
      data: { userId: app.owner.id },
    });
    expect(response.status).toBe(200);
    expect(await getEntries(app)).toMatchObject([
      { action: "user.ban", status: "success", actorId: app.admin.id },
    ]);
  });

  it("records failed and invalid actions by admins", async () => {
    const app = await setupLog(true, {
      admin: {
        roles: {
          admin: adminAc,
          user: userAc,
          support: ac.newRole({ user: ["list"], session: [] }),
        },
        adminRoles: ["admin", "support"],
      },
    });
    const support = await app.signUp("support", "support");
    const denied = await call(app, "/admin/remove-user", support, {
      userId: app.owner.id,
    });
    expect(denied.status).toBe(403);
    expect(
      (await call(app, "/admin/ban-user", app.admin, { userId: { a: 1 } }))
        .status
    ).not.toBe(200);
    const [invalid, failed] = await getEntries(app);
    expect(failed).toMatchObject({
      action: "user.delete",
      status: "failed",
      actorId: support.id,
      targetId: app.owner.id,
    });
    expect(failed.errorCode).toBe(denied.body.code);
    expect(invalid).toMatchObject({ action: "user.ban", status: "failed" });
  });

  it("ignores callers who are not dashboard admins", async () => {
    const app = await setupLog();
    const data = { userId: app.admin.id };
    expect((await call(app, "/admin/ban-user", undefined, data)).status).toBe(
      401
    );
    expect((await call(app, "/admin/ban-user", app.owner, data)).status).toBe(
      403
    );
    await app.createOrganization(app.owner, "Beta");
    expect(await getEntries(app)).toEqual([]);
  });
});

describe("log failures", () => {
  it("lets the action continue by default and logs the error", async () => {
    const app = await setupLog();
    await app.query('drop table "adminAuditLog"');
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await call(app, "/admin/remove-user", app.admin, {
      userId: app.owner.id,
    });
    expect(response.status).toBe(200);
    expect(
      await app.query('select id from "user" where id = ?', app.owner.id)
    ).toEqual([]);
    expect(JSON.stringify(log.mock.calls)).toContain(
      "adminAuditLog table exists"
    );
  });

  it("rejects the action when errors are not ignored", async () => {
    const app = await setupLog({ ignoreErrors: false });
    await app.query('drop table "adminAuditLog"');
    vi.spyOn(console, "error").mockImplementation(() => {});
    const response = await call(app, "/admin/remove-user", app.admin, {
      userId: app.owner.id,
    });
    expect(response.status).toBe(500);
    expect(response.body.code).toBe("AUDIT_LOG_UNAVAILABLE");
    expect(
      await app.query('select id from "user" where id = ?', app.owner.id)
    ).toHaveLength(1);
  });
});

describe("reading", () => {
  async function addEntry(app: App, id: string, daysAgo: number, values = {}) {
    const row: Record<string, any> = {
      id,
      action: "user.ban",
      status: "success",
      createdAt: new Date(Date.now() - daysAgo * 86_400_000),
      category: "admin",
      attempts: 1,
      lastAt: new Date(),
      mergeKey: id,
      ...values,
    };
    const columns = Object.keys(row);
    await app.query(
      `insert into "adminAuditLog" (${columns.map((c) => `"${c}"`).join(", ")})
       values (${columns.map(() => "?").join(", ")})`,
      ...Object.values(row)
    );
  }
  const ids = (entries: Record<string, any>[]) =>
    entries.map((entry) => entry.id);
  const day = (daysAgo: number) =>
    new Date(Date.now() - daysAgo * 86_400_000).toISOString();

  it("filters, sorts and pages", async () => {
    const app = await setupLog();
    await addEntry(app, "a", 4, {
      actorLabel: "Zoe@example.com",
      targetId: "t1",
    });
    await addEntry(app, "b", 3, {
      action: "user.delete",
      targetLabel: "zoe@example.com",
    });
    await addEntry(app, "c", 2, { status: "failed", targetId: "t1" });
    await addEntry(app, "d", 1, { status: "started", actorId: "x" });

    expect(ids(await getEntries(app))).toEqual(["d", "c", "b", "a"]);
    expect(ids(await getEntries(app, { limit: 2, offset: 1 }))).toEqual([
      "c",
      "b",
    ]);
    expect(ids(await getEntries(app, { search: "zoe" }))).toEqual(["b", "a"]);
    expect(
      ids(await getEntries(app, { search: "zoe", action: "user.ban" }))
    ).toEqual(["a"]);
    expect(ids(await getEntries(app, { targetId: "t1" }))).toEqual(["c", "a"]);
    expect(
      ids(await getEntries(app, { actorId: "x", status: "started" }))
    ).toEqual(["d"]);
    expect(
      ids(await getEntries(app, { from: day(3.5), to: day(1.5) }))
    ).toEqual(["c", "b"]);
    const { body } = await app.get("/audit-log", app.admin, {
      targetId: "t1",
      limit: 1,
    });
    expect(body.total).toBe(2);
  });

  it("is limited to viewer roles", async () => {
    const roles = {
      admin: adminAc,
      user: userAc,
      auditor: ac.newRole({ user: [], session: [] }),
    };
    const options = { admin: { roles, adminRoles: ["admin", "auditor"] } };
    for (const [viewerRoles, status] of [
      [undefined, 403],
      [["auditor"], 200],
    ] as const) {
      const app = await setupLog(
        { viewerRoles: viewerRoles && [...viewerRoles] },
        options
      );
      const auditor = await app.signUp("auditor", "auditor");
      const session = await app.get("/session", auditor);
      expect(session.body.canViewAuditLog).toBe(status === 200);
      for (const path of ["/audit-log", "/audit-log/export"]) {
        expect((await app.get(path, auditor)).status).toBe(status);
      }
    }
  });

  it("exports safe CSV and records the export", async () => {
    const app = await setupLog();
    await addEntry(app, "a", 1, {
      actorLabel: "=HYPERLINK(1)",
      details: '{"reason":"a \\"quote\\", and comma"}',
    });
    await addEntry(app, "b", 1, { action: "user.delete" });
    const response = await app.get("/audit-log/export", app.admin, {
      action: "user.ban",
      from: day(3),
      to: day(0),
    });
    expect(response.body).toMatchObject({ rows: 1, isTruncated: false });
    const [header, row] = response.body.csv.split("\r\n");
    expect(header).toMatch(/^createdAt,category,action,status/);
    expect(row).toContain(`"'=HYPERLINK(1)"`);
    expect(row).toContain('"{""reason"":""a \\""quote\\"", and comma""}"');
    expect((await getEntries(app))[0]).toMatchObject({
      action: "audit-log.export",
      details: {
        action: "user.ban",
        from: expect.stringMatching(/^\d{4}-.*Z$/),
        to: expect.stringMatching(/^\d{4}-.*Z$/),
      },
    });
  });

  it("hides expired entries and deletes them later", async () => {
    const app = await setupLog({ retentionDays: 90 });
    await addEntry(app, "old", 91);
    await addEntry(app, "kept", 89);
    expect(ids(await getEntries(app))).toEqual(["kept"]);
    expect(ids(await getEntries(app, { from: day(200) }))).toEqual(["kept"]);
    const exported = await app.get("/audit-log/export", app.admin);
    // The export itself is still running and part of the log.
    expect(exported.body.rows).toBe(2);

    const ban = () =>
      call(app, "/admin/ban-user", app.admin, { userId: app.owner.id });
    const stored = async () =>
      ids(
        await app.query(
          `select id from "adminAuditLog" where action = 'user.ban'`
        )
      );
    const random = vi.spyOn(Math, "random").mockReturnValue(0.5);
    await ban();
    expect(await stored()).toContain("old");
    random.mockReturnValue(0);
    expect((await ban()).status).toBe(200);
    const left = await stored();
    expect(left).not.toContain("old");
    expect(left).toContain("kept");
  });
});
