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

  it.each(["first", "last"] as const)("includes preceding null rows in the tie offset (nulls %s)", async (nulls) => {
    const data: Row[] = [
      { id: "z", name: null },
      { id: "c", name: "t" },
      { id: "b", name: "t" },
      { id: "a", name: "t" },
      { id: "d", name: "t" },
      { id: "e", name: "u" },
    ];
    const compare = (a: string | null, b: string | null) => {
      if (a === b) return 0;
      if (a === null) return nulls === "first" ? -1 : 1;
      if (b === null) return nulls === "first" ? 1 : -1;
      return a < b ? -1 : 1;
    };
    const matches = (row: Row, where: any[] = []) =>
      where.every(({ field, operator = "eq", value }) => {
        const current = row[field as keyof Row];
        if (operator === "eq") return current === value;
        if (current === null || value === null) return false;
        return operator === "lt" ? current < value : operator === "gt" ? current > value : false;
      });
    const adapter = {
      findMany: async ({ where, limit, offset, sortBy }: any) => {
        const sign = sortBy.direction === "asc" ? 1 : -1;
        return data
          .filter((row) => matches(row, where))
          .sort((x, y) => {
            if (sortBy.field === "id") return x.id < y.id ? -sign : x.id > y.id ? sign : 0;
            const order = compare(x.name, y.name);
            return order === 0 ? 0 : order * sign;
          })
          .slice(offset, offset + limit);
      },
      count: async ({ where }: any) => data.filter((row) => matches(row, where)).length,
    };
    const found = await readAll({ adapter } as unknown as AuthContext, data.length, 2, "asc");
    expect(found.map((row) => row.id)).toEqual(
      nulls === "first" ? ["z", "a", "b", "c", "d", "e"] : ["a", "b", "c", "d", "e", "z"]
    );
  });

  it.each([true, false])("uses database equality for tie detection (nocase: %s)", async (nocase) => {
    const data: Row[] = [
      { id: "z", name: "a" },
      { id: "y", name: "a" },
      { id: "x", name: "A" },
      { id: "w", name: "a" },
    ];
    const norm = (value: string | null) => (nocase && value !== null ? value.toLowerCase() : value);
    const matches = (row: Row, where: any[] = []) =>
      where.every(({ field, operator = "eq", value }) => {
        const [a, b] = [norm(row[field as keyof Row]), norm(value)];
        if (operator === "eq") return a === b;
        if (a === null || b === null) return false;
        return operator === "lt" ? a < b : operator === "gt" ? a > b : false;
      });
    const adapter = {
      findMany: async ({ where, limit, offset, sortBy }: any) => {
        const sign = sortBy.direction === "asc" ? 1 : -1;
        return data
          .filter((row) => matches(row, where))
          .sort((a, b) => {
            if (sortBy.field === "id") return a.id < b.id ? -sign : a.id > b.id ? sign : 0;
            const [x, y] = [norm(a.name)!, norm(b.name)!];
            return x === y ? 0 : x < y ? -sign : sign;
          })
          .slice(offset, offset + limit);
      },
      count: async ({ where }: any) => data.filter((row) => matches(row, where)).length,
    };
    const found = await readAll({ adapter } as unknown as AuthContext, data.length, 2, "asc");
    expect(found.map((row) => row.id)).toEqual(nocase ? ["w", "x", "y", "z"] : ["x", "w", "y", "z"]);
  });

  it.each(["asc", "desc"] as const)("stays consistent across pages with sub-millisecond timestamps (%s)", async (direction) => {
    const baseMs = 1_700_000_000_000;
    // Stored with microsecond precision; JS Date truncates to whole milliseconds.
    const data = [
      { id: "c", createdAtUs: baseMs * 1000 },
      { id: "b", createdAtUs: baseMs * 1000 },
      { id: "a", createdAtUs: baseMs * 1000 },
      { id: "d", createdAtUs: baseMs * 1000 + 500 },
    ];
    const toUs = (value: unknown) => (value instanceof Date ? value.getTime() * 1000 : Number(value));
    const matches = (row: (typeof data)[number], where: any[] = []) =>
      where.every(({ field, operator = "eq", value }) => {
        if (field !== "createdAt") return false;
        if (value === null) return false;
        const target = toUs(value);
        return operator === "eq"
          ? row.createdAtUs === target
          : operator === "lt"
            ? row.createdAtUs < target
            : operator === "gt"
              ? row.createdAtUs > target
              : false;
      });
    const adapter = {
      findMany: async ({ where, limit, offset, sortBy }: any) => {
        const sign = sortBy.direction === "asc" ? 1 : -1;
        return data
          .filter((row) => matches(row, where))
          .sort((x, y) => {
            if (sortBy.field === "id") return x.id < y.id ? -sign : x.id > y.id ? sign : 0;
            return x.createdAtUs === y.createdAtUs ? 0 : x.createdAtUs < y.createdAtUs ? -sign : sign;
          })
          .slice(offset, offset + limit)
          .map((row) => ({ id: row.id, createdAt: new Date(Math.floor(row.createdAtUs / 1000)) }));
      },
      count: async ({ where }: any) => data.filter((row) => matches(row, where)).length,
    };
    const context = { adapter } as unknown as AuthContext;
    const ids: string[] = [];
    for (let offset = 0; offset < data.length; offset += 2) {
      const page = await findPage<{ id: string; createdAt: Date }>(context, {
        model: "user",
        limit: 2,
        offset,
        sortBy: { field: "createdAt", direction },
      });
      ids.push(...page.map((row) => row.id));
    }
    expect(ids).toEqual(direction === "asc" ? ["a", "b", "c", "d"] : ["d", "a", "b", "c"]);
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

  it("shows every team member once when createdAt has nulls and ties", async () => {
    const app = await setup({ organization: { teams: { enabled: true } } });
    const [team] = await app.query('select id from team where "organizationId" = ?', app.org.id);
    const t = new Date(1_700_000_000_000);
    const u = new Date(1_700_000_010_000);
    const entries: Array<[string, Date | null]> = [
      ["tm-z", null],
      ["tm-c", t],
      ["tm-b", t],
      ["tm-a", t],
      ["tm-d", t],
      ["tm-e", u],
    ];
    for (const [id, createdAt] of entries) {
      const user = await app.signUp(id);
      await app.query(
        'insert into "teamMember" (id, "teamId", "userId", "createdAt") values (?, ?, ?, ?)',
        id, team.id, user.id, createdAt
      );
    }
    const ids: string[] = [];
    let total = 0;
    for (let offset = 0; ; offset += 2) {
      const { status, body } = await app.get("/organization/team-members", app.admin, {
        organizationId: app.org.id,
        teamId: team.id,
        limit: 2,
        offset,
      });
      expect(status).toBe(200);
      total = body.total;
      ids.push(...body.members.map((row: { id: string }) => row.id));
      if (offset + 2 >= total) break;
    }
    expect(total).toBe(entries.length + 1);
    expect(ids).toHaveLength(total);
    expect(new Set(ids).size).toBe(total);
    const tied = ids.filter((id) => ["tm-a", "tm-b", "tm-c", "tm-d"].includes(id));
    expect(tied).toEqual(["tm-a", "tm-b", "tm-c", "tm-d"]);
  });
});
