import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin, organization } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import { describe, expect, it } from "vitest";
import {
  adminPanel,
  organizationSection,
  userSection,
  type SectionResult,
} from "../src/plugin/index.js";
import { setup } from "./helpers.js";

const ac = createAccessControl(defaultStatements);
const roles = {
  admin: adminAc,
  user: userAc,
  support: ac.newRole({ user: ["list", "set-role"], session: [] }),
  auditor: ac.newRole({ user: [], session: [] }),
  billing: ac.newRole({ user: ["list"], session: [] }),
};

function createTestLogger() {
  const logs: { level: string; args: unknown[] }[] = [];
  return {
    logs,
    logger: {
      level: "debug" as const,
      log: (level: string, ...args: unknown[]) => {
        logs.push({ level, args });
      },
    },
  };
}

describe("custom sections", () => {
  it("reports empty sections when none are configured and returns empty arrays", async () => {
    const app = await setup();
    const user = await app.signUp("member");

    const session = await app.get("/session", app.admin);
    expect(session.status).toBe(200);
    expect(session.body.sections).toEqual({
      hasUser: false,
      hasOrganization: false,
    });

    const userSections = await app.get("/user/sections", app.admin, {
      userId: user.id,
    });
    expect(userSections.status).toBe(200);
    expect(userSections.body).toEqual({ sections: [] });

    const orgSections = await app.get("/organization/sections", app.admin, {
      organizationId: app.org.id,
    });
    expect(orgSections.status).toBe(200);
    expect(orgSections.body).toEqual({ sections: [] });
  });

  it("validates section definitions at startup and init", async () => {
    expect(() =>
      adminPanel({ sections: "nope" as any })
    ).toThrow(/sections must be an array/);

    expect(() =>
      adminPanel({ sections: [null as any] })
    ).toThrow(/userSection\(\) or organizationSection\(\)/);

    expect(() =>
      adminPanel({
        sections: [
          userSection({
            id: "Bad_ID",
            label: "Billing",
            load: () => null,
          }),
        ],
      })
    ).toThrow(/lowercase letters, digits and dashes/);

    expect(() =>
      adminPanel({
        sections: [
          userSection({ id: "billing", label: "A", load: () => null }),
          userSection({ id: "billing", label: "B", load: () => null }),
        ],
      })
    ).toThrow(/duplicate user section id "billing"/);

    expect(() =>
      adminPanel({
        sections: [
          organizationSection({ id: "usage", label: "A", load: () => null }),
          organizationSection({ id: "usage", label: "B", load: () => null }),
        ],
      })
    ).toThrow(/duplicate organization section id "usage"/);

    // Same id across user and organization namespaces is allowed.
    expect(() =>
      adminPanel({
        sections: [
          userSection({ id: "billing", label: "Billing", load: () => null }),
          organizationSection({
            id: "billing",
            label: "Org Billing",
            load: () => null,
          }),
        ],
      })
    ).not.toThrow();

    expect(() =>
      adminPanel({
        sections: [
          userSection({ id: "billing", label: "   ", load: () => null }),
        ],
      })
    ).toThrow(/label must be a non-empty string/);

    expect(() =>
      adminPanel({
        sections: [
          userSection({
            id: "billing",
            label: "Billing",
            description: 123 as any,
            load: () => null,
          }),
        ],
      })
    ).toThrow(/description must be a string/);

    expect(() =>
      adminPanel({
        sections: [
          userSection({
            id: "billing",
            label: "Billing",
            empty: "   ",
            load: () => null,
          }),
        ],
      })
    ).toThrow(/empty must be a non-empty string/);

    expect(() =>
      adminPanel({
        sections: [
          userSection({
            id: "billing",
            label: "Billing",
            roles: [""],
            load: () => null,
          }),
        ],
      })
    ).toThrow(/roles must be an array/);

    expect(() =>
      adminPanel({
        sections: [
          userSection({
            id: "billing",
            label: "Billing",
            load: "not-a-fn" as any,
          }),
        ],
      })
    ).toThrow(/load must be a function/);

    expect(() =>
      adminPanel({
        sections: [
          userSection({
            id: "billing",
            label: "Billing",
            columns: { "": "Empty" },
            load: () => null,
          }),
        ],
      })
    ).toThrow(/empty column key/);

    expect(() =>
      adminPanel({
        sections: [
          userSection({
            id: "billing",
            label: "Billing",
            columns: { invoice: "  " },
            load: () => null,
          }),
        ],
      })
    ).toThrow(/column "invoice" label/);

    // Explicit role not in adminRoles fails at init.
    await expect(
      betterAuth({
        secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
        database: memoryAdapter({}),
        plugins: [
          admin({ roles, adminRoles: ["admin", "support"] }),
          adminPanel({
            sections: [
              userSection({
                id: "billing",
                label: "Billing",
                roles: ["admin", "ghost"],
                load: () => null,
              }),
            ],
          }),
        ],
      }).$context
    ).rejects.toThrow(/role "ghost", which cannot open the dashboard/);

    // organizationSection requires the organization plugin.
    await expect(
      betterAuth({
        secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
        database: memoryAdapter({}),
        plugins: [
          admin(),
          adminPanel({
            sections: [
              organizationSection({
                id: "usage",
                label: "Usage",
                load: () => null,
              }),
            ],
          }),
        ],
      }).$context
    ).rejects.toThrow(/organizationSection "usage" requires the organization plugin/);
  });

  it("loads user and organization sections in order with fresh records, fields, rows, empty state, and dynamic hiding", async () => {
    const receivedUsers: any[] = [];
    const receivedOrgs: any[] = [];

    const app = await setup({
      auth: {
        user: {
          additionalFields: {
            plan: { type: "string", required: false, defaultValue: "pro" },
          },
        },
      },
      organizationData: { metadata: { tier: "enterprise" } },
      dashboard: {
        sections: [
          userSection({
            id: "billing",
            label: "Billing",
            description: "Subscription and invoices.",
            columns: { invoice: "Invoice", amount: "Amount", paidAt: "Paid" },
            load: ({ user, admin: actingAdmin }) => {
              receivedUsers.push({ user, admin: actingAdmin });
              return {
                fields: [
                  { label: "Plan", value: String(user.plan ?? "free") },
                  { label: "Active", value: true },
                  { label: "Credits", value: 250 },
                ],
                rows: [
                  {
                    invoice: "INV-001",
                    amount: 49,
                    paidAt: new Date("2026-01-31T10:00:00.000Z"),
                  },
                ],
              };
            },
          }),
          userSection({
            id: "hidden",
            label: "Hidden",
            load: () => null,
          }),
          userSection({
            id: "tickets",
            label: "Support tickets",
            columns: { subject: "Subject" },
            empty: "No open tickets.",
            load: () => ({ rows: [] }),
          }),
          organizationSection({
            id: "usage",
            label: "Usage",
            description: "Workspace usage.",
            load: ({ organization: org }) => {
              receivedOrgs.push(org);
              return {
                fields: [
                  { label: "Tier", value: String(org.metadata?.tier ?? "free") },
                  { label: "Seats", value: 12 },
                ],
              };
            },
          }),
          organizationSection({
            id: "empty-no-cols",
            label: "Empty without columns",
            load: () => ({ fields: [] }),
          }),
        ],
      },
    });

    const target = await app.signUp("customer");
    const session = await app.get("/session", app.admin);
    expect(session.body.sections).toEqual({
      hasUser: true,
      hasOrganization: true,
    });

    const userRes = await app.get("/user/sections", app.admin, {
      userId: target.id,
    });
    expect(userRes.status).toBe(200);
    expect(userRes.body.sections.map((s: any) => s.id)).toEqual([
      "billing",
      "tickets",
    ]);
    expect(userRes.body.sections[0]).toEqual({
      id: "billing",
      label: "Billing",
      description: "Subscription and invoices.",
      empty: "No entries.",
      columns: [
        { key: "invoice", label: "Invoice" },
        { key: "amount", label: "Amount" },
        { key: "paidAt", label: "Paid" },
      ],
      fields: [
        { label: "Plan", value: "pro" },
        { label: "Active", value: true },
        { label: "Credits", value: 250 },
      ],
      rows: [
        {
          invoice: "INV-001",
          amount: 49,
          paidAt: { type: "date", value: "2026-01-31T10:00:00.000Z" },
        },
      ],
    });
    expect(userRes.body.sections[1]).toEqual({
      id: "tickets",
      label: "Support tickets",
      description: null,
      empty: "No open tickets.",
      columns: [{ key: "subject", label: "Subject" }],
      fields: [],
      rows: [],
    });
    expect(receivedUsers[0].user.id).toBe(target.id);
    expect(receivedUsers[0].user.plan).toBe("pro");
    expect(receivedUsers[0].admin.id).toBe(app.admin.id);

    const orgRes = await app.get("/organization/sections", app.admin, {
      organizationId: app.org.id,
    });
    expect(orgRes.status).toBe(200);
    expect(orgRes.body.sections).toEqual([
      {
        id: "usage",
        label: "Usage",
        description: "Workspace usage.",
        empty: "No entries.",
        columns: [],
        fields: [
          { label: "Tier", value: "enterprise" },
          { label: "Seats", value: 12 },
        ],
        rows: [],
      },
    ]);
    expect(receivedOrgs[0].metadata).toEqual({ tier: "enterprise" });
  });

  it("enforces section roles, user:list, organizationManagerRoles independence, and identical 404 for unknown/disallowed id", async () => {
    const called: string[] = [];
    const app = await setup({
      admin: {
        roles,
        adminRoles: ["admin", "support", "auditor", "billing"],
      },
      dashboard: {
        organizationManagerRoles: ["admin"],
        sections: [
          userSection({
            id: "admin-only",
            label: "Admin only",
            load: () => {
              called.push("admin-only");
              return { fields: [{ label: "Secret", value: "top" }] };
            },
          }),
          userSection({
            id: "support-visible",
            label: "Support visible",
            roles: ["admin", "support"],
            load: () => {
              called.push("support-visible");
              return { fields: [{ label: "Note", value: "ok" }] };
            },
          }),
          organizationSection({
            id: "org-support",
            label: "Org support",
            roles: ["admin", "support", "auditor"],
            load: ({ organization: org }) => {
              called.push("org-support");
              return {
                fields: [
                  { label: "Owner", value: { text: "Alice", userId: "u-1" } },
                  { label: "Org", value: org.name },
                ],
              };
            },
          }),
        ],
      },
    });

    const support = await app.signUp("support", "support");
    const auditor = await app.signUp("auditor", "auditor");
    const customer = await app.signUp("customer");

    // Auditor has no user:list permission.
    const auditorSession = await app.get("/session", auditor);
    expect(auditorSession.body.sections).toEqual({
      hasUser: false,
      hasOrganization: true,
    });
    const auditorUserRes = await app.get("/user/sections", auditor, {
      userId: customer.id,
    });
    expect(auditorUserRes.status).toBe(403);

    // Auditor CAN view organization section even without organizationManagerRoles,
    // and userId links inside it are downgraded to plain text because auditor lacks user:list.
    const auditorOrgRes = await app.get("/organization/sections", auditor, {
      organizationId: app.org.id,
    });
    expect(auditorOrgRes.status).toBe(200);
    expect(auditorOrgRes.body.sections[0].fields[0]).toEqual({
      label: "Owner",
      value: "Alice",
    });

    // Support sees only support-visible, never runs admin-only.
    called.length = 0;
    const supportRes = await app.get("/user/sections", support, {
      userId: customer.id,
    });
    expect(supportRes.status).toBe(200);
    expect(supportRes.body.sections.map((s: any) => s.id)).toEqual([
      "support-visible",
    ]);
    expect(called).toEqual(["support-visible"]);

    // Direct request by id gives identical 404 for unknown and disallowed sections.
    called.length = 0;
    const forbiddenById = await app.get("/user/sections", support, {
      userId: customer.id,
      id: "admin-only",
    });
    const unknownById = await app.get("/user/sections", support, {
      userId: customer.id,
      id: "does-not-exist",
    });
    expect(forbiddenById.status).toBe(404);
    expect(unknownById.status).toBe(404);
    expect(forbiddenById.body).toEqual(unknownById.body);
    expect(forbiddenById.body.code).toBe("SECTION_NOT_FOUND");
    expect(called).toEqual([]);

    // Missing target returns 404 USER_NOT_FOUND / ORGANIZATION_NOT_FOUND.
    const missingUser = await app.get("/user/sections", app.admin, {
      userId: "no-such-user",
    });
    expect(missingUser.status).toBe(404);
    expect(missingUser.body.code).toBe("USER_NOT_FOUND");

    const missingOrg = await app.get("/organization/sections", app.admin, {
      organizationId: "no-such-org",
    });
    expect(missingOrg.status).toBe(404);
    expect(missingOrg.body.code).toBe("ORGANIZATION_NOT_FOUND");
  });

  it("lets adminUserIds view all sections even when roles is empty", async () => {
    const adminUserIds: string[] = [];
    const app = await setup({
      admin: {
        adminUserIds,
      },
      dashboard: {
        sections: [
          userSection({
            id: "vip",
            label: "VIP",
            roles: [],
            load: () => ({ fields: [{ label: "Level", value: "Gold" }] }),
          }),
        ],
      },
    });
    const target = await app.signUp("target");
    adminUserIds.push(app.admin.id);

    const session = await app.get("/session", app.admin);
    expect(session.body.sections.hasUser).toBe(true);
    const res = await app.get("/user/sections", app.admin, {
      userId: target.id,
    });
    expect(res.status).toBe(200);
    expect(res.body.sections[0].fields).toEqual([
      { label: "Level", value: "Gold" },
    ]);
  });

  it("blocks role assignment escalation via protectHigherRoles while allowing read-only viewing", async () => {
    const app = await setup({
      admin: {
        roles,
        adminRoles: ["admin", "support", "billing"],
      },
      dashboard: {
        sections: [
          userSection({
            id: "billing-only",
            label: "Billing only",
            roles: ["admin", "billing"],
            load: () => ({ fields: [{ label: "MRR", value: "$500" }] }),
          }),
          userSection({
            id: "shared-notes",
            label: "Shared notes",
            roles: ["admin", "support", "billing"],
            load: () => ({ fields: [{ label: "Note", value: "vip" }] }),
          }),
        ],
      },
    });

    const support = await app.signUp("support", "support");
    const target = await app.signUp("target");

    // Support cannot assign the "billing" role because billing has a section power support lacks.
    const supportSession = await app.get("/session", support);
    expect(supportSession.body.userRoles).not.toContain("billing");
    const escalate = await app.request("POST", "/admin/set-role", {
      user: support,
      data: { userId: target.id, role: "billing" },
    });
    expect(escalate.status).toBe(403);

    // Support CAN still view shared-notes on a higher-role admin user (read-only).
    const readHigher = await app.get("/user/sections", support, {
      userId: app.admin.id,
    });
    expect(readHigher.status).toBe(200);
    expect(readHigher.body.sections.map((s: any) => s.id)).toEqual([
      "shared-notes",
    ]);
  });

  it("sanitizes cells, strips extra keys, downgrades organization links without org plugin, and caps large outputs", async () => {
    const { logs, logger } = createTestLogger();
    const app = await setup({
      organization: false,
      auth: { logger },
      dashboard: {
        sections: [
          userSection({
            id: "cells",
            label: "Cells",
            columns: {
              text: "Text",
              num: "Num",
              bool: "Bool",
              big: "Big",
              date: "Date",
              userLink: "User",
              orgLink: "Org",
              extLink: "Ext",
              appLink: "App",
              constructor: "Constructor",
              ["__proto__"]: "Proto",
            },
            load: (): SectionResult => {
              const row1: Record<string, any> = {
                text: "2026-01-31T10:00:00.000Z",
                num: 42.5,
                bool: true,
                big: 9007199254740993n,
                date: new Date("2026-01-31T10:00:00.000Z"),
                userLink: {
                  text: "Alice",
                  userId: "u-1",
                  secret: "NEVER_LEAK",
                },
                orgLink: { text: "Acme", organizationId: "o-1" },
                extLink: {
                  text: "Stripe",
                  href: "https://dashboard.stripe.com",
                },
                appLink: { text: "Invoices", href: "/invoices/1" },
                secretColumn: "SECRET_ROW_KEY",
              };
              const row2: Record<string, any> = {
                text: "<b>Hi</b>",
                num: NaN,
                extLink: { text: "Evil", href: "javascript:alert(1)" },
                constructor: "OwnConstructor",
              };
              Object.defineProperty(row2, "__proto__", {
                value: "OwnProto",
                enumerable: true,
              });
              return {
                fields: [
                  { label: "Date text", value: "2026-01-31T10:00:00.000Z" },
                  { label: "HTML", value: "<b>Hi</b>" },
                  { label: "Date", value: new Date("2026-01-31T10:00:00.000Z") },
                  { label: "Org", value: { text: "Acme", organizationId: "o-1" } },
                  { label: "Bad link", value: { text: "Click", href: "javascript:alert(1)" } },
                ],
                rows: [row1, row2],
              };
            },
          }),
          userSection({
            id: "capped",
            label: "Capped",
            columns: { n: "N" },
            load: () => ({
              fields: Array.from({ length: 30 }, (_, i) => ({
                label: `Field ${i}`,
                value: i,
              })),
              rows: Array.from({ length: 120 }, (_, i) => ({ n: i })),
            }),
          }),
        ],
      },
    });

    const target = await app.signUp("target");
    const res = await app.get("/user/sections", app.admin, {
      userId: target.id,
    });
    expect(res.status).toBe(200);
    const rawJson = JSON.stringify(res.body);
    expect(rawJson).not.toContain("SECRET_ROW_KEY");
    expect(rawJson).not.toContain("NEVER_LEAK");
    expect(rawJson).not.toContain("javascript:");

    const cellsSection = res.body.sections[0];
    expect(cellsSection.fields).toEqual([
      { label: "Date text", value: "2026-01-31T10:00:00.000Z" },
      { label: "HTML", value: "<b>Hi</b>" },
      {
        label: "Date",
        value: { type: "date", value: "2026-01-31T10:00:00.000Z" },
      },
      // Downgraded to plain text because organization plugin is off.
      { label: "Org", value: "Acme" },
      // Unsafe link cleared to null.
      { label: "Bad link", value: null },
    ]);
    expect(cellsSection.rows[0]).toEqual({
      text: "2026-01-31T10:00:00.000Z",
      num: 42.5,
      bool: true,
      big: "9007199254740993",
      date: { type: "date", value: "2026-01-31T10:00:00.000Z" },
      userLink: { type: "user", text: "Alice", userId: "u-1" },
      orgLink: "Acme",
      extLink: {
        type: "link",
        text: "Stripe",
        href: "https://dashboard.stripe.com",
      },
      appLink: { type: "link", text: "Invoices", href: "/invoices/1" },
      constructor: null,
      ["__proto__"]: null,
    });
    expect(cellsSection.rows[1].text).toBe("<b>Hi</b>");
    expect(cellsSection.rows[1].num).toBeNull();
    expect(cellsSection.rows[1].extLink).toBeNull();
    expect(cellsSection.rows[1].constructor).toBe("OwnConstructor");
    expect(cellsSection.rows[1]["__proto__"]).toBe("OwnProto");

    const cappedSection = res.body.sections[1];
    expect(cappedSection.fields).toHaveLength(24);
    expect(cappedSection.rows).toHaveLength(100);

    const warnings = logs
      .filter((l) => l.level === "warn")
      .map((l) => String(l.args[0]));
    expect(
      warnings.some((msg) => msg.includes('user section "cells" field "Bad link"'))
    ).toBe(true);
    expect(
      warnings.some((msg) => msg.includes('user section "cells" column "extLink"'))
    ).toBe(true);
    expect(
      warnings.some((msg) => msg.includes("truncated to 24"))
    ).toBe(true);
    expect(
      warnings.some((msg) => msg.includes("truncated to 100"))
    ).toBe(true);
  });

  it("isolates errors per section, hides internal error details, and supports targeted single-section retry", async () => {
    const { logs, logger } = createTestLogger();
    let flakyAttempts = 0;

    const app = await setup({
      auth: { logger },
      dashboard: {
        auditLog: true,
        sections: [
          userSection({
            id: "expected-err",
            label: "Expected error",
            load: () => ({ error: "Billing is unavailable" }),
          }),
          userSection({
            id: "flaky",
            label: "Flaky",
            load: () => {
              flakyAttempts += 1;
              if (flakyAttempts === 1) {
                throw new Error("DB_PASSWORD=super-secret-leak");
              }
              return { fields: [{ label: "Recovered", value: true }] };
            },
          }),
          userSection({
            id: "getter-boom",
            label: "Getter boom",
            columns: { item: "Item" },
            load: () =>
              ({
                get rows() {
                  throw new Error("LAZY_GETTER_SECRET");
                },
              }) as any,
          }),
          userSection({
            id: "healthy",
            label: "Healthy",
            load: () => ({ fields: [{ label: "Status", value: "OK" }] }),
          }),
        ],
      },
    });

    const target = await app.signUp("target");
    const first = await app.get("/user/sections", app.admin, {
      userId: target.id,
    });
    expect(first.status).toBe(200);
    expect(JSON.stringify(first.body)).not.toContain("super-secret-leak");
    expect(JSON.stringify(first.body)).not.toContain("LAZY_GETTER_SECRET");
    expect(first.body.sections).toEqual([
      {
        id: "expected-err",
        label: "Expected error",
        description: null,
        error: "Billing is unavailable",
      },
      {
        id: "flaky",
        label: "Flaky",
        description: null,
        error: "Could not load this section",
      },
      {
        id: "getter-boom",
        label: "Getter boom",
        description: null,
        error: "Could not load this section",
      },
      {
        id: "healthy",
        label: "Healthy",
        description: null,
        empty: "No entries.",
        columns: [],
        fields: [{ label: "Status", value: "OK" }],
        rows: [],
      },
    ]);

    expect(
      logs.some(
        (l) =>
          l.level === "error" &&
          String(l.args[0]).includes('user section "flaky" failed')
      )
    ).toBe(true);

    // Targeted retry of only "flaky" succeeds on second attempt.
    const retry = await app.get("/user/sections", app.admin, {
      userId: target.id,
      id: "flaky",
    });
    expect(retry.status).toBe(200);
    expect(retry.body.sections).toEqual([
      {
        id: "flaky",
        label: "Flaky",
        description: null,
        empty: "No entries.",
        columns: [],
        fields: [{ label: "Recovered", value: true }],
        rows: [],
      },
    ]);

    // Section loads are not written to the audit log.
    const audit = await app.get("/audit-log", app.admin, {
      limit: 50,
      offset: 0,
    });
    expect(
      audit.body.entries.some((e: any) => String(e.action).includes("section"))
    ).toBe(false);
  });
});
