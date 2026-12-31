import type { AuthContext } from "better-auth";
import { describe, expect, it } from "vitest";
import { findPage } from "../src/plugin/paging.js";
import { setup } from "./helpers.js";

type Row = { id: string; name: string | null };

/** Returns rows with equal names in another order for every page, as PostgreSQL may. */
function createUnstableAdapter(rows: Row[]) {
  let calls = 0;
  const matches = (row: any, where: any[] = []) =>
    where.every(({ field, operator = "eq", value }) =>
      operator === "eq" ? row[field] === value
        : operator === "lt" ? row[field] < value
        : operator === "gt" ? row[field] > value
        : false
    );
  const adapter = {
    findMany: async ({ where, limit, offset, sortBy }: any) => {
      calls++;
      const sign = sortBy.direction === "asc" ? 1 : -1;
      const tie = (id: string) => (Number(id) * 7919 + offset * 31 + limit) % 101;
      return rows
        .filter((row) => matches(row, where))
        .sort((a: any, b: any) => {
          const [x, y] = [a[sortBy.field] ?? "", b[sortBy.field] ?? ""];
          return x === y ? tie(a.id) - tie(b.id) : x < y ? -sign : sign;
        })
        .slice(offset, offset + limit);
    },
    count: async ({ where }: any) => {
      calls++;
      return rows.filter((row) => matches(row, where)).length;
    },
  };
  return { context: { adapter } as unknown as AuthContext, getCalls: () => calls };
}

async function readAll(context: AuthContext, total: number, limit: number, direction: "asc" | "desc") {
  const rows: Row[] = [];
  for (let offset = 0; offset < total; offset += limit) {
    const page = await findPage<Row>(context, {
      model: "user",
      limit,
      offset,
      sortBy: { field: "name", direction },
    });
    expect(page).toHaveLength(Math.min(limit, total - offset));
    rows.push(...page);
  }
  return rows;
}

describe("findPage", () => {
  const names = [
    ...Array(3).fill("a"), ...Array(25).fill("b"), "c", ...Array(8).fill("d"), "e", "f",
  ];
  const rows = names.map((name, index) => ({ id: String(100 + index), name }));

  it.each([
    [1, "asc"], [4, "asc"], [7, "desc"], [10, "asc"], [10, "desc"], [100, "asc"],
  ] as const)("returns every row once and in order, %i per page, %s", async (limit, direction) => {
    const { context } = createUnstableAdapter(rows);
    const found = await readAll(context, rows.length, limit, direction);
    expect(new Set(found.map((row) => row.id)).size).toBe(rows.length);
    const sorted = [...names].sort();
    expect(found.map((row) => row.name)).toEqual(direction === "asc" ? sorted : sorted.reverse());
  });

  it("needs one query when no value continues on another page", async () => {
    const { context, getCalls } = createUnstableAdapter(
      Array.from({ length: 30 }, (_, index) => ({ id: String(100 + index), name: `n${index}` }))
    );
    await findPage(context, { model: "user", limit: 10, offset: 10, sortBy: { field: "name", direction: "asc" } });
    expect(getCalls()).toBe(1);
  });

  it("does not fail on empty values", async () => {
    const { context } = createUnstableAdapter(
      Array.from({ length: 6 }, (_, index) => ({ id: String(100 + index), name: null }))
    );
    expect(await readAll(context, 6, 2, "asc")).toHaveLength(6);
  });
});

describe("lists with equal values", () => {
  const COUNT = 60;

  async function setupEqualUsers() {
    const app = await setup();
    const date = new Date(1_700_000_000_123);
    const ids = Array.from({ length: COUNT }, (_, index) => `same-${String((index * 37) % COUNT).padStart(2, "0")}`);
    for (const id of ids) {
      await app.query(
        'insert into "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role) values (?, ?, ?, ?, ?, ?, ?)',
        id, "Same", `${id}@equal.example`, true, date, date, "user"
      );
      await app.query(
        'insert into member (id, "organizationId", "userId", role, "createdAt") values (?, ?, ?, ?, ?)',
        `m-${id}`, app.org.id, id, "member", date
      );
    }
    return app;
  }

  it("shows every member and user once", async () => {
    const app = await setupEqualUsers();
    const read = async (path: string, key: string, query: object) => {
      const ids: string[] = [];
      for (let offset = 0; ; offset += 7) {
        const { status, body } = await app.get(path, app.admin, { ...query, limit: 7, offset });
        expect(status).toBe(200);
        ids.push(...body[key].map((row: { id: string }) => row.id));
        if (offset + 7 >= body.total) return { ids, total: body.total };
      }
    };
    const members = await read("/organization/members", "members", { organizationId: app.org.id });
    expect(members.total).toBe(COUNT + 1);
    expect(new Set(members.ids).size).toBe(members.total);
    // Equal values are sorted by ID, which shows that the second query worked.
    const imported = members.ids.filter((id) => id.startsWith("m-same"));
    expect(imported).toEqual([...imported].sort());

    for (const query of [
      { sortBy: "name", sortDirection: "asc" },
      { sortBy: "createdAt", sortDirection: "desc" },
      { sortBy: "name", sortDirection: "desc", search: "equal.example" },
      { sortBy: "createdAt", sortDirection: "asc", status: "active" },
    ]) {
      const users = await read("/users", "users", query);
      expect(new Set(users.ids).size, JSON.stringify(query)).toBe(users.total);
      const same = users.ids.filter((id) => id.startsWith("same"));
      expect(same, JSON.stringify(query)).toEqual([...same].sort());
    }
  });
});
