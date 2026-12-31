import { BetterAuthError, type AuthContext } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import * as z from "zod";
import {
  getAdminOptions,
  getPluginOptions,
  parseRoleList,
  type ActionPowerRule,
  type AdminUser,
  type createAccessMiddleware,
  type DashboardAccess,
  type Powers,
} from "./access.js";
import {
  CUSTOM_ID_PATTERN,
  isSafeHref,
  sanitizeRows,
  validateCustomColumns,
  validateRoleNames,
  type PageCell,
  type PageCellLink,
  type PageColumns,
  type PageRow,
  type ResolvedPageColumn,
  type SerializedPageCell,
} from "./custom-data.js";
import { badRequest } from "./organization-store.js";

const PAGE_SIZE = 25;
const MAX_STATS = 6;
const PAGE_LOAD_FAILED_MESSAGE = "Could not load this page";

export { isSafeHref };
export type {
  PageCell,
  PageCellLink,
  PageColumns,
  PageRow,
  ResolvedPageColumn,
  SerializedPageCell,
};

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
        if (typeof entry.id !== "string" || !CUSTOM_ID_PATTERN.test(entry.id)) {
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
        validateRoleNames(entry.roles, `page "${entry.id}"`);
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
        const columns = validateCustomColumns(`page "${entry.id}"`, entry.columns);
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
        validateRoleNames(entry.roles, `menuLink "${label}"`);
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
          `page "${pageDef.id}"`,
          pageDef.columns,
          rawRows,
          {
            canListUsers: ctx.context.access.canListUsers,
            hasOrganizations:
              getPluginOptions(ctx.context, "organization") !== null,
          },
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
