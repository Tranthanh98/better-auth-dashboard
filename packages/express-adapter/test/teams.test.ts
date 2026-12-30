import { randomUUID } from "node:crypto";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { APIError } from "better-auth/api";
import { admin, organization } from "better-auth/plugins";
import { describe, expect, it, vi } from "vitest";
import * as z from "zod";
import { adminPanel } from "../src/plugin/index.js";
import { setup } from "./helpers.js";

describe("when teams are not enabled", () => {
  it("reports hasTeams: false and refuses every team endpoint with TEAMS_NOT_ENABLED", async () => {
    const app = await setup();
    const session = await app.get("/session", app.admin);
    expect(session.status).toBe(200);
    expect(session.body.organizations.hasTeams).toBe(false);

    const calls: ["GET" | "POST", string, Record<string, any>][] = [
      ["GET", "/organization/teams", { organizationId: app.org.id }],
      [
        "GET",
        "/organization/team",
        { organizationId: app.org.id, teamId: "t1" },
      ],
      [
        "GET",
        "/organization/team-members",
        { organizationId: app.org.id, teamId: "t1" },
      ],
      [
        "POST",
        "/organization/create-team",
        { organizationId: app.org.id, name: "Core" },
      ],
      [
        "POST",
        "/organization/update-team",
        { organizationId: app.org.id, teamId: "t1", data: { name: "Core" } },
      ],
      [
        "POST",
        "/organization/delete-team",
        { organizationId: app.org.id, teamId: "t1" },
      ],
      [
        "POST",
        "/organization/add-team-member",
        { organizationId: app.org.id, teamId: "t1", email: app.owner.email },
      ],
      [
        "POST",
        "/organization/remove-team-member",
        { organizationId: app.org.id, teamId: "t1", userId: app.owner.id },
      ],
    ];
    for (const [method, path, data] of calls) {
      const response =
        method === "GET"
          ? await app.get(path, app.admin, data)
          : await app.post(path, app.admin, data);
      expect(response.status, path).toBe(404);
      expect(response.body.code, path).toBe("TEAMS_NOT_ENABLED");
    }
  });

  it("refuses team endpoints with TEAMS_NOT_ENABLED when the organization plugin is absent", async () => {
    const app = await setup({ organization: false });
    const response = await app.get("/organization/teams", app.admin, {
      organizationId: "any",
    });
    expect(response.status).toBe(404);
    expect(response.body.code).toBe("TEAMS_NOT_ENABLED");
  });
});

describe("reading teams and members", () => {
  it("lists teams sorted by name with real member counts and hides internal columns", async () => {
    const app = await setup({
      organization: {
        teams: { enabled: true, defaultTeam: { enabled: false } },
      },
    });
    const session = await app.get("/session", app.admin);
    expect(session.body.organizations.hasTeams).toBe(true);

    const gamma = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Gamma",
    });
    const alpha = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Alpha",
    });
    const beta = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Beta",
    });
    expect(gamma.status).toBe(200);
    expect(alpha.body).not.toHaveProperty("memberCount");

    const alice = await app.signUp("alice");
    await app.addMember(app.org.id, alice.id);
    await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId: alpha.body.id,
      email: alice.email,
    });

    // Corrupt stored memberCount to verify endpoints count from teamMember instead.
    await app.query(
      'update team set "memberCount" = ? where id = ?',
      99,
      alpha.body.id
    );
    await app.query(
      'update team set "memberCount" = ? where id = ?',
      42,
      beta.body.id
    );

    const page1 = await app.get("/organization/teams", app.admin, {
      organizationId: app.org.id,
      limit: 2,
      offset: 0,
    });
    const page2 = await app.get("/organization/teams", app.admin, {
      organizationId: app.org.id,
      limit: 2,
      offset: 2,
    });
    expect(page1.status).toBe(200);
    expect(page1.body.total).toBe(3);
    expect(page1.body.teams.map((t: any) => [t.name, t.memberCount])).toEqual([
      ["Alpha", 1],
      ["Beta", 0],
    ]);
    expect(page2.body.teams.map((t: any) => [t.name, t.memberCount])).toEqual([
      ["Gamma", 0],
    ]);
    expect(
      (
        await app.get("/organization/teams", app.admin, {
          organizationId: app.org.id,
          limit: 101,
        })
      ).status
    ).toBe(400);

    const details = await app.get("/organization/team", app.admin, {
      organizationId: app.org.id,
      teamId: alpha.body.id,
    });
    expect(details.status).toBe(200);
    expect(details.body).toMatchObject({
      id: alpha.body.id,
      name: "Alpha",
      organizationId: app.org.id,
      memberCount: 1,
    });

    const members = await app.get("/organization/team-members", app.admin, {
      organizationId: app.org.id,
      teamId: alpha.body.id,
    });
    expect(members.status).toBe(200);
    expect(members.body.total).toBe(1);
    expect(members.body.members[0]).toMatchObject({
      teamId: alpha.body.id,
      userId: alice.id,
      user: { id: alice.id, email: alice.email },
    });
    expect(members.body.members[0]).not.toHaveProperty("membershipKey");
  });

  it("treats a team from another organization as not found", async () => {
    const app = await setup({
      organization: { teams: { enabled: true } },
    });
    const other = await app.createOrganization(app.owner, "Other");
    const created = await app.post("/organization/create-team", app.admin, {
      organizationId: other.id,
      name: "Secret Team",
    });
    const otherTeamId = created.body.id;

    expect(
      (
        await app.get("/organization/team", app.admin, {
          organizationId: app.org.id,
          teamId: otherTeamId,
        })
      ).status
    ).toBe(404);
    expect(
      (
        await app.get("/organization/team-members", app.admin, {
          organizationId: app.org.id,
          teamId: otherTeamId,
        })
      ).status
    ).toBe(404);
    expect(
      (
        await app.post("/organization/update-team", app.admin, {
          organizationId: app.org.id,
          teamId: otherTeamId,
          data: { name: "Hijacked" },
        })
      ).status
    ).toBe(404);
    expect(
      (
        await app.post("/organization/delete-team", app.admin, {
          organizationId: app.org.id,
          teamId: otherTeamId,
        })
      ).status
    ).toBe(404);
    expect(
      (
        await app.post("/organization/add-team-member", app.admin, {
          organizationId: app.org.id,
          teamId: otherTeamId,
          email: app.owner.email,
        })
      ).status
    ).toBe(404);
    expect(
      (
        await app.post("/organization/remove-team-member", app.admin, {
          organizationId: app.org.id,
          teamId: otherTeamId,
          userId: app.owner.id,
        })
      ).status
    ).toBe(404);

    // The team in the other organization is untouched.
    const stillThere = await app.get("/organization/team", app.admin, {
      organizationId: other.id,
      teamId: otherTeamId,
    });
    expect(stillThere.status).toBe(200);
    expect(stillThere.body.name).toBe("Secret Team");
  });
});

describe("creating, renaming and deleting teams", () => {
  it("enforces maximumTeams as a number and as a function receiving the admin session", async () => {
    const fixed = await setup({
      organization: {
        teams: { enabled: true, maximumTeams: 2 },
      },
    });
    // Default team already counts as 1.
    const second = await fixed.post("/organization/create-team", fixed.admin, {
      organizationId: fixed.org.id,
      name: "Second",
    });
    expect(second.status).toBe(200);
    const third = await fixed.post("/organization/create-team", fixed.admin, {
      organizationId: fixed.org.id,
      name: "Third",
    });
    expect(third.status).toBe(400);
    expect(third.body.code).toBe(
      "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS"
    );

    const maxFn = vi.fn(async () => 1);
    const dynamic = await setup({
      organization: {
        teams: { enabled: true, maximumTeams: maxFn },
      },
    });
    const blocked = await dynamic.post(
      "/organization/create-team",
      dynamic.admin,
      { organizationId: dynamic.org.id, name: "Blocked" }
    );
    expect(blocked.status).toBe(400);
    expect(blocked.body.code).toBe(
      "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS"
    );
    expect(maxFn).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: dynamic.org.id,
        session: expect.objectContaining({
          user: expect.objectContaining({ id: dynamic.admin.id }),
          session: expect.objectContaining({ userId: dynamic.admin.id }),
        }),
      }),
      expect.anything()
    );
  });

  it("renames a team without exposing stored memberCount", async () => {
    const app = await setup({
      organization: { teams: { enabled: true } },
    });
    const created = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Old Name",
    });
    await app.query(
      'update team set "memberCount" = ? where id = ?',
      77,
      created.body.id
    );
    const updated = await app.post("/organization/update-team", app.admin, {
      organizationId: app.org.id,
      teamId: created.body.id,
      data: { name: "New Name" },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe("New Name");
    expect(updated.body).not.toHaveProperty("memberCount");
  });

  it("refuses deleting the last team unless allowRemovingAllTeams is true", async () => {
    const restricted = await setup({
      organization: { teams: { enabled: true } },
    });
    const [only] = await restricted.query(
      'select id from team where "organizationId" = ?',
      restricted.org.id
    );
    const denied = await restricted.post(
      "/organization/delete-team",
      restricted.admin,
      { organizationId: restricted.org.id, teamId: only.id }
    );
    expect(denied.status).toBe(400);
    expect(denied.body.code).toBe("UNABLE_TO_REMOVE_LAST_TEAM");
    expect(
      await restricted.query(
        'select id from team where "organizationId" = ?',
        restricted.org.id
      )
    ).toHaveLength(1);

    const allowed = await setup({
      organization: {
        teams: { enabled: true, allowRemovingAllTeams: true },
      },
    });
    const [last] = await allowed.query(
      'select id from team where "organizationId" = ?',
      allowed.org.id
    );
    const deleted = await allowed.post(
      "/organization/delete-team",
      allowed.admin,
      { organizationId: allowed.org.id, teamId: last.id }
    );
    expect(deleted.status).toBe(200);
    expect(
      await allowed.query(
        'select id from team where "organizationId" = ?',
        allowed.org.id
      )
    ).toHaveLength(0);
  });

  it("deletes team members, cleans pending invitations and clears activeTeamId", async () => {
    const app = await setup({
      organization: { teams: { enabled: true } },
    });
    await app.addMember(app.org.id, app.admin.id, "owner");
    const teamA = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Team A",
    });
    const teamB = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Team B",
    });
    await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId: teamA.body.id,
      email: app.admin.email,
    });
    await app.query(
      'update session set "activeOrganizationId" = ?, "activeTeamId" = ? where "userId" = ?',
      app.org.id,
      teamA.body.id,
      app.admin.id
    );

    const singleInvId = randomUUID();
    const multiInvId = randomUUID();
    const acceptedInvId = randomUUID();
    await app.addInvitation(singleInvId, app.org.id, app.owner.id);
    await app.addInvitation(multiInvId, app.org.id, app.owner.id);
    await app.addInvitation(acceptedInvId, app.org.id, app.owner.id);
    await app.query(
      'update invitation set "teamId" = ? where id = ?',
      teamA.body.id,
      singleInvId
    );
    await app.query(
      'update invitation set "teamId" = ? where id = ?',
      `${teamA.body.id},${teamB.body.id}`,
      multiInvId
    );
    await app.query(
      'update invitation set status = ?, "teamId" = ? where id = ?',
      "accepted",
      teamA.body.id,
      acceptedInvId
    );

    const response = await app.post("/organization/delete-team", app.admin, {
      organizationId: app.org.id,
      teamId: teamA.body.id,
    });
    expect(response.status).toBe(200);
    expect(
      await app.query(
        'select id from "teamMember" where "teamId" = ?',
        teamA.body.id
      )
    ).toHaveLength(0);

    const [singleInv] = await app.query(
      'select "teamId" from invitation where id = ?',
      singleInvId
    );
    const [multiInv] = await app.query(
      'select "teamId" from invitation where id = ?',
      multiInvId
    );
    const [acceptedInv] = await app.query(
      'select "teamId" from invitation where id = ?',
      acceptedInvId
    );
    expect(singleInv.teamId).toBeNull();
    expect(multiInv.teamId).toBe(teamB.body.id);
    expect(acceptedInv.teamId).toBe(teamA.body.id);

    const [sessionRow] = await app.query(
      'select "activeTeamId" from session where "userId" = ?',
      app.admin.id
    );
    expect(sessionRow.activeTeamId).toBeNull();
  });
});

describe("team members and seats", () => {
  it("refuses non-members with the same NOT_A_MEMBER error whether the account exists or not", async () => {
    const app = await setup({
      organization: { teams: { enabled: true } },
    });
    const outsider = await app.signUp("outsider");
    const [team] = await app.query(
      'select id from team where "organizationId" = ?',
      app.org.id
    );

    const existingUser = await app.post(
      "/organization/add-team-member",
      app.admin,
      { organizationId: app.org.id, teamId: team.id, email: outsider.email }
    );
    const missingUser = await app.post(
      "/organization/add-team-member",
      app.admin,
      {
        organizationId: app.org.id,
        teamId: team.id,
        email: "nobody@example.com",
      }
    );
    expect(existingUser.status).toBe(400);
    expect(existingUser.body.code).toBe("NOT_A_MEMBER");
    expect(missingUser).toEqual(existingUser);
  });

  it("keeps memberCount accurate, treats duplicate adds as idempotent and enforces maximumMembersPerTeam", async () => {
    const limitFn = vi.fn(async () => 2);
    const app = await setup({
      organization: {
        teams: { enabled: true, maximumMembersPerTeam: limitFn },
      },
    });
    const alice = await app.signUp("alice");
    const bob = await app.signUp("bob");
    const carol = await app.signUp("carol");
    for (const user of [alice, bob, carol]) {
      await app.addMember(app.org.id, user.id);
    }
    const created = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Core",
    });
    const teamId = created.body.id;

    const getStoredCount = async () => {
      const [row] = await app.query(
        'select "memberCount" from team where id = ?',
        teamId
      );
      return Number(row.memberCount);
    };
    expect(await getStoredCount()).toBe(0);

    // Add alice (uppercase email tests normalization).
    const add1 = await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId,
      email: alice.email.toUpperCase(),
    });
    expect(add1.status).toBe(200);
    expect(add1.body).not.toHaveProperty("membershipKey");
    expect(await getStoredCount()).toBe(1);
    expect(limitFn).toHaveBeenCalledWith(
      expect.objectContaining({
        teamId,
        organizationId: app.org.id,
        session: expect.objectContaining({
          user: expect.objectContaining({ id: app.admin.id }),
        }),
      })
    );

    // Adding alice twice succeeds and changes nothing.
    const dup = await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId,
      email: alice.email,
    });
    expect(dup.status).toBe(200);
    expect(dup.body.id).toBe(add1.body.id);
    expect(await getStoredCount()).toBe(1);

    // Fill the second seat with bob.
    const add2 = await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId,
      email: bob.email,
    });
    expect(add2.status).toBe(200);
    expect(await getStoredCount()).toBe(2);

    // Adding alice again while full still succeeds.
    const dupFull = await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId,
      email: alice.email,
    });
    expect(dupFull.status).toBe(200);
    expect(await getStoredCount()).toBe(2);

    // Carol is refused because the team is full.
    const full = await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId,
      email: carol.email,
    });
    expect(full.status).toBe(403);
    expect(full.body.code).toBe("TEAM_MEMBER_LIMIT_REACHED");
    expect(await getStoredCount()).toBe(2);

    // Removing bob frees the seat, so carol can join.
    const removed = await app.post(
      "/organization/remove-team-member",
      app.admin,
      { organizationId: app.org.id, teamId, userId: bob.id }
    );
    expect(removed.status).toBe(200);
    expect(await getStoredCount()).toBe(1);

    const add3 = await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId,
      email: carol.email,
    });
    expect(add3.status).toBe(200);
    expect(await getStoredCount()).toBe(2);

    // Removing someone not in the team fails cleanly.
    const missing = await app.post(
      "/organization/remove-team-member",
      app.admin,
      { organizationId: app.org.id, teamId, userId: bob.id }
    );
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("USER_IS_NOT_A_MEMBER_OF_THE_TEAM");
    expect(await getStoredCount()).toBe(2);
  });

  it("enforces maximumMembersPerTeam as a number and clears activeTeamId on self-removal", async () => {
    const app = await setup({
      organization: {
        teams: { enabled: true, maximumMembersPerTeam: 1 },
      },
    });
    await app.addMember(app.org.id, app.admin.id, "owner");
    const created = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Solo",
    });
    const teamId = created.body.id;

    expect(
      (
        await app.post("/organization/add-team-member", app.admin, {
          organizationId: app.org.id,
          teamId,
          email: app.admin.email,
        })
      ).status
    ).toBe(200);
    expect(
      (
        await app.post("/organization/add-team-member", app.admin, {
          organizationId: app.org.id,
          teamId,
          email: app.owner.email,
        })
      ).body.code
    ).toBe("TEAM_MEMBER_LIMIT_REACHED");

    await app.query(
      'update session set "activeOrganizationId" = ?, "activeTeamId" = ? where "userId" = ?',
      app.org.id,
      teamId,
      app.admin.id
    );
    const removed = await app.post(
      "/organization/remove-team-member",
      app.admin,
      { organizationId: app.org.id, teamId, userId: app.admin.id }
    );
    expect(removed.status).toBe(200);
    const [sessionRow] = await app.query(
      'select "activeTeamId" from session where "userId" = ?',
      app.admin.id
    );
    expect(sessionRow.activeTeamId).toBeNull();
  });

  it("maintains memberCount without maximumMembersPerTeam too", async () => {
    const app = await setup({
      organization: { teams: { enabled: true } },
    });
    const alice = await app.signUp("alice");
    await app.addMember(app.org.id, alice.id);
    const created = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Unlimited",
    });
    const teamId = created.body.id;
    const getStoredCount = async () => {
      const [row] = await app.query(
        'select "memberCount" from team where id = ?',
        teamId
      );
      return Number(row.memberCount);
    };

    await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId,
      email: alice.email,
    });
    expect(await getStoredCount()).toBe(1);
    await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId,
      email: alice.email,
    });
    expect(await getStoredCount()).toBe(1);
    await app.post("/organization/remove-team-member", app.admin, {
      organizationId: app.org.id,
      teamId,
      userId: alice.id,
    });
    expect(await getStoredCount()).toBe(0);
  });
});

describe("team hooks", () => {
  it("runs all before/after hooks with expected arguments and honors returned data", async () => {
    const beforeCreateTeam = vi.fn(async ({ team }) =>
      team.name === "Draft" ? { data: { name: "Published" } } : undefined
    );
    const afterCreateTeam = vi.fn(async () => {});
    const beforeUpdateTeam = vi.fn(async ({ updates }) =>
      updates.name === "RenameMe"
        ? { data: { name: "RenamedByHook" } }
        : undefined
    );
    const afterUpdateTeam = vi.fn(async () => {});
    const beforeDeleteTeam = vi.fn(async () => {});
    const afterDeleteTeam = vi.fn(async () => {});
    const beforeAddTeamMember = vi.fn(async () => {});
    const afterAddTeamMember = vi.fn(async () => {});
    const beforeRemoveTeamMember = vi.fn(async () => {});
    const afterRemoveTeamMember = vi.fn(async () => {});

    const app = await setup({
      organization: {
        teams: { enabled: true },
        organizationHooks: {
          beforeCreateTeam,
          afterCreateTeam,
          beforeUpdateTeam,
          afterUpdateTeam,
          beforeDeleteTeam,
          afterDeleteTeam,
          beforeAddTeamMember,
          afterAddTeamMember,
          beforeRemoveTeamMember,
          afterRemoveTeamMember,
        },
      },
    });

    const created = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Draft",
    });
    expect(created.status).toBe(200);
    expect(created.body.name).toBe("Published");
    expect(beforeCreateTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        team: expect.objectContaining({
          name: "Draft",
          organizationId: app.org.id,
        }),
        user: expect.objectContaining({ id: app.admin.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );
    expect(afterCreateTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        team: expect.objectContaining({
          id: created.body.id,
          name: "Published",
        }),
        user: expect.objectContaining({ id: app.admin.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );

    const updated = await app.post("/organization/update-team", app.admin, {
      organizationId: app.org.id,
      teamId: created.body.id,
      data: { name: "RenameMe" },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.name).toBe("RenamedByHook");
    expect(beforeUpdateTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        team: expect.objectContaining({
          id: created.body.id,
          name: "Published",
        }),
        updates: { name: "RenameMe" },
        user: expect.objectContaining({ id: app.admin.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );
    expect(afterUpdateTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        team: expect.objectContaining({
          id: created.body.id,
          name: "RenamedByHook",
        }),
        user: expect.objectContaining({ id: app.admin.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );

    // Member hooks receive the target user, not the admin.
    const added = await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId: created.body.id,
      email: app.owner.email,
    });
    expect(added.status).toBe(200);
    expect(beforeAddTeamMember).toHaveBeenCalledWith(
      expect.objectContaining({
        teamMember: { teamId: created.body.id, userId: app.owner.id },
        team: expect.objectContaining({ id: created.body.id }),
        user: expect.objectContaining({ id: app.owner.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );
    expect(afterAddTeamMember).toHaveBeenCalledWith(
      expect.objectContaining({
        teamMember: expect.objectContaining({
          teamId: created.body.id,
          userId: app.owner.id,
        }),
        team: expect.objectContaining({ id: created.body.id }),
        user: expect.objectContaining({ id: app.owner.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );

    const removed = await app.post(
      "/organization/remove-team-member",
      app.admin,
      {
        organizationId: app.org.id,
        teamId: created.body.id,
        userId: app.owner.id,
      }
    );
    expect(removed.status).toBe(200);
    expect(beforeRemoveTeamMember).toHaveBeenCalledWith(
      expect.objectContaining({
        teamMember: expect.objectContaining({
          teamId: created.body.id,
          userId: app.owner.id,
        }),
        team: expect.objectContaining({ id: created.body.id }),
        user: expect.objectContaining({ id: app.owner.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );
    expect(afterRemoveTeamMember).toHaveBeenCalledWith(
      expect.objectContaining({
        teamMember: expect.objectContaining({
          teamId: created.body.id,
          userId: app.owner.id,
        }),
        team: expect.objectContaining({ id: created.body.id }),
        user: expect.objectContaining({ id: app.owner.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );

    const deleted = await app.post("/organization/delete-team", app.admin, {
      organizationId: app.org.id,
      teamId: created.body.id,
    });
    expect(deleted.status).toBe(200);
    expect(beforeDeleteTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        team: expect.objectContaining({ id: created.body.id }),
        user: expect.objectContaining({ id: app.admin.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );
    expect(afterDeleteTeam).toHaveBeenCalledWith(
      expect.objectContaining({
        team: expect.objectContaining({ id: created.body.id }),
        user: expect.objectContaining({ id: app.admin.id }),
        organization: expect.objectContaining({ id: app.org.id }),
      })
    );
  });

  it("aborts the change and surfaces the error when a before hook throws", async () => {
    const app = await setup({
      organization: {
        teams: { enabled: true },
        organizationHooks: {
          beforeAddTeamMember: async () => {
            throw new APIError("BAD_REQUEST", {
              code: "CUSTOM_BLOCK",
              message: "Member cannot join this team",
            });
          },
          beforeDeleteTeam: async () => {
            throw new APIError("FORBIDDEN", {
              code: "TEAM_LOCKED",
              message: "Team is locked",
            });
          },
        },
      },
    });
    const team = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Locked",
    });

    const add = await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId: team.body.id,
      email: app.owner.email,
    });
    expect(add.status).toBe(400);
    expect(add.body).toMatchObject({
      code: "CUSTOM_BLOCK",
      message: "Member cannot join this team",
    });
    expect(
      await app.query(
        'select id from "teamMember" where "teamId" = ?',
        team.body.id
      )
    ).toHaveLength(0);

    const del = await app.post("/organization/delete-team", app.admin, {
      organizationId: app.org.id,
      teamId: team.body.id,
    });
    expect(del.status).toBe(403);
    expect(del.body.message).toBe("Team is locked");
    expect(
      await app.query("select id from team where id = ?", team.body.id)
    ).toHaveLength(1);
  });
});

describe("team additional fields", () => {
  it("exposes definitions, saves dates and editableFields.team in one step on create, and validates updates", async () => {
    const app = await setup({
      organization: {
        teams: { enabled: true, defaultTeam: { enabled: false } },
        schema: {
          team: {
            additionalFields: {
              costCenter: {
                type: "string",
                required: true,
                input: false,
                unique: true,
                validator: { input: z.string().min(3) },
              },
              launchedAt: { type: "date", required: true },
              tier: {
                type: ["standard", "priority"],
                defaultValue: "standard",
                required: false,
              },
              readonlyCode: { type: "string", input: false, required: false },
              hiddenSecret: {
                type: "string",
                returned: false,
                required: false,
                defaultValue: "never-leak",
              },
            },
          },
        },
      },
      dashboard: {
        editableFields: { team: ["costCenter"] },
      },
    });

    const session = await app.get("/session", app.admin);
    expect(session.body.customFields.team).toEqual([
      {
        name: "costCenter",
        type: "string",
        options: null,
        isRequired: true,
        hasDefault: false,
        isEditable: true,
      },
      {
        name: "launchedAt",
        type: "date",
        options: null,
        isRequired: true,
        hasDefault: false,
        isEditable: true,
      },
      {
        name: "tier",
        type: "select",
        options: ["standard", "priority"],
        isRequired: false,
        hasDefault: true,
        isEditable: true,
      },
      {
        name: "readonlyCode",
        type: "string",
        options: null,
        isRequired: false,
        hasDefault: false,
        isEditable: false,
      },
    ]);
    expect(JSON.stringify(session.body)).not.toContain("hiddenSecret");

    // Missing required fields are rejected.
    const missing = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Incomplete",
    });
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe("FIELD_REQUIRED");

    // Validator error is rejected.
    const invalid = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "ShortCode",
      customFields: {
        costCenter: "AB",
        launchedAt: "2026-05-01T10:00:00.000Z",
      },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body.code).toBe("FIELD_INVALID");

    // Non-editable field is rejected.
    const forbiddenField = await app.post(
      "/organization/create-team",
      app.admin,
      {
        organizationId: app.org.id,
        name: "BlockedField",
        customFields: {
          costCenter: "ENG-1",
          launchedAt: "2026-05-01T10:00:00.000Z",
          readonlyCode: "nope",
        },
      }
    );
    expect(forbiddenField.status).toBe(400);
    expect(forbiddenField.body.code).toBe("FIELD_NOT_EDITABLE");

    // Valid creation saves both input:false and date fields in one step.
    const created = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Engineering",
      customFields: {
        costCenter: "ENG-1",
        launchedAt: "2026-05-01T10:00:00.000Z",
        tier: "priority",
      },
    });
    expect(created.status).toBe(200);
    expect(created.body.customFields).toEqual({
      costCenter: "ENG-1",
      launchedAt: "2026-05-01T10:00:00.000Z",
      tier: "priority",
      readonlyCode: null,
    });
    expect(JSON.stringify(created.body)).not.toContain("never-leak");

    // Duplicate unique field turns into FIELDS_NOT_SAVED.
    const duplicate = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Duplicate",
      customFields: {
        costCenter: "ENG-1",
        launchedAt: "2026-05-01T10:00:00.000Z",
      },
    });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.code).toBe("FIELDS_NOT_SAVED");

    // Update custom fields.
    const updated = await app.post("/organization/update-team", app.admin, {
      organizationId: app.org.id,
      teamId: created.body.id,
      data: { customFields: { costCenter: "ENG-2", tier: "standard" } },
    });
    expect(updated.status).toBe(200);
    expect(updated.body.customFields).toMatchObject({
      costCenter: "ENG-2",
      tier: "standard",
    });

    const fetched = await app.get("/organization/team", app.admin, {
      organizationId: app.org.id,
      teamId: created.body.id,
    });
    expect(fetched.body.customFields).toMatchObject({
      costCenter: "ENG-2",
      launchedAt: "2026-05-01T10:00:00.000Z",
      tier: "standard",
    });
  });

  it("rejects unknown or hidden team fields in editableFields, and rejects when teams are off", async () => {
    const authUnknown = betterAuth({
      secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
      baseURL: "http://localhost:3000",
      database: memoryAdapter({}),
      plugins: [
        admin(),
        organization({ teams: { enabled: true } }),
        adminPanel({ editableFields: { team: ["missing"] } }),
      ],
    });
    await expect(authUnknown.$context).rejects.toThrow(
      /^adminPanel:.*unknown field "missing"/
    );

    const authDisabled = betterAuth({
      secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
      baseURL: "http://localhost:3000",
      database: memoryAdapter({}),
      plugins: [
        admin(),
        organization({
          schema: {
            team: {
              additionalFields: { code: { type: "string", input: false } },
            },
          },
        }),
        adminPanel({ editableFields: { team: ["code"] } }),
      ],
    });
    await expect(authDisabled.$context).rejects.toThrow(
      /^adminPanel:.*unknown field "code"/
    );
  });
});

describe("team audit log", () => {
  it("records all team actions against the organization without leaking field values or cross-org names", async () => {
    const app = await setup({
      organization: {
        teams: { enabled: true },
        schema: {
          team: {
            additionalFields: {
              costCenter: { type: "string", required: false },
            },
          },
        },
      },
      dashboard: { auditLog: true },
    });
    const other = await app.createOrganization(app.owner, "Other");
    const secretTeam = await app.post("/organization/create-team", app.admin, {
      organizationId: other.id,
      name: "TopSecretOtherTeam",
    });

    const team = await app.post("/organization/create-team", app.admin, {
      organizationId: app.org.id,
      name: "Platform",
    });
    await app.post("/organization/update-team", app.admin, {
      organizationId: app.org.id,
      teamId: team.body.id,
      data: {
        name: "Infrastructure",
        customFields: { costCenter: "SECRET-99" },
      },
    });
    await app.post("/organization/add-team-member", app.admin, {
      organizationId: app.org.id,
      teamId: team.body.id,
      email: app.owner.email,
    });
    await app.post("/organization/remove-team-member", app.admin, {
      organizationId: app.org.id,
      teamId: team.body.id,
      userId: app.owner.id,
    });
    await app.post("/organization/delete-team", app.admin, {
      organizationId: app.org.id,
      teamId: team.body.id,
    });
    // Cross-org failure must not leak the other org's team name.
    await app.post("/organization/delete-team", app.admin, {
      organizationId: app.org.id,
      teamId: secretTeam.body.id,
    });

    const log = await app.get("/audit-log", app.admin, {
      targetId: app.org.id,
      limit: 20,
    });
    expect(log.status).toBe(200);
    const entries = log.body.entries as any[];
    const byAction = (action: string, status = "success") =>
      entries.find((e) => e.action === action && e.status === status);

    expect(byAction("organization.create-team")).toMatchObject({
      targetType: "organization",
      targetId: app.org.id,
      details: { team: "Platform" },
    });
    expect(byAction("organization.update-team")).toMatchObject({
      targetType: "organization",
      targetId: app.org.id,
      details: { team: "Platform", fields: ["name", "costCenter"] },
    });
    expect(byAction("organization.add-team-member")).toMatchObject({
      targetType: "organization",
      targetId: app.org.id,
      details: { team: "Infrastructure", member: app.owner.email },
    });
    expect(byAction("organization.remove-team-member")).toMatchObject({
      targetType: "organization",
      targetId: app.org.id,
      details: { team: "Infrastructure", member: app.owner.email },
    });
    expect(byAction("organization.delete-team")).toMatchObject({
      targetType: "organization",
      targetId: app.org.id,
      details: { team: "Infrastructure" },
    });
    expect(byAction("organization.delete-team", "failed")).toMatchObject({
      targetId: app.org.id,
      errorCode: "TEAM_NOT_FOUND",
    });
    expect(JSON.stringify(entries)).not.toContain("SECRET-99");
    expect(JSON.stringify(entries)).not.toContain("TopSecretOtherTeam");
  });
});
