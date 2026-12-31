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
  executeAction,
  formatFieldLabel,
  rawInputSchema,
  serializeAction,
  validateActionFields,
  validateActionInput,
  type ActionFields,
  type ActionResult,
  type InferActionInput,
  type ResolvedActionField,
} from "./actions.js";
import { exportLimits, toCsv } from "./csv.js";
import {
  CUSTOM_ID_PATTERN,
  isSafeHref,
  MAX_CUSTOM_ROWS,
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
const MAX_FILTERS = 6;
const MAX_FILTER_OPTIONS = 50;
const MAX_PAGE_FILTERS_JSON_LENGTH = 4000;
const MAX_ROW_ID_LENGTH = 200;
const MAX_EXPORT_PAGES = 100;
const PAGE_LOAD_FAILED_MESSAGE = "Could not load this page";
const PAGE_EXPORT_FAILED_MESSAGE = "Could not export this page";
const RESERVED_FILTER_KEYS = new Set(["search", "page", "id", "filters"]);
const RESERVED_ROW_ACTION_COLUMNS = new Set(["rowId", "rowActions"]);
export const PAGE_RESERVED_AUDIT_FIELD_NAMES = new Set(["page", "rowId"]);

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

export type PageFilterOption =
  | string
  | {
      readonly value: string;
      readonly label: string;
    };

export interface PageFilterDefinition {
  /** Label shown on the filter select. Defaults to a readable form of the key. */
  label?: string;
  /** Allowed option values (plain strings or `{ value, label }` pairs). */
  options: readonly PageFilterOption[];
}

export type PageFilters = Readonly<Record<string, PageFilterDefinition>>;

type FilterOptionValue<O> = O extends string
  ? O
  : O extends { readonly value: infer V extends string }
    ? V
    : never;

export type InferPageFilters<TFilters extends PageFilters> = {
  [K in keyof TFilters]: FilterOptionValue<
    TFilters[K]["options"][number]
  > | null;
};

export interface PageLoadContext<
  TFilters extends PageFilters = Record<never, never>,
> {
  admin: PageAdmin;
  search: string;
  filters: keyof TFilters extends never
    ? Record<string, string | null>
    : InferPageFilters<TFilters>;
  page: number;
  pageSize: number;
  context: AuthContext;
}

export interface PageStat {
  label: string;
  value: string | number | bigint;
}

type PageRowActionMeta<K extends string = never> = ("rowId" extends K
  ? unknown
  : { rowId?: string }) &
  ("rowActions" extends K ? unknown : { rowActions?: readonly string[] });

export type PageRowWithActions<K extends string = string> = string extends K
  ? { [x: string]: PageCell | readonly string[] | undefined }
  : PageRow<K> & PageRowActionMeta<K>;

type StrictPageRow<
  K extends string,
  TRow extends object,
> = string extends keyof TRow
  ? PageRowWithActions<string>
  : TRow &
      PageRowWithActions<K> & {
        [P in Exclude<keyof TRow, K | "rowId" | "rowActions">]: never;
      };

type StrictPageResult<
  K extends string,
  TRow extends object,
> =
  | {
      stats?: PageStat[];
      rows?: StrictPageRow<K, TRow>[];
      total?: number;
      error?: never;
    }
  | {
      error: string;
      stats?: never;
      rows?: never;
      total?: never;
    };

export type PageResult<K extends string = string> =
  | {
      stats?: PageStat[];
      rows?: PageRowWithActions<K>[];
      total?: number;
      error?: never;
    }
  | {
      error: string;
      stats?: never;
      rows?: never;
      total?: never;
    };

export interface PageRowActionContext<
  TFields extends ActionFields = Record<never, never>,
> {
  rowId: string;
  input: InferActionInput<TFields>;
  admin: PageAdmin;
  runId: string;
  context: AuthContext;
}

export interface PageRowActionOptions<
  TFields extends ActionFields = Record<never, never>,
> {
  /** Lowercase letters, digits and dashes, unique within the page. */
  id: string;
  /** Text of the button and the dialog's title. */
  label: string;
  /** Shown in the dialog. */
  description?: string;
  /**
   * Dashboard roles that may run this row action. Defaults to the parent page's
   * `roles`. Users in `adminUserIds` always may.
   */
  roles?: string[];
  /**
   * Style the button as destructive.
   * @default false
   */
  destructive?: boolean;
  /** Input to ask the admin for before running. */
  fields?: TFields;
  /** Runs on your server when the admin submits the dialog. */
  run: (
    ctx: PageRowActionContext<TFields>
  ) => ActionResult | Promise<ActionResult>;
}

export interface PageRowActionDefinition {
  kind: "page-row-action";
  id: string;
  label: string;
  description?: string;
  roles?: string[];
  destructive?: boolean;
  fields?: ActionFields;
  run: (ctx: any) => ActionResult | Promise<ActionResult>;
}

export interface PageExportOptions {
  /**
   * Dashboard roles that may export this page as CSV. Defaults to the parent
   * page's `roles`. Users in `adminUserIds` always may.
   */
  roles?: string[];
}

export interface CustomPageOptions<
  K extends string = never,
  TFilters extends PageFilters = Record<never, never>,
  TRow extends object = PageRowWithActions<NoInfer<K>>,
> {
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
  /** Dropdown filters shown next to search and passed typed to `load`. */
  filters?: TFilters;
  /** Key and heading of each table column, in order. */
  columns?: Readonly<Record<K, string>>;
  /**
   * Actions shown on rows that return a `rowId`. Create them with
   * `pageRowAction()`.
   */
  rowActions?: PageRowActionDefinition[];
  /**
   * Allow exporting matching rows as CSV. Pass `true` or `{ roles }`.
   * Requires `columns`.
   * @default false
   */
  export?: boolean | PageExportOptions;
  /** Loads data for this page on your server. */
  load: (
    ctx: PageLoadContext<TFilters>
  ) =>
    | StrictPageResult<NoInfer<K>, TRow>
    | Promise<StrictPageResult<NoInfer<K>, TRow>>;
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
  filters?: PageFilters;
  columns?: PageColumns;
  rowActions?: PageRowActionDefinition[];
  export?: boolean | PageExportOptions;
  load: (ctx: PageLoadContext<any>) => PageResult<any> | Promise<PageResult<any>>;
}

export interface MenuLinkDefinition {
  kind: "link";
  label: string;
  href: string;
  roles?: string[];
}

export type PageDefinition = CustomPageDefinition | MenuLinkDefinition;

export interface ResolvedPageFilterOption {
  value: string;
  label: string;
}

export interface ResolvedPageFilter {
  key: string;
  label: string;
  options: ResolvedPageFilterOption[];
}

export interface ResolvedPageRowAction {
  id: string;
  label: string;
  description: string | null;
  roles: string[];
  hasExplicitRoles: boolean;
  isDestructive: boolean;
  fields: Map<string, ResolvedActionField>;
  run: (ctx: any) => ActionResult | Promise<ActionResult>;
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
  filters: ResolvedPageFilter[];
  columns: ResolvedPageColumn[];
  rowActions: Map<string, ResolvedPageRowAction>;
  exportRoles: string[] | null;
  hasExplicitExportRoles: boolean;
  load: (ctx: PageLoadContext<any>) => PageResult<any> | Promise<PageResult<any>>;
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

export interface SerializedPageRowMeta {
  id: string;
  actions: string[];
}

export type SerializedPageRowAction = ReturnType<typeof serializeAction>;

export type SerializedMenuEntry =
  | {
      kind: "page";
      id: string;
      label: string;
      description: string | null;
      search: string | null;
      filters: ResolvedPageFilter[];
      columns: ResolvedPageColumn[];
      canExport: boolean;
      rowActions: SerializedPageRowAction[];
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
  getRowAction: (
    pageId: string,
    actionId: string
  ) => ResolvedPageRowAction | undefined;
  getPowerRules: () => ActionPowerRule[];
  getVisibleMenu: (
    context: AuthContext,
    access: DashboardAccess
  ) => SerializedMenuEntry[];
}

/** Define a custom page backed by a server `load` function, with typed rows and filters. */
export function customPage<
  K extends string = never,
  const TFilters extends PageFilters = Record<never, never>,
  TRow extends object = PageRowWithActions<NoInfer<K>>,
>(
  definition: CustomPageOptions<K, TFilters, TRow>
): CustomPageDefinition {
  return {
    ...definition,
    kind: "page",
  };
}

/** Define a row action for a `customPage()`, with typed `input`. */
export function pageRowAction<
  const TFields extends ActionFields = Record<never, never>,
>(definition: PageRowActionOptions<TFields>): PageRowActionDefinition {
  return {
    ...definition,
    kind: "page-row-action",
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

export function getPageRowActionPower(pageId: string, actionId: string) {
  return `dashboard:run-page-action:${pageId}:${actionId}`;
}

export function canRunPageRowAction(
  powers: Powers,
  pageId: string,
  actionId: string
) {
  return powers === "all" || powers.has(getPageRowActionPower(pageId, actionId));
}

export function getPageExportPower(pageId: string) {
  return `dashboard:export-page:${pageId}`;
}

export function canExportPage(powers: Powers, pageId: string) {
  return powers === "all" || powers.has(getPageExportPower(pageId));
}

function validatePageFilters(
  pageId: string,
  filters: PageFilters | undefined
): ResolvedPageFilter[] {
  if (filters === undefined) return [];
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) {
    throw new BetterAuthError(
      `adminPanel: page "${pageId}" filters must be an object`
    );
  }
  const entries = Object.entries(filters);
  if (entries.length > MAX_FILTERS) {
    throw new BetterAuthError(
      `adminPanel: page "${pageId}" can define at most ${MAX_FILTERS} filters`
    );
  }
  const resolved: ResolvedPageFilter[] = [];
  for (const [key, filter] of entries) {
    if (!CUSTOM_ID_PATTERN.test(key)) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" filter key "${key}" must use lowercase letters, digits and dashes`
      );
    }
    if (RESERVED_FILTER_KEYS.has(key)) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" filter key "${key}" is reserved`
      );
    }
    if (!filter || typeof filter !== "object" || Array.isArray(filter)) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" filter "${key}" must be an object`
      );
    }
    if (
      filter.label !== undefined &&
      (typeof filter.label !== "string" || !filter.label.trim())
    ) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" filter "${key}" label must be a non-empty string`
      );
    }
    if (
      !Array.isArray(filter.options) ||
      filter.options.length === 0 ||
      filter.options.length > MAX_FILTER_OPTIONS
    ) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" filter "${key}" options must be an array of 1 to ${MAX_FILTER_OPTIONS} items`
      );
    }
    const seen = new Set<string>();
    const options: ResolvedPageFilterOption[] = [];
    for (const option of filter.options) {
      let value: string;
      let label: string;
      if (typeof option === "string") {
        if (!option.trim()) {
          throw new BetterAuthError(
            `adminPanel: page "${pageId}" filter "${key}" options cannot contain empty values`
          );
        }
        value = option;
        label = option;
      } else if (
        option &&
        typeof option === "object" &&
        !Array.isArray(option) &&
        typeof option.value === "string" &&
        option.value.trim() &&
        typeof option.label === "string" &&
        option.label.trim()
      ) {
        value = option.value;
        label = option.label.trim();
      } else {
        throw new BetterAuthError(
          `adminPanel: page "${pageId}" filter "${key}" options must be non-empty strings or { value, label } objects`
        );
      }
      if (seen.has(value)) {
        throw new BetterAuthError(
          `adminPanel: page "${pageId}" filter "${key}" has duplicate option "${value}"`
        );
      }
      seen.add(value);
      options.push({ value, label });
    }
    resolved.push({
      key,
      label: filter.label?.trim() || formatFieldLabel(key),
      options,
    });
  }
  if (resolved.length > 0) {
    const worstCase: Record<string, string> = {};
    for (const filter of resolved) {
      let longestValue = filter.options[0].value;
      let longestLen = JSON.stringify(longestValue).length;
      for (let i = 1; i < filter.options.length; i++) {
        const candidate = filter.options[i].value;
        const len = JSON.stringify(candidate).length;
        if (len > longestLen) {
          longestValue = candidate;
          longestLen = len;
        }
      }
      worstCase[filter.key] = longestValue;
    }
    if (JSON.stringify(worstCase).length > MAX_PAGE_FILTERS_JSON_LENGTH) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" filter options can exceed the ${MAX_PAGE_FILTERS_JSON_LENGTH}-character filter limit when serialized`
      );
    }
  }
  return resolved;
}

function validatePageRowActions(
  pageId: string,
  pageRoles: string[],
  columns: ResolvedPageColumn[],
  rowActions: PageRowActionDefinition[] | undefined
): Map<string, ResolvedPageRowAction> {
  const bucket = new Map<string, ResolvedPageRowAction>();
  if (rowActions === undefined) return bucket;
  if (!Array.isArray(rowActions)) {
    throw new BetterAuthError(
      `adminPanel: page "${pageId}" rowActions must be an array created with pageRowAction()`
    );
  }
  if (rowActions.length === 0) return bucket;
  if (columns.length === 0) {
    throw new BetterAuthError(
      `adminPanel: page "${pageId}" rowActions requires columns`
    );
  }
  for (const column of columns) {
    if (RESERVED_ROW_ACTION_COLUMNS.has(column.key)) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" cannot use column key "${column.key}" when rowActions is configured`
      );
    }
  }
  for (const action of rowActions) {
    if (
      !action ||
      typeof action !== "object" ||
      Array.isArray(action) ||
      action.kind !== "page-row-action"
    ) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" each row action must be created with pageRowAction()`
      );
    }
    if (typeof action.id !== "string" || !CUSTOM_ID_PATTERN.test(action.id)) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" row action id "${String(action.id)}" must use lowercase letters, digits and dashes`
      );
    }
    if (bucket.has(action.id)) {
      throw new BetterAuthError(
        `adminPanel: page "${pageId}" duplicate row action id "${action.id}"`
      );
    }
    const labelName = `page "${pageId}" row action "${action.id}"`;
    if (typeof action.label !== "string" || !action.label.trim()) {
      throw new BetterAuthError(
        `adminPanel: ${labelName} label must be a non-empty string`
      );
    }
    if (
      action.description !== undefined &&
      typeof action.description !== "string"
    ) {
      throw new BetterAuthError(
        `adminPanel: ${labelName} description must be a string`
      );
    }
    if (
      action.destructive !== undefined &&
      typeof action.destructive !== "boolean"
    ) {
      throw new BetterAuthError(
        `adminPanel: ${labelName} destructive must be a boolean`
      );
    }
    validateRoleNames(action.roles, labelName);
    if (typeof action.run !== "function") {
      throw new BetterAuthError(
        `adminPanel: ${labelName} run must be a function`
      );
    }
    const fields = validateActionFields(
      labelName,
      action.fields,
      PAGE_RESERVED_AUDIT_FIELD_NAMES
    );
    bucket.set(action.id, {
      id: action.id,
      label: action.label.trim(),
      description: action.description?.trim() || null,
      roles: (action.roles ?? pageRoles).map((role) => role.trim()),
      hasExplicitRoles: action.roles !== undefined,
      isDestructive: Boolean(action.destructive),
      fields,
      run: action.run,
    });
  }
  return bucket;
}

function validatePageExport(
  pageId: string,
  pageRoles: string[],
  columns: ResolvedPageColumn[],
  option: boolean | PageExportOptions | undefined
): { exportRoles: string[] | null; hasExplicitExportRoles: boolean } {
  if (option === undefined || option === false) {
    return { exportRoles: null, hasExplicitExportRoles: false };
  }
  if (option !== true && (!option || typeof option !== "object" || Array.isArray(option))) {
    throw new BetterAuthError(
      `adminPanel: page "${pageId}" export must be a boolean or an object`
    );
  }
  if (columns.length === 0) {
    throw new BetterAuthError(
      `adminPanel: page "${pageId}" export requires columns`
    );
  }
  if (option === true) {
    return { exportRoles: pageRoles, hasExplicitExportRoles: false };
  }
  validateRoleNames(option.roles, `page "${pageId}" export`);
  return {
    exportRoles: (option.roles ?? pageRoles).map((role) => role.trim()),
    hasExplicitExportRoles: option.roles !== undefined,
  };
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
        const pageRoles = (entry.roles ?? ["admin"]).map((role) => role.trim());
        const filters = validatePageFilters(entry.id, entry.filters);
        const columns = validateCustomColumns(`page "${entry.id}"`, entry.columns);
        const rowActions = validatePageRowActions(
          entry.id,
          pageRoles,
          columns,
          entry.rowActions
        );
        const { exportRoles, hasExplicitExportRoles } = validatePageExport(
          entry.id,
          pageRoles,
          columns,
          entry.export
        );
        const resolved: ResolvedCustomPage = {
          kind: "page",
          id: entry.id,
          label: entry.label.trim(),
          description: entry.description?.trim() || null,
          roles: pageRoles,
          hasExplicitRoles: entry.roles !== undefined,
          hasSearch: Boolean(entry.search),
          searchPlaceholder:
            typeof entry.search === "string"
              ? entry.search.trim()
              : entry.search
                ? "Search"
                : null,
          filters,
          columns,
          rowActions,
          exportRoles,
          hasExplicitExportRoles,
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

  const getRowAction = (pageId: string, actionId: string) =>
    byId.get(pageId)?.rowActions.get(actionId);

  const getPowerRules = (): ActionPowerRule[] => {
    const rules: ActionPowerRule[] = [];
    for (const page of byId.values()) {
      rules.push({
        power: getPagePower(page.id),
        roles: page.roles,
      });
      if (page.exportRoles !== null) {
        rules.push({
          power: getPageExportPower(page.id),
          roles: page.exportRoles,
        });
      }
      for (const action of page.rowActions.values()) {
        rules.push({
          power: getPageRowActionPower(page.id, action.id),
          roles: action.roles,
        });
      }
    }
    return rules;
  };

  const getVisibleMenu = (
    context: AuthContext,
    access: DashboardAccess
  ): SerializedMenuEntry[] => {
    const visible: SerializedMenuEntry[] = [];
    for (const entry of entries) {
      if (entry.kind === "page") {
        if (!canViewPage(access.powers, entry.id)) continue;
        const rowActions = [...entry.rowActions.values()]
          .filter((action) =>
            canRunPageRowAction(access.powers, entry.id, action.id)
          )
          .map(serializeAction);
        visible.push({
          kind: "page",
          id: entry.id,
          label: entry.label,
          description: entry.description,
          search: entry.searchPlaceholder,
          filters: entry.filters,
          columns: entry.columns,
          canExport:
            entry.exportRoles !== null && canExportPage(access.powers, entry.id),
          rowActions,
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

  return {
    entries,
    pages: byId,
    getPage,
    getRowAction,
    getPowerRules,
    getVisibleMenu,
  };
}

export function validatePagesContext(
  context: AuthContext,
  registry: PageRegistry
) {
  const { adminRoles } = getAdminOptions(context);
  for (const entry of registry.entries) {
    if (entry.kind === "link") {
      if (!entry.hasExplicitRoles) continue;
      for (const role of entry.roles) {
        if (!adminRoles.includes(role)) {
          throw new BetterAuthError(
            `adminPanel: menuLink "${entry.label}" includes role "${role}", which cannot open the dashboard`
          );
        }
      }
      continue;
    }

    if (entry.hasExplicitRoles) {
      for (const role of entry.roles) {
        if (!adminRoles.includes(role)) {
          throw new BetterAuthError(
            `adminPanel: page "${entry.id}" includes role "${role}", which cannot open the dashboard`
          );
        }
      }
    }

    if (entry.hasExplicitExportRoles && entry.exportRoles) {
      for (const role of entry.exportRoles) {
        if (!adminRoles.includes(role)) {
          throw new BetterAuthError(
            `adminPanel: page "${entry.id}" export includes role "${role}", which cannot open the dashboard`
          );
        }
        if (!entry.roles.includes(role)) {
          throw new BetterAuthError(
            `adminPanel: page "${entry.id}" export includes role "${role}", which cannot open the page`
          );
        }
      }
    }

    for (const action of entry.rowActions.values()) {
      if (!action.hasExplicitRoles) continue;
      for (const role of action.roles) {
        if (!adminRoles.includes(role)) {
          throw new BetterAuthError(
            `adminPanel: page "${entry.id}" row action "${action.id}" includes role "${role}", which cannot open the dashboard`
          );
        }
        if (!entry.roles.includes(role)) {
          throw new BetterAuthError(
            `adminPanel: page "${entry.id}" row action "${action.id}" includes role "${role}", which cannot open the page`
          );
        }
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

export function parsePageFilters(
  page: ResolvedCustomPage,
  rawFilters: string | undefined
): Record<string, string | null> {
  const resolved = Object.create(null) as Record<string, string | null>;
  if (page.filters.length === 0) return resolved;

  let parsed: Record<string, unknown> | null = null;
  if (rawFilters) {
    try {
      const value = JSON.parse(rawFilters);
      if (value && typeof value === "object" && !Array.isArray(value)) {
        parsed = value as Record<string, unknown>;
      }
    } catch {
      // Ignore malformed filter JSON so stale or hand-edited URLs do not fail.
    }
  }

  for (const filter of page.filters) {
    const candidate =
      parsed && Object.hasOwn(parsed, filter.key)
        ? parsed[filter.key]
        : undefined;
    if (
      typeof candidate === "string" &&
      filter.options.some((option) => option.value === candidate)
    ) {
      resolved[filter.key] = candidate;
    } else {
      resolved[filter.key] = null;
    }
  }
  return resolved;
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

function sanitizeRowMeta(
  page: ResolvedCustomPage,
  rawRows: unknown[],
  allowedActionIds: string[],
  context: AuthContext
): (SerializedPageRowMeta | null)[] {
  const allowedSet = new Set(allowedActionIds);
  const capped = rawRows.slice(0, MAX_CUSTOM_ROWS);
  let warnedRowId = false;
  return capped.map((rawRow) => {
    if (!rawRow || typeof rawRow !== "object" || Array.isArray(rawRow)) {
      return null;
    }
    const record = rawRow as Record<string, unknown>;
    if (!Object.hasOwn(record, "rowId") || record.rowId === undefined || record.rowId === null) {
      return null;
    }
    if (
      typeof record.rowId !== "string" ||
      !record.rowId.trim() ||
      record.rowId.length > MAX_ROW_ID_LENGTH
    ) {
      if (!warnedRowId) {
        warnedRowId = true;
        context.logger.warn(
          `[admin-dashboard] page "${page.id}" returned an invalid rowId`
        );
      }
      return null;
    }
    const id = record.rowId;
    if (!Object.hasOwn(record, "rowActions") || record.rowActions === undefined) {
      return allowedActionIds.length > 0
        ? { id, actions: allowedActionIds }
        : null;
    }
    if (!Array.isArray(record.rowActions)) {
      return null;
    }
    const seen = new Set<string>();
    const actions: string[] = [];
    for (const candidate of record.rowActions) {
      if (
        typeof candidate === "string" &&
        allowedSet.has(candidate) &&
        !seen.has(candidate)
      ) {
        seen.add(candidate);
        actions.push(candidate);
      }
    }
    return actions.length > 0 ? { id, actions } : null;
  });
}

function serializedCellToCsvValue(cell: SerializedPageCell): unknown {
  if (cell === null || cell === undefined) return "";
  if (typeof cell === "string" || typeof cell === "number" || typeof cell === "boolean") {
    return cell;
  }
  if (cell.type === "date") return cell.value;
  return cell.text;
}

function parseLoadPayload(
  pageDef: ResolvedCustomPage,
  result: unknown,
  failedMessage: string,
  context: AuthContext
):
  | {
      ok: true;
      payload: Record<string, unknown>;
      rawRows: unknown[];
      total: number | null;
    }
  | { ok: false; apiError: APIError } {
  if (!result || typeof result !== "object" || Array.isArray(result)) {
    context.logger.error(
      `[admin-dashboard] page "${pageDef.id}" returned an invalid result`
    );
    return {
      ok: false,
      apiError: new APIError("INTERNAL_SERVER_ERROR", {
        code: "PAGE_FAILED",
        message: failedMessage,
      }),
    };
  }

  if ("error" in result) {
    const error = (result as { error?: unknown }).error;
    if (typeof error === "string") {
      return {
        ok: false,
        apiError: badRequest("PAGE_ERROR", error.trim() || failedMessage),
      };
    }
    if (error !== undefined && error !== null && error !== false) {
      context.logger.error(`[admin-dashboard] page "${pageDef.id}" failed`, error);
      return {
        ok: false,
        apiError: new APIError("INTERNAL_SERVER_ERROR", {
          code: "PAGE_FAILED",
          message: failedMessage,
        }),
      };
    }
  }

  const payload = result as Record<string, unknown>;
  let rawRows: unknown[] = [];
  if (Object.hasOwn(payload, "rows") && payload.rows !== undefined) {
    if (!Array.isArray(payload.rows)) {
      context.logger.error(
        `[admin-dashboard] page "${pageDef.id}" returned invalid rows`
      );
      return {
        ok: false,
        apiError: new APIError("INTERNAL_SERVER_ERROR", {
          code: "PAGE_FAILED",
          message: failedMessage,
        }),
      };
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
      context.logger.warn(
        `[admin-dashboard] page "${pageDef.id}" returned an invalid total`
      );
    }
  }

  return { ok: true, payload, rawRows, total };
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
          filters: z.string().max(MAX_PAGE_FILTERS_JSON_LENGTH).optional(),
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
        const filters = parsePageFilters(pageDef, ctx.query.filters);
        const allowedRowActionIds = [...pageDef.rowActions.values()]
          .filter((action) =>
            canRunPageRowAction(ctx.context.access.powers, pageDef.id, action.id)
          )
          .map((action) => action.id);

        let responseBody: Record<string, unknown> | null = null;
        let payloadError: APIError | null = null;
        try {
          const result: unknown = await pageDef.load({
            admin: toPageAdmin(ctx.context.access.user),
            search,
            filters,
            page: ctx.query.page,
            pageSize: PAGE_SIZE,
            context: ctx.context,
          });
          const parsed = parseLoadPayload(
            pageDef,
            result,
            PAGE_LOAD_FAILED_MESSAGE,
            ctx.context
          );
          if (!parsed.ok) {
            payloadError = parsed.apiError;
          } else {
            const { payload, rawRows, total } = parsed;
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
            const rowMeta =
              allowedRowActionIds.length > 0
                ? sanitizeRowMeta(
                    pageDef,
                    rawRows,
                    allowedRowActionIds,
                    ctx.context
                  )
                : undefined;

            responseBody = {
              id: pageDef.id,
              stats,
              rows,
              ...(rowMeta !== undefined && { rowMeta }),
              total,
              page: ctx.query.page,
              pageSize: PAGE_SIZE,
            };
          }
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
        if (payloadError) throw payloadError;
        return ctx.json(responseBody);
      }
    ),

    dashboardRunPageAction: createAuthEndpoint(
      "/admin-dashboard/page/run-action",
      {
        method: "POST",
        use: [access],
        body: z.object({
          page: z.string().min(1),
          action: z.string().min(1),
          rowId: z
            .string()
            .min(1)
            .max(MAX_ROW_ID_LENGTH)
            .refine((value) => value.trim().length > 0),
          input: rawInputSchema.optional().default({}),
          runId: z.uuid(),
        }),
      },
      async (ctx) => {
        const pageDef = registry.getPage(ctx.body.page);
        const action = pageDef?.rowActions.get(ctx.body.action);
        if (
          !pageDef ||
          !action ||
          !canViewPage(ctx.context.access.powers, pageDef.id) ||
          !canRunPageRowAction(ctx.context.access.powers, pageDef.id, action.id)
        ) {
          throw new APIError("NOT_FOUND", {
            code: "PAGE_ACTION_NOT_FOUND",
            message: "Action not found",
          });
        }
        const input = await validateActionInput(action, ctx.body.input);
        return ctx.json(
          await executeAction(
            {
              logLabel: `page "${pageDef.id}" row action "${action.id}"`,
              run: action.run,
            },
            {
              rowId: ctx.body.rowId,
              input,
              admin: toPageAdmin(ctx.context.access.user),
              runId: ctx.body.runId,
              context: ctx.context,
            },
            ctx.context
          )
        );
      }
    ),

    dashboardExportPage: createAuthEndpoint(
      "/admin-dashboard/page/export",
      {
        method: "GET",
        use: [access],
        query: z.object({
          id: z.string().min(1),
          search: z.string().trim().max(200).optional(),
          filters: z.string().max(MAX_PAGE_FILTERS_JSON_LENGTH).optional(),
        }),
      },
      async (ctx) => {
        const pageDef = registry.getPage(ctx.query.id);
        if (
          !pageDef ||
          pageDef.exportRoles === null ||
          !canViewPage(ctx.context.access.powers, pageDef.id) ||
          !canExportPage(ctx.context.access.powers, pageDef.id)
        ) {
          throw new APIError("NOT_FOUND", {
            code: "PAGE_NOT_FOUND",
            message: "Page not found",
          });
        }

        const search = pageDef.hasSearch ? (ctx.query.search ?? "") : "";
        const filters = parsePageFilters(pageDef, ctx.query.filters);
        const admin = toPageAdmin(ctx.context.access.user);
        const cellOptions = {
          canListUsers: ctx.context.access.canListUsers,
          hasOrganizations:
            getPluginOptions(ctx.context, "organization") !== null,
        };
        const maxRows = exportLimits.maxRows;
        const collected: Record<string, SerializedPageCell>[] = [];
        let isTruncated = false;

        let payloadError: APIError | null = null;
        try {
          for (let page = 1; page <= MAX_EXPORT_PAGES; page++) {
            const result: unknown = await pageDef.load({
              admin,
              search,
              filters,
              page,
              pageSize: MAX_CUSTOM_ROWS,
              context: ctx.context,
            });
            const parsed = parseLoadPayload(
              pageDef,
              result,
              PAGE_EXPORT_FAILED_MESSAGE,
              ctx.context
            );
            if (!parsed.ok) {
              payloadError = parsed.apiError;
              break;
            }
            const { rawRows, total } = parsed;
            const sanitized = sanitizeRows(
              `page "${pageDef.id}"`,
              pageDef.columns,
              rawRows,
              cellOptions,
              ctx.context
            );
            if (rawRows.length > MAX_CUSTOM_ROWS) {
              isTruncated = true;
            }
            for (const row of sanitized) {
              if (collected.length >= maxRows) {
                isTruncated = true;
                break;
              }
              collected.push(row);
            }
            if (isTruncated) break;
            if (total !== null && collected.length >= total) break;
            if (total === null) break;
            if (rawRows.length < MAX_CUSTOM_ROWS) {
              if (collected.length < total) {
                isTruncated = true;
              }
              break;
            }
            if (page === MAX_EXPORT_PAGES && collected.length < total) {
              isTruncated = true;
            }
          }
        } catch (error) {
          ctx.context.logger.error(
            `[admin-dashboard] page "${pageDef.id}" export failed`,
            error
          );
          throw new APIError("INTERNAL_SERVER_ERROR", {
            code: "PAGE_FAILED",
            message: PAGE_EXPORT_FAILED_MESSAGE,
          });
        }
        if (payloadError) throw payloadError;

        const headers = pageDef.columns.map((column) => column.label);
        const csvRows = collected.map((row) =>
          pageDef.columns.map((column) =>
            serializedCellToCsvValue(
              Object.hasOwn(row, column.key) ? row[column.key] : null
            )
          )
        );

        return ctx.json({
          csv: toCsv(headers, csvRows),
          rows: collected.length,
          isTruncated,
        });
      }
    ),
  };
}
