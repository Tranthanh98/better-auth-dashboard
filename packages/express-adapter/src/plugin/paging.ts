import type { AuthContext, Where } from "better-auth";

interface PageQuery {
  model: string;
  where?: Where[];
  limit: number;
  offset: number;
  sortBy: { field: string; direction: "asc" | "desc" };
}

type Row = { id: string };

/** Dates that are equal are still different objects. */
const toKey = (value: unknown) =>
  value instanceof Date ? value.getTime() : value;

/**
 * Finds one page of a sorted list. Adapters sort by a single field, and
 * databases return rows with equal values in any order, which can differ
 * between pages. Rows whose value continues on another page are therefore read
 * again, sorted by ID. Lists without such values need no extra queries.
 */
export async function findPage<T extends Row>(
  { adapter }: AuthContext,
  { model, where = [], limit, offset, sortBy }: PageQuery
): Promise<T[]> {
  const { field, direction } = sortBy;
  const getValue = (row: Row) => (row as Record<string, unknown>)[field];
  // One more row on each side shows whether a value continues there.
  const before = offset > 0 ? 1 : 0;
  const found = await adapter.findMany<T>({
    model,
    where,
    limit: before + limit + 1,
    offset: offset - before,
    sortBy,
  });
  const rows = found.slice(before, before + limit);
  if (rows.length === 0) return rows;

  const previous = before ? toKey(getValue(found[0])) : undefined;
  const next =
    found.length > before + limit
      ? toKey(getValue(found[found.length - 1]))
      : undefined;
  const split = new Set([previous, next]);
  const result = [...rows];
  await Promise.all(
    [...split].map(async (key) => {
      const start = rows.findIndex((row) => toKey(getValue(row)) === key);
      // Databases sort empty values first or last, so these cannot be counted.
      if (start < 0 || key === null || key === undefined) return;
      const value = getValue(rows[start]) as Where["value"];
      const size = rows.filter((row) => toKey(getValue(row)) === key).length;
      const rowsBefore =
        key === previous
          ? await adapter.count({
              model,
              where: [
                ...where,
                { field, operator: direction === "asc" ? "lt" : "gt", value },
              ],
            })
          : offset + start;
      const position = offset + start - rowsBefore;
      if (position < 0) return;
      const tied = await adapter.findMany<T>({
        model,
        where: [...where, { field, value }],
        limit: size,
        offset: position,
        sortBy: { field: "id", direction: "asc" },
      });
      // Databases can store more precise dates than JavaScript. Values that
      // only look equal here already have a fixed order.
      if (tied.length === size) result.splice(start, size, ...tied);
    })
  );
  return result;
}
