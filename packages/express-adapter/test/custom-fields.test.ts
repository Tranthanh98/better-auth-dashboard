import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin, organization } from "better-auth/plugins";
import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { adminPanel } from "../src/plugin/index.js";
import { setup } from "./helpers.js";

const ac = createAccessControl(defaultStatements);
const roles = {
  admin: adminAc,
  user: userAc,
  viewer: ac.newRole({ user: ["list"], session: [] }),
  editor: ac.newRole({ user: ["list", "update"], session: [] }),
  creator: ac.newRole({ user: ["list", "create"], session: [] }),
};

describe("configuration and definitions", () => {
  it("exposes definitions without default values and hides returned: false fields", async () => {
    const app = await setup({
      auth: {
        user: {
          additionalFields: {
            company: { type: "string", required: false },
            plan: {
              type: ["free", "pro", "enterprise"],
              defaultValue: "free",
              input: false,
            },
            internalScore: { type: "number", input: false, required: false },
            bigCounter: { type: "number", bigint: true, required: false },
            secretToken: {
              type: "string",
              returned: false,
              required: false,
              defaultValue: "top-secret-default",
            },
          },
        },
      },
      organization: {
        schema: {
          organization: {
            additionalFields: {
              seats: { type: "number", defaultValue: 5, input: false },
              orgSecret: { type: "string", returned: false, required: false },
            },
          },
          member: {
            additionalFields: {
              department: { type: "string", required: false },
              memberSecret: {
                type: "string",
                returned: false,
                required: false,
              },
            },
          },
        },
      },
      dashboard: {
        editableFields: { user: ["plan"], organization: ["seats"] },
      },
    });

    await app.query(
      'update "user" set "secretToken" = ?, "bigCounter" = ? where id = ?',
      "hidden-user-secret",
      9007199254740993 as unknown as number,
      app.owner.id
    );
    await app.query(
      'update organization set "orgSecret" = ? where id = ?',
      "hidden-org-secret",
      app.org.id
    );
    const memberId = await app.memberId(app.org.id, app.owner.id);
    await app.query(
      'update member set "memberSecret" = ? where id = ?',
      "hidden-member-secret",
      memberId
    );

    const session = await app.get("/session", app.admin);
    expect(session.status).toBe(200);
    expect(session.body.customFields).toEqual({
      user: [
        {
          name: "company",
          type: "string",
          options: null,
          isRequired: false,
          hasDefault: false,
          isEditable: true,
        },
        {
          name: "plan",
          type: "select",
          options: ["free", "pro", "enterprise"],
          isRequired: true,
          hasDefault: true,
          isEditable: true,
        },
        {
          name: "internalScore",
          type: "number",
          options: null,
          isRequired: false,
          hasDefault: false,
          isEditable: false,
        },
        {
          name: "bigCounter",
          type: "number",
          options: null,
          isRequired: false,
          hasDefault: false,
          isEditable: false,
        },
      ],
      organization: [
        {
          name: "seats",
          type: "number",
          options: null,
          isRequired: true,
          hasDefault: true,
          isEditable: true,
        },
      ],
      member: [
        {
          name: "department",
          type: "string",
          options: null,
          isRequired: false,
          hasDefault: false,
          isEditable: true,
        },
      ],
      team: [],
    });
    expect(JSON.stringify(session.body)).not.toContain("secretToken");
    expect(JSON.stringify(session.body)).not.toContain("top-secret-default");
    expect(JSON.stringify(session.body)).not.toContain("orgSecret");
    expect(JSON.stringify(session.body)).not.toContain("memberSecret");

    const summary = await app.get("/user/summary", app.admin, {
      userId: app.owner.id,
    });
    expect(summary.body.customFields).toEqual({
      company: null,
      plan: "free",
      internalScore: null,
      bigCounter: expect.anything(),
    });
    expect(JSON.stringify(summary.body)).not.toContain("secretToken");
    expect(JSON.stringify(summary.body)).not.toContain("hidden-user-secret");

    const org = await app.get("/organization", app.admin, {
      organizationId: app.org.id,
    });
    expect(org.body.customFields).toEqual({ seats: 5 });
    expect(JSON.stringify(org.body)).not.toContain("orgSecret");
    expect(JSON.stringify(org.body)).not.toContain("hidden-org-secret");

    const members = await app.get("/organization/members", app.admin, {
      organizationId: app.org.id,
    });
    expect(members.body.members[0].customFields).toEqual({ department: null });
    expect(JSON.stringify(members.body)).not.toContain("memberSecret");
    expect(JSON.stringify(members.body)).not.toContain("hidden-member-secret");
  });

  it("stops at startup when editableFields has an unknown or hidden field", async () => {
    expect(() =>
      adminPanel({ editableFields: { user: "plan" } as never })
    ).toThrow(/^adminPanel: editableFields/);
    expect(() =>
      adminPanel({ editableFields: { invitation: ["a"] } as never })
    ).toThrow(/^adminPanel:.*unknown model/);

    const unknown = betterAuth({
      secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
      baseURL: "http://localhost:3000",
      database: memoryAdapter({}),
      plugins: [admin(), adminPanel({ editableFields: { user: ["ghost"] } })],
    });
    await expect(unknown.$context).rejects.toThrow(/^adminPanel:.*ghost/);

    const hidden = betterAuth({
      secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
      baseURL: "http://localhost:3000",
      database: memoryAdapter({}),
      user: {
        additionalFields: {
          secretKey: { type: "string", returned: false, required: false },
        },
      },
      plugins: [
        admin(),
        adminPanel({ editableFields: { user: ["secretKey"] } }),
      ],
    });
    await expect(hidden.$context).rejects.toThrow(/^adminPanel:.*secretKey/);
  });

  it("marks unknown field types as read-only", async () => {
    const app = await setup();
    const { getCustomFieldDefinitions, validateCustomFields } =
      await import("../src/plugin/custom-fields.js");
    const context = {
      options: {
        user: {
          additionalFields: {
            weird: { type: "custom-type" as never, required: false },
          },
        },
        plugins: [],
      },
    } as any;
    expect(getCustomFieldDefinitions(context, "user", undefined)).toEqual([
      {
        name: "weird",
        type: "unknown",
        options: null,
        isRequired: false,
        hasDefault: false,
        isEditable: false,
      },
    ]);
    await expect(
      validateCustomFields(context, "user", { weird: "x" }, undefined, {
        mode: "update",
      })
    ).rejects.toMatchObject({
      body: { code: "FIELD_NOT_EDITABLE" },
    });
    expect(app.admin.id).toBeTruthy();
  });
});

describe("types and validation", () => {
  it("validates and saves every field type and clears optional fields to null", async () => {
    const app = await setup({
      auth: {
        user: {
          additionalFields: {
            company: { type: "string", required: false },
            credits: { type: "number", required: false },
            vip: { type: "boolean", required: false },
            trialEndsAt: { type: "date", required: false },
            tier: { type: ["free", "pro"], required: false },
            tags: { type: "string[]", required: false },
            scores: { type: "number[]", required: false },
            meta: { type: "json", required: false },
          },
        },
      },
    });

    const invalidCases: [string, unknown][] = [
      ["company", 123],
      ["credits", "42"],
      ["credits", true],
      ["vip", "true"],
      ["vip", 1],
      ["trialEndsAt", "not-a-date"],
      ["trialEndsAt", "2026-02-30T00:00:00.000Z"],
      ["trialEndsAt", 1700000000000],
      ["tier", "enterprise"],
      ["tags", "a"],
      ["tags", ["a", 1]],
      ["scores", ["1"]],
      ["scores", [1, "2"]],
    ];
    for (const [name, value] of invalidCases) {
      const res = await app.post("/user/update-fields", app.admin, {
        userId: app.owner.id,
        fields: { [name]: value },
      });
      expect(res.status, `${name}=${JSON.stringify(value)}`).toBe(400);
      expect(res.body.code).toBe("FIELD_INVALID");
      expect(res.body.message).toContain(name);
    }

    const iso = "2026-06-15T12:30:00.000Z";
    const saved = await app.post("/user/update-fields", app.admin, {
      userId: app.owner.id,
      fields: {
        company: "Acme Corp",
        credits: 42,
        vip: true,
        trialEndsAt: iso,
        tier: "pro",
        tags: ["beta", "design"],
        scores: [10, 20.5],
        meta: { region: "eu", active: true, counts: [1, 2] },
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.body.customFields).toEqual({
      company: "Acme Corp",
      credits: 42,
      vip: true,
      trialEndsAt: iso,
      tier: "pro",
      tags: ["beta", "design"],
      scores: [10, 20.5],
      meta: { region: "eu", active: true, counts: [1, 2] },
    });

    const summary = await app.get("/user/summary", app.admin, {
      userId: app.owner.id,
    });
    expect(summary.body.customFields).toEqual(saved.body.customFields);

    const cleared = await app.post("/user/update-fields", app.admin, {
      userId: app.owner.id,
      fields: {
        company: null,
        credits: null,
        vip: null,
        trialEndsAt: null,
        tier: null,
        tags: null,
        scores: null,
        meta: null,
      },
    });
    expect(cleared.status).toBe(200);
    expect(cleared.body.customFields).toEqual({
      company: null,
      credits: null,
      vip: null,
      trialEndsAt: null,
      tier: null,
      tags: null,
      scores: null,
      meta: null,
    });
  });

  it("refuses unknown, hidden, read-only, and bigint fields with FIELD_NOT_EDITABLE", async () => {
    const app = await setup({
      auth: {
        user: {
          additionalFields: {
            plan: { type: "string", input: false, defaultValue: "free" },
            locked: { type: "string", input: false, required: false },
            secret: { type: "string", returned: false, required: false },
            big: { type: "number", bigint: true, required: false },
          },
        },
      },
      dashboard: { editableFields: { user: ["plan"] } },
    });

    for (const name of ["unknown", "locked", "secret", "big", "toString"]) {
      const res = await app.post("/user/update-fields", app.admin, {
        userId: app.owner.id,
        fields: { [name]: "x" },
      });
      expect(res.status, name).toBe(400);
      expect(res.body.code).toBe("FIELD_NOT_EDITABLE");
      expect(res.body.message).toContain(name);
    }

    const ok = await app.post("/user/update-fields", app.admin, {
      userId: app.owner.id,
      fields: { plan: "pro" },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.customFields.plan).toBe("pro");
  });

  it("runs sync and async validators, stores their result, and leaves transform to the adapter", async () => {
    const transformInput = vi.fn((value: any) =>
      typeof value === "string" ? value.toUpperCase() : value
    );
    const asyncSchema = {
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
      auth: {
        user: {
          additionalFields: {
            code: {
              type: "string",
              required: false,
              validator: { input: asyncSchema },
            },
            handle: {
              type: "string",
              required: false,
              validator: {
                input: z
                  .string()
                  .trim()
                  .min(3, "Handle must be at least 3 characters"),
              },
              transform: { input: transformInput },
            },
          },
        },
      },
    });

    const badAsync = await app.post("/user/update-fields", app.admin, {
      userId: app.owner.id,
      fields: { code: "NO-1" },
    });
    expect(badAsync).toMatchObject({
      status: 400,
      body: { code: "FIELD_INVALID", message: "Code must start with OK-" },
    });

    const badSync = await app.post("/user/update-fields", app.admin, {
      userId: app.owner.id,
      fields: { handle: "  a  " },
    });
    expect(badSync).toMatchObject({
      status: 400,
      body: {
        code: "FIELD_INVALID",
        message: "Handle must be at least 3 characters",
      },
    });

    transformInput.mockClear();
    const ok = await app.post("/user/update-fields", app.admin, {
      userId: app.owner.id,
      fields: { code: "OK-42  ", handle: "  alice  " },
    });
    expect(ok.status).toBe(200);
    expect(ok.body.customFields).toEqual({ code: "OK-42", handle: "ALICE" });
    expect(transformInput).toHaveBeenCalledTimes(1);
  });

  it("enforces required fields on update and create, and returns FIELDS_NOT_SAVED on unique violations", async () => {
    const errors: unknown[] = [];
    const app = await setup({
      signUpData: { company: "Initial" },
      auth: {
        logger: {
          log(level, ...args) {
            if (level === "error") errors.push(args);
          },
        },
        user: {
          additionalFields: {
            company: { type: "string", required: true },
            plan: { type: "string", required: true, defaultValue: "free" },
            badge: { type: "string", required: false, unique: true },
          },
        },
      },
    });

    // Empty null is refused on required fields.
    const clearRequired = await app.post("/user/update-fields", app.admin, {
      userId: app.owner.id,
      fields: { company: null },
    });
    expect(clearRequired).toMatchObject({
      status: 400,
      body: { code: "FIELD_REQUIRED" },
    });
    expect(clearRequired.body.message).toContain("company");

    // On create, missing required field without default is refused.
    const missingRequired = await app.post("/user/check-fields", app.admin, {
      fields: {},
    });
    expect(missingRequired).toMatchObject({
      status: 400,
      body: { code: "FIELD_REQUIRED" },
    });
    expect(missingRequired.body.message).toContain("company");

    // Defaulted required field may be omitted on create.
    const validCreate = await app.post("/user/check-fields", app.admin, {
      fields: { company: "Beta" },
    });
    expect(validCreate).toMatchObject({
      status: 200,
      body: { fields: { company: "Beta" } },
    });

    // Unique violation becomes FIELDS_NOT_SAVED (400) and logs the real error.
    expect(
      (
        await app.post("/user/update-fields", app.admin, {
          userId: app.owner.id,
          fields: { badge: "B-1" },
        })
      ).status
    ).toBe(200);
    const duplicate = await app.post("/user/update-fields", app.admin, {
      userId: app.admin.id,
      fields: { badge: "B-1" },
    });
    expect(duplicate).toMatchObject({
      status: 400,
      body: { code: "FIELDS_NOT_SAVED" },
    });
    expect(errors.length).toBeGreaterThan(0);
  });
});

describe("organizations, members, hooks, permissions, secondary storage and audit log", () => {
  it("updates organization and member fields, runs hooks, and logs field names without values", async () => {
    const before = vi.fn(async ({ organization }: any) => {
      if (organization.industry === "hook-override") {
        return { data: { industry: "Overridden" } };
      }
      return undefined;
    });
    const after = vi.fn(async () => {});
    const app = await setup({
      auth: {
        user: {
          additionalFields: {
            plan: { type: "string", input: false, defaultValue: "free" },
          },
        },
      },
      organization: {
        organizationHooks: {
          beforeUpdateOrganization: before,
          afterUpdateOrganization: after,
        },
        schema: {
          organization: {
            additionalFields: {
              industry: { type: "string", required: false },
              seats: { type: "number", input: false, defaultValue: 5 },
              lockedOrg: { type: "string", input: false, required: false },
            },
          },
          member: {
            additionalFields: {
              department: { type: "string", required: false },
              level: { type: "number", input: false, defaultValue: 1 },
            },
          },
        },
      },
      dashboard: {
        auditLog: true,
        editableFields: {
          user: ["plan"],
          organization: ["seats"],
          member: ["level"],
        },
      },
    });

    const userUpdate = await app.post("/user/update-fields", app.admin, {
      userId: app.owner.id,
      fields: { plan: "secret-plan-value" },
    });
    expect(userUpdate.status).toBe(200);

    const orgUpdate = await app.post("/organization/update", app.admin, {
      organizationId: app.org.id,
      data: {
        customFields: { industry: "hook-override", seats: 25 },
      },
    });
    expect(orgUpdate.status).toBe(200);
    expect(orgUpdate.body.customFields).toEqual({
      industry: "Overridden",
      seats: 25,
      lockedOrg: null,
    });
    expect(before).toHaveBeenCalledWith(
      expect.objectContaining({
        organization: expect.objectContaining({
          industry: "hook-override",
          seats: 25,
        }),
      })
    );
    expect(after).toHaveBeenCalledOnce();

    const memberId = await app.memberId(app.org.id, app.owner.id);
    const memberUpdate = await app.post(
      "/organization/update-member-fields",
      app.admin,
      {
        organizationId: app.org.id,
        memberId,
        fields: { department: "SecretDept", level: 4 },
      }
    );
    expect(memberUpdate.status).toBe(200);
    expect(memberUpdate.body.customFields).toEqual({
      department: "SecretDept",
      level: 4,
    });

    const log = await app.get("/audit-log", app.admin);
    const text = JSON.stringify(log.body.entries);
    expect(text).not.toContain("secret-plan-value");
    expect(text).not.toContain("hook-override");
    expect(text).not.toContain("SecretDept");

    const summary = log.body.entries.map((entry: any) => [
      entry.action,
      entry.status,
      entry.details,
    ]);
    expect(summary).toEqual(
      expect.arrayContaining([
        ["user.update", "success", { fields: ["plan"] }],
        ["organization.update", "success", { fields: ["industry", "seats"] }],
        [
          "organization.update-member",
          "success",
          { member: app.owner.email, fields: ["department", "level"] },
        ],
      ])
    );
  });

  it("checks permissions and protects higher roles", async () => {
    const app = await setup({
      admin: {
        roles,
        adminRoles: ["admin", "viewer", "editor", "creator"],
      },
      auth: {
        user: {
          additionalFields: { company: { type: "string", required: false } },
        },
      },
      organization: {
        schema: {
          member: {
            additionalFields: {
              department: { type: "string", required: false },
            },
          },
        },
      },
    });
    const viewer = await app.signUp("viewer", "viewer");
    const editor = await app.signUp("editor", "editor");
    const creator = await app.signUp("creator", "creator");
    const memberId = await app.memberId(app.org.id, app.owner.id);

    expect(
      (
        await app.post("/user/update-fields", viewer, {
          userId: app.owner.id,
          fields: { company: "X" },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await app.post("/user/update-fields", editor, {
          userId: app.admin.id,
          fields: { company: "X" },
        })
      ).body.code
    ).toBe("HIGHER_ROLE_PROTECTED");
    expect(
      (
        await app.post("/user/update-fields", editor, {
          userId: app.owner.id,
          fields: { company: "X" },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await app.post("/user/check-fields", editor, {
          fields: { company: "X" },
        })
      ).status
    ).toBe(403);
    expect(
      (
        await app.post("/user/check-fields", creator, {
          fields: { company: "X" },
        })
      ).status
    ).toBe(200);
    expect(
      (
        await app.post("/organization/update-member-fields", editor, {
          organizationId: app.org.id,
          memberId,
          fields: { department: "Sales" },
        })
      ).status
    ).toBe(403);
  });

  it("refreshes cached sessions in secondary storage when updating user fields", async () => {
    const store = new Map<string, string>();
    const app = await setup({
      auth: {
        user: {
          additionalFields: {
            plan: { type: "string", input: false, defaultValue: "free" },
          },
        },
      },
      dashboard: { editableFields: { user: ["plan"] } },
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

    expect(
      (await app.request("GET", "/get-session", { user: app.owner })).body.user
        .plan
    ).toBe("free");
    const updated = await app.post("/user/update-fields", app.admin, {
      userId: app.owner.id,
      fields: { plan: "pro" },
    });
    expect(updated.status).toBe(200);
    expect(
      (await app.request("GET", "/get-session", { user: app.owner })).body.user
        .plan
    ).toBe("pro");
  });

  it("checks organization fields before create and enforces manager permissions", async () => {
    const app = await setup({
      admin: { roles, adminRoles: ["admin", "viewer", "editor"] },
      organization: {
        schema: {
          organization: {
            additionalFields: {
              industry: {
                type: "string",
                required: true,
                validator: {
                  input: z
                    .string()
                    .trim()
                    .min(2, "Industry must be at least 2 characters"),
                },
              },
              seats: {
                type: "number",
                input: false,
                defaultValue: 5,
                validator: {
                  input: z.number().min(1, "Seats must be at least 1"),
                },
              },
              locked: { type: "string", input: false, required: false },
            },
          },
        },
      },
      organizationData: { industry: "Tech" },
      dashboard: { editableFields: { organization: ["seats"] } },
    });
    const editor = await app.signUp("editor", "editor");

    expect(
      (
        await app.post("/organization/check-fields", editor, {
          fields: { industry: "Health" },
        })
      ).status
    ).toBe(403);

    expect(
      await app.post("/organization/check-fields", app.admin, {
        fields: {},
      })
    ).toMatchObject({ status: 400, body: { code: "FIELD_REQUIRED" } });

    expect(
      await app.post("/organization/check-fields", app.admin, {
        fields: { industry: "Health", seats: 0 },
      })
    ).toMatchObject({
      status: 400,
      body: { code: "FIELD_INVALID", message: "Seats must be at least 1" },
    });

    expect(
      await app.post("/organization/check-fields", app.admin, {
        fields: { industry: "Health", locked: "x" },
      })
    ).toMatchObject({ status: 400, body: { code: "FIELD_NOT_EDITABLE" } });

    const valid = await app.post("/organization/check-fields", app.admin, {
      fields: { industry: "  Health  ", seats: 10 },
    });
    expect(valid).toMatchObject({
      status: 200,
      body: { fields: { industry: "Health", seats: 10 } },
    });

    const noOrg = await setup({ organization: false });
    expect(
      await noOrg.post("/organization/check-fields", noOrg.admin, {
        fields: {},
      })
    ).toMatchObject({
      status: 404,
      body: { code: "ORGANIZATION_PLUGIN_DISABLED" },
    });
  });

  it("only turns organization update DB errors into FIELDS_NOT_SAVED when custom fields are sent", async () => {
    let forceDbError = false;
    const app = await setup({
      auth: { logger: { disabled: true } },
      organization: {
        organizationHooks: {
          beforeUpdateOrganization: async () =>
            forceDbError
              ? { data: { slug: null as unknown as string } }
              : undefined,
        },
        schema: {
          organization: {
            additionalFields: {
              code: { type: "string", required: false, unique: true },
            },
          },
        },
      },
    });
    const other = await app.createOrganization(app.owner, "Beta");
    expect(
      (
        await app.post("/organization/update", app.admin, {
          organizationId: other.id,
          data: { customFields: { code: "UNIQUE-1" } },
        })
      ).status
    ).toBe(200);

    // Duplicate unique custom field becomes 400 FIELDS_NOT_SAVED.
    const dup = await app.post("/organization/update", app.admin, {
      organizationId: app.org.id,
      data: { customFields: { code: "UNIQUE-1" } },
    });
    expect(dup).toMatchObject({
      status: 400,
      body: { code: "FIELDS_NOT_SAVED" },
    });

    // A DB error while renaming without custom fields must NOT become 400 FIELDS_NOT_SAVED.
    forceDbError = true;
    const rename = await app.post("/organization/update", app.admin, {
      organizationId: app.org.id,
      data: { name: "Renamed" },
    });
    expect(rename.status).toBe(500);
    expect(rename.body?.code).not.toBe("FIELDS_NOT_SAVED");
  });

  it("refuses organization creation with a clear message for required date or input:false fields without a default", async () => {
    const withDate = await setup({
      organization: false,
      plugins: [
        organization({
          schema: {
            organization: {
              additionalFields: {
                launchedAt: { type: "date", required: true },
              },
            },
          },
        }),
      ],
    });
    // Better Auth's /organization/create rejects ISO strings and omitted required dates.
    const directDate = await withDate.request("POST", "/organization/create", {
      user: withDate.admin,
      data: {
        name: "DateOrg",
        slug: "date-org",
        launchedAt: "2026-06-15T12:00:00.000Z",
      },
    });
    expect(directDate.status).toBe(400);
    expect(await withDate.query("select id from organization")).toHaveLength(0);

    const checkDate = await withDate.post(
      "/organization/check-fields",
      withDate.admin,
      { fields: { launchedAt: "2026-06-15T12:00:00.000Z" } }
    );
    expect(checkDate).toMatchObject({
      status: 400,
      body: { code: "FIELD_UNSUPPORTED_ON_CREATE" },
    });
    expect(checkDate.body.message).toContain("launchedAt");
    expect(await withDate.query("select id from organization")).toHaveLength(0);

    const withInputFalse = await setup({
      auth: { logger: { disabled: true } },
      organization: false,
      plugins: [
        organization({
          schema: {
            organization: {
              additionalFields: {
                code: { type: "string", required: true, input: false },
              },
            },
          },
        }),
      ],
      dashboard: { editableFields: { organization: ["code"] } },
    });
    // Better Auth's /organization/create ignores input:false and hits NOT NULL.
    const directInputFalse = await withInputFalse.request(
      "POST",
      "/organization/create",
      {
        user: withInputFalse.admin,
        data: { name: "CodeOrg", slug: "code-org", code: "ABC" },
      }
    );
    expect(directInputFalse.status).toBe(500);
    expect(
      await withInputFalse.query("select id from organization")
    ).toHaveLength(0);

    const checkInputFalse = await withInputFalse.post(
      "/organization/check-fields",
      withInputFalse.admin,
      { fields: { code: "ABC" } }
    );
    expect(checkInputFalse).toMatchObject({
      status: 400,
      body: { code: "FIELD_UNSUPPORTED_ON_CREATE" },
    });
    expect(checkInputFalse.body.message).toContain("code");
    expect(
      await withInputFalse.query("select id from organization")
    ).toHaveLength(0);
  });
});
