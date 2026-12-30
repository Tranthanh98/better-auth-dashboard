import { describe, expect, it } from "vitest";
import { setup } from "./helpers.js";

/** 1,498 users plus the two from setup; every seventh one is banned. */
async function setupManyUsers() {
  const app = await setup();
  const expected = { total: 2, banned: 0, unverified: 2, active: 0 };
  const rows: (string | boolean | Date | null)[][] = [];
  for (let i = 0; i < 1498; i++) {
    const banned = i % 7 === 0;
    const verified = i % 3 !== 0;
    const date = new Date(1_700_000_000_000 + i * 1000);
    // Users created before the admin plugin was added have no banned value.
    const bannedValue = banned ? true : i % 2 ? false : null;
    rows.push([`u${i}`, `User ${i}`, `u${i}@many.example`, verified, date, date, "user", bannedValue]);
    expected.total++;
    if (banned) expected.banned++;
    if (!verified) expected.unverified++;
    if (verified && !banned) expected.active++;
  }
  for (let start = 0; start < rows.length; start += 500) {
    const batch = rows.slice(start, start + 500);
    await app.query(
      `insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role, banned)
       values ${batch.map(() => "(?, ?, ?, ?, ?, ?, ?, ?)").join(", ")}`,
      ...batch.flat()
    );
  }
  return { app, expected };
}

describe("users", () => {
  it("counts all users in the database", async () => {
    const { app, expected } = await setupManyUsers();
    expect(expected.total).toBe(1500);
    expect((await app.get("/overview", app.admin)).body.users).toMatchObject(expected);
  });

  it("reaches every user through pagination", async () => {
    const { app, expected } = await setupManyUsers();
    const ids = new Set<string>();
    for (let offset = 0; offset < expected.total; offset += 100) {
      const { body } = await app.get("/users", app.admin, {
        limit: 100,
        offset,
        sortBy: "email",
        sortDirection: "asc",
      });
      expect(body.total).toBe(expected.total);
      for (const user of body.users) ids.add(user.id);
    }
    expect(ids.size).toBe(expected.total);
  });

  it("combines search with each status filter", async () => {
    const { app, expected } = await setupManyUsers();
    for (const status of ["active", "banned"] as const) {
      const all = await app.get("/users", app.admin, { status });
      const searched = await app.get("/users", app.admin, { status, search: "MANY.example" });
      expect(all.body.total, status).toBe(expected[status]);
      expect(searched.body.total, status).toBe(expected[status]);
    }
    const byName = await app.get("/users", app.admin, { search: "user 1497" });
    expect(byName.body.users.map((user: any) => user.id)).toEqual(["u1497"]);
    const unverified = await app.get("/users", app.admin, { status: "unverified" });
    expect(unverified.body.total).toBe(expected.unverified);
  });
});
