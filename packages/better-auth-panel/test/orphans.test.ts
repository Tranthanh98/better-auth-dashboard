import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin, organization } from "better-auth/plugins";
import { expect, it } from "vitest";
import { adminPanel } from "../src/plugin/index.js";
import { ORIGIN } from "./helpers.js";

/** Databases without foreign keys keep the memberships of deleted users. */
it("removes members whose user no longer exists, without calling hooks", async () => {
  const calls: string[] = [];
  const record = (name: string) => async () => void calls.push(name);
  const db: Record<string, any[]> = {
    user: [], session: [], account: [], verification: [],
    organization: [], member: [], invitation: [], team: [], teamMember: [],
  };
  const auth = betterAuth({
    baseURL: ORIGIN,
    secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true },
    rateLimit: { enabled: false },
    plugins: [
      admin(),
      organization({
        teams: { enabled: true },
        organizationHooks: {
          beforeRemoveMember: record("beforeRemoveMember"),
          afterRemoveMember: record("afterRemoveMember"),
          beforeRemoveTeamMember: record("beforeRemoveTeamMember"),
          afterRemoveTeamMember: record("afterRemoveTeamMember"),
        },
      }),
      adminPanel(),
    ],
  });
  const post = (path: string, data: object, cookie = "") =>
    auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: "POST",
        headers: { origin: ORIGIN, cookie, "content-type": "application/json" },
        body: JSON.stringify(data),
      })
    );
  const signUp = await post("/sign-up/email", { email: "admin@example.com", name: "Admin", password: "password-123" });
  const cookie = signUp.headers.getSetCookie().map((item) => item.split(";")[0]).join("; ");
  db.user[0].role = "admin";

  const createdAt = new Date();
  db.organization.push({ id: "org", name: "Acme", slug: "acme", createdAt });
  db.team.push({ id: "team", name: "Core", organizationId: "org", memberCount: 2, createdAt });
  for (const id of ["gone-1", "gone-2"]) {
    db.member.push({ id: `member-${id}`, organizationId: "org", userId: id, role: "member", createdAt });
    db.teamMember.push({ id: `team-${id}`, teamId: "team", userId: id, createdAt });
  }

  const fromTeam = await post(
    "/admin-dashboard/organization/remove-team-member",
    { organizationId: "org", teamId: "team", userId: "gone-1" },
    cookie
  );
  expect(fromTeam.status).toBe(200);
  expect(db.teamMember.map((item) => item.userId)).toEqual(["gone-2"]);

  const fromOrganization = await post(
    "/admin-dashboard/organization/remove-member",
    { organizationId: "org", memberId: "member-gone-2" },
    cookie
  );
  expect(fromOrganization.status).toBe(200);
  expect(db.member.map((item) => item.userId)).toEqual(["gone-1"]);
  expect(db.teamMember).toEqual([]);
  expect(calls).toEqual([]);
});
