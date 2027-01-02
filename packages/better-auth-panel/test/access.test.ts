import { apiKey } from "@better-auth/api-key";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { createAccessControl } from "better-auth/plugins/access";
import {
  adminAc,
  defaultStatements,
  userAc,
} from "better-auth/plugins/admin/access";
import { describe, expect, it } from "vitest";
import { adminPanel } from "../src/plugin/index.js";
import { setup } from "./helpers.js";

const ac = createAccessControl(defaultStatements);
const roles = {
  admin: adminAc,
  user: userAc,
  superadmin: adminAc,
  support: ac.newRole({ user: ["list"], session: [] }),
};

/** These serve the static UI and contain no user data. */
const publicEndpoints = ["dashboardPage", "dashboardRoute"];

/** For signed-in users who are not admins yet. See first-admin.test.ts. */
const setupEndpoints = [
  "dashboardGetSetup",
  "dashboardCreateSetupCode",
  "dashboardCompleteSetup",
];

/** Valid input for every data endpoint. A new endpoint must be added here. */
const endpoints: Record<
  string,
  { write: boolean; supportStatus?: number; data: Record<string, any> }
> = {
  // Reading the log needs a role that a limited admin does not have by default.
  dashboardListAuditLog: { write: true, data: {} },
  dashboardExportAuditLog: { write: true, data: {} },
  dashboardGetSession: { write: false, data: {} },
  dashboardListUsers: { write: false, data: {} },
  dashboardExportUsers: { write: false, data: {} },
  dashboardGetUserSummary: { write: false, data: { userId: "x" } },
  dashboardDisableUserTwoFactor: { write: true, data: { userId: "x" } },
  dashboardUnlockUserTwoFactor: { write: true, data: { userId: "x" } },
  dashboardDeleteUserPasskey: {
    write: true,
    data: { userId: "x", passkeyId: "x" },
  },
  dashboardListUserApiKeys: { write: false, data: { userId: "x" } },
  dashboardDisableUserApiKey: {
    write: true,
    data: { userId: "x", keyId: "x" },
  },
  dashboardEnableUserApiKey: { write: true, data: { userId: "x", keyId: "x" } },
  dashboardDeleteUserApiKey: { write: true, data: { userId: "x", keyId: "x" } },
  dashboardUpdateUserFields: { write: true, data: { userId: "x", fields: {} } },
  dashboardCheckUserFields: { write: true, data: { fields: {} } },
  dashboardListUserActions: { write: false, data: {} },
  dashboardRunUserAction: {
    write: true,
    supportStatus: 404,
    data: {
      action: "refund",
      input: {},
      runId: "550e8400-e29b-41d4-a716-446655440000",
    },
  },
  dashboardListOrganizationActions: { write: false, data: {} },
  dashboardRunOrganizationAction: {
    write: true,
    supportStatus: 404,
    data: {
      action: "sync",
      input: {},
      runId: "550e8400-e29b-41d4-a716-446655440000",
    },
  },
  dashboardListUserSections: { write: false, data: {} },
  dashboardListOrganizationSections: { write: false, data: {} },
  dashboardGetOverview: { write: false, data: {} },
  dashboardGetAttention: { write: false, data: {} },
  dashboardGetAnalytics: { write: false, data: {} },
  dashboardGetPage: {
    write: false,
    supportStatus: 404,
    data: { id: "payments" },
  },
  dashboardRunPageAction: {
    write: true,
    supportStatus: 404,
    data: {
      page: "payments",
      action: "refund",
      rowId: "row-1",
      input: {},
      runId: "550e8400-e29b-41d4-a716-446655440000",
    },
  },
  dashboardExportPage: {
    write: false,
    supportStatus: 404,
    data: { id: "payments" },
  },
  dashboardListOrganizations: { write: false, data: {} },
  dashboardGetOrganization: { write: false, data: {} },
  dashboardListMembers: { write: false, data: {} },
  dashboardListInvitations: { write: false, data: {} },
  dashboardCheckOrganizationFields: { write: true, data: { fields: {} } },
  dashboardUpdateOrganization: {
    write: true,
    data: { data: { name: "Hacked" } },
  },
  dashboardDeleteOrganization: { write: true, data: {} },
  dashboardUpdateMemberRole: { write: true, data: { role: "admin" } },
  dashboardUpdateMemberFields: { write: true, data: { fields: {} } },
  dashboardRemoveMember: { write: true, data: {} },
  dashboardInviteMember: {
    write: true,
    data: { email: "new@example.com", role: "member" },
  },
  dashboardCancelInvitation: {
    write: true,
    data: { invitationId: "invitation-1" },
  },
  dashboardListTeams: { write: false, data: {} },
  dashboardGetTeam: { write: false, data: {} },
  dashboardListTeamMembers: { write: false, data: {} },
  dashboardCreateTeam: { write: true, data: { name: "Hacked" } },
  dashboardUpdateTeam: { write: true, data: { data: { name: "Hacked" } } },
  dashboardDeleteTeam: { write: true, data: {} },
  dashboardAddTeamMember: { write: true, data: { email: "user@example.com" } },
  dashboardRemoveTeamMember: { write: true, data: {} },
};
const { endpoints: pluginEndpoints } = adminPanel({
  auditLog: true,
  analytics: true,
}) as unknown as {
  endpoints: Record<string, { path: string; options: { method: string } }>;
};

async function setupCallers() {
  const app = await setup({
    admin: { roles, adminRoles: ["admin", "superadmin", "support"] },
    organization: { teams: { enabled: true } },
    plugins: [apiKey()],
    dashboard: { auditLog: true, analytics: true },
  });
  const user = await app.signUp("user");
  const support = await app.signUp("support", "support");
  const memberId = await app.addMember(app.org.id, user.id);
  const [team] = await app.query(
    'select id from team where "organizationId" = ?',
    app.org.id
  );
  await app.addInvitation("invitation-1", app.org.id, app.owner.id);
  const snapshot = () =>
    Promise.all(
      ["organization", "member", "invitation", "team", "teamMember"].map(
        (table) => app.query(`select * from "${table}" order by id`)
      )
    );
  return { app, user, support, memberId, teamId: team.id as string, snapshot };
}

describe("endpoint protection", () => {
  it("covers every endpoint of the plugin", () => {
    expect(
      [...Object.keys(endpoints), ...publicEndpoints, ...setupEndpoints].sort()
    ).toEqual(Object.keys(pluginEndpoints).sort());
  });

  it("rejects visitors, regular users and organization owners everywhere", async () => {
    const { app, user, memberId, teamId, snapshot } = await setupCallers();
    const before = await snapshot();
    for (const [name, { data }] of Object.entries(endpoints)) {
      const { path, options } = pluginEndpoints[name];
      const method = options.method as "GET" | "POST";
      const input = {
        organizationId: app.org.id,
        memberId,
        teamId,
        userId: user.id,
        ...data,
      };
      const visitor = await app.request(method, path, { data: input });
      expect(visitor.status, `${name} without a session`).toBe(401);
      for (const caller of [user, app.owner]) {
        const response = await app.request(method, path, {
          user: caller,
          data: input,
        });
        expect(response.status, `${name} as ${caller.email}`).toBe(403);
      }
    }
    expect(await snapshot()).toEqual(before);
  });

  it("lets a limited admin role read but not write", async () => {
    const { app, support, memberId, teamId, snapshot } = await setupCallers();
    const before = await snapshot();
    for (const [name, { write, supportStatus, data }] of Object.entries(
      endpoints
    )) {
      const { path, options } = pluginEndpoints[name];
      const response = await app.request(
        options.method as "GET" | "POST",
        path,
        {
          user: support,
          data: {
            organizationId: app.org.id,
            memberId,
            teamId,
            userId: app.owner.id,
            ...data,
          },
        }
      );
      expect(response.status, name).toBe(supportStatus ?? (write ? 403 : 200));
    }
    expect(await snapshot()).toEqual(before);
  });

  it("follows the admin plugin's user list permission", async () => {
    const app = await setup({
      admin: {
        roles: { ...roles, auditor: ac.newRole({ user: [], session: [] }) },
        adminRoles: ["admin", "auditor"],
      },
      dashboard: { analytics: true },
    });
    const auditor = await app.signUp("auditor", "auditor");
    expect((await app.get("/session", auditor)).body.canListUsers).toBe(false);
    expect((await app.get("/organizations", auditor)).status).toBe(200);
    for (const path of [
      "/users",
      "/users/export",
      "/user/summary?userId=x",
      "/user/actions?userId=x",
      "/user/api-keys?userId=x",
      "/overview",
      "/attention",
      "/analytics",
    ]) {
      expect((await app.get(path, auditor)).status).toBe(403);
    }
  });

  it("hides user details in organizations without the user list permission", async () => {
    const app = await setup({
      admin: {
        roles: { ...roles, auditor: ac.newRole({ user: [], session: [] }) },
        adminRoles: ["admin", "auditor"],
      },
      organization: { teams: { enabled: true } },
      dashboard: { organizationManagerRoles: ["auditor"] },
    });
    const auditor = await app.signUp("auditor", "auditor");
    await app.addInvitation("invitation", app.org.id, app.owner.id);
    const member = await app.signUp("member");
    const memberId = await app.addMember(app.org.id, member.id);
    const organizationId = app.org.id;
    const [team] = await app.query(
      'select id from team where "organizationId" = ?',
      organizationId
    );

    const members = await app.get("/organization/members", auditor, {
      organizationId,
    });
    expect(members.body.total).toBe(2);
    expect(members.body.members[0]).toMatchObject({
      userId: app.owner.id,
      user: null,
    });
    const invitations = await app.get("/organization/invitations", auditor, {
      organizationId,
    });
    expect(invitations.body.invitations[0]).toMatchObject({
      id: "invitation",
      email: null,
    });
    const updated = await app.post(
      "/organization/update-member-role",
      auditor,
      {
        organizationId,
        memberId,
        role: "admin",
      }
    );
    expect(updated.body).toMatchObject({ role: "admin", user: null });
    const canceled = await app.post(
      "/organization/cancel-invitation",
      auditor,
      {
        organizationId,
        invitationId: "invitation",
      }
    );
    expect(canceled.body).toMatchObject({ status: "canceled", email: null });

    const addedToTeam = await app.post(
      "/organization/add-team-member",
      auditor,
      {
        organizationId,
        teamId: team.id,
        email: member.email,
      }
    );
    expect(addedToTeam.status).toBe(200);
    expect(addedToTeam.body).toMatchObject({ userId: member.id, user: null });
    const teamMembers = await app.get("/organization/team-members", auditor, {
      organizationId,
      teamId: team.id,
    });
    expect(teamMembers.status).toBe(200);
    expect(teamMembers.body.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: member.id, user: null }),
      ])
    );
  });

  it("returns the default role of the admin plugin", async () => {
    const app = await setup({ admin: { roles, defaultRole: "support" } });
    expect((await app.get("/session", app.admin)).body.defaultRole).toBe(
      "support"
    );
    const standard = await setup();
    expect(
      (await standard.get("/session", standard.admin)).body.defaultRole
    ).toBe("user");
  });

  it("rejects cross-origin writes", async () => {
    const app = await setup();
    const response = await app.request(
      "POST",
      "/admin-dashboard/organization/delete",
      {
        user: app.admin,
        data: { organizationId: app.org.id },
        origin: "https://evil.example",
      }
    );
    expect(response.status).toBe(403);
    expect(await app.query("select id from organization")).toHaveLength(1);
  });
});

describe("who counts as an admin", () => {
  it("accepts custom roles and users with several roles", async () => {
    const app = await setup({ admin: { roles, adminRoles: ["superadmin"] } });
    const custom = await app.signUp("custom", "user,superadmin");
    expect((await app.get("/session", custom)).status).toBe(200);
    expect((await app.get("/session", app.admin)).status).toBe(403);
  });

  it("accepts adminUserIds without an admin role, including for writes", async () => {
    const adminUserIds: string[] = [];
    const app = await setup({ admin: { adminUserIds } });
    const user = await app.signUp("listed");
    expect((await app.get("/session", user)).status).toBe(403);
    adminUserIds.push(user.id);
    const response = await app.get("/session", user);
    expect(response.status).toBe(200);
    expect(response.body.organizations.canManage).toBe(true);
    expect(response.body.canListUsers).toBe(true);
  });

  it("uses organizationManagerRoles for writes", async () => {
    const app = await setup({
      admin: { roles, adminRoles: ["admin", "support"] },
      dashboard: { organizationManagerRoles: ["support"] },
    });
    const support = await app.signUp("support", "support");
    const data = { organizationId: app.org.id, data: { name: "Renamed" } };
    expect(
      (await app.post("/organization/update", app.admin, data)).status
    ).toBe(403);
    expect((await app.post("/organization/update", support, data)).status).toBe(
      200
    );
  });

  it("drops access as soon as the role is removed, despite a cached session", async () => {
    const app = await setup({
      session: { cookieCache: { enabled: true, maxAge: 300 } },
    });
    expect(app.admin.cookie).toContain("session_data");
    expect((await app.get("/session", app.admin)).status).toBe(200);
    await app.query(
      `update "user" set role = 'user' where id = ?`,
      app.admin.id
    );
    expect((await app.get("/session", app.admin)).status).toBe(403);
  });

  it("rejects a banned admin until the ban expires", async () => {
    const app = await setup();
    const ban = (expires: Date) =>
      app.query(
        'update "user" set banned = ?, "banExpires" = ? where id = ?',
        true,
        expires,
        app.admin.id
      );
    await ban(new Date(Date.now() + 60_000));
    expect((await app.get("/session", app.admin)).status).toBe(403);
    await ban(new Date(Date.now() - 60_000));
    expect((await app.get("/session", app.admin)).status).toBe(200);
  });
});

describe("configuration", () => {
  it("fails with a helpful error when the admin plugin is missing", async () => {
    const auth = betterAuth({
      secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
      baseURL: "http://localhost:3000",
      database: memoryAdapter({}),
      plugins: [adminPanel()],
    });
    await expect(auth.$context).rejects.toThrow(
      /^adminPanel requires the admin plugin/
    );
  });

  it("rejects invalid organizationManagerRoles", () => {
    expect(() =>
      adminPanel({ organizationManagerRoles: "admin" as never })
    ).toThrow(/^adminPanel:.*array of role names/);
    expect(() => adminPanel({ organizationManagerRoles: [""] })).toThrow(
      /^adminPanel:/
    );
  });

  it("only accepts web addresses as loginUrl", () => {
    for (const loginUrl of ["/", "/login?x=1", "https://app.example/login"]) {
      expect(() => adminPanel({ loginUrl })).not.toThrow();
    }
    for (const loginUrl of [
      "javascript:alert(1)",
      "//evil.example",
      "/\\evil.example",
      "login",
    ]) {
      expect(() => adminPanel({ loginUrl }), loginUrl).toThrow(
        /^adminPanel:.*loginUrl/
      );
    }
  });

  it("works without the organization plugin", async () => {
    const app = await setup({ organization: false });
    const session = await app.get("/session", app.admin);
    expect(session.body.organizations).toBeNull();
    const response = await app.get("/organizations", app.admin);
    expect(response.status).toBe(404);
    expect(response.body.code).toBe("ORGANIZATION_PLUGIN_DISABLED");
  });

  it("tells an impersonated session from a normal one", async () => {
    const app = await setup();
    expect((await app.get("/session", app.admin)).body.isImpersonated).toBe(
      false
    );
    await app.query(
      'update session set "impersonatedBy" = ? where "userId" = ?',
      app.owner.id,
      app.admin.id
    );
    expect((await app.get("/session", app.admin)).body.isImpersonated).toBe(
      true
    );
  });
});
