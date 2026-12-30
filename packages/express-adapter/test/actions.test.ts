import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { APIError } from "better-auth/api";
import { admin, organization } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";
import {
  adminDashboard,
  organizationAction,
  userAction,
  type ActionResult,
} from "../src/plugin/index.js";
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

describe("action definitions and startup validation", () => {
  it("exposes no actions and refuses runs when actions option is omitted", async () => {
    const app = await setup();
    expect((await app.get("/session", app.admin)).body.actions).toEqual({
      hasUser: false,
      hasOrganization: false,
    });
    expect(
      (await app.get("/user/actions", app.admin, { userId: app.owner.id })).body
    ).toEqual({ actions: [] });
    expect(
      (
        await app.get("/organization/actions", app.admin, {
          organizationId: app.org.id,
        })
      ).body
    ).toEqual({ actions: [] });
    const runUser = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "refund",
      input: {},
      runId: randomUUID(),
    });
    expect(runUser).toMatchObject({
      status: 404,
      body: { code: "ACTION_NOT_FOUND" },
    });
    const runOrg = await app.post("/organization/run-action", app.admin, {
      organizationId: app.org.id,
      action: "sync",
      input: {},
      runId: randomUUID(),
    });
    expect(runOrg).toMatchObject({
      status: 404,
      body: { code: "ACTION_NOT_FOUND" },
    });
  });

  it("rejects invalid action definitions at startup", () => {
    const noop = () => {};

    expect(() => adminDashboard({ actions: "bad" as never })).toThrow(
      /actions/
    );
    expect(() => adminDashboard({ actions: [null as never] })).toThrow(
      /userAction|organizationAction/
    );
    expect(() =>
      adminDashboard({
        actions: [{ target: "team", id: "a", label: "A", run: noop } as never],
      })
    ).toThrow(/userAction|organizationAction/);

    for (const badId of [
      "",
      "Refund",
      "refund_now",
      "a b",
      "-a",
      "a-",
      "a--b",
      "__proto__",
    ]) {
      expect(
        () =>
          adminDashboard({
            actions: [userAction({ id: badId, label: "Bad", run: noop })],
          }),
        badId
      ).toThrow(/lowercase letters, digits and dashes/);
    }

    expect(() =>
      adminDashboard({
        actions: [
          userAction({ id: "refund", label: "Refund 1", run: noop }),
          userAction({ id: "refund", label: "Refund 2", run: noop }),
        ],
      })
    ).toThrow(/refund/);

    expect(() =>
      adminDashboard({
        actions: [
          organizationAction({ id: "sync", label: "Sync 1", run: noop }),
          organizationAction({ id: "sync", label: "Sync 2", run: noop }),
        ],
      })
    ).toThrow(/sync/);

    // Same id across user and organization actions is allowed.
    expect(() =>
      adminDashboard({
        actions: [
          userAction({ id: "sync", label: "Sync user", run: noop }),
          organizationAction({ id: "sync", label: "Sync org", run: noop }),
        ],
      })
    ).not.toThrow();

    expect(() =>
      adminDashboard({
        actions: [userAction({ id: "refund", label: "   ", run: noop })],
      })
    ).toThrow(/refund/);

    expect(() =>
      adminDashboard({
        actions: [
          userAction({
            id: "refund",
            label: "Refund",
            roles: [""],
            run: noop,
          }),
        ],
      })
    ).toThrow(/refund/);

    expect(() =>
      adminDashboard({
        actions: [
          userAction({
            id: "refund",
            label: "Refund",
            run: "not-a-fn" as never,
          }),
        ],
      })
    ).toThrow(/refund/);

    for (const badType of [
      "json",
      "string[]",
      "number[]",
      "unknown",
      [],
      [""],
    ]) {
      expect(
        () =>
          adminDashboard({
            actions: [
              userAction({
                id: "refund",
                label: "Refund",
                fields: { bad: { type: badType as never } },
                run: noop,
              }),
            ],
          }),
        JSON.stringify(badType)
      ).toThrow(/unsupported type/);
    }

    expect(() =>
      adminDashboard({
        actions: [
          userAction({
            id: "refund",
            label: "Refund",
            fields: {
              amount: { type: "number", multiline: true as never },
            },
            run: noop,
          }),
        ],
      })
    ).toThrow(/multiline/);

    for (const reserved of [
      "action",
      "fields",
      "from",
      "to",
      "impersonatedBy",
    ]) {
      expect(
        () =>
          adminDashboard({
            actions: [
              userAction({
                id: "refund",
                label: "Refund",
                fields: { [reserved]: { type: "string", audit: true } },
                run: noop,
              }),
            ],
          }),
        reserved
      ).toThrow(new RegExp(`${reserved}.*reserved`));

      // Without audit: true these field names stay allowed.
      expect(
        () =>
          adminDashboard({
            actions: [
              userAction({
                id: "refund",
                label: "Refund",
                fields: { [reserved]: { type: "string" } },
                run: noop,
              }),
            ],
          }),
        `${reserved} without audit`
      ).not.toThrow();
    }
  });

  it("rejects unknown dashboard roles and organizationAction without the organization plugin", async () => {
    const noop = () => {};

    const missingOrgPlugin = createAuthForStartup([
      admin(),
      adminDashboard({
        actions: [
          organizationAction({ id: "sync-billing", label: "Sync", run: noop }),
        ],
      }),
    ]);
    await expect(missingOrgPlugin.$context).rejects.toThrow(
      /organization plugin/
    );

    const invalidRole = createAuthForStartup([
      admin({ roles, adminRoles: ["admin", "support"] }),
      adminDashboard({
        actions: [
          userAction({
            id: "refund",
            label: "Refund",
            roles: ["admin", "user"],
            run: noop,
          }),
        ],
      }),
    ]);
    await expect(invalidRole.$context).rejects.toThrow(
      /action "refund".*role "user"/
    );

    // Default role ["admin"] is not rejected even when the app has no "admin" adminRole.
    const noAdminRole = createAuthForStartup([
      admin({
        roles: { ...roles, superadmin: adminAc },
        adminRoles: ["superadmin"],
      }),
      organization(),
      adminDashboard({
        actions: [
          userAction({ id: "refund", label: "Refund", run: noop }),
          organizationAction({ id: "sync", label: "Sync", run: noop }),
        ],
      }),
    ]);
    await expect(noAdminRole.$context).resolves.toBeDefined();
  });

  it("works in an app without the organization plugin when only user actions are configured", async () => {
    const run = vi.fn(async (): Promise<ActionResult> => ({ message: "Sent" }));
    const app = await setup({
      organization: false,
      dashboard: {
        actions: [
          userAction({
            id: "welcome",
            label: "Resend welcome",
            run,
          }),
        ],
      },
    });
    expect((await app.get("/session", app.admin)).body.actions).toEqual({
      hasUser: true,
      hasOrganization: false,
    });
    const list = await app.get("/user/actions", app.admin, {
      userId: app.owner.id,
    });
    expect(list.status).toBe(200);
    expect(list.body.actions).toHaveLength(1);

    const executed = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "welcome",
      input: {},
      runId: randomUUID(),
    });
    expect(executed).toMatchObject({ status: 200, body: { message: "Sent" } });
    expect(run).toHaveBeenCalledOnce();

    expect(
      (
        await app.get("/organization/actions", app.admin, {
          organizationId: "any",
        })
      ).body.code
    ).toBe("ORGANIZATION_PLUGIN_DISABLED");
    expect(
      (
        await app.post("/organization/run-action", app.admin, {
          organizationId: "any",
          action: "welcome",
          input: {},
          runId: randomUUID(),
        })
      ).body.code
    ).toBe("ORGANIZATION_PLUGIN_DISABLED");
  });
});

describe("roles, adminUserIds, protected users, and role assignment", () => {
  it("enforces action roles, returns identical 404 for unknown and disallowed actions, and never calls app functions", async () => {
    const adminAvailable = vi.fn(() => true);
    const adminRun = vi.fn(
      async (): Promise<ActionResult> => ({
        message: "Refunded",
      })
    );
    const supportRun = vi.fn(
      async (): Promise<ActionResult> => ({
        message: "Emailed",
      })
    );
    const orgRun = vi.fn(
      async (): Promise<ActionResult> => ({
        message: "Synced",
      })
    );

    const app = await setup({
      admin: adminOptions,
      dashboard: {
        actions: [
          userAction({
            id: "refund",
            label: "Refund",
            isAvailable: adminAvailable,
            run: adminRun,
          }),
          userAction({
            id: "welcome",
            label: "Send welcome",
            roles: ["admin", "support"],
            run: supportRun,
          }),
          organizationAction({
            id: "sync",
            label: "Sync billing",
            roles: ["auditor"],
            run: orgRun,
          }),
        ],
      },
    });
    const support = await app.signUp("support", "support");
    const auditor = await app.signUp("auditor", "auditor");

    expect((await app.get("/session", app.admin)).body.actions).toEqual({
      hasUser: true,
      hasOrganization: false,
    });
    expect((await app.get("/session", support)).body.actions).toEqual({
      hasUser: true,
      hasOrganization: false,
    });
    // Auditor has no user:list, and has org action even without organizationManagerRoles.
    expect((await app.get("/session", auditor)).body.actions).toEqual({
      hasUser: false,
      hasOrganization: true,
    });

    const supportList = await app.get("/user/actions", support, {
      userId: app.owner.id,
    });
    expect(supportList.body.actions.map((a: any) => a.id)).toEqual(["welcome"]);
    expect(adminAvailable).not.toHaveBeenCalled();

    // Disallowed action and unknown action return the exact identical response.
    const disallowed = await app.post("/user/run-action", support, {
      userId: app.owner.id,
      action: "refund",
      input: {},
      runId: randomUUID(),
    });
    const unknown = await app.post("/user/run-action", support, {
      userId: app.owner.id,
      action: "does-not-exist",
      input: {},
      runId: randomUUID(),
    });
    expect(disallowed.status).toBe(404);
    expect(disallowed.body).toEqual(unknown.body);
    expect(disallowed.body.code).toBe("ACTION_NOT_FOUND");
    expect(adminAvailable).not.toHaveBeenCalled();
    expect(adminRun).not.toHaveBeenCalled();

    // Organization action does not require organizationManagerRoles or user:list.
    const orgList = await app.get("/organization/actions", auditor, {
      organizationId: app.org.id,
    });
    expect(orgList.body.actions.map((a: any) => a.id)).toEqual(["sync"]);
    const orgRan = await app.post("/organization/run-action", auditor, {
      organizationId: app.org.id,
      action: "sync",
      input: {},
      runId: randomUUID(),
    });
    expect(orgRan).toMatchObject({ status: 200, body: { message: "Synced" } });
    expect(orgRun).toHaveBeenCalledOnce();

    // Admin cannot run org action restricted to ["auditor"]; same 404 as unknown.
    const adminOrgDenied = await app.post(
      "/organization/run-action",
      app.admin,
      {
        organizationId: app.org.id,
        action: "sync",
        input: {},
        runId: randomUUID(),
      }
    );
    const adminOrgUnknown = await app.post(
      "/organization/run-action",
      app.admin,
      {
        organizationId: app.org.id,
        action: "missing",
        input: {},
        runId: randomUUID(),
      }
    );
    expect(adminOrgDenied.status).toBe(404);
    expect(adminOrgDenied.body).toEqual(adminOrgUnknown.body);
    expect(orgRun).toHaveBeenCalledOnce();

    // Missing target with disallowed role still returns ACTION_NOT_FOUND (role before target).
    const disallowedMissingTarget = await app.post(
      "/user/run-action",
      support,
      {
        userId: "missing-user",
        action: "refund",
        input: {},
        runId: randomUUID(),
      }
    );
    expect(disallowedMissingTarget).toMatchObject({
      status: 404,
      body: { code: "ACTION_NOT_FOUND" },
    });
    expect(adminAvailable).not.toHaveBeenCalled();
    expect(adminRun).not.toHaveBeenCalled();

    const orgDisallowedMissingTarget = await app.post(
      "/organization/run-action",
      app.admin,
      {
        organizationId: "missing-org",
        action: "sync",
        input: {},
        runId: randomUUID(),
      }
    );
    expect(orgDisallowedMissingTarget).toMatchObject({
      status: 404,
      body: { code: "ACTION_NOT_FOUND" },
    });

    // Auditor without user:list cannot list or run user actions.
    expect(
      (await app.get("/user/actions", auditor, { userId: app.owner.id })).status
    ).toBe(403);
    expect(
      (
        await app.post("/user/run-action", auditor, {
          userId: app.owner.id,
          action: "welcome",
          input: {},
          runId: randomUUID(),
        })
      ).status
    ).toBe(403);
    expect(supportRun).not.toHaveBeenCalled();
  });

  it("lets adminUserIds run every action even when roles is empty or default role is absent", async () => {
    const adminUserIds: string[] = [];
    const userRun = vi.fn(
      async (): Promise<ActionResult> => ({
        message: "User ok",
      })
    );
    const orgRun = vi.fn(
      async (): Promise<ActionResult> => ({
        message: "Org ok",
      })
    );
    const app = await setup({
      admin: {
        roles: { ...roles, superadmin: adminAc },
        adminRoles: ["superadmin"],
        adminUserIds,
      },
      dashboard: {
        actions: [
          userAction({ id: "default-role", label: "Default", run: userRun }),
          organizationAction({
            id: "owner-only",
            label: "Owner only",
            roles: [],
            run: orgRun,
          }),
        ],
      },
    });
    const superadmin = await app.signUp("super", "superadmin");
    const rootUser = await app.signUp("root", "user");
    adminUserIds.push(rootUser.id);

    // Superadmin cannot run default ["admin"] action because their role is "superadmin".
    expect((await app.get("/session", superadmin)).body.actions).toEqual({
      hasUser: false,
      hasOrganization: false,
    });
    expect(
      (
        await app.post("/user/run-action", superadmin, {
          userId: app.owner.id,
          action: "default-role",
          input: {},
          runId: randomUUID(),
        })
      ).status
    ).toBe(404);

    // adminUserIds user can run both.
    expect((await app.get("/session", rootUser)).body.actions).toEqual({
      hasUser: true,
      hasOrganization: true,
    });
    expect(
      (
        await app.post("/user/run-action", rootUser, {
          userId: app.owner.id,
          action: "default-role",
          input: {},
          runId: randomUUID(),
        })
      ).body
    ).toEqual({ message: "User ok" });
    expect(
      (
        await app.post("/organization/run-action", rootUser, {
          organizationId: app.org.id,
          action: "owner-only",
          input: {},
          runId: randomUUID(),
        })
      ).body
    ).toEqual({ message: "Org ok" });
  });

  it("counts user and organization actions as role powers for higher-role protection and role assignment", async () => {
    const isAvailable = vi.fn(() => true);
    const run = vi.fn(async (): Promise<ActionResult> => ({ message: "Done" }));

    for (const action of [
      userAction({
        id: "refund",
        label: "Refund",
        roles: ["admin", "billing"],
        run,
      }),
      organizationAction({
        id: "sync-org",
        label: "Sync org",
        roles: ["admin", "billing"],
        run,
      }),
    ]) {
      isAvailable.mockClear();
      run.mockClear();
      const app = await setup({
        admin: adminOptions,
        dashboard: {
          actions: [
            action,
            userAction({
              id: "note",
              label: "Note",
              roles: ["admin", "support", "billing"],
              isAvailable,
              run,
            }),
          ],
        },
      });
      const support = await app.signUp("support", "support");
      const billing = await app.signUp("billing", "billing");

      // Support cannot assign the billing role (which has an action support lacks).
      expect((await app.get("/session", support)).body.userRoles).not.toContain(
        "billing"
      );
      expect(
        (
          await app.request("POST", "/admin/set-role", {
            user: support,
            data: { userId: support.id, role: "billing" },
          })
        ).body.code
      ).toBe("ROLE_NOT_ASSIGNABLE");
      expect(
        (
          await app.request("POST", "/admin/update-user", {
            user: support,
            data: { userId: app.owner.id, data: { role: "billing" } },
          })
        ).body.code
      ).toBe("ROLE_NOT_ASSIGNABLE");
      expect(
        (
          await app.request("POST", "/admin/create-user", {
            user: support,
            data: {
              email: "new-billing@example.com",
              name: "B",
              password: "password-123",
              role: "billing",
            },
          })
        ).body.code
      ).toBe("ROLE_NOT_ASSIGNABLE");

      // Billing user is protected from support everywhere, including user actions.
      expect(
        (await app.get("/user/summary", support, { userId: billing.id })).body
          .isProtected
      ).toBe(true);
      expect(
        (await app.get("/user/actions", support, { userId: billing.id })).body
      ).toEqual({ actions: [] });
      expect(isAvailable).not.toHaveBeenCalled();

      const blockedRun = await app.post("/user/run-action", support, {
        userId: billing.id,
        action: "note",
        input: {},
        runId: randomUUID(),
      });
      expect(blockedRun).toMatchObject({
        status: 403,
        body: { code: "HIGHER_ROLE_PROTECTED" },
      });
      expect(isAvailable).not.toHaveBeenCalled();
      expect(run).not.toHaveBeenCalled();

      expect(
        (
          await app.request("POST", "/admin/ban-user", {
            user: support,
            data: { userId: billing.id },
          })
        ).body.code
      ).toBe("HIGHER_ROLE_PROTECTED");

      // Billing has a superset of support's powers, so billing can run actions on support.
      const allowedRun = await app.post("/user/run-action", billing, {
        userId: support.id,
        action: "note",
        input: {},
        runId: randomUUID(),
      });
      expect(allowedRun.status).toBe(200);
      expect(run).toHaveBeenCalledOnce();
    }
  });

  it("skips higher-role protection when protectHigherRoles is false", async () => {
    const run = vi.fn(async (): Promise<ActionResult> => ({ message: "Ran" }));
    const app = await setup({
      admin: adminOptions,
      dashboard: {
        protectHigherRoles: false,
        actions: [
          userAction({
            id: "note",
            label: "Note",
            roles: ["admin", "support"],
            run,
          }),
          userAction({
            id: "refund",
            label: "Refund",
            roles: ["admin", "billing"],
            run,
          }),
        ],
      },
    });
    const support = await app.signUp("support", "support");
    const billing = await app.signUp("billing", "billing");

    expect((await app.get("/session", support)).body.userRoles).toContain(
      "billing"
    );
    const list = await app.get("/user/actions", support, {
      userId: billing.id,
    });
    expect(list.body.actions.map((a: any) => a.id)).toEqual(["note"]);
    const ran = await app.post("/user/run-action", support, {
      userId: billing.id,
      action: "note",
      input: {},
      runId: randomUUID(),
    });
    expect(ran.status).toBe(200);
    expect(run).toHaveBeenCalledOnce();
  });
});

describe("availability, check order, fields, results, errors, and runId", () => {
  it("checks availability on list and run, hides throwing checks, and enforces check order", async () => {
    let available = true;
    const errors: unknown[] = [];
    const refundRun = vi.fn(
      async (): Promise<ActionResult> => ({
        message: "Refunded",
      })
    );
    const brokenRun = vi.fn(
      async (): Promise<ActionResult> => ({
        message: "Never",
      })
    );
    const targetAvailable = vi.fn(() => available);

    const app = await setup({
      auth: {
        logger: {
          log(level, ...args) {
            if (level === "error") errors.push(args);
          },
        },
        user: {
          additionalFields: {
            stripeCustomerId: { type: "string", required: false },
          },
        },
      },
      dashboard: {
        actions: [
          userAction({
            id: "refund",
            label: "Refund",
            description: "Refund last payment",
            destructive: true,
            fields: {
              amount: { type: "number" },
            },
            isAvailable: ({ user }) =>
              Boolean(user.stripeCustomerId) && targetAvailable(),
            run: refundRun,
          }),
          userAction({
            id: "broken",
            label: "Broken check",
            isAvailable: async () => {
              throw new Error("stripe-secret-timeout");
            },
            run: brokenRun,
          }),
          userAction({
            id: "always",
            label: "Always available",
            run: async () => {},
          }),
        ],
      },
    });

    // Without stripeCustomerId, refund is hidden; broken throws and is hidden; always still shows.
    const before = await app.get("/user/actions", app.admin, {
      userId: app.owner.id,
    });
    expect(before.status).toBe(200);
    expect(before.body.actions.map((a: any) => a.id)).toEqual(["always"]);
    expect(JSON.stringify(before.body)).not.toContain("stripe-secret-timeout");
    expect(errors.length).toBeGreaterThan(0);

    // Give user a stripeCustomerId; refund appears with serialized metadata.
    await app.query(
      'update "user" set "stripeCustomerId" = ? where id = ?',
      "cus_123",
      app.owner.id
    );
    const listed = await app.get("/user/actions", app.admin, {
      userId: app.owner.id,
    });
    expect(listed.body.actions).toEqual([
      {
        id: "refund",
        label: "Refund",
        description: "Refund last payment",
        isDestructive: true,
        fields: [
          {
            name: "amount",
            label: "Amount",
            description: null,
            type: "number",
            options: null,
            isRequired: true,
            isMultiline: false,
          },
        ],
      },
      {
        id: "always",
        label: "Always available",
        description: null,
        isDestructive: false,
        fields: [],
      },
    ]);

    // Missing target: checked before isAvailable.
    targetAvailable.mockClear();
    const missingUser = await app.post("/user/run-action", app.admin, {
      userId: "nonexistent",
      action: "refund",
      input: {},
      runId: randomUUID(),
    });
    expect(missingUser).toMatchObject({
      status: 404,
      body: { code: "USER_NOT_FOUND" },
    });
    expect(targetAvailable).not.toHaveBeenCalled();
    expect(refundRun).not.toHaveBeenCalled();

    // Becomes unavailable after page opened: checked before input validation.
    available = false;
    const unavailable = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "refund",
      input: { amount: "not-a-number" },
      runId: randomUUID(),
    });
    expect(unavailable).toMatchObject({
      status: 400,
      body: { code: "ACTION_UNAVAILABLE" },
    });
    expect(refundRun).not.toHaveBeenCalled();

    // Throwing isAvailable on run refuses without leaking the error.
    const brokenAttempt = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "broken",
      input: {},
      runId: randomUUID(),
    });
    expect(brokenAttempt).toMatchObject({
      status: 400,
      body: { code: "ACTION_UNAVAILABLE" },
    });
    expect(JSON.stringify(brokenAttempt.body)).not.toContain(
      "stripe-secret-timeout"
    );
    expect(brokenRun).not.toHaveBeenCalled();
  });

  it("checks organization availability, fresh DB rows, missing targets, and errors", async () => {
    let available = true;
    const errors: unknown[] = [];
    const orgRun = vi.fn(
      async ({
        organization: org,
        admin,
        runId,
        context,
      }): Promise<ActionResult> => {
        expect(admin.id).toBeTruthy();
        expect(context.adapter).toBeDefined();
        return { message: `${org.name}:${String(org.plan ?? "")}:${runId}` };
      }
    );
    const brokenOrgRun = vi.fn(
      async (): Promise<ActionResult> => ({
        message: "Never",
      })
    );

    const app = await setup({
      auth: {
        logger: {
          log(level, ...args) {
            if (level === "error") errors.push(args);
          },
        },
      },
      organization: {
        schema: {
          organization: {
            additionalFields: {
              plan: { type: "string", required: false },
            },
          },
        },
      },
      dashboard: {
        actions: [
          organizationAction({
            id: "sync-org",
            label: "Sync org",
            isAvailable: ({ organization: org }) =>
              Boolean(org.plan) && available,
            run: orgRun,
          }),
          organizationAction({
            id: "broken-org",
            label: "Broken org",
            isAvailable: () => {
              throw new Error("org-secret-check-error");
            },
            run: brokenOrgRun,
          }),
        ],
      },
    });

    // Missing org -> 404 ORGANIZATION_NOT_FOUND before isAvailable.
    expect(
      (
        await app.post("/organization/run-action", app.admin, {
          organizationId: "missing-org",
          action: "sync-org",
          input: {},
          runId: randomUUID(),
        })
      ).body.code
    ).toBe("ORGANIZATION_NOT_FOUND");

    // Without plan, sync-org is hidden; broken-org throws and is hidden & logged.
    const emptyList = await app.get("/organization/actions", app.admin, {
      organizationId: app.org.id,
    });
    expect(emptyList).toMatchObject({ status: 200, body: { actions: [] } });
    expect(errors.length).toBeGreaterThan(0);

    // Update org row in DB -> fresh row seen by isAvailable and run.
    await app.query(
      "update organization set plan = ? where id = ?",
      "enterprise",
      app.org.id
    );
    const list = await app.get("/organization/actions", app.admin, {
      organizationId: app.org.id,
    });
    expect(list.body.actions.map((a: any) => a.id)).toEqual(["sync-org"]);

    const runId = randomUUID();
    const ran = await app.post("/organization/run-action", app.admin, {
      organizationId: app.org.id,
      action: "sync-org",
      input: {},
      runId,
    });
    expect(ran).toMatchObject({
      status: 200,
      body: { message: `Acme:enterprise:${runId}` },
    });

    // Becomes unavailable after listing -> 400 ACTION_UNAVAILABLE, run not called again.
    available = false;
    const unavail = await app.post("/organization/run-action", app.admin, {
      organizationId: app.org.id,
      action: "sync-org",
      input: {},
      runId: randomUUID(),
    });
    expect(unavail).toMatchObject({
      status: 400,
      body: { code: "ACTION_UNAVAILABLE" },
    });
    expect(orgRun).toHaveBeenCalledOnce();
    expect(brokenOrgRun).not.toHaveBeenCalled();
  });

  it("validates every field type, validators, optional nulls, unknown fields, and prototype keys", async () => {
    const received: any[] = [];
    const asyncValidator = {
      "~standard": {
        version: 1 as const,
        vendor: "test",
        validate: async (value: unknown) => {
          await Promise.resolve();
          if (typeof value === "string" && value.startsWith("OK-")) {
            return { value: value.trim() };
          }
          return { issues: [{ message: "Code must start with OK-" }] };
        },
      },
    };

    const app = await setup({
      dashboard: {
        actions: [
          userAction({
            id: "full",
            label: "Full form",
            fields: {
              title: { type: "string" },
              amount: {
                type: "number",
                label: "Refund amount",
                description: "In USD",
                validator: {
                  input: z.number().positive("Amount must be positive"),
                },
              },
              note: {
                type: "string",
                multiline: true,
                required: false,
              },
              notifyUser: { type: "boolean" },
              expiresAt: { type: "date" },
              reason: {
                type: ["duplicate", "fraud", "other"],
                required: false,
              },
              refCode: {
                type: "string",
                required: false,
                validator: { input: asyncValidator },
              },
            },
            run: async ({
              input,
              user,
              admin,
              runId,
              context,
            }): Promise<ActionResult> => {
              received.push({
                input,
                userId: user.id,
                admin,
                runId,
                hasAdapter: Boolean(context.adapter),
              });
              return { message: "Saved" };
            },
          }),
        ],
      },
    });

    const list = await app.get("/user/actions", app.admin, {
      userId: app.owner.id,
    });
    expect(list.body.actions[0].fields).toEqual([
      {
        name: "title",
        label: "Title",
        description: null,
        type: "string",
        options: null,
        isRequired: true,
        isMultiline: false,
      },
      {
        name: "amount",
        label: "Refund amount",
        description: "In USD",
        type: "number",
        options: null,
        isRequired: true,
        isMultiline: false,
      },
      {
        name: "note",
        label: "Note",
        description: null,
        type: "string",
        options: null,
        isRequired: false,
        isMultiline: true,
      },
      {
        name: "notifyUser",
        label: "Notify user",
        description: null,
        type: "boolean",
        options: null,
        isRequired: true,
        isMultiline: false,
      },
      {
        name: "expiresAt",
        label: "Expires at",
        description: null,
        type: "date",
        options: null,
        isRequired: true,
        isMultiline: false,
      },
      {
        name: "reason",
        label: "Reason",
        description: null,
        type: "select",
        options: ["duplicate", "fraud", "other"],
        isRequired: false,
        isMultiline: false,
      },
      {
        name: "refCode",
        label: "Ref code",
        description: null,
        type: "string",
        options: null,
        isRequired: false,
        isMultiline: false,
      },
    ]);

    const baseValid = {
      title: "Full refund",
      amount: 25.5,
      notifyUser: true,
      expiresAt: "2026-06-15T12:30:00.000Z",
    };

    // Wrong types and validator failures.
    const invalidInputs: [Record<string, unknown>, string, string][] = [
      [{ ...baseValid, amount: "25" }, "FIELD_INVALID", "amount"],
      [
        { ...baseValid, amount: -5 },
        "FIELD_INVALID",
        "Amount must be positive",
      ],
      [{ ...baseValid, note: 123 }, "FIELD_INVALID", "note"],
      [{ ...baseValid, notifyUser: "true" }, "FIELD_INVALID", "notifyUser"],
      [
        { ...baseValid, expiresAt: "2026-02-30T00:00:00.000Z" },
        "FIELD_INVALID",
        "expiresAt",
      ],
      [{ ...baseValid, reason: "invalid" }, "FIELD_INVALID", "reason"],
      [
        { ...baseValid, refCode: "BAD" },
        "FIELD_INVALID",
        "Code must start with OK-",
      ],
      [
        {
          title: baseValid.title,
          notifyUser: true,
          expiresAt: baseValid.expiresAt,
        },
        "FIELD_REQUIRED",
        "amount",
      ],
      [{ ...baseValid, amount: null }, "FIELD_REQUIRED", "amount"],
      [{ ...baseValid, extra: "nope" }, "FIELD_UNKNOWN", "extra"],
      [{ ...baseValid, constructor: "nope" }, "FIELD_UNKNOWN", "constructor"],
      [{ ...baseValid, toString: "nope" }, "FIELD_UNKNOWN", "toString"],
    ];

    for (const [input, code, fragment] of invalidInputs) {
      const res = await app.post("/user/run-action", app.admin, {
        userId: app.owner.id,
        action: "full",
        input,
        runId: randomUUID(),
      });
      expect(res.status, JSON.stringify(input)).toBe(400);
      expect(res.body.code, JSON.stringify(input)).toBe(code);
      expect(res.body.message, JSON.stringify(input)).toContain(fragment);
    }

    // Prototype keys as action id or as raw JSON __proto__ field key.
    for (const unsafeAction of ["__proto__", "constructor", "toString"]) {
      const res = await app.post("/user/run-action", app.admin, {
        userId: app.owner.id,
        action: unsafeAction,
        input: {},
        runId: randomUUID(),
      });
      expect(res).toMatchObject({
        status: 404,
        body: { code: "ACTION_NOT_FOUND" },
      });
    }

    const rawProtoRes = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "full",
      input: JSON.parse(
        JSON.stringify(baseValid).replace(
          /\}$/,
          ',"__proto__":{"polluted":true}}'
        )
      ),
      runId: randomUUID(),
    });
    expect(rawProtoRes).toMatchObject({
      status: 400,
      body: { code: "FIELD_UNKNOWN" },
    });
    expect(received).toHaveLength(0);

    // Required string refuses "", optional string turns "" into null.
    const emptyRequired = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "full",
      input: { ...baseValid, title: "" },
      runId: randomUUID(),
    });
    expect(emptyRequired).toMatchObject({
      status: 400,
      body: { code: "FIELD_REQUIRED" },
    });
    expect(emptyRequired.body.message).toContain("title");
    expect(received).toHaveLength(0);

    // Valid call with optional fields omitted or "" -> null, date parsed to Date, validator output used.
    const runId = randomUUID();
    const ok = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "full",
      input: { ...baseValid, note: "", refCode: "OK-42  " },
      runId,
    });
    expect(ok).toMatchObject({ status: 200, body: { message: "Saved" } });
    expect(received).toHaveLength(1);
    expect(received[0].input).toEqual({
      title: "Full refund",
      amount: 25.5,
      note: null,
      notifyUser: true,
      expiresAt: new Date("2026-06-15T12:30:00.000Z"),
      reason: null,
      refCode: "OK-42",
    });
    expect(received[0].admin).toEqual({
      id: app.admin.id,
      name: "admin",
      email: app.admin.email,
      role: "admin",
    });
    expect(received[0].runId).toBe(runId);
    expect(received[0].hasAdapter).toBe(true);
  });

  it("handles void, message, { error }, thrown errors including APIError, fresh DB reads, and runId", async () => {
    const errors: unknown[] = [];
    const seenRunIds: string[] = [];
    const seenNames: string[] = [];

    const app = await setup({
      auth: {
        logger: {
          log(level, ...args) {
            if (level === "error") errors.push(args);
          },
        },
      },
      dashboard: {
        actions: [
          userAction({
            id: "silent",
            label: "Silent",
            run: async ({ user, runId }): Promise<ActionResult> => {
              seenRunIds.push(runId);
              seenNames.push(user.name);
            },
          }),
          userAction({
            id: "refused",
            label: "Refused",
            run: async (): Promise<ActionResult> => ({
              error: "This user has no payment to refund",
            }),
          }),
          userAction({
            id: "crash",
            label: "Crash",
            run: async (): Promise<ActionResult> => {
              throw new Error("secret-db-password-leak");
            },
          }),
          userAction({
            id: "api-crash",
            label: "API crash",
            run: async (): Promise<ActionResult> => {
              throw new APIError("FORBIDDEN", {
                code: "INTERNAL_SECRET_CODE",
                message: "internal-api-secret",
              });
            },
          }),
        ],
      },
    });

    // Invalid runId rejected and run not called.
    for (const badRunId of [undefined, "", "not-a-uuid", "12345"]) {
      const res = await app.post("/user/run-action", app.admin, {
        userId: app.owner.id,
        action: "silent",
        input: {},
        ...(badRunId !== undefined && { runId: badRunId }),
      });
      expect(res.status, String(badRunId)).toBe(400);
    }
    expect(seenRunIds).toHaveLength(0);

    // Void return -> { message: null }, same runId preserved on retry, fresh DB row read.
    const sameRunId = randomUUID();
    const first = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "silent",
      runId: sameRunId,
    });
    expect(first).toMatchObject({ status: 200, body: { message: null } });

    await app.query(
      'update "user" set name = ? where id = ?',
      "Renamed Owner",
      app.owner.id
    );
    const retry = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "silent",
      runId: sameRunId,
    });
    expect(retry.status).toBe(200);
    expect(seenRunIds).toEqual([sameRunId, sameRunId]);
    expect(seenNames).toEqual(["owner", "Renamed Owner"]);

    // Expected { error } -> 400 ACTION_REFUSED with exact message.
    const refused = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "refused",
      input: {},
      runId: randomUUID(),
    });
    expect(refused).toMatchObject({
      status: 400,
      body: {
        code: "ACTION_REFUSED",
        message: "This user has no payment to refund",
      },
    });

    // Thrown Error -> 500 ACTION_FAILED, real error only in server log.
    errors.length = 0;
    const crashed = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "crash",
      input: {},
      runId: randomUUID(),
    });
    expect(crashed).toMatchObject({
      status: 500,
      body: { code: "ACTION_FAILED", message: "The action failed" },
    });
    expect(JSON.stringify(crashed.body)).not.toContain(
      "secret-db-password-leak"
    );
    expect(errors.length).toBe(1);

    // Thrown Better Auth APIError -> ALSO 500 ACTION_FAILED without leaking code or message.
    errors.length = 0;
    const apiCrashed = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "api-crash",
      input: {},
      runId: randomUUID(),
    });
    expect(apiCrashed).toMatchObject({
      status: 500,
      body: { code: "ACTION_FAILED", message: "The action failed" },
    });
    expect(JSON.stringify(apiCrashed.body)).not.toContain(
      "INTERNAL_SECRET_CODE"
    );
    expect(JSON.stringify(apiCrashed.body)).not.toContain(
      "internal-api-secret"
    );
    expect(errors.length).toBe(1);
  });

  it("handles every kind of { error } return value and records audit status", async () => {
    const errors: unknown[] = [];
    const results: Record<string, unknown> = {
      undef: { error: undefined },
      undefWithMsg: { error: undefined, message: "Still ok" },
      nullVal: { error: null },
      falseVal: { error: false, message: "False is ok" },
      text: { error: "Card declined" },
      blankText: { error: "   " },
      errInstance: { error: new Error("secret-error-instance") },
      sdkObject: {
        error: { code: "stripe_err", secret: "secret-sdk-payload" },
      },
      trueVal: { error: true },
      zeroVal: { error: 0 },
      numberVal: { error: 42 },
    };

    const app = await setup({
      auth: {
        logger: {
          log(level, ...args) {
            if (level === "error") errors.push(args);
          },
        },
      },
      dashboard: {
        auditLog: true,
        actions: [
          userAction({
            id: "error-shapes",
            label: "Error shapes",
            fields: {
              kind: {
                type: [
                  "undef",
                  "undefWithMsg",
                  "nullVal",
                  "falseVal",
                  "text",
                  "blankText",
                  "errInstance",
                  "sdkObject",
                  "trueVal",
                  "zeroVal",
                  "numberVal",
                ],
                audit: true,
              },
            },
            run: async ({ input }) => results[input.kind] as ActionResult,
          }),
        ],
      },
    });

    // undefined, null, false mean no error -> 200 success, nothing logged.
    for (const [kind, expectedMessage] of [
      ["undef", null],
      ["undefWithMsg", "Still ok"],
      ["nullVal", null],
      ["falseVal", "False is ok"],
    ] as const) {
      errors.length = 0;
      const res = await app.post("/user/run-action", app.admin, {
        userId: app.owner.id,
        action: "error-shapes",
        input: { kind },
        runId: randomUUID(),
      });
      expect(res, kind).toMatchObject({
        status: 200,
        body: { message: expectedMessage },
      });
      expect(errors, kind).toHaveLength(0);
    }

    // String error -> 400 ACTION_REFUSED as before, nothing logged to logger.error.
    errors.length = 0;
    const textRes = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "error-shapes",
      input: { kind: "text" },
      runId: randomUUID(),
    });
    expect(textRes).toMatchObject({
      status: 400,
      body: { code: "ACTION_REFUSED", message: "Card declined" },
    });
    expect(errors).toHaveLength(0);

    const blankRes = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "error-shapes",
      input: { kind: "blankText" },
      runId: randomUUID(),
    });
    expect(blankRes).toMatchObject({
      status: 400,
      body: { code: "ACTION_REFUSED", message: "The action was refused" },
    });
    expect(errors).toHaveLength(0);

    // Non-string, non-(undefined|null|false) error -> logged & 500 ACTION_FAILED without content.
    for (const kind of [
      "errInstance",
      "sdkObject",
      "trueVal",
      "zeroVal",
      "numberVal",
    ]) {
      errors.length = 0;
      const res = await app.post("/user/run-action", app.admin, {
        userId: app.owner.id,
        action: "error-shapes",
        input: { kind },
        runId: randomUUID(),
      });
      expect(res, kind).toMatchObject({
        status: 500,
        body: { code: "ACTION_FAILED", message: "The action failed" },
      });
      const serialized = JSON.stringify(res.body);
      expect(serialized, kind).not.toContain("secret-error-instance");
      expect(serialized, kind).not.toContain("secret-sdk-payload");
      expect(serialized, kind).not.toContain("stripe_err");
      expect(errors, kind).toHaveLength(1);
    }

    const log = await app.get("/audit-log", app.admin);
    expect(log.status).toBe(200);
    const byKind = new Map(
      log.body.entries.map((entry: any) => [entry.details.kind, entry])
    );
    for (const kind of ["undef", "undefWithMsg", "nullVal", "falseVal"]) {
      expect(byKind.get(kind), kind).toMatchObject({
        action: "user.run-action",
        status: "success",
      });
    }
    for (const kind of ["text", "blankText"]) {
      expect(byKind.get(kind), kind).toMatchObject({
        action: "user.run-action",
        status: "failed",
        errorCode: "ACTION_REFUSED",
      });
    }
    for (const kind of [
      "errInstance",
      "sdkObject",
      "trueVal",
      "zeroVal",
      "numberVal",
    ]) {
      expect(byKind.get(kind), kind).toMatchObject({
        action: "user.run-action",
        status: "failed",
        errorCode: "ACTION_FAILED",
      });
    }
    expect(JSON.stringify(log.body.entries)).not.toContain(
      "secret-error-instance"
    );
    expect(JSON.stringify(log.body.entries)).not.toContain(
      "secret-sdk-payload"
    );
  });

  it("passes parsed organization metadata to isAvailable and run, including null and invalid JSON", async () => {
    const seenInList: unknown[] = [];
    const seenInRun: unknown[] = [];

    const app = await setup({
      dashboard: {
        actions: [
          organizationAction({
            id: "inspect-meta",
            label: "Inspect metadata",
            isAvailable: ({ organization: org }) => {
              seenInList.push(org.metadata);
              return true;
            },
            run: async ({ organization: org }): Promise<ActionResult> => {
              seenInRun.push(org.metadata);
              return {
                message: String(org.metadata?.stripeCustomerId ?? "none"),
              };
            },
          }),
          organizationAction({
            id: "stripe-only",
            label: "Stripe only",
            isAvailable: ({ organization: org }) =>
              Boolean(org.metadata?.stripeCustomerId),
            run: async (): Promise<ActionResult> => ({ message: "ok" }),
          }),
        ],
      },
    });

    // 1. Metadata is null in DB.
    await app.query(
      "update organization set metadata = ? where id = ?",
      null,
      app.org.id
    );
    const nullList = await app.get("/organization/actions", app.admin, {
      organizationId: app.org.id,
    });
    expect(nullList.body.actions.map((a: any) => a.id)).toEqual([
      "inspect-meta",
    ]);
    const nullRun = await app.post("/organization/run-action", app.admin, {
      organizationId: app.org.id,
      action: "inspect-meta",
      input: {},
      runId: randomUUID(),
    });
    expect(nullRun).toMatchObject({ status: 200, body: { message: "none" } });

    // 2. Metadata is valid JSON text in DB.
    await app.query(
      "update organization set metadata = ? where id = ?",
      JSON.stringify({ stripeCustomerId: "cus_org_123", tier: 2 }),
      app.org.id
    );
    const validList = await app.get("/organization/actions", app.admin, {
      organizationId: app.org.id,
    });
    expect(validList.body.actions.map((a: any) => a.id)).toEqual([
      "inspect-meta",
      "stripe-only",
    ]);
    const validRun = await app.post("/organization/run-action", app.admin, {
      organizationId: app.org.id,
      action: "inspect-meta",
      input: {},
      runId: randomUUID(),
    });
    expect(validRun).toMatchObject({
      status: 200,
      body: { message: "cus_org_123" },
    });

    // 3. Metadata is invalid JSON text in DB -> arrives as null.
    await app.query(
      "update organization set metadata = ? where id = ?",
      "{not-valid-json",
      app.org.id
    );
    const badList = await app.get("/organization/actions", app.admin, {
      organizationId: app.org.id,
    });
    expect(badList.body.actions.map((a: any) => a.id)).toEqual([
      "inspect-meta",
    ]);
    const badRun = await app.post("/organization/run-action", app.admin, {
      organizationId: app.org.id,
      action: "inspect-meta",
      input: {},
      runId: randomUUID(),
    });
    expect(badRun).toMatchObject({ status: 200, body: { message: "none" } });

    // Each scenario invoked isAvailable twice (list + run) and run once.
    expect(seenInList).toEqual([
      null,
      null,
      { stripeCustomerId: "cus_org_123", tier: 2 },
      { stripeCustomerId: "cus_org_123", tier: 2 },
      null,
      null,
    ]);
    expect(seenInRun).toEqual([
      null,
      { stripeCustomerId: "cus_org_123", tier: 2 },
      null,
    ]);
  });
});

describe("audit log for custom actions", () => {
  it("records user and organization runs with audited values only, and logs refused and failed runs safely", async () => {
    const app = await setup({
      admin: adminOptions,
      auth: {
        logger: { log() {} },
      },
      dashboard: {
        auditLog: true,
        actions: [
          userAction({
            id: "refund",
            label: "Refund",
            fields: {
              amount: { type: "number", audit: true },
              notify: { type: "boolean", audit: true, required: false },
              note: { type: "string", required: false },
              reason: { type: ["duplicate", "fraud"], required: false },
            },
            run: async ({ input }): Promise<ActionResult> => {
              if (input.amount === 999) {
                return { error: "Card 4242 declined for private reason" };
              }
              if (input.amount === 888) {
                throw new Error("stripe-internal-error-xyz");
              }
              return { message: `Refunded $${input.amount}` };
            },
          }),
          organizationAction({
            id: "set-plan",
            label: "Set plan",
            roles: ["admin", "support"],
            fields: {
              plan: { type: ["free", "pro"], audit: true },
              startsAt: { type: "date", audit: true, required: false },
              internalNote: { type: "string", required: false },
            },
            run: async (): Promise<ActionResult> => ({ message: "Updated" }),
          }),
        ],
      },
    });
    const support = await app.signUp("support", "support");

    // 1. Successful user action: audited amount & notify:false recorded, note name only, empty reason omitted.
    const ok = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "refund",
      input: {
        amount: 20,
        notify: false,
        note: "PRIVATE-NOTE-VALUE",
        reason: null,
      },
      runId: randomUUID(),
      extraBodyField: "DO-NOT-COPY",
    });
    expect(ok.status).toBe(200);

    // 2. Successful organization action with audited select & date fields.
    const orgOk = await app.post("/organization/run-action", support, {
      organizationId: app.org.id,
      action: "set-plan",
      input: {
        plan: "pro",
        startsAt: "2026-07-01T00:00:00.000Z",
        internalNote: "PRIVATE-ORG-NOTE",
      },
      runId: randomUUID(),
    });
    expect(orgOk.status).toBe(200);

    // 3. Refused run (role without permission) with unknown input key never copied.
    const denied = await app.post("/user/run-action", support, {
      userId: app.owner.id,
      action: "refund",
      input: { amount: 10, note: "DENIED-NOTE", secretExtra: "NEVER-AUDIT" },
      runId: randomUUID(),
    });
    expect(denied.status).toBe(404);

    // 4. Action returns { error }: recorded as failed without error text.
    const refused = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "refund",
      input: { amount: 999 },
      runId: randomUUID(),
    });
    expect(refused.status).toBe(400);

    // 5. Action throws: recorded as failed without error text.
    const failed = await app.post("/user/run-action", app.admin, {
      userId: app.owner.id,
      action: "refund",
      input: { amount: 888 },
      runId: randomUUID(),
    });
    expect(failed.status).toBe(500);

    // 6. Refused run due to higher-role protection.
    const protectedRun = await app.post("/user/run-action", support, {
      userId: app.admin.id,
      action: "refund",
      input: { amount: 5 },
      runId: randomUUID(),
    });
    expect(protectedRun.status).toBe(403);

    const log = await app.get("/audit-log", app.admin);
    expect(log.status).toBe(200);
    const serialized = JSON.stringify(log.body.entries);
    expect(serialized).not.toContain("PRIVATE-NOTE-VALUE");
    expect(serialized).not.toContain("PRIVATE-ORG-NOTE");
    expect(serialized).not.toContain("DENIED-NOTE");
    expect(serialized).not.toContain("NEVER-AUDIT");
    expect(serialized).not.toContain("secretExtra");
    expect(serialized).not.toContain("DO-NOT-COPY");
    expect(serialized).not.toContain("Card 4242 declined");
    expect(serialized).not.toContain("stripe-internal-error-xyz");

    const entries = [...log.body.entries].reverse();
    expect(entries).toMatchObject([
      {
        action: "user.run-action",
        status: "success",
        actorId: app.admin.id,
        targetType: "user",
        targetId: app.owner.id,
        targetLabel: app.owner.email,
        details: {
          action: "refund",
          amount: 20,
          notify: false,
          fields: ["note"],
        },
      },
      {
        action: "organization.run-action",
        status: "success",
        actorId: support.id,
        targetType: "organization",
        targetId: app.org.id,
        targetLabel: app.org.name,
        details: {
          action: "set-plan",
          plan: "pro",
          startsAt: "2026-07-01T00:00:00.000Z",
          fields: ["internalNote"],
        },
      },
      {
        action: "user.run-action",
        status: "failed",
        errorCode: "ACTION_NOT_FOUND",
        actorId: support.id,
        targetType: "user",
        targetId: app.owner.id,
        details: { action: "refund", amount: 10, fields: ["note"] },
      },
      {
        action: "user.run-action",
        status: "failed",
        errorCode: "ACTION_REFUSED",
        actorId: app.admin.id,
        targetType: "user",
        targetId: app.owner.id,
        details: { action: "refund", amount: 999 },
      },
      {
        action: "user.run-action",
        status: "failed",
        errorCode: "ACTION_FAILED",
        actorId: app.admin.id,
        targetType: "user",
        targetId: app.owner.id,
        details: { action: "refund", amount: 888 },
      },
      {
        action: "user.run-action",
        status: "failed",
        errorCode: "HIGHER_ROLE_PROTECTED",
        actorId: support.id,
        targetType: "user",
        targetId: app.admin.id,
        details: { action: "refund", amount: 5 },
      },
    ]);
  });
});
