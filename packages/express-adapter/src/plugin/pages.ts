import { BetterAuthError, type AuthContext } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import * as z from "zod";
import {
  getAdminOptions,
  parseRoleList,
  type ActionPowerRule,
  type AdminUser,
  type createAccessMiddleware,
  type DashboardAccess,
  type Powers,
} from "./access.js";
import { badRequest } from "./organization-store.js";

const PAGE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const PAGE_SIZE = 25;
const MAX_ROWS = 100;
const MAX_STATS = 6;
const PAGE_LOAD_FAILED_MESSAGE = "Could not load this page";

export interface PageAdmin {
  id: string;
  name: string;
  email: string;
  role: string | null;
}

export interface PageLoadContext {
  admin: PageAdmin;
  search: string;
  page: number;
  pageSize: number;
  context: AuthContext;
}

export interface PageStat {
  label: string;
  value: string | number | bigint;
}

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

export type PageResult<K extends string = string> =
  | {
      stats?: PageStat[];
      rows?: PageRow<K>[];
      total?: number;
      error?: never;
    }
  | {
      error: string;
      stats?: never;
      rows?: never;
      total?: never;
    };

export interface CustomPageOptions<K extends string = never> {
  /** Lowercase letters, digits and dashes, unique. Part of `/pages/<id>`. */
  id: string;
  /** Text in the menu and title of the page. */
  label: string;
  /** Text below the title. */
  description?: string;
  /**
   * Dashboard roles that may open this page. Users in `adminUserIds` always
   * may.
   * @default ["admin"]
   */
  roles?: string[];
  /**
   * Shows a search field. Pass `true`, or its placeholder text.
   * @default false
   */
  search?: boolean | string;
  /** Key and heading of each table column, in order. */
  columns?: Readonly<Record<K, string>>;
  /** Loads data for this page on your server. */
  load: (ctx: PageLoadContext) => PageResult<K> | Promise<PageResult<K>>;
}

export interface MenuLinkOptions {
  /** Text in the menu. */
  label: string;
  /** An `http(s)` URL, or a path of your app starting with `/`. */
  href: string;
  /**
   * Dashboard roles that see this link. Users in `adminUserIds` always see it.
   * This hides the link, but does not protect the target page.
   * @default ["admin"]
   */
  roles?: string[];
}

export interface CustomPageDefinition {
  kind: "page";
  id: string;
  label: string;
  description?: string;
  roles?: string[];
  search?: boolean | string;
  columns?: PageColumns;
  load: (ctx: PageLoadContext) => PageResult<any> | Promise<PageResult<any>>;
}

export interface MenuLinkDefinition {
  kind: "link";
  label: string;
  href: string;
  roles?: string[];
}

export type PageDefinition = CustomPageDefinition | MenuLinkDefinition;

export interface ResolvedPageColumn {
  key: string;
  label: string;
}

export interface ResolvedCustomPage {
  kind: "page";
  id: string;
  label: string;
  description: string | null;
  roles: string[];
  hasExplicitRoles: boolean;
  hasSearch: boolean;
  searchPlaceholder: string | null;
  columns: ResolvedPageColumn[];
  load: (ctx: PageLoadContext) => PageResult<any> | Promise<PageResult<any>>;
}

export interface ResolvedMenuLink {
  kind: "link";
  label: string;
  href: string;
  roles: string[];
  hasExplicitRoles: boolean;
}

export type ResolvedPageEntry = ResolvedCustomPage | ResolvedMenuLink;

export interface SerializedPageStat {
  label: string;
  value: string | number;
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

export type SerializedMenuEntry =
  | {
      kind: "page";
      id: string;
      label: string;
      description: string | null;
      search: string | null;
      columns: ResolvedPageColumn[];
    }
  | {
      kind: "link";
      label: string;
      href: string;
    };

export interface PageRegistry {
  entries: ResolvedPageEntry[];
  pages: Map<string, ResolvedCustomPage>;
  getPage: (id: string) => ResolvedCustomPage | undefined;
  getPowerRules: () => ActionPowerRule[];
  getVisibleMenu: (
    context: AuthContext,
    access: DashboardAccess
  ) => SerializedMenuEntry[];
}

/** Define a custom page backed by a server `load` function, with typed rows. */
export function customPage<K extends string = never>(
  definition: CustomPageOptions<K>
): CustomPageDefinition {
  return {
    ...definition,
    kind: "page",
  };
}

/** Define a menu link to an `http(s)` URL or a `/` path in your app. */
export function menuLink(definition: MenuLinkOptions): MenuLinkDefinition {
  return {
    ...definition,
    kind: "link",
  };
}

export function getPagePower(id: string) {
  return `dashboard:view-page:${id}`;
}

export function canViewPage(powers: Powers, id: string) {
  return powers === "all" || powers.has(getPagePower(id));
}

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

function validateRoles(roles: unknown, entryLabel: string) {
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

function validateColumns(
  pageId: string,
  columns: PageColumns | undefined
): ResolvedPageColumn[] {
  if (columns === undefined) return [];
  if (!columns || typeof columns !== "object" || Array.isArray(columns)) {
    throw new BetterAuthError(
      `adminPanel: page "${pageId}" columns must be an object`
    );
  }
  const resolved: ResolvedPageColumn[] = [];
  for (const [key, label] of Object.entries(columns)) {
    if (!key.trim()) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" has an empty column key`
      );
    }
    if (typeof label !== "string" || !label.trim()) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" column "${key}" label must be a non-empty string`
      );
    }
    resolved.push({ key, label: label.trim() });
  }
  return resolved;
}

function canSeeMenuLink(
  context: AuthContext,
  access: DashboardAccess,
  allowedRoles: string[]
) {
  if (access.powers === "all") return true;
  const { defaultRole } = getAdminOptions(context);
  const userRoles = parseRoleList(access.user.role || defaultRole);
  return userRoles.some((role) => allowedRoles.includes(role));
}

export function createPageRegistry(
  pages: PageDefinition[] | undefined
): PageRegistry {
  const entries: ResolvedPageEntry[] = [];
  const byId = new Map<string, ResolvedCustomPage>();

  if (pages !== undefined) {
    if (!Array.isArray(pages)) {
      throw new BetterAuthError(
        "adminPanel: pages must be an array created with customPage() or menuLink()"
      );
    }
    for (const entry of pages) {
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
        throw new BetterAuthError(
          "adminPanel: each page entry must be created with customPage() or menuLink()"
        );
      }
      if (entry.kind === "page") {
        if (typeof entry.id !== "string" || !PAGE_ID_PATTERN.test(entry.id)) {
          throw new BetterAuthError(
            `adminPanel: page id "${String(entry.id)}" must use lowercase letters, digits and dashes`
          );
        }
        if (byId.has(entry.id)) {
          throw new BetterAuthError(
            `adminPanel: duplicate page id "${entry.id}"`
          );
        }
        if (typeof entry.label !== "string" || !entry.label.trim()) {
          throw new BetterAuthError(
            `adminPanel: page "${entry.id}" label must be a non-empty string`
          );
        }
        if (
          entry.description !== undefined &&
          typeof entry.description !== "string"
        ) {
          throw new BetterAuthError(
            `adminPanel: page "${entry.id}" description must be a string`
          );
        }
        validateRoles(entry.roles, `page "${entry.id}"`);
        if (
          entry.search !== undefined &&
          typeof entry.search !== "boolean" &&
          (typeof entry.search !== "string" || !entry.search.trim())
        ) {
          throw new BetterAuthError(
            `adminPanel: page "${entry.id}" search must be a boolean or a non-empty string`
          );
        }
        if (typeof entry.load !== "function") {
          throw new BetterAuthError(
            `adminPanel: page "${entry.id}" load must be a function`
          );
        }
        const columns = validateColumns(entry.id, entry.columns);
        const resolved: ResolvedCustomPage = {
          kind: "page",
          id: entry.id,
          label: entry.label.trim(),
          description: entry.description?.trim() || null,
          roles: (entry.roles ?? ["admin"]).map((role) => role.trim()),
          hasExplicitRoles: entry.roles !== undefined,
          hasSearch: Boolean(entry.search),
          searchPlaceholder:
            typeof entry.search === "string"
              ? entry.search.trim()
              : entry.search
                ? "Search"
                : null,
          columns,
          load: entry.load,
        };
        byId.set(resolved.id, resolved);
        entries.push(resolved);
      } else if (entry.kind === "link") {
        if (typeof entry.label !== "string" || !entry.label.trim()) {
          throw new BetterAuthError(
            "adminPanel: menuLink label must be a non-empty string"
          );
        }
        const label = entry.label.trim();
        if (!isSafeHref(entry.href)) {
          throw new BetterAuthError(
            `adminPanel: menuLink "${label}" href must be a path starting with "/" or an http(s) URL`
          );
        }
        validateRoles(entry.roles, `menuLink "${label}"`);
        entries.push({
          kind: "link",
          label,
          href: entry.href,
          roles: (entry.roles ?? ["admin"]).map((role) => role.trim()),
          hasExplicitRoles: entry.roles !== undefined,
        });
      } else {
        throw new BetterAuthError(
          "adminPanel: each page entry must be created with customPage() or menuLink()"
        );
      }
    }
  }

  const getPage = (id: string) => byId.get(id);

  const getPowerRules = (): ActionPowerRule[] =>
    [...byId.values()].map((page) => ({
      power: getPagePower(page.id),
      roles: page.roles,
    }));

  const getVisibleMenu = (
    context: AuthContext,
    access: DashboardAccess
  ): SerializedMenuEntry[] => {
    const visible: SerializedMenuEntry[] = [];
    for (const entry of entries) {
      if (entry.kind === "page") {
        if (!canViewPage(access.powers, entry.id)) continue;
        visible.push({
          kind: "page",
          id: entry.id,
          label: entry.label,
          description: entry.description,
          search: entry.searchPlaceholder,
          columns: entry.columns,
        });
      } else {
        if (!canSeeMenuLink(context, access, entry.roles)) continue;
        visible.push({
          kind: "link",
          label: entry.label,
          href: entry.href,
        });
      }
    }
    return visible;
  };

  return { entries, pages: byId, getPage, getPowerRules, getVisibleMenu };
}

export function validatePagesContext(
  context: AuthContext,
  registry: PageRegistry
) {
  const { adminRoles } = getAdminOptions(context);
  for (const entry of registry.entries) {
    if (!entry.hasExplicitRoles) continue;
    const name =
      entry.kind === "page"
        ? `page "${entry.id}"`
        : `menuLink "${entry.label}"`;
    for (const role of entry.roles) {
      if (!adminRoles.includes(role)) {
        throw new BetterAuthError(
          `adminPanel: ${name} includes role "${role}", which cannot open the dashboard`
        );
      }
    }
  }
}

function toPageAdmin(user: AdminUser): PageAdmin {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role ?? null,
  };
}

function sanitizeStats(
  pageId: string,
  rawStats: unknown,
  context: AuthContext
): SerializedPageStat[] {
  if (rawStats === undefined) return [];
  if (!Array.isArray(rawStats)) {
    context.logger.warn(
      `[admin-dashboard] page "${pageId}" returned invalid stats`
    );
    return [];
  }
  let list = rawStats;
  if (list.length > MAX_STATS) {
    context.logger.warn(
      `[admin-dashboard] page "${pageId}" returned ${list.length} stats; truncated to ${MAX_STATS}`
    );
    list = list.slice(0, MAX_STATS);
  }
  const result: SerializedPageStat[] = [];
  let warnedInvalid = false;
  for (const item of list) {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      !Object.hasOwn(item, "label") ||
      !Object.hasOwn(item, "value")
    ) {
      if (!warnedInvalid) {
        warnedInvalid = true;
        context.logger.warn(
          `[admin-dashboard] page "${pageId}" returned an invalid stat`
        );
      }
      continue;
    }
    const { label, value } = item as { label: unknown; value: unknown };
    if (typeof label !== "string" || !label.trim()) {
      if (!warnedInvalid) {
        warnedInvalid = true;
        context.logger.warn(
          `[admin-dashboard] page "${pageId}" returned an invalid stat`
        );
      }
      continue;
    }
    if (typeof value === "string") {
      result.push({ label: label.trim(), value });
    } else if (typeof value === "number" && Number.isFinite(value)) {
      result.push({ label: label.trim(), value });
    } else if (typeof value === "bigint") {
      result.push({ label: label.trim(), value: value.toString() });
    } else if (!warnedInvalid) {
      warnedInvalid = true;
      context.logger.warn(
        `[admin-dashboard] page "${pageId}" returned an invalid stat`
      );
    }
  }
  return result;
}

function sanitizeCell(
  value: unknown,
  canListUsers: boolean
): { ok: true; value: SerializedPageCell } | { ok: false } {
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

function sanitizeRows(
  page: ResolvedCustomPage,
  rawRows: unknown[],
  canListUsers: boolean,
  context: AuthContext
): Record<string, SerializedPageCell>[] {
  if (page.columns.length === 0) return [];
  let list = rawRows;
  if (list.length > MAX_ROWS) {
    context.logger.warn(
      `[admin-dashboard] page "${page.id}" returned ${list.length} rows; truncated to ${MAX_ROWS}`
    );
    list = list.slice(0, MAX_ROWS);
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
          `[admin-dashboard] page "${page.id}" returned an invalid row`
        );
      }
      for (const column of page.columns) {
        out[column.key] = null;
      }
      rows.push(out);
      continue;
    }
    const record = rawRow as Record<string, unknown>;
    for (const column of page.columns) {
      if (!Object.hasOwn(record, column.key)) {
        out[column.key] = null;
        continue;
      }
      const checked = sanitizeCell(record[column.key], canListUsers);
      if (checked.ok) {
        out[column.key] = checked.value;
      } else {
        out[column.key] = null;
        if (!warnedColumns.has(column.key)) {
          warnedColumns.add(column.key);
          context.logger.warn(
            `[admin-dashboard] page "${page.id}" column "${column.key}" returned an invalid cell value`
          );
        }
      }
    }
    rows.push(out);
  }
  return rows;
}

export function createPageEndpoints(
  access: ReturnType<typeof createAccessMiddleware>,
  registry: PageRegistry
) {
  return {
    dashboardGetPage: createAuthEndpoint(
      "/admin-dashboard/page",
      {
        method: "GET",
        use: [access],
        query: z.object({
          id: z.string().min(1),
          search: z.string().trim().max(200).optional(),
          page: z.coerce.number().int().min(1).default(1),
        }),
      },
      async (ctx) => {
        const pageDef = registry.getPage(ctx.query.id);
        if (!pageDef || !canViewPage(ctx.context.access.powers, pageDef.id)) {
          throw new APIError("NOT_FOUND", {
            code: "PAGE_NOT_FOUND",
            message: "Page not found",
          });
        }

        const search = pageDef.hasSearch ? (ctx.query.search ?? "") : "";
        let result: unknown;
        try {
          result = await pageDef.load({
            admin: toPageAdmin(ctx.context.access.user),
            search,
            page: ctx.query.page,
            pageSize: PAGE_SIZE,
            context: ctx.context,
          });
        } catch (error) {
          ctx.context.logger.error(
            `[admin-dashboard] page "${pageDef.id}" failed`,
            error
          );
          throw new APIError("INTERNAL_SERVER_ERROR", {
            code: "PAGE_FAILED",
            message: PAGE_LOAD_FAILED_MESSAGE,
          });
        }

        if (!result || typeof result !== "object" || Array.isArray(result)) {
          ctx.context.logger.error(
            `[admin-dashboard] page "${pageDef.id}" returned an invalid result`
          );
          throw new APIError("INTERNAL_SERVER_ERROR", {
            code: "PAGE_FAILED",
            message: PAGE_LOAD_FAILED_MESSAGE,
          });
        }

        if ("error" in result) {
          const error = (result as { error?: unknown }).error;
          if (typeof error === "string") {
            throw badRequest(
              "PAGE_ERROR",
              error.trim() || PAGE_LOAD_FAILED_MESSAGE
            );
          }
          if (error !== undefined && error !== null && error !== false) {
            ctx.context.logger.error(
              `[admin-dashboard] page "${pageDef.id}" failed`,
              error
            );
            throw new APIError("INTERNAL_SERVER_ERROR", {
              code: "PAGE_FAILED",
              message: PAGE_LOAD_FAILED_MESSAGE,
            });
          }
        }

        const payload = result as Record<string, unknown>;
        let rawRows: unknown[] = [];
        if (Object.hasOwn(payload, "rows") && payload.rows !== undefined) {
          if (!Array.isArray(payload.rows)) {
            ctx.context.logger.error(
              `[admin-dashboard] page "${pageDef.id}" returned invalid rows`
            );
            throw new APIError("INTERNAL_SERVER_ERROR", {
              code: "PAGE_FAILED",
              message: PAGE_LOAD_FAILED_MESSAGE,
            });
          }
          rawRows = payload.rows;
        }

        let total: number | null = null;
        if (Object.hasOwn(payload, "total") && payload.total !== undefined) {
          if (
            typeof payload.total === "number" &&
            Number.isInteger(payload.total) &&
            payload.total >= 0
          ) {
            total = payload.total;
          } else {
            ctx.context.logger.warn(
              `[admin-dashboard] page "${pageDef.id}" returned an invalid total`
            );
          }
        }

        const stats = sanitizeStats(
          pageDef.id,
          Object.hasOwn(payload, "stats") ? payload.stats : undefined,
          ctx.context
        );
        const rows = sanitizeRows(
          pageDef,
          rawRows,
          ctx.context.access.canListUsers,
          ctx.context
        );

        return ctx.json({
          id: pageDef.id,
          stats,
          rows,
          total,
          page: ctx.query.page,
          pageSize: PAGE_SIZE,
        });
      }
    ),
  };
}
