import type { AuthContext, Where } from "better-auth";

interface PageQuery {
  model: string;
  where?: Where[];
  limit: number;
  offset: number;
  sortBy: { field: string; direction: "asc" | "desc" };
}

type Row = { id: string };

/**
 * Conservative check for whether two values could be equal in the database
 * (for example under case- or accent-insensitive collations or rounded dates).
 * False positives only trigger a database check; equal values always match.
 */
function mightBeEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  if (typeof a === "string" && typeof b === "string") {
    return (
      a.trimEnd().localeCompare(b.trimEnd(), undefined, {
        sensitivity: "base",
      }) === 0
    );
  }
  return false;
}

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

  const pageEnd = offset + rows.length;
  const hasStartTie =
    before > 0 &&
    getValue(rows[0]) !== undefined &&
    mightBeEqual(getValue(found[0]), getValue(rows[0]));
  const hasEndTie =
    found.length > before + limit &&
    getValue(rows[rows.length - 1]) !== undefined &&
    mightBeEqual(
      getValue(rows[rows.length - 1]),
      getValue(found[found.length - 1])
    );
  if (!hasStartTie && !hasEndTie) return rows;

  let nullsFirstCache: Promise<boolean> | null = null;
  let nullsCountCache: Promise<number> | null = null;

  const areNullsFirst = () => {
    if (!nullsFirstCache) {
      nullsFirstCache = (async () => {
        if (offset === 0) return getValue(rows[0]) === null;
        if (offset === 1) return getValue(found[0]) === null;
        const [first] = await adapter.findMany<T>({
          model,
          where,
          limit: 1,
          offset: 0,
          sortBy,
        });
        return first !== undefined && getValue(first) === null;
      })();
    }
    return nullsFirstCache;
  };

  const getNullsCount = () => {
    if (!nullsCountCache) {
      nullsCountCache = adapter.count({
        model,
        where: [...where, { field, value: null }],
      });
    }
    return nullsCountCache;
  };

  const getNullsBefore = async () =>
    (await areNullsFirst()) ? await getNullsCount() : 0;

  const getBlock = async (value: Where["value"]) => {
    if (value === null) {
      const [nullsFirst, blockSize] = await Promise.all([
        areNullsFirst(),
        getNullsCount(),
      ]);
      const blockStart = nullsFirst
        ? 0
        : (await adapter.count({ model, where })) - blockSize;
      return { blockStart, blockEnd: blockStart + blockSize };
    }
    const [nullsBefore, strictlyBefore, blockSize] = await Promise.all([
      getNullsBefore(),
      adapter.count({
        model,
        where: [
          ...where,
          { field, operator: direction === "asc" ? "lt" : "gt", value },
        ],
      }),
      adapter.count({
        model,
        where: [...where, { field, value }],
      }),
    ]);
    const blockStart = nullsBefore + strictlyBefore;
    return { blockStart, blockEnd: blockStart + blockSize };
  };

  const result = [...rows];
  let coveredEnd = offset;

  const replaceBoundary = async (anchorIndex: number) => {
    const value = getValue(rows[anchorIndex - offset]) as Where["value"];
    const { blockStart, blockEnd } = await getBlock(value);
    // Ensure the boundary row belongs to this database block (guards rounded
    // timestamps that do not match exact equality) and spans a page boundary.
    if (
      anchorIndex < blockStart ||
      anchorIndex >= blockEnd ||
      (blockStart >= offset && blockEnd <= pageEnd)
    ) {
      return;
    }
    const overlapStart = Math.max(offset, blockStart);
    const overlapEnd = Math.min(pageEnd, blockEnd);
    if (overlapStart < coveredEnd) return;
    const overlapSize = overlapEnd - overlapStart;
    const tied = await adapter.findMany<T>({
      model,
      where: [...where, { field, value }],
      limit: overlapSize,
      offset: overlapStart - blockStart,
      sortBy: { field: "id", direction: "asc" },
    });
    if (tied.length === overlapSize) {
      result.splice(overlapStart - offset, overlapSize, ...tied);
      coveredEnd = overlapEnd;
    }
  };

  if (hasStartTie) {
    await replaceBoundary(offset);
  }
  if (hasEndTie && coveredEnd < pageEnd) {
    await replaceBoundary(pageEnd - 1);
  }
  return result;
}
