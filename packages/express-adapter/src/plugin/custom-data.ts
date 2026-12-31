import { BetterAuthError, type AuthContext } from "better-auth";

export const CUSTOM_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
export const MAX_CUSTOM_ROWS = 100;

export type PageCellLink =
  | { text: string; userId: string; organizationId?: never; href?: never }
  | { text: string; organizationId: string; userId?: never; href?: never }
  | { text: string; href: string; userId?: never; organizationId?: never };

export type PageCell =
  | string
  | number
  | bigint
  | boolean
  | Date
  | null
  | undefined
  | PageCellLink;

export type PageColumns = Readonly<Record<string, string>>;

export type PageRow<K extends string = string> = {
  [P in K]?: PageCell;
};

export interface ResolvedPageColumn {
  key: string;
  label: string;
}

export type SerializedPageCell =
  | string
  | number
  | boolean
  | null
  | { type: "date"; value: string }
  | { type: "user"; text: string; userId: string }
  | { type: "organization"; text: string; organizationId: string }
  | { type: "link"; text: string; href: string };

/**
 * Decides whether an address is safe for `menuLink()` and link cells.
 * Allows `/` app paths (excluding `//` and `/\`) and `http(s)` URLs.
 */
export function isSafeHref(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (/^\s/.test(value) || CONTROL_CHAR_PATTERN.test(value)) return false;
  if (value.startsWith("/")) {
    return !/^\/[/\\]/.test(value);
  }
  if (!/^https?:\/\/[^/\\]/i.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.hostname.length > 0
    );
  } catch {
    return false;
  }
}

export function validateRoleNames(roles: unknown, entryLabel: string) {
  if (roles === undefined) return;
  if (
    !Array.isArray(roles) ||
    roles.some((role) => typeof role !== "string" || !role.trim())
  ) {
    throw new BetterAuthError(
      `adminPanel: ${entryLabel} roles must be an array of role names`
    );
  }
}

export function validateCustomColumns(
  entryLabel: string,
  columns: PageColumns | undefined
): ResolvedPageColumn[] {
  if (columns === undefined) return [];
  if (!columns || typeof columns !== "object" || Array.isArray(columns)) {
    throw new BetterAuthError(
      `adminPanel: ${entryLabel} columns must be an object`
    );
  }
  const resolved: ResolvedPageColumn[] = [];
  for (const [key, label] of Object.entries(columns)) {
    if (!key.trim()) {
      throw new BetterAuthError(
        `adminPanel: ${entryLabel} has an empty column key`
      );
    }
    if (typeof label !== "string" || !label.trim()) {
      throw new BetterAuthError(
        `adminPanel: ${entryLabel} column "${key}" label must be a non-empty string`
      );
    }
    resolved.push({ key, label: label.trim() });
  }
  return resolved;
}

export interface CellSanitizeOptions {
  canListUsers: boolean;
  hasOrganizations?: boolean;
}

export function sanitizeCell(
  value: unknown,
  options: CellSanitizeOptions
): { ok: true; value: SerializedPageCell } | { ok: false } {
  const { canListUsers, hasOrganizations = true } = options;
  if (value === null || value === undefined) {
    return { ok: true, value: null };
  }
  if (typeof value === "string" || typeof value === "boolean") {
    return { ok: true, value };
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? { ok: true, value } : { ok: false };
  }
  if (typeof value === "bigint") {
    return { ok: true, value: value.toString() };
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? { ok: false }
      : { ok: true, value: { type: "date", value: value.toISOString() } };
  }
  if (typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (
      !Object.hasOwn(obj, "text") ||
      typeof obj.text !== "string" ||
      !obj.text.trim()
    ) {
      return { ok: false };
    }
    const text = obj.text;
    const hasUser = Object.hasOwn(obj, "userId") && obj.userId !== undefined;
    const hasOrg =
      Object.hasOwn(obj, "organizationId") && obj.organizationId !== undefined;
    const hasHref = Object.hasOwn(obj, "href") && obj.href !== undefined;
    const targetCount = Number(hasUser) + Number(hasOrg) + Number(hasHref);
    if (targetCount !== 1) return { ok: false };

    if (hasUser) {
      if (typeof obj.userId !== "string" || !obj.userId.trim()) {
        return { ok: false };
      }
      if (!canListUsers) return { ok: true, value: text };
      return { ok: true, value: { type: "user", text, userId: obj.userId } };
    }
    if (hasOrg) {
      if (
        typeof obj.organizationId !== "string" ||
        !obj.organizationId.trim()
      ) {
        return { ok: false };
      }
      if (!hasOrganizations) return { ok: true, value: text };
      return {
        ok: true,
        value: {
          type: "organization",
          text,
          organizationId: obj.organizationId,
        },
      };
    }
    if (hasHref) {
      if (!isSafeHref(obj.href)) return { ok: false };
      return { ok: true, value: { type: "link", text, href: obj.href } };
    }
  }
  return { ok: false };
}

export function sanitizeRows(
  entryLabel: string,
  columns: ResolvedPageColumn[],
  rawRows: unknown[],
  options: CellSanitizeOptions,
  context: AuthContext
): Record<string, SerializedPageCell>[] {
  if (columns.length === 0) return [];
  let list = rawRows;
  if (list.length > MAX_CUSTOM_ROWS) {
    context.logger.warn(
      `[admin-dashboard] ${entryLabel} returned ${list.length} rows; truncated to ${MAX_CUSTOM_ROWS}`
    );
    list = list.slice(0, MAX_CUSTOM_ROWS);
  }
  const warnedColumns = new Set<string>();
  let warnedInvalidRow = false;
  const rows: Record<string, SerializedPageCell>[] = [];

  for (const rawRow of list) {
    const out = Object.create(null) as Record<string, SerializedPageCell>;
    if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) {
      if (!warnedInvalidRow) {
        warnedInvalidRow = true;
        context.logger.warn(
          `[admin-dashboard] ${entryLabel} returned an invalid row`
        );
      }
      for (const column of columns) {
        out[column.key] = null;
      }
      rows.push(out);
      continue;
    }
    const record = rawRow as Record<string, unknown>;
    for (const column of columns) {
      if (!Object.hasOwn(record, column.key)) {
        out[column.key] = null;
        continue;
      }
      const checked = sanitizeCell(record[column.key], options);
      if (checked.ok) {
        out[column.key] = checked.value;
      } else {
        out[column.key] = null;
        if (!warnedColumns.has(column.key)) {
          warnedColumns.add(column.key);
          context.logger.warn(
            `[admin-dashboard] ${entryLabel} column "${column.key}" returned an invalid cell value`
          );
        }
      }
    }
    rows.push(out);
  }
  return rows;
}
