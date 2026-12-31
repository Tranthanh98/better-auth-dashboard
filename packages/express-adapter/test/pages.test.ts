import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { APIError } from "better-auth/api";
import { admin } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import { describe, expect, it, vi } from "vitest";
import {
  adminPanel,
  customPage,
  menuLink,
  pageRowAction,
  type PageResult,
} from "../src/plugin/index.js";
import { exportLimits } from "../src/plugin/csv.js";
import { isSafeHref } from "../src/plugin/pages.js";
import { ORIGIN, setup } from "./helpers.js";

const ac = createAccessControl(defaultStatements);
const supportAc = ac.newRole({
  user: ["list", "ban", "set-role", "create", "update"],
  session: [],
});
const roles = {
  admin: adminAc,
  user: userAc,
  support: supportAc,
  billing: supportAc,
  auditor: ac.newRole({ user: [], session: [] }),
};
const adminOptions = {
  roles,
  adminRoles: ["admin", "support", "billing", "auditor"],
};

function createAuthForStartup(plugins: any[]) {
  return betterAuth({
    secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
    baseURL: ORIGIN,
    database: memoryAdapter({}),
    plugins,
  });
}

describe("isSafeHref", () => {
  it("allows safe app paths and http(s) URLs", () => {
    for (const href of [
      "/",
      "/billing",
      "/admin/reports?tab=1#top",
      "http://localhost:3000/reports",
      "https://dashboard.stripe.com/payments?status=paid",
      "HTTPS://EXAMPLE.COM",
    ]) {
      expect(isSafeHref(href), href).toBe(true);
    }
  });

  it("refuses unsafe schemes, protocol-relative paths, control characters and leading spaces", () => {
    for (const href of [
      "",
      "   ",
      "billing",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "mailto:admin@example.com",
      "//evil.com",
      "//evil.com/path",
      "/\\evil.com",
      "/\\evil.com/path",
      " https://example.com",
      " /billing",
      "\thttps://example.com",
      "\n/billing",
      "https://example.com\r\n",
      "/billing\x00",
      "/billing\x7f",
      "https://",
      "https:///evil.com",
      "https:\\\\evil.com",
      null,
      undefined,
      123,
    ]) {
      expect(isSafeHref(href), String(href)).toBe(false);
    }
  });
});

describe("page definitions and startup validation", () => {
  it("exposes no pages and returns PAGE_NOT_FOUND when pages option is omitted", async () => {
    const app = await setup();
    const session = await app.get("/session", app.admin);
    expect(session.status).toBe(200);
    expect(session.body.pages).toEqual([]);

    const res = await app.get("/page", app.admin, { id: "payments" });
    expect(res).toMatchObject({
      status: 404,
      body: { code: "PAGE_NOT_FOUND" },
    });
  });

  it("rejects invalid page and link definitions at startup and names the entry", () => {
    const noop = () => ({});

    expect(() => adminPanel({ pages: "bad" as never })).toThrow(
      /^adminPanel: pages/
    );
    expect(() => adminPanel({ pages: [null as never] })).toThrow(
      /customPage|menuLink/
    );
    expect(() => adminPanel({ pages: [{ kind: "other" } as never] })).toThrow(
      /customPage|menuLink/
    );

    for (const badId of [
      "",
      "Payments",
      "my_page",
      "my page",
      "-a",
      "a-",
      "a--b",
      "__proto__",
    ]) {
      expect(
        () =>
          adminPanel({
            pages: [customPage({ id: badId, label: "Bad", load: noop })],
          }),
        badId
      ).toThrow(/lowercase letters, digits and dashes/);
    }

    expect(() =>
      adminPanel({
        pages: [
          customPage({ id: "payments", label: "Payments 1", load: noop }),
          customPage({ id: "payments", label: "Payments 2", load: noop }),
        ],
      })
    ).toThrow(/payments/);

    expect(() =>
      adminPanel({
        pages: [customPage({ id: "payments", label: "   ", load: noop })],
      })
    ).toThrow(/payments/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            description: 123 as never,
            load: noop,
          }),
        ],
      })
    ).toThrow(/payments/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            roles: [""],
            load: noop,
          }),
        ],
      })
    ).toThrow(/payments/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            search: "   ",
            load: noop,
          }),
        ],
      })
    ).toThrow(/payments/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            columns: [] as never,
            load: noop,
          }),
        ],
      })
    ).toThrow(/payments/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            columns: { amount: "" },
            load: noop,
          }),
        ],
      })
    ).toThrow(/payments/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            load: "not-a-fn" as never,
          }),
        ],
      })
    ).toThrow(/payments/);

    // menuLink validation
    expect(() =>
      adminPanel({
        pages: [menuLink({ label: "   ", href: "https://example.com" })],
      })
    ).toThrow(/menuLink label/);

    for (const badHref of [
      "javascript:alert(1)",
      "data:text/html,hi",
      "//evil.com",
      "/\\evil.com",
      " https://example.com",
      "/admin\n",
      "relative/path",
    ]) {
      expect(
        () =>
          adminPanel({
            pages: [menuLink({ label: "BadLink", href: badHref })],
          }),
        badHref
      ).toThrow(/BadLink/);
    }

    expect(() =>
      adminPanel({
        pages: [
          menuLink({
            label: "Stripe",
            href: "https://dashboard.stripe.com",
            roles: [""],
          }),
        ],
      })
    ).toThrow(/Stripe/);
  });

  it("rejects explicit roles that cannot open the dashboard at init", async () => {
    await expect(
      createAuthForStartup([
        admin(adminOptions),
        adminPanel({
          pages: [
            customPage({
              id: "payments",
              label: "Payments",
              roles: ["user"],
              load: () => ({}),
            }),
          ],
        }),
      ]).$context
    ).rejects.toThrow(/payments.*user/);

    await expect(
      createAuthForStartup([
        admin(adminOptions),
        adminPanel({
          pages: [
            menuLink({
              label: "Stripe",
              href: "https://dashboard.stripe.com",
              roles: ["unknown-role"],
            }),
          ],
        }),
      ]).$context
    ).rejects.toThrow(/Stripe.*unknown-role/);
  });
});

describe("menu order and permissions", () => {
  it("lists only visible pages and links in definition order", async () => {
    const app = await setup({
      admin: adminOptions,
      dashboard: {
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            description: "All payments",
            roles: ["admin", "support"],
            search: "Search payments",
            columns: { customer: "Customer", amount: "Amount" },
            load: () => ({}),
          }),
          menuLink({
            label: "Stripe",
            href: "https://dashboard.stripe.com",
            roles: ["admin"],
          }),
          menuLink({
            label: "Docs",
            href: "/docs",
            roles: ["admin", "support"],
          }),
          customPage({
            id: "admin-only",
            label: "Admin only",
            load: () => ({}),
          }),
        ],
      },
    });

    const support = await app.signUp("support", "support");

    const adminSession = await app.get("/session", app.admin);
    expect(adminSession.body.pages).toEqual([
      {
        kind: "page",
        id: "payments",
        label: "Payments",
        description: "All payments",
        search: "Search payments",
        filters: [],
        columns: [
          { key: "customer", label: "Customer" },
          { key: "amount", label: "Amount" },
        ],
        canExport: false,
        rowActions: [],
      },
      { kind: "link", label: "Stripe", href: "https://dashboard.stripe.com" },
      { kind: "link", label: "Docs", href: "/docs" },
      {
        kind: "page",
        id: "admin-only",
        label: "Admin only",
        description: null,
        search: null,
        filters: [],
        columns: [],
        canExport: false,
        rowActions: [],
      },
    ]);

    const supportSession = await app.get("/session", support);
    expect(supportSession.body.pages).toEqual([
      {
        kind: "page",
        id: "payments",
        label: "Payments",
        description: "All payments",
        search: "Search payments",
        filters: [],
        columns: [
          { key: "customer", label: "Customer" },
          { key: "amount", label: "Amount" },
        ],
        canExport: false,
        rowActions: [],
      },
      { kind: "link", label: "Docs", href: "/docs" },
    ]);
  });

  it("refuses unauthorized roles with the same 404 as unknown pages without calling load", async () => {
    const adminOnlyLoad = vi.fn(() => ({
      stats: [{ label: "Secret", value: 1 }],
    }));
    const app = await setup({
      admin: adminOptions,
      dashboard: {
        pages: [
          customPage({
            id: "secrets",
            label: "Secrets",
            load: adminOnlyLoad,
          }),
        ],
      },
    });
    const support = await app.signUp("support", "support");

    const denied = await app.get("/page", support, { id: "secrets" });
    const unknown = await app.get("/page", support, { id: "does-not-exist" });
    expect(denied.status).toBe(404);
    expect(denied.body).toEqual(unknown.body);
    expect(denied.body.code).toBe("PAGE_NOT_FOUND");
    expect(adminOnlyLoad).not.toHaveBeenCalled();

    // Non-admins and unauthenticated visitors are rejected by access middleware.
    expect((await app.get("/page", undefined, { id: "secrets" })).status).toBe(
      401
    );
    expect((await app.get("/page", app.owner, { id: "secrets" })).status).toBe(
      403
    );
    expect(adminOnlyLoad).not.toHaveBeenCalled();

    // Admin can load it.
    const ok = await app.get("/page", app.admin, { id: "secrets" });
    expect(ok.status).toBe(200);
    expect(adminOnlyLoad).toHaveBeenCalledTimes(1);
  });

  it("allows adminUserIds user to open every page and see every link, even with roles: []", async () => {
    const adminUserIds: string[] = [];
    const app = await setup({
      admin: {
        ...adminOptions,
        adminUserIds,
      },
      dashboard: {
        pages: [
          customPage({
            id: "billing-only",
            label: "Billing",
            roles: ["billing"],
            load: () => ({ stats: [{ label: "OK", value: 1 }] }),
          }),
          customPage({
            id: "super-only",
            label: "Super only",
            roles: [],
            load: () => ({ stats: [{ label: "Super", value: 2 }] }),
          }),
          menuLink({
            label: "Billing App",
            href: "/billing",
            roles: ["billing"],
          }),
        ],
      },
    });
    const superUser = await app.signUp("super", "user");
    adminUserIds.push(superUser.id);

    // Regular admin cannot see roles: [] or roles: ["billing"] entries.
    expect((await app.get("/session", app.admin)).body.pages).toEqual([]);
    expect(
      (await app.get("/page", app.admin, { id: "super-only" })).status
    ).toBe(404);

    // adminUserIds user sees and opens all of them.
    const session = await app.get("/session", superUser);
    expect(session.body.pages.map((p: any) => p.label)).toEqual([
      "Billing",
      "Super only",
      "Billing App",
    ]);
    const res = await app.get("/page", superUser, { id: "billing-only" });
    expect(res.status).toBe(200);
    expect(res.body.stats).toEqual([{ label: "OK", value: 1 }]);
    const superRes = await app.get("/page", superUser, { id: "super-only" });
    expect(superRes.status).toBe(200);
    expect(superRes.body.stats).toEqual([{ label: "Super", value: 2 }]);
  });

  it("counts pages as role powers for role assignment and higher-role protection, while links add none", async () => {
    const app = await setup({
      admin: adminOptions,
      dashboard: {
        pages: [
          customPage({
            id: "billing-report",
            label: "Billing report",
            roles: ["admin", "billing"],
            load: () => ({}),
          }),
          menuLink({
            label: "Support link",
            href: "/support-only",
            roles: ["support"],
          }),
        ],
      },
    });
    // support and billing have identical admin plugin permissions, except billing has "billing-report" page
    // and support has only a menuLink (which adds no power).
    const support = await app.signUp("support", "support");
    const billing = await app.signUp("billing", "billing");
    const target = await app.signUp("target", "user");

    // support cannot assign billing (billing has dashboard:view-page:billing-report)
    const supportSession = await app.get("/session", support);
    expect(supportSession.body.userRoles).not.toContain("billing");
    const assignBilling = await app.request("POST", "/admin/set-role", {
      user: support,
      data: { userId: target.id, role: "billing" },
    });
    expect(assignBilling).toMatchObject({
      status: 403,
      body: { code: "ROLE_NOT_ASSIGNABLE" },
    });

    // support cannot act on a billing user either
    const banBilling = await app.request("POST", "/admin/ban-user", {
      user: support,
      data: { userId: billing.id },
    });
    expect(banBilling).toMatchObject({
      status: 403,
      body: { code: "HIGHER_ROLE_PROTECTED" },
    });

    // billing CAN assign support because menuLink adds no power!
    const billingSession = await app.get("/session", billing);
    expect(billingSession.body.userRoles).toContain("support");
    const assignSupport = await app.request("POST", "/admin/set-role", {
      user: billing,
      data: { userId: target.id, role: "support" },
    });
    expect(assignSupport.status).toBe(200);
  });
});

describe("request parameters and load context", () => {
  it("passes admin, trimmed search, page, pageSize=25 and context; ignores search when search is off", async () => {
    const calls: any[] = [];
    const app = await setup({
      dashboard: {
        pages: [
          customPage({
            id: "searchable",
            label: "Searchable",
            search: true,
            columns: { name: "Name" },
            load: ({ admin: acting, search, page, pageSize, context }) => {
              calls.push({
                admin: acting,
                search,
                page,
                pageSize,
                hasAdapter: Boolean(context.adapter),
              });
              return { rows: [{ name: search || "all" }], total: 50 };
            },
          }),
          customPage({
            id: "no-search",
            label: "No search",
            columns: { name: "Name" },
            load: ({ search, page }) => {
              calls.push({ noSearch: true, search, page });
              return { rows: [{ name: search }] };
            },
          }),
        ],
      },
    });

    const res = await app.get("/page", app.admin, {
      id: "searchable",
      search: "  alice  ",
      page: "2",
    });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: "searchable",
      stats: [],
      rows: [{ name: "alice" }],
      total: 50,
      page: 2,
      pageSize: 25,
    });
    expect(calls[0]).toEqual({
      admin: {
        id: app.admin.id,
        name: "admin",
        email: app.admin.email,
        role: "admin",
      },
      search: "alice",
      page: 2,
      pageSize: 25,
      hasAdapter: true,
    });

    // When search is off, search text is ignored.
    const noSearchRes = await app.get("/page", app.admin, {
      id: "no-search",
      search: "ignored",
    });
    expect(noSearchRes.status).toBe(200);
    expect(calls[1]).toEqual({ noSearch: true, search: "", page: 1 });
    expect(noSearchRes.body.total).toBeNull();

    // Invalid query parameters are refused.
    for (const badQuery of [
      { id: "searchable", page: "0" },
      { id: "searchable", page: "-1" },
      { id: "searchable", page: "1.5" },
      { id: "searchable", page: "abc" },
      { id: "searchable", search: "x".repeat(201) },
    ]) {
      const bad = await app.get("/page", app.admin, badQuery);
      expect(bad.status, JSON.stringify(badQuery)).toBe(400);
    }
  });
});

describe("safe results, cell sanitization and error handling", () => {
  it("drops extra fields, reads only own keys including __proto__ and constructor, and handles all cell types", async () => {
    const warnings: string[] = [];
    const columns: Record<string, string> = {
      text: "Text",
      num: "Num",
      bool: "Bool",
      big: "Big",
      date: "Date",
      userLink: "User",
      orgLink: "Org",
      extLink: "External",
      appLink: "App",
      constructor: "Constructor",
    };
    Object.defineProperty(columns, "__proto__", {
      value: "Proto",
      enumerable: true,
    });

    const app = await setup({
      admin: adminOptions,
      auth: {
        logger: {
          log(level, message) {
            if (level === "warn") warnings.push(String(message));
          },
        },
      },
      dashboard: {
        pages: [
          customPage({
            id: "cells",
            label: "Cells",
            roles: ["admin", "auditor"],
            columns,
            load: (): PageResult => {
              const row1: Record<string, any> = {
                text: "2026-01-31T10:00:00.000Z",
                num: 42.5,
                bool: true,
                big: 9007199254740993n,
                date: new Date("2026-01-31T10:00:00.000Z"),
                userLink: {
                  text: "Alice",
                  userId: "u-1",
                  secret: "never-send",
                },
                orgLink: { text: "Acme", organizationId: "o-1" },
                extLink: {
                  text: "Stripe",
                  href: "https://dashboard.stripe.com",
                },
                appLink: { text: "Report", href: "/reports/1" },
                secretField: "TOP_SECRET_LEAK",
              };
              const row2: Record<string, any> = {
                text: "<b>Hi</b>",
                num: NaN,
                bool: false,
                date: new Date("not-a-date"),
                extLink: { text: "Evil", href: "javascript:alert(1)" },
                constructor: "OwnConstructor",
              };
              Object.defineProperty(row2, "__proto__", {
                value: "OwnProto",
                enumerable: true,
              });
              const row3: Record<string, any> = {
                num: Infinity,
                date: new Date("still-invalid"),
                extLink: { text: "Bad2", href: "data:text/html,x" },
              };
              return {
                stats: [
                  { label: "Total", value: 3 },
                  { label: "Big", value: 12345678901234567890n },
                ],
                rows: [row1, row2, row3],
                total: 3,
              };
            },
          }),
        ],
      },
    });

    const res = await app.get("/page", app.admin, { id: "cells" });
    expect(res.status).toBe(200);
    const rawJson = JSON.stringify(res.body);
    expect(rawJson).not.toContain("TOP_SECRET_LEAK");
    expect(rawJson).not.toContain("never-send");
    expect(rawJson).not.toContain("javascript:");
    expect(rawJson).not.toContain("data:text/html");

    expect(res.body.stats).toEqual([
      { label: "Total", value: 3 },
      { label: "Big", value: "12345678901234567890" },
    ]);

    expect(res.body.rows[0]).toEqual({
      text: "2026-01-31T10:00:00.000Z",
      num: 42.5,
      bool: true,
      big: "9007199254740993",
      date: { type: "date", value: "2026-01-31T10:00:00.000Z" },
      userLink: { type: "user", text: "Alice", userId: "u-1" },
      orgLink: { type: "organization", text: "Acme", organizationId: "o-1" },
      extLink: {
        type: "link",
        text: "Stripe",
        href: "https://dashboard.stripe.com",
      },
      appLink: { type: "link", text: "Report", href: "/reports/1" },
      constructor: null,
      ["__proto__"]: null,
    });
    // Row 1 did not have own `constructor` or `__proto__`, so they must be null.
    expect(Object.hasOwn(res.body.rows[0], "constructor")).toBe(true);
    expect(res.body.rows[0].constructor).toBeNull();
    expect(Object.hasOwn(res.body.rows[0], "__proto__")).toBe(true);
    expect(res.body.rows[0]["__proto__"]).toBeNull();

    // Row 2 has own `constructor` and `__proto__`, and invalid cells are null.
    expect(res.body.rows[1].text).toBe("<b>Hi</b>");
    expect(res.body.rows[1].num).toBeNull();
    expect(res.body.rows[1].bool).toBe(false);
    expect(res.body.rows[1].date).toBeNull();
    expect(res.body.rows[1].extLink).toBeNull();
    expect(res.body.rows[1].constructor).toBe("OwnConstructor");
    expect(res.body.rows[1]["__proto__"]).toBe("OwnProto");

    // Row 3 invalid cells are null.
    expect(res.body.rows[2].num).toBeNull();
    expect(res.body.rows[2].date).toBeNull();
    expect(res.body.rows[2].extLink).toBeNull();

    // Warnings: one per invalid column per request, not one per row!
    expect(warnings.filter((m) => m.includes('"num"'))).toHaveLength(1);
    expect(warnings.filter((m) => m.includes('"date"'))).toHaveLength(1);
    expect(warnings.filter((m) => m.includes('"extLink"'))).toHaveLength(1);
    expect(warnings).toHaveLength(3);

    // An admin without `user: ["list"]` gets userId cell as plain text, without the id.
    const auditor = await app.signUp("auditor", "auditor");
    const auditorRes = await app.get("/page", auditor, { id: "cells" });
    expect(auditorRes.status).toBe(200);
    expect(auditorRes.body.rows[0].userLink).toBe("Alice");
    expect(JSON.stringify(auditorRes.body)).not.toContain("u-1");
  });

  it("cuts rows above 100, stats above 6, and ignores invalid total with warnings", async () => {
    const warnings: string[] = [];
    const app = await setup({
      auth: {
        logger: {
          log(level, message) {
            if (level === "warn") warnings.push(String(message));
          },
        },
      },
      dashboard: {
        pages: [
          customPage({
            id: "big",
            label: "Big",
            columns: { i: "Index" },
            load: () => ({
              stats: Array.from({ length: 8 }, (_, i) => ({
                label: `Stat ${i}`,
                value: i,
              })),
              rows: Array.from({ length: 120 }, (_, i) => ({ i })),
              total: -5,
            }),
          }),
          customPage({
            id: "bad-total-float",
            label: "Bad total",
            columns: { i: "Index" },
            load: () => ({
              rows: [{ i: 1 }],
              total: 1.5,
            }),
          }),
        ],
      },
    });

    const res = await app.get("/page", app.admin, { id: "big" });
    expect(res.status).toBe(200);
    expect(res.body.stats).toHaveLength(6);
    expect(res.body.rows).toHaveLength(100);
    expect(res.body.total).toBeNull();
    expect(warnings.some((m) => m.includes("120 rows"))).toBe(true);
    expect(warnings.some((m) => m.includes("8 stats"))).toBe(true);
    expect(warnings.some((m) => m.includes("invalid total"))).toBe(true);

    const floatRes = await app.get("/page", app.admin, {
      id: "bad-total-float",
    });
    expect(floatRes.status).toBe(200);
    expect(floatRes.body.total).toBeNull();
  });

  it("handles expected errors, thrown errors, non-string errors, and invalid result shapes", async () => {
    const errors: string[] = [];
    const app = await setup({
      auth: {
        logger: {
          log(level, message) {
            if (level === "error") errors.push(String(message));
          },
        },
      },
      dashboard: {
        pages: [
          customPage({
            id: "expected",
            label: "Expected",
            load: () => ({ error: "Stripe is not connected" }),
          }),
          customPage({
            id: "empty-error",
            label: "Empty error",
            load: () => ({ error: "   " }),
          }),
          customPage({
            id: "falsy-error",
            label: "Falsy error",
            columns: { ok: "OK" },
            load: () =>
              ({
                error: false,
                rows: [{ ok: "yes" }],
              }) as unknown as PageResult,
          }),
          customPage({
            id: "null-error",
            label: "Null error",
            columns: { ok: "OK" },
            load: () =>
              ({
                error: null,
                rows: [{ ok: "yes" }],
              }) as unknown as PageResult,
          }),
          customPage({
            id: "truthy-non-string-error",
            label: "Truthy non-string error",
            load: () =>
              ({
                error: { secret: "db-password" },
              }) as unknown as PageResult,
          }),
          customPage({
            id: "throws-error",
            label: "Throws error",
            load: () => {
              throw new Error("SECRET_DB_PASSWORD_123");
            },
          }),
          customPage({
            id: "throws-api-error",
            label: "Throws APIError",
            load: () => {
              throw new APIError("BAD_REQUEST", {
                message: "SECRET_API_DETAIL",
              });
            },
          }),
          customPage({
            id: "not-object",
            label: "Not object",
            load: () => null as unknown as PageResult,
          }),
          customPage({
            id: "array-result",
            label: "Array result",
            load: () => [{ secret: "row-leak" }] as unknown as PageResult,
          }),
          customPage({
            id: "bad-rows",
            label: "Bad rows",
            columns: { name: "Name" },
            load: () => ({ rows: "not-an-array" }) as unknown as PageResult,
          }),
        ],
      },
    });

    const expected = await app.get("/page", app.admin, { id: "expected" });
    expect(expected).toMatchObject({
      status: 400,
      body: { code: "PAGE_ERROR", message: "Stripe is not connected" },
    });

    const emptyErr = await app.get("/page", app.admin, { id: "empty-error" });
    expect(emptyErr).toMatchObject({
      status: 400,
      body: { code: "PAGE_ERROR", message: "Could not load this page" },
    });

    const falsy = await app.get("/page", app.admin, { id: "falsy-error" });
    expect(falsy.status).toBe(200);
    expect(falsy.body.rows).toEqual([{ ok: "yes" }]);

    const nullErr = await app.get("/page", app.admin, { id: "null-error" });
    expect(nullErr.status).toBe(200);
    expect(nullErr.body.rows).toEqual([{ ok: "yes" }]);

    for (const id of [
      "truthy-non-string-error",
      "throws-error",
      "throws-api-error",
      "not-object",
      "array-result",
      "bad-rows",
    ]) {
      const res = await app.get("/page", app.admin, { id });
      expect(res, id).toMatchObject({
        status: 500,
        body: { code: "PAGE_FAILED", message: "Could not load this page" },
      });
      const text = JSON.stringify(res.body);
      expect(text).not.toContain("SECRET");
      expect(text).not.toContain("db-password");
      expect(text).not.toContain("row-leak");
    }
    expect(errors.length).toBeGreaterThanOrEqual(6);
  });

  it("does not write audit log entries when opening a custom page", async () => {
    const app = await setup({
      dashboard: {
        auditLog: true,
        pages: [
          customPage({
            id: "reports",
            label: "Reports",
            load: () => ({ stats: [{ label: "Count", value: 1 }] }),
          }),
        ],
      },
    });
    const res = await app.get("/page", app.admin, { id: "reports" });
    expect(res.status).toBe(200);
    const log = await app.get("/audit-log", app.admin);
    expect(log.body.entries).toEqual([]);
  });
});

describe("custom page filters, row actions and CSV export", () => {
  it("validates filters, rowActions, and export definitions at startup and init", async () => {
    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "bad-filter",
            label: "Bad",
            filters: { search: { options: ["a"] } },
            load: () => ({}),
          }),
        ],
      })
    ).toThrow(/filter key "search" is reserved/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "dup-option",
            label: "Bad",
            filters: { status: { options: ["paid", "paid"] } },
            load: () => ({}),
          }),
        ],
      })
    ).toThrow(/duplicate option "paid"/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "export-no-cols",
            label: "Bad",
            export: true,
            load: () => ({}),
          }),
        ],
      })
    ).toThrow(/export requires columns/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "action-no-cols",
            label: "Bad",
            rowActions: [
              pageRowAction({
                id: "refund",
                label: "Refund",
                run: () => {},
              }),
            ],
            load: () => ({}),
          }),
        ],
      })
    ).toThrow(/rowActions requires columns/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "reserved-col",
            label: "Bad",
            columns: { rowId: "Row ID", name: "Name" },
            rowActions: [
              pageRowAction({
                id: "refund",
                label: "Refund",
                run: () => {},
              }),
            ],
            load: () => ({}),
          }),
        ],
      })
    ).toThrow(/cannot use column key "rowId"/);

    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "reserved-audit-field",
            label: "Bad",
            columns: { name: "Name" },
            rowActions: [
              pageRowAction({
                id: "refund",
                label: "Refund",
                fields: { rowId: { type: "string", audit: true } },
                run: () => {},
              }),
            ],
            load: () => ({}),
          }),
        ],
      })
    ).toThrow(/reserved in the audit log/);

    await expect(
      betterAuth({
        secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
        database: memoryAdapter({}),
        plugins: [
          admin({ roles, adminRoles: ["admin", "support"] }),
          adminPanel({
            pages: [
              customPage({
                id: "admin-only-page",
                label: "Admin only",
                roles: ["admin"],
                columns: { name: "Name" },
                rowActions: [
                  pageRowAction({
                    id: "refund",
                    label: "Refund",
                    roles: ["support"],
                    run: () => {},
                  }),
                ],
                load: () => ({}),
              }),
            ],
          }),
        ],
      }).$context
    ).rejects.toThrow(/includes role "support", which cannot open the page/);

    await expect(
      betterAuth({
        secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
        database: memoryAdapter({}),
        plugins: [
          admin({ roles, adminRoles: ["admin", "support"] }),
          adminPanel({
            pages: [
              customPage({
                id: "admin-only-export",
                label: "Admin only",
                roles: ["admin"],
                columns: { name: "Name" },
                export: { roles: ["support"] },
                load: () => ({}),
              }),
            ],
          }),
        ],
      }).$context
    ).rejects.toThrow(/export includes role "support", which cannot open the page/);
  });

  it("validates and passes declared filters while ignoring unknown keys and undeclared values", async () => {
    const received: Record<string, string | null>[] = [];
    const app = await setup({
      dashboard: {
        pages: [
          customPage({
            id: "orders",
            label: "Orders",
            filters: {
              status: {
                label: "Status",
                options: ["paid", "refunded"] as const,
              },
              plan: {
                options: [
                  { value: "pro", label: "Pro" },
                  { value: "enterprise", label: "Enterprise" },
                ] as const,
              },
            },
            columns: { order: "Order" },
            load: ({ filters }) => {
              received.push({ ...filters });
              return { rows: [{ order: filters.status ?? "all" }], total: 1 };
            },
          }),
        ],
      },
    });

    const valid = await app.get("/page", app.admin, {
      id: "orders",
      filters: JSON.stringify({
        status: "paid",
        plan: "enterprise",
        evil: "injected",
      }),
    });
    expect(valid.status).toBe(200);
    expect(received[0]).toEqual({ status: "paid", plan: "enterprise" });
    expect("evil" in received[0]).toBe(false);

    const invalid = await app.get("/page", app.admin, {
      id: "orders",
      filters: JSON.stringify({ status: "not-allowed", plan: 123 }),
    });
    expect(invalid.status).toBe(200);
    expect(received[1]).toEqual({ status: null, plan: null });

    const malformed = await app.get("/page", app.admin, {
      id: "orders",
      filters: "{not-json",
    });
    expect(malformed.status).toBe(200);
    expect(received[2]).toEqual({ status: null, plan: null });
  });

  it("runs row actions with validation, per-row filtering, role powers, identical 404s, and audit logging", async () => {
    const items = [
      { id: "pay-1", invoice: "INV-1", status: "Paid" },
      { id: "pay-2", invoice: "INV-2", status: "Refunded" },
    ];
    const runs: any[] = [];

    const app = await setup({
      admin: { roles, adminRoles: ["admin", "support"] },
      dashboard: {
        auditLog: true,
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            roles: ["admin", "support"],
            columns: { invoice: "Invoice", status: "Status" },
            rowActions: [
              pageRowAction({
                id: "refund",
                label: "Refund",
                description: "Marks a payment as refunded.",
                roles: ["admin"],
                destructive: true,
                fields: {
                  reason: {
                    type: ["duplicate", "requested"] as const,
                    audit: true,
                  },
                  secretNote: { type: "string", required: false },
                },
                run: ({ rowId, input, admin: actingAdmin, runId }) => {
                  const target = items.find((item) => item.id === rowId);
                  if (!target || target.status !== "Paid") {
                    return { error: "Payment cannot be refunded" };
                  }
                  target.status = "Refunded";
                  runs.push({ rowId, input, adminId: actingAdmin.id, runId });
                  return { message: `Refunded ${target.invoice}` };
                },
              }),
              pageRowAction({
                id: "note",
                label: "Flag",
                roles: ["admin", "support"],
                run: ({ rowId }) => ({ message: `Flagged ${rowId}` }),
              }),
            ],
            load: () => ({
              rows: items.map((item) => ({
                rowId: item.id,
                rowActions: item.status === "Paid" ? ["refund", "note"] : ["note"],
                invoice: item.invoice,
                status: item.status,
              })),
              total: items.length,
            }),
          }),
        ],
      },
    });

    const support = await app.signUp("support", "support");
    const targetUser = await app.signUp("target");

    // Admin sees both actions; support sees only "note" (and cannot assign admin role).
    const adminPage = await app.get("/page", app.admin, { id: "payments" });
    expect(adminPage.status).toBe(200);
    expect(adminPage.body.rowMeta).toEqual([
      { id: "pay-1", actions: ["refund", "note"] },
      { id: "pay-2", actions: ["note"] },
    ]);

    const supportPage = await app.get("/page", support, { id: "payments" });
    expect(supportPage.status).toBe(200);
    expect(supportPage.body.rowMeta).toEqual([
      { id: "pay-1", actions: ["note"] },
      { id: "pay-2", actions: ["note"] },
    ]);

    // Support gets identical 404 for disallowed and unknown row actions without calling run.
    const runId1 = "550e8400-e29b-41d4-a716-446655440001";
    const forbidden = await app.post("/page/run-action", support, {
      page: "payments",
      action: "refund",
      rowId: "pay-1",
      input: { reason: "requested" },
      runId: runId1,
    });
    const unknown = await app.post("/page/run-action", support, {
      page: "payments",
      action: "no-such",
      rowId: "pay-1",
      input: {},
      runId: runId1,
    });
    expect(forbidden.status).toBe(404);
    expect(unknown.status).toBe(404);
    expect(forbidden.body).toEqual(unknown.body);
    expect(forbidden.body.code).toBe("PAGE_ACTION_NOT_FOUND");
    expect(runs).toEqual([]);

    // Role escalation via protectHigherRoles is blocked for support.
    const escalate = await app.request("POST", "/admin/set-role", {
      user: support,
      data: { userId: targetUser.id, role: "admin" },
    });
    expect(escalate.status).toBe(403);

    // Admin runs refund successfully and audit log records page, action, rowId, and audit:true fields only.
    const runId2 = "550e8400-e29b-41d4-a716-446655440002";
    const ok = await app.post("/page/run-action", app.admin, {
      page: "payments",
      action: "refund",
      rowId: "pay-1",
      input: { reason: "duplicate", secretNote: "DO_NOT_AUDIT_VALUE" },
      runId: runId2,
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ message: "Refunded INV-1" });
    expect(runs).toHaveLength(1);
    expect(runs[0].runId).toBe(runId2);

    // Re-running on already refunded row returns expected 400 ACTION_REFUSED.
    const refused = await app.post("/page/run-action", app.admin, {
      page: "payments",
      action: "refund",
      rowId: "pay-1",
      input: { reason: "duplicate" },
      runId: "550e8400-e29b-41d4-a716-446655440003",
    });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe("ACTION_REFUSED");
    expect(refused.body.message).toBe("Payment cannot be refunded");

    const log = await app.get("/audit-log", app.admin, {
      action: "page.run-action",
    });
    const successEntry = log.body.entries.find(
      (e: any) => e.status === "success"
    );
    expect(successEntry).toBeDefined();
    expect(successEntry.details).toEqual({
      page: "payments",
      action: "refund",
      rowId: "pay-1",
      reason: "duplicate",
      fields: ["secretNote"],
    });
    expect(JSON.stringify(successEntry)).not.toContain("DO_NOT_AUDIT_VALUE");
  });

  it("exports filtered CSV safely with formula escaping, truncation, permissions, and audit logging", async () => {
    const allItems = Array.from({ length: 8 }, (_, index) => ({
      invoice: index === 0 ? "=SUM(A1:A2)" : `INV-${index + 1}`,
      customer: { text: `User ${index + 1}`, userId: `u-${index + 1}` },
      status: index % 2 === 0 ? "paid" : "refunded",
      paidAt: new Date(Date.UTC(2026, 0, index + 1, 10, 0)),
    }));

    const app = await setup({
      admin: { roles, adminRoles: ["admin", "support"] },
      dashboard: {
        auditLog: true,
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            roles: ["admin", "support"],
            search: true,
            filters: {
              status: { label: "Status", options: ["paid", "refunded"] },
            },
            export: { roles: ["admin"] },
            columns: {
              invoice: "Invoice",
              customer: "Customer",
              status: "Status",
              paidAt: "Paid",
            },
            load: ({ search, filters, page, pageSize }) => {
              const filtered = allItems.filter((item) => {
                if (filters.status && item.status !== filters.status) return false;
                if (
                  search &&
                  !item.invoice.toLowerCase().includes(search.toLowerCase())
                ) {
                  return false;
                }
                return true;
              });
              const start = (page - 1) * pageSize;
              return {
                rows: filtered.slice(start, start + pageSize),
                total: filtered.length,
              };
            },
          }),
        ],
      },
    });

    const support = await app.signUp("support", "support");

    // Support can view page, but cannot export it (canExport: false, 404 on export endpoint).
    const supportSession = await app.get("/session", support);
    expect(supportSession.body.pages[0].canExport).toBe(false);
    const deniedExport = await app.get("/page/export", support, {
      id: "payments",
    });
    expect(deniedExport.status).toBe(404);

    // Admin exports filtered "paid" rows with formula-injection escaping and plain link text.
    const exported = await app.get("/page/export", app.admin, {
      id: "payments",
      filters: JSON.stringify({ status: "paid" }),
    });
    expect(exported.status).toBe(200);
    expect(exported.body.rows).toBe(4);
    expect(exported.body.isTruncated).toBe(false);
    const lines = exported.body.csv.split("\r\n");
    expect(lines[0]).toBe("Invoice,Customer,Status,Paid");
    expect(lines[1]).toBe(
      `"'=SUM(A1:A2)","User 1","paid","2026-01-01T10:00:00.000Z"`
    );

    // Truncation honors exportLimits.maxRows.
    const previousMax = exportLimits.maxRows;
    exportLimits.maxRows = 3;
    try {
      const truncated = await app.get("/page/export", app.admin, {
        id: "payments",
      });
      expect(truncated.status).toBe(200);
      expect(truncated.body.rows).toBe(3);
      expect(truncated.body.isTruncated).toBe(true);
    } finally {
      exportLimits.maxRows = previousMax;
    }

    // Export is recorded in the audit log as page.export.
    const log = await app.get("/audit-log", app.admin, {
      action: "page.export",
    });
    expect(log.body.entries.length).toBeGreaterThanOrEqual(2);
    const filteredEntry = log.body.entries.find(
      (e: any) => e.details?.filters === "status=paid"
    );
    expect(filteredEntry?.details).toEqual({
      page: "payments",
      filters: "status=paid",
      rows: 4,
    });
  });

  it("paginates multi-page exports, stops after page 1 without total, and returns 404 when export is disabled", async () => {
    const pagesRequested: { page: number; pageSize: number }[] = [];
    let noTotalCalls = 0;
    let disabledCalls = 0;

    const app = await setup({
      dashboard: {
        pages: [
          customPage({
            id: "big-list",
            label: "Big list",
            export: true,
            columns: { item: "Item" },
            load: ({ page, pageSize }) => {
              pagesRequested.push({ page, pageSize });
              const total = 125;
              const start = (page - 1) * pageSize;
              const count = Math.max(0, Math.min(pageSize, total - start));
              return {
                rows: Array.from({ length: count }, (_, i) => ({
                  item: `row-${start + i + 1}`,
                })),
                total,
              };
            },
          }),
          customPage({
            id: "no-total",
            label: "No total",
            export: true,
            columns: { item: "Item" },
            load: () => {
              noTotalCalls += 1;
              return {
                rows: Array.from({ length: 100 }, (_, i) => ({
                  item: `item-${i + 1}`,
                })),
              };
            },
          }),
          customPage({
            id: "no-export",
            label: "No export",
            columns: { item: "Item" },
            load: () => {
              disabledCalls += 1;
              return { rows: [{ item: "a" }], total: 1 };
            },
          }),
        ],
      },
    });

    // Multi-page export fetches page 1 (100 rows) and page 2 (25 rows) with pageSize=100.
    const multi = await app.get("/page/export", app.admin, { id: "big-list" });
    expect(multi.status).toBe(200);
    expect(multi.body.rows).toBe(125);
    expect(multi.body.isTruncated).toBe(false);
    expect(pagesRequested).toEqual([
      { page: 1, pageSize: 100 },
      { page: 2, pageSize: 100 },
    ]);

    // Without total, export stops after page 1 even if 100 rows were returned.
    const single = await app.get("/page/export", app.admin, { id: "no-total" });
    expect(single.status).toBe(200);
    expect(single.body.rows).toBe(100);
    expect(noTotalCalls).toBe(1);

    // Disabled export returns 404 PAGE_NOT_FOUND without calling load().
    const disabled = await app.get("/page/export", app.admin, {
      id: "no-export",
    });
    expect(disabled.status).toBe(404);
    expect(disabled.body.code).toBe("PAGE_NOT_FOUND");
    expect(disabledCalls).toBe(0);
  });

  it("counts row action and export powers for protectHigherRoles between equal-base roles", async () => {
    const equalBase = ac.newRole({ user: ["list", "set-role", "ban"], session: [] });
    const app = await setup({
      admin: {
        roles: {
          admin: adminAc,
          user: userAc,
          support: equalBase,
          billing: equalBase,
          exporter: equalBase,
        },
        adminRoles: ["admin", "support", "billing", "exporter"],
      },
      dashboard: {
        pages: [
          customPage({
            id: "payments",
            label: "Payments",
            roles: ["admin", "support", "billing", "exporter"],
            columns: { invoice: "Invoice" },
            export: { roles: ["admin", "exporter"] },
            rowActions: [
              pageRowAction({
                id: "refund",
                label: "Refund",
                roles: ["admin", "billing"],
                run: () => ({ message: "ok" }),
              }),
            ],
            load: () => ({ rows: [{ rowId: "1", invoice: "INV-1" }], total: 1 }),
          }),
        ],
      },
    });

    const support = await app.signUp("support", "support");
    const billing = await app.signUp("billing", "billing");
    const exporter = await app.signUp("exporter", "exporter");
    const regular = await app.signUp("regular");

    // Support cannot assign billing (rowAction power) or exporter (export power).
    const assignBilling = await app.request("POST", "/admin/set-role", {
      user: support,
      data: { userId: regular.id, role: "billing" },
    });
    expect(assignBilling.status).toBe(403);
    expect(assignBilling.body.code).toBe("ROLE_NOT_ASSIGNABLE");

    const assignExporter = await app.request("POST", "/admin/set-role", {
      user: support,
      data: { userId: regular.id, role: "exporter" },
    });
    expect(assignExporter.status).toBe(403);
    expect(assignExporter.body.code).toBe("ROLE_NOT_ASSIGNABLE");

    // Support cannot act on users who have the rowAction or export power.
    const banBilling = await app.request("POST", "/admin/ban-user", {
      user: support,
      data: { userId: billing.id },
    });
    expect(banBilling.status).toBe(403);
    expect(banBilling.body.code).toBe("HIGHER_ROLE_PROTECTED");

    const banExporter = await app.request("POST", "/admin/ban-user", {
      user: support,
      data: { userId: exporter.id },
    });
    expect(banExporter.status).toBe(403);
    expect(banExporter.body.code).toBe("HIGHER_ROLE_PROTECTED");
  });

  it("does not leak hidden page filters or row action fields into failed audit log entries", async () => {
    const app = await setup({
      admin: { roles, adminRoles: ["admin", "auditor"] },
      dashboard: {
        auditLog: { viewerRoles: ["admin", "auditor"] },
        pages: [
          customPage({
            id: "payouts",
            label: "Payouts",
            roles: ["admin"],
            filters: { tier: { options: ["vip"] } },
            export: true,
            columns: { id: "ID" },
            rowActions: [
              pageRowAction({
                id: "approve",
                label: "Approve",
                roles: ["admin"],
                fields: {
                  code: { type: ["ok"] as const, audit: true },
                  secretField: { type: "string", required: false },
                },
                run: () => ({ message: "ok" }),
              }),
            ],
            load: () => ({ rows: [], total: 0 }),
          }),
        ],
      },
    });

    const auditor = await app.signUp("auditor", "auditor");

    // Probe hidden page vs nonexistent page on export.
    await app.get("/page/export", auditor, {
      id: "payouts",
      filters: JSON.stringify({ tier: "vip" }),
    });
    await app.get("/page/export", auditor, {
      id: "nonexistent",
      filters: JSON.stringify({ tier: "vip" }),
    });

    const exportLog = await app.get("/audit-log", auditor, {
      action: "page.export",
    });
    const payoutsExport = exportLog.body.entries.find(
      (e: any) => e.details?.page === "payouts"
    );
    const missingExport = exportLog.body.entries.find(
      (e: any) => e.details?.page === "nonexistent"
    );
    expect(payoutsExport.details).toEqual({ page: "payouts" });
    expect(missingExport.details).toEqual({ page: "nonexistent" });

    // Probe hidden page row action vs nonexistent row action.
    await app.post("/page/run-action", auditor, {
      page: "payouts",
      action: "approve",
      rowId: "row-1",
      input: { code: "ok", secretField: "x" },
      runId: "550e8400-e29b-41d4-a716-446655440010",
    });
    await app.post("/page/run-action", auditor, {
      page: "nonexistent",
      action: "approve",
      rowId: "row-1",
      input: { code: "ok", secretField: "x" },
      runId: "550e8400-e29b-41d4-a716-446655440011",
    });

    const actionLog = await app.get("/audit-log", auditor, {
      action: "page.run-action",
    });
    const payoutsAction = actionLog.body.entries.find(
      (e: any) => e.details?.page === "payouts"
    );
    const missingAction = actionLog.body.entries.find(
      (e: any) => e.details?.page === "nonexistent"
    );
    expect(payoutsAction.details).toEqual({
      page: "payouts",
      action: "approve",
      rowId: "row-1",
    });
    expect(missingAction.details).toEqual({
      page: "nonexistent",
      action: "approve",
      rowId: "row-1",
    });
  });

  it("rejects filter definitions whose worst-case serialized JSON exceeds the request limit", () => {
    expect(() =>
      adminPanel({
        pages: [
          customPage({
            id: "huge-filter",
            label: "Huge Filter",
            filters: {
              a: { options: ["x".repeat(2000)] },
              b: { options: ["y".repeat(2000)] },
            },
            load: () => ({ stats: [] }),
          }),
        ],
      })
    ).toThrow(/4000-character filter limit/);
  });

  it("preserves exact opaque rowId padding on row actions while rejecting whitespace-only IDs", async () => {
    const receivedRowIds: string[] = [];
    const app = await setup({
      dashboard: {
        pages: [
          customPage({
            id: "padded",
            label: "Padded",
            columns: { name: "Name" },
            rowActions: [
              pageRowAction({
                id: "touch",
                label: "Touch",
                run: ({ rowId }) => {
                  receivedRowIds.push(rowId);
                  return { message: `Touched [${rowId}]` };
                },
              }),
            ],
            load: () => ({
              rows: [{ rowId: " a ", name: "Alpha" }],
              total: 1,
            }),
          }),
        ],
      },
    });

    const pageRes = await app.get("/page", app.admin, { id: "padded" });
    expect(pageRes.status).toBe(200);
    expect(pageRes.body.rowMeta).toEqual([{ id: " a ", actions: ["touch"] }]);

    const runRes = await app.post("/page/run-action", app.admin, {
      page: "padded",
      action: "touch",
      rowId: " a ",
      input: {},
      runId: "550e8400-e29b-41d4-a716-446655440020",
    });
    expect(runRes.status).toBe(200);
    expect(receivedRowIds).toEqual([" a "]);

    const blankRes = await app.post("/page/run-action", app.admin, {
      page: "padded",
      action: "touch",
      rowId: "   ",
      input: {},
      runId: "550e8400-e29b-41d4-a716-446655440021",
    });
    expect(blankRes.status).toBe(400);
    expect(receivedRowIds).toEqual([" a "]);
  });

  it("marks CSV export as truncated when a short page stops with more total rows remaining", async () => {
    let calls = 0;
    const app = await setup({
      dashboard: {
        pages: [
          customPage({
            id: "short-page",
            label: "Short page",
            export: true,
            columns: { name: "Name" },
            load: () => {
              calls += 1;
              return {
                rows: Array.from({ length: 25 }, (_, i) => ({
                  name: `Row ${i + 1}`,
                })),
                total: 10500,
              };
            },
          }),
        ],
      },
    });

    const res = await app.get("/page/export", app.admin, { id: "short-page" });
    expect(res.status).toBe(200);
    expect(calls).toBe(1);
    expect(res.body.rows).toBe(25);
    expect(res.body.isTruncated).toBe(true);
  });
});
