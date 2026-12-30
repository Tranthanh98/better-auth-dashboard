import { describe, expect, it, onTestFinished } from "vitest";
import { exportLimits, MAX_EXPORT_ROWS, toCsvCell } from "../src/plugin/csv.js";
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

function parseCsvLine(line: string) {
  const cells: string[] = [];
  let i = 0;
  while (i < line.length) {
    if (line[i] === '"') {
      let cell = "";
      i++;
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') {
          cell += '"';
          i += 2;
        } else if (line[i] === '"') {
          i++;
          break;
        } else {
          cell += line[i++];
        }
      }
      cells.push(cell);
      if (line[i] === ",") i++;
    } else {
      const next = line.indexOf(",", i);
      if (next === -1) {
        cells.push(line.slice(i));
        break;
      }
      cells.push(line.slice(i, next));
      i = next + 1;
    }
  }
  return cells;
}

describe("user CSV export", () => {
  it("exports filtered and sorted users with standard and additional fields, skipping hidden and duplicate columns", async () => {
    const app = await setup({
      dashboard: { auditLog: true },
      auth: {
        user: {
          additionalFields: {
            company: { type: "string", required: false },
            role: { type: "string", required: false },
            trialEndsAt: { type: "date", required: false },
            tags: { type: "string[]", required: false },
            meta: { type: "json", required: false },
            secretNote: {
              type: "string",
              returned: false,
              required: false,
              defaultValue: "top-secret-value",
            },
          },
        },
      },
    });
    const alice = await app.signUp("alice", "user");
    const bob = await app.signUp("bob", "user");
    const trialDate = "2026-06-15T12:30:00.000Z";
    const banExpires = new Date("2027-01-02T03:04:05.000Z");

    await app.post("/user/update-fields", app.admin, {
      userId: alice.id,
      fields: {
        company: 'Acme, "Inc."',
        trialEndsAt: trialDate,
        tags: ["beta", "vip"],
        meta: { region: "eu", level: 2 },
      },
    });
    await app.query(
      'update "user" set "secretNote" = ?, banned = ?, "banReason" = ?, "banExpires" = ? where id = ?',
      "hidden-secret-123",
      true,
      "Spam",
      banExpires,
      alice.id
    );
    await app.query(
      'update "user" set name = ?, banned = ?, "banReason" = ? where id = ?',
      "=HYPERLINK(1)",
      true,
      "+SUM(A1:A2)",
      bob.id
    );

    const exported = await app.get("/users/export", app.admin, {
      status: "banned",
      sortBy: "email",
      sortDirection: "asc",
    });
    expect(exported.status).toBe(200);
    expect(exported.body).toMatchObject({ rows: 2, isTruncated: false });

    const lines = exported.body.csv.split("\r\n");
    expect(lines).toHaveLength(3);
    const header = parseCsvLine(lines[0]);
    expect(header).toEqual([
      "id",
      "name",
      "email",
      "emailVerified",
      "role",
      "banned",
      "banReason",
      "banExpires",
      "createdAt",
      "updatedAt",
      "company",
      "trialEndsAt",
      "tags",
      "meta",
    ]);
    // Hidden field name and values must never appear.
    expect(exported.body.csv).not.toContain("secretNote");
    expect(exported.body.csv).not.toContain("hidden-secret-123");
    expect(exported.body.csv).not.toContain("top-secret-value");

    const aliceRow = Object.fromEntries(
      header.map((col, idx) => [col, parseCsvLine(lines[1])[idx]])
    );
    expect(aliceRow).toMatchObject({
      id: alice.id,
      name: "alice",
      email: alice.email,
      emailVerified: "false",
      role: "user",
      banned: "true",
      banReason: "Spam",
      banExpires: banExpires.toISOString(),
      company: 'Acme, "Inc."',
      trialEndsAt: trialDate,
      tags: '["beta","vip"]',
    });
    expect(JSON.parse(aliceRow.meta)).toEqual({ region: "eu", level: 2 });
    expect(aliceRow.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
    expect(aliceRow.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);

    const bobRow = Object.fromEntries(
      header.map((col, idx) => [col, parseCsvLine(lines[2])[idx]])
    );
    expect(bobRow.name).toBe("'=HYPERLINK(1)");
    expect(bobRow.banReason).toBe("'+SUM(A1:A2)");

    // Search narrows the export and audit log records filter and row count without user content.
    const searched = await app.get("/users/export", app.admin, {
      search: "bob",
      status: "banned",
    });
    expect(searched.status).toBe(200);
    expect(searched.body).toMatchObject({ rows: 1, isTruncated: false });

    const log = await app.get("/audit-log", app.admin, { action: "user.export" });
    expect(log.status).toBe(200);
    expect(log.body.total).toBe(2);
    const detailsList = log.body.entries.map((entry: any) => entry.details);
    expect(detailsList).toEqual(
      expect.arrayContaining([
        { rows: 2, status: "banned" },
        { rows: 1, search: "bob", status: "banned" },
      ])
    );
    const stored = JSON.stringify(log.body.entries);
    expect(stored).not.toContain(alice.email);
    expect(stored).not.toContain("Acme");
    expect(stored).not.toContain("HYPERLINK");
  });

  it("exports only the header row when the filter cannot match anyone", async () => {
    const app = await setup({
      auth: {
        user: {
          additionalFields: {
            plan: { type: "string", required: false },
            hidden: { type: "string", returned: false, required: false },
          },
        },
      },
    });
    // Two-factor plugin is not enabled, so createUserFilter returns null.
    const response = await app.get("/users/export", app.admin, {
      status: "admins-without-two-factor",
    });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      csv: "id,name,email,emailVerified,role,banned,banReason,banExpires,createdAt,updatedAt,plan",
      rows: 0,
      isTruncated: false,
    });
  });

  it("caps exports at the row limit and marks them truncated", async () => {
    expect(MAX_EXPORT_ROWS).toBe(10_000);
    const app = await setup({ dashboard: { auditLog: true } });
    await app.signUp("first");
    await app.signUp("second");

    exportLimits.maxRows = 2;
    onTestFinished(() => {
      exportLimits.maxRows = MAX_EXPORT_ROWS;
    });

    const response = await app.get("/users/export", app.admin, {
      sortBy: "email",
      sortDirection: "asc",
    });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ rows: 2, isTruncated: true });
    expect(response.body.csv.split("\r\n")).toHaveLength(3);

    const log = await app.get("/audit-log", app.admin, { action: "user.export" });
    expect(log.body.entries[0]).toMatchObject({
      action: "user.export",
      status: "success",
      actorId: app.admin.id,
      details: { rows: 2 },
    });
  });

  it("keeps negative numbers, but not formulas in text", () => {
    expect(toCsvCell(-5)).toBe('"-5"');
    expect(toCsvCell("-5+A1")).toBe('"\'-5+A1"');
  });
});
