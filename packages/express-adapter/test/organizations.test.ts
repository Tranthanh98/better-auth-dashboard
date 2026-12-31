import type { AuthContext } from "better-auth";
import type { Member } from "better-auth/plugins/organization";
import { describe, expect, it, vi } from "vitest";
import {
  replaceOwnerRole,
  restoreDemotedOwnerRole,
} from "../src/plugin/organization-store.js";
import { setup } from "./helpers.js";

describe("reading organizations", () => {
  it("shows organizations that Better Auth's own endpoints hide from the admin", async () => {
    const app = await setup();
    const builtIn = await app.request("GET", "/organization/list", { user: app.admin });
    expect(builtIn.body).toEqual([]);

    const list = await app.get("/organizations", app.admin);
    expect(list.status).toBe(200);
    expect(list.body.total).toBe(1);
    expect(list.body.organizations[0]).toMatchObject({ id: app.org.id, memberCount: 1 });
  });

  it("searches name and slug, sorts and paginates", async () => {
    const app = await setup();
    for (const name of ["Beta", "Gamma", "Alphabet"]) {
      await app.createOrganization(app.owner, name);
    }
    await app.query("update organization set slug = 'BET-1' where name = 'Gamma'");
    const query = { search: "bet", sortBy: "name", sortDirection: "asc", limit: 2 };
    const first = await app.get("/organizations", app.admin, query);
    const second = await app.get("/organizations", app.admin, { ...query, offset: 2 });
    expect(first.body.total).toBe(3);
    expect(first.body.organizations.map((o: any) => o.name)).toEqual(["Alphabet", "Beta"]);
    expect(second.body.organizations.map((o: any) => o.name)).toEqual(["Gamma"]);
    expect((await app.get("/organizations", app.admin, { limit: 101 })).status).toBe(400);
  });

  it("returns details and members without changing the active organization", async () => {
    const app = await setup();
    const own = await app.createOrganization(app.admin, "Own");
    const active = () =>
      app.query('select "activeOrganizationId" as id from session where "userId" = ?', app.admin.id);
    expect(await active()).toEqual([{ id: own.id }]);
    await app.query("update organization set metadata = ? where id = ?", '{"plan":"pro"}', app.org.id);

    const details = await app.get("/organization", app.admin, { organizationId: app.org.id });
    expect(details.body).toMatchObject({ name: "Acme", memberCount: 1, metadata: { plan: "pro" } });
    const members = await app.get("/organization/members", app.admin, { organizationId: app.org.id });
    expect(members.body.total).toBe(1);
    expect(members.body.members[0]).toMatchObject({
      role: "owner",
      user: { email: app.owner.email },
    });
    expect(await active()).toEqual([{ id: own.id }]);
  });

  it("returns 404 for an unknown organization", async () => {
    const app = await setup();
    for (const path of ["", "/members", "/invitations"]) {
      const response = await app.get(`/organization${path}`, app.admin, { organizationId: "nope" });
      expect(response.status).toBe(404);
    }
  });
});

describe("updating organizations", () => {
  it("updates an organization the admin does not belong to", async () => {
    const app = await setup();
    const response = await app.post("/organization/update", app.admin, {
      organizationId: app.org.id,
      data: { name: "New", metadata: { plan: "pro" } },
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ name: "New", slug: "acme", metadata: { plan: "pro" } });
    expect(await app.query("select name, metadata from organization")).toEqual([
      { name: "New", metadata: '{"plan":"pro"}' },
    ]);
  });

  it("rejects a taken slug, also when a hook chooses it", async () => {
    const app = await setup({
      organization: {
        organizationHooks: {
          beforeUpdateOrganization: async ({ organization }) =>
            organization.name === "Hook" ? { data: { slug: "taken" } } : undefined,
        },
      },
    });
    await app.createOrganization(app.owner, "Taken");
    for (const data of [{ slug: "taken" }, { name: "Hook" }]) {
      const response = await app.post("/organization/update", app.admin, {
        organizationId: app.org.id,
        data,
      });
      expect(response.body.code).toBe("ORGANIZATION_SLUG_ALREADY_TAKEN");
    }
    const same = await app.post("/organization/update", app.admin, {
      organizationId: app.org.id,
      data: { slug: "acme" },
    });
    expect(same.status).toBe(200);
  });

  it("runs hooks with the admin as the acting user", async () => {
    const before = vi.fn(async () => {});
    const after = vi.fn(async () => {});
    const app = await setup({
      organization: {
        organizationHooks: { beforeUpdateOrganization: before, afterUpdateOrganization: after },
      },
    });
    await app.post("/organization/update", app.admin, {
      organizationId: app.org.id,
      data: { name: "New" },
    });
    const actor = {
      user: expect.objectContaining({ id: app.admin.id }),
      member: expect.objectContaining({ userId: app.admin.id, role: "owner" }),
    };
    expect(before).toHaveBeenCalledWith(expect.objectContaining(actor));
    expect(after).toHaveBeenCalledWith(expect.objectContaining(actor));
  });
});

describe("deleting organizations", () => {
  it("removes members and invitations, and leaves other organizations alone", async () => {
    const after = vi.fn(async () => {});
    const app = await setup({
      organization: { organizationHooks: { afterDeleteOrganization: after } },
    });
    const other = await app.createOrganization(app.admin, "Other");
    for (const organizationId of [app.org.id, other.id]) {
      await app.post("/organization/invite", app.admin, {
        organizationId,
        email: "new@example.com",
        role: "member",
      });
    }
    const response = await app.post("/organization/delete", app.admin, {
      organizationId: app.org.id,
    });
    expect(response.status).toBe(200);
    expect(after).toHaveBeenCalledOnce();
    expect(await app.query("select id from organization")).toEqual([{ id: other.id }]);
    for (const table of ["member", "invitation"]) {
      expect(await app.query(`select "organizationId" from ${table}`)).toEqual([
        { organizationId: other.id },
      ]);
    }
  });

  it("clears the admin's active organization when it is deleted", async () => {
    const app = await setup();
    const own = await app.createOrganization(app.admin, "Own");
    await app.post("/organization/delete", app.admin, { organizationId: own.id });
    expect(
      await app.query('select "activeOrganizationId" as id from session where "userId" = ?', app.admin.id)
    ).toEqual([{ id: null }]);
  });

  it("keeps the organization when a hook throws or deletion is disabled", async () => {
    const hook = await setup({
      organization: {
        organizationHooks: {
          beforeDeleteOrganization: async () => {
            const { APIError } = await import("better-auth/api");
            throw new APIError("BAD_REQUEST", { message: "Unpaid invoices" });
          },
        },
      },
    });
    const disabled = await setup({ organization: { disableOrganizationDeletion: true } });
    const rejected = await hook.post("/organization/delete", hook.admin, {
      organizationId: hook.org.id,
    });
    expect(rejected.body.message).toBe("Unpaid invoices");
    const blocked = await disabled.post("/organization/delete", disabled.admin, {
      organizationId: disabled.org.id,
    });
    expect(blocked.body.code).toBe("ORGANIZATION_DELETION_DISABLED");
    for (const app of [hook, disabled]) {
      expect(await app.query("select id from organization")).toHaveLength(1);
      expect(await app.query("select id from member")).toHaveLength(1);
    }
  });
});

describe("managing members", () => {
  it("changes a role and runs the hooks", async () => {
    const after = vi.fn(async () => {});
    const app = await setup({
      organization: { organizationHooks: { afterUpdateMemberRole: after } },
    });
    const user = await app.signUp("user");
    const memberId = await app.addMember(app.org.id, user.id);
    const response = await app.post("/organization/update-member-role", app.admin, {
      organizationId: app.org.id,
      memberId,
      role: ["admin", "member"],
    });
    expect(response.body).toMatchObject({ role: "admin,member", user: { id: user.id } });
    expect(after).toHaveBeenCalledWith(expect.objectContaining({ previousRole: "member" }));
  });

  it("rejects unknown roles", async () => {
    const app = await setup();
    const user = await app.signUp("user");
    const memberId = await app.addMember(app.org.id, user.id);
    for (const role of ["nope", " , "]) {
      const response = await app.post("/organization/update-member-role", app.admin, {
        organizationId: app.org.id,
        memberId,
        role,
      });
      expect(response.body.code).toBe("ROLE_NOT_FOUND");
    }
  });

  it("protects the last owner, but not one of two", async () => {
    const app = await setup();
    const user = await app.signUp("user");
    const ownerMember = await app.memberId(app.org.id, app.owner.id);
    // Contains the word "owner" but is not the owner role.
    const other = await app.addMember(app.org.id, user.id, "co-owner");
    const demote = () =>
      app.post("/organization/update-member-role", app.admin, {
        organizationId: app.org.id,
        memberId: ownerMember,
        role: "member",
      });
    const remove = () =>
      app.post("/organization/remove-member", app.admin, {
        organizationId: app.org.id,
        memberId: ownerMember,
      });
    expect((await demote()).body.code).toBe("ORGANIZATION_NEEDS_OWNER");
    expect((await remove()).body.code).toBe("ORGANIZATION_NEEDS_OWNER");

    await app.query("update member set role = 'admin,owner' where id = ?", other);
    expect((await demote()).status).toBe(200);
  });

  it("protects the last owner when a hook changes the role", async () => {
    const app = await setup({
      organization: {
        organizationHooks: {
          beforeUpdateMemberRole: async () => ({ data: { role: "member" } }),
        },
      },
    });
    const response = await app.post("/organization/update-member-role", app.admin, {
      organizationId: app.org.id,
      memberId: await app.memberId(app.org.id, app.owner.id),
      role: "owner",
    });
    expect(response.body.code).toBe("ORGANIZATION_NEEDS_OWNER");
  });

  it("rejects a member of another organization", async () => {
    const app = await setup();
    const user = await app.signUp("user");
    const other = await app.createOrganization(app.owner, "Other");
    const memberId = await app.addMember(other.id, user.id);
    for (const [path, extra] of [
      ["/organization/remove-member", {}],
      ["/organization/update-member-role", { role: "admin" }],
    ] as const) {
      const response = await app.post(path, app.admin, {
        organizationId: app.org.id,
        memberId,
        ...extra,
      });
      expect(response.body.code).toBe("MEMBER_NOT_FOUND");
    }
    expect(await app.query("select role from member where id = ?", memberId)).toEqual([
      { role: "member" },
    ]);
  });

  it.each(["demote", "remove"])("keeps an owner when two admins %s different owners at once", async (action) => {
    const app = await setup();
    const user = await app.signUp("user");
    const members = [
      await app.memberId(app.org.id, app.owner.id),
      await app.addMember(app.org.id, user.id, "admin,owner"),
    ];
    const responses = await Promise.all(
      members.map((memberId) =>
        action === "demote"
          ? app.post("/organization/update-member-role", app.admin, { organizationId: app.org.id, memberId, role: "member" })
          : app.post("/organization/remove-member", app.admin, { organizationId: app.org.id, memberId })
      )
    );
    const refused = responses.filter(({ body }) => body.code === "ORGANIZATION_NEEDS_OWNER");
    expect(refused.length).toBeGreaterThan(0);
    // A refused member keeps every role.
    const rows = await app.query("select id, role from member where role like '%owner%'");
    expect(rows).toHaveLength(refused.length);
  });

  it("restores the role when the other owner leaves during a hook", async () => {
    let leave = async () => {};
    const app = await setup({
      organization: { organizationHooks: { beforeRemoveMember: () => leave() } },
    });
    const user = await app.signUp("user");
    const other = await app.addMember(app.org.id, user.id, "admin,owner");
    leave = async () => {
      await app.query("update member set role = 'member' where id <> ?", other);
    };
    const response = await app.post("/organization/remove-member", app.admin, { organizationId: app.org.id, memberId: other });
    expect(response.body.code).toBe("ORGANIZATION_NEEDS_OWNER");
    expect(await app.query("select role from member where id = ?", other)).toEqual([{ role: "admin,owner" }]);
  });

  it("preserves concurrent role updates when owner restoration runs", async () => {
    for (const [concurrentRole, expectedRole] of [
      ["admin,owner", "admin,owner"],
      ["admin", "admin,owner"],
    ] as const) {
      const members = new Map<string, Member>([
        ["a", { id: "a", organizationId: "org-1", userId: "u1", role: "owner", createdAt: new Date() }],
        ["b", { id: "b", organizationId: "org-1", userId: "u2", role: "owner", createdAt: new Date() }],
      ]);
      const matches = (row: Member, where: any[] = []) =>
        where.every(({ field, operator = "eq", value }) => {
          const current = String(row[field as keyof Member]);
          return operator === "contains" ? current.includes(String(value)) : current === String(value);
        });
      let injected = false;
      const adapter = {
        findOne: async ({ where }: any) => [...members.values()].find((row) => matches(row, where)) ?? null,
        findMany: async ({ where }: any) => {
          if (!injected) {
            injected = true;
            // Concurrent request updates A, and another demotes B.
            members.set("a", { ...members.get("a")!, role: concurrentRole });
            members.set("b", { ...members.get("b")!, role: "member" });
          }
          return [...members.values()].filter((row) => matches(row, where));
        },
        update: async ({ where, update }: any) => {
          const row = [...members.values()].find((item) => matches(item, where));
          if (!row) return null;
          const next = { ...row, ...update };
          members.set(row.id, next);
          return next;
        },
        updateMany: async ({ where, update }: any) => {
          let count = 0;
          for (const row of members.values()) {
            if (!matches(row, where)) continue;
            members.set(row.id, { ...row, ...update });
            count++;
          }
          return count;
        },
      };
      const context = { adapter } as unknown as AuthContext;
      await expect(
        replaceOwnerRole(context, {}, { ...members.get("a")! }, "member")
      ).rejects.toMatchObject({ body: { code: "ORGANIZATION_NEEDS_OWNER" } });
      expect(members.get("a")?.role).toBe(expectedRole);
    }
  });

  it("restores the owner role if membership deletion fails", async () => {
    let failDelete = false;
    const app = await setup({
      plugins: [
        {
          id: "fail-member-delete",
          init(ctx) {
            const original = ctx.adapter.transaction.bind(ctx.adapter);
            ctx.adapter.transaction = async (callback) =>
              original(async (trx) => {
                const result = await callback(trx);
                if (failDelete) {
                  failDelete = false;
                  throw new Error("simulated delete failure");
                }
                return result;
              });
          },
        },
      ],
    });
    const user = await app.signUp("user");
    const ownerMember = await app.memberId(app.org.id, app.owner.id);
    await app.addMember(app.org.id, user.id, "owner");

    failDelete = true;
    const response = await app.post("/organization/remove-member", app.admin, {
      organizationId: app.org.id,
      memberId: ownerMember,
    });
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(await app.query("select role from member where id = ?", ownerMember)).toEqual([
      { role: "owner" },
    ]);

    // Conditional restore never overwrites a newer role update.
    let updated: string | null = "admin";
    const context = {
      adapter: {
        updateMany: async ({ where, update }: any) => {
          const expected = where.find((item: any) => item.field === "role")?.value;
          if (updated !== expected) return 0;
          updated = update.role;
          return 1;
        },
      },
    } as unknown as AuthContext;
    await restoreDemotedOwnerRole(
      context,
      { id: ownerMember, organizationId: app.org.id, userId: app.owner.id, role: "owner", createdAt: new Date() },
      ""
    );
    expect(updated).toBe("admin");
  });

  it("frees team seats when a member is removed", async () => {
    const app = await setup({ organization: { teams: { enabled: true } } });
    const user = await app.signUp("user");
    const memberId = await app.addMember(app.org.id, user.id);
    const [team] = await app.query('select id from team where "organizationId" = ?', app.org.id);
    const added = await app.request("POST", "/organization/add-team-member", {
      user: app.owner,
      data: { teamId: team.id, userId: user.id, organizationId: app.org.id },
    });
    expect(added.status, JSON.stringify(added.body)).toBe(200);
    const seats = async () =>
      (await app.query('select "memberCount" as n from team where id = ?', team.id))[0].n;
    const before = await seats();

    const response = await app.post("/organization/remove-member", app.admin, {
      organizationId: app.org.id,
      memberId,
    });
    expect(response.status).toBe(200);
    expect(await seats()).toBe(before - 1);
    expect(await app.query('select id from "teamMember" where "userId" = ?', user.id)).toEqual([]);
    expect(await app.query("select id from member where id = ?", memberId)).toEqual([]);
  });
});

describe("managing invitations", () => {
  const invite = (app: Awaited<ReturnType<typeof setup>>, email: string, role = "member") =>
    app.post("/organization/invite", app.admin, { organizationId: app.org.id, email, role });

  it("creates an invitation the recipient can accept", async () => {
    const sendInvitationEmail = vi.fn(async () => {});
    const app = await setup({ organization: { sendInvitationEmail } });
    const user = await app.signUp("user");
    const invitation = await invite(app, "USER@example.com", "admin");
    expect(invitation.body).toMatchObject({ email: user.email, status: "pending" });
    expect(sendInvitationEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        id: invitation.body.id,
        inviter: expect.objectContaining({ user: expect.objectContaining({ id: app.admin.id }) }),
      }),
      expect.anything()
    );
    const accepted = await app.request("POST", "/organization/accept-invitation", {
      user,
      data: { invitationId: invitation.body.id },
    });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(await app.query('select role from member where "userId" = ?', user.id)).toEqual([
      { role: "admin" },
    ]);
  });

  it("rejects members, duplicates and unknown roles", async () => {
    const app = await setup();
    expect((await invite(app, app.owner.email)).body.code).toBe(
      "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION"
    );
    expect((await invite(app, "new@example.com", "nope")).body.code).toBe("ROLE_NOT_FOUND");
    expect((await invite(app, "new@example.com")).status).toBe(200);
    expect((await invite(app, "new@example.com")).body.code).toBe(
      "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION"
    );
  });

  it("replaces a pending invitation when configured, and enforces the limit", async () => {
    const app = await setup({
      organization: { cancelPendingInvitationsOnReInvite: true, invitationLimit: 1 },
    });
    await invite(app, "new@example.com");
    expect((await invite(app, "new@example.com")).status).toBe(200);
    expect(await app.query("select status from invitation order by status")).toEqual([
      { status: "canceled" },
      { status: "pending" },
    ]);
    expect((await invite(app, "other@example.com")).body.code).toBe("INVITATION_LIMIT_REACHED");
  });

  it("cancels only pending invitations of the given organization", async () => {
    const app = await setup();
    const other = await app.createOrganization(app.owner, "Other");
    const { body } = await invite(app, "new@example.com");
    const cancel = (organizationId: string) =>
      app.post("/organization/cancel-invitation", app.admin, {
        organizationId,
        invitationId: body.id,
      });
    expect((await cancel(other.id)).body.code).toBe("INVITATION_NOT_FOUND");
    expect((await cancel(app.org.id)).body.status).toBe("canceled");
    expect((await cancel(app.org.id)).body.code).toBe("INVITATION_NOT_FOUND");
  });

  it("hides invitation IDs from admins who cannot manage organizations", async () => {
    const app = await setup({ dashboard: { organizationManagerRoles: [] } });
    await app.addInvitation("secret", app.org.id, app.owner.id);
    const response = await app.get("/organization/invitations", app.admin, {
      organizationId: app.org.id,
      status: "pending",
    });
    expect(response.body.total).toBe(1);
    expect(response.body.invitations[0]).toMatchObject({ id: null, email: "x@example.com" });
  });
});
