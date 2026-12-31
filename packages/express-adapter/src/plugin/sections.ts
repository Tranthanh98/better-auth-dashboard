import { BetterAuthError, type AuthContext } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import * as z from "zod";
import {
  getAdminOptions,
  getPluginOptions,
  listUsersMiddleware,
  type ActionPowerRule,
  type AdminUser,
  type createAccessMiddleware,
  type Powers,
} from "./access.js";
import type {
  ActionAdmin,
  ActionOrganization,
  ActionUser,
} from "./actions.js";
import {
  CUSTOM_ID_PATTERN,
  sanitizeCell,
  sanitizeRows,
  validateCustomColumns,
  validateRoleNames,
  type CellSanitizeOptions,
  type PageCell,
  type PageCellLink,
  type PageColumns,
  type PageRow,
  type ResolvedPageColumn,
  type SerializedPageCell,
} from "./custom-data.js";
import {
  getOrganizationOptions,
  parseMetadata,
  requireOrganization,
} from "./organization-store.js";

const MAX_FIELDS = 24;
const DEFAULT_EMPTY_MESSAGE = "No entries.";
const SECTION_LOAD_FAILED_MESSAGE = "Could not load this section";

export type SectionTarget = "user" | "organization";

export type SectionAdmin = ActionAdmin;
export type SectionUser = ActionUser;
export type SectionOrganization = ActionOrganization;

export type SectionCellLink = PageCellLink;
export type SectionCell = PageCell;
export type SectionColumns = PageColumns;
export type SectionRow<K extends string = string> = PageRow<K>;

export interface SectionField {
  label: string;
  value: SectionCell;
}

export type SectionResult<K extends string = string> =
  | null
  | undefined
  | void
  | {
      fields?: SectionField[];
      rows?: SectionRow<K>[];
      error?: never;
    }
  | {
      error: string;
      fields?: never;
      rows?: never;
    };

export interface UserSectionLoadContext {
  user: SectionUser;
  admin: SectionAdmin;
  context: AuthContext;
}

export interface OrganizationSectionLoadContext {
  organization: SectionOrganization;
  admin: SectionAdmin;
  context: AuthContext;
}

interface SectionOptionsBase<K extends string> {
  /** Lowercase letters, digits and dashes. Unique per target type. */
  id: string;
  /** Heading of the section panel. */
  label: string;
  /** Helper text shown under the panel heading. */
  description?: string;
  /**
   * Dashboard roles that may view this section. Users in `adminUserIds` always
   * may.
   * @default ["admin"]
   */
  roles?: string[];
  /** Key and heading of each table column, in order. */
  columns?: Readonly<Record<K, string>>;
  /**
   * Message shown when `columns` is set and `rows` is empty.
   * @default "No entries."
   */
  empty?: string;
}

export interface UserSectionOptions<K extends string = never>
  extends SectionOptionsBase<K> {
  /** Loads data for this section on your server. Return `null` to hide it. */
  load: (
    ctx: UserSectionLoadContext
  ) => SectionResult<K> | Promise<SectionResult<K>>;
}

export interface OrganizationSectionOptions<K extends string = never>
  extends SectionOptionsBase<K> {
  /** Loads data for this section on your server. Return `null` to hide it. */
  load: (
    ctx: OrganizationSectionLoadContext
  ) => SectionResult<K> | Promise<SectionResult<K>>;
}

export interface UserSectionDefinition {
  target: "user";
  id: string;
  label: string;
  description?: string;
  roles?: string[];
  columns?: SectionColumns;
  empty?: string;
  load: (
    ctx: UserSectionLoadContext
  ) => SectionResult<any> | Promise<SectionResult<any>>;
}

export interface OrganizationSectionDefinition {
  target: "organization";
  id: string;
  label: string;
  description?: string;
  roles?: string[];
  columns?: SectionColumns;
  empty?: string;
  load: (
    ctx: OrganizationSectionLoadContext
  ) => SectionResult<any> | Promise<SectionResult<any>>;
}

export type SectionDefinition =
  | UserSectionDefinition
  | OrganizationSectionDefinition;

export interface ResolvedSection {
  target: SectionTarget;
  id: string;
  label: string;
  description: string | null;
  roles: string[];
  hasExplicitRoles: boolean;
  columns: ResolvedPageColumn[];
  empty: string;
  load: (ctx: any) => SectionResult<any> | Promise<SectionResult<any>>;
}

export interface SerializedSectionField {
  label: string;
  value: SerializedPageCell;
}

export type SerializedSection =
  | {
      id: string;
      label: string;
      description: string | null;
      empty: string;
      columns: ResolvedPageColumn[];
      fields: SerializedSectionField[];
      rows: Record<string, SerializedPageCell>[];
    }
  | {
      id: string;
      label: string;
      description: string | null;
      error: string;
    };

export interface SectionRegistry {
  user: Map<string, ResolvedSection>;
  organization: Map<string, ResolvedSection>;
  get: (target: SectionTarget, id: string) => ResolvedSection | undefined;
  getPowerRules: () => ActionPowerRule[];
  hasAllowed: (powers: Powers, target: SectionTarget) => boolean;
}

/** Define a custom section shown on the user page. */
export function userSection<K extends string = never>(
  definition: UserSectionOptions<K>
): UserSectionDefinition {
  return {
    ...definition,
    target: "user",
  };
}

/** Define a custom section shown on the organization page. */
export function organizationSection<K extends string = never>(
  definition: OrganizationSectionOptions<K>
): OrganizationSectionDefinition {
  return {
    ...definition,
    target: "organization",
  };
}

export function getSectionPower(target: SectionTarget, id: string) {
  return `dashboard:view-${target}-section:${id}`;
}

export function canViewSection(
  powers: Powers,
  target: SectionTarget,
  id: string
) {
  return powers === "all" || powers.has(getSectionPower(target, id));
}

export function createSectionRegistry(
  sections: SectionDefinition[] | undefined
): SectionRegistry {
  const user = new Map<string, ResolvedSection>();
  const organization = new Map<string, ResolvedSection>();

  if (sections !== undefined) {
    if (!Array.isArray(sections)) {
      throw new BetterAuthError(
        "adminPanel: sections must be an array created with userSection() or organizationSection()"
      );
    }
    for (const entry of sections) {
      if (
        !entry ||
        typeof entry !== "object" ||
        Array.isArray(entry) ||
        (entry.target !== "user" && entry.target !== "organization")
      ) {
        throw new BetterAuthError(
          "adminPanel: each section must be created with userSection() or organizationSection()"
        );
      }
      if (typeof entry.id !== "string" || !CUSTOM_ID_PATTERN.test(entry.id)) {
        throw new BetterAuthError(
          `adminPanel: section id "${String(entry.id)}" must use lowercase letters, digits and dashes`
        );
      }
      const bucket = entry.target === "user" ? user : organization;
      if (bucket.has(entry.id)) {
        throw new BetterAuthError(
          `adminPanel: duplicate ${entry.target} section id "${entry.id}"`
        );
      }
      const entryLabel = `${entry.target} section "${entry.id}"`;
      if (typeof entry.label !== "string" || !entry.label.trim()) {
        throw new BetterAuthError(
          `adminPanel: ${entryLabel} label must be a non-empty string`
        );
      }
      if (
        entry.description !== undefined &&
        typeof entry.description !== "string"
      ) {
        throw new BetterAuthError(
          `adminPanel: ${entryLabel} description must be a string`
        );
      }
      if (
        entry.empty !== undefined &&
        (typeof entry.empty !== "string" || !entry.empty.trim())
      ) {
        throw new BetterAuthError(
          `adminPanel: ${entryLabel} empty must be a non-empty string`
        );
      }
      validateRoleNames(entry.roles, entryLabel);
      if (typeof entry.load !== "function") {
        throw new BetterAuthError(
          `adminPanel: ${entryLabel} load must be a function`
        );
      }
      const columns = validateCustomColumns(entryLabel, entry.columns);
      bucket.set(entry.id, {
        target: entry.target,
        id: entry.id,
        label: entry.label.trim(),
        description: entry.description?.trim() || null,
        roles: (entry.roles ?? ["admin"]).map((role) => role.trim()),
        hasExplicitRoles: entry.roles !== undefined,
        columns,
        empty: entry.empty?.trim() || DEFAULT_EMPTY_MESSAGE,
        load: entry.load,
      });
    }
  }

  const get = (target: SectionTarget, id: string) =>
    (target === "user" ? user : organization).get(id);

  const getPowerRules = (): ActionPowerRule[] => [
    ...[...user.values()].map((section) => ({
      power: getSectionPower("user", section.id),
      roles: section.roles,
    })),
    ...[...organization.values()].map((section) => ({
      power: getSectionPower("organization", section.id),
      roles: section.roles,
    })),
  ];

  const hasAllowed = (powers: Powers, target: SectionTarget) => {
    const bucket = target === "user" ? user : organization;
    for (const section of bucket.values()) {
      if (canViewSection(powers, target, section.id)) return true;
    }
    return false;
  };

  return { user, organization, get, getPowerRules, hasAllowed };
}

export function validateSectionsContext(
  context: AuthContext,
  registry: SectionRegistry
) {
  if (
    registry.organization.size > 0 &&
    getPluginOptions(context, "organization") === null
  ) {
    const first = registry.organization.keys().next().value as string;
    throw new BetterAuthError(
      `adminPanel: organizationSection "${first}" requires the organization plugin`
    );
  }
  const { adminRoles } = getAdminOptions(context);
  for (const section of [
    ...registry.user.values(),
    ...registry.organization.values(),
  ]) {
    if (!section.hasExplicitRoles) continue;
    for (const role of section.roles) {
      if (!adminRoles.includes(role)) {
        throw new BetterAuthError(
          `adminPanel: ${section.target} section "${section.id}" includes role "${role}", which cannot open the dashboard`
        );
      }
    }
  }
}

function toSectionAdmin(user: AdminUser): SectionAdmin {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role ?? null,
  };
}

function toSectionOrganization(
  organization: Awaited<ReturnType<typeof requireOrganization>>
): SectionOrganization {
  return {
    ...organization,
    metadata: parseMetadata(organization.metadata),
  };
}

function sanitizeFields(
  entryLabel: string,
  rawFields: unknown,
  options: CellSanitizeOptions,
  context: AuthContext
): SerializedSectionField[] {
  if (rawFields === undefined) return [];
  if (!Array.isArray(rawFields)) {
    context.logger.warn(
      `[admin-dashboard] ${entryLabel} returned invalid fields`
    );
    return [];
  }
  let list = rawFields;
  if (list.length > MAX_FIELDS) {
    context.logger.warn(
      `[admin-dashboard] ${entryLabel} returned ${list.length} fields; truncated to ${MAX_FIELDS}`
    );
    list = list.slice(0, MAX_FIELDS);
  }
  const result: SerializedSectionField[] = [];
  let warnedInvalidEntry = false;
  const warnedFields = new Set<string>();

  for (const item of list) {
    if (
      !item ||
      typeof item !== "object" ||
      Array.isArray(item) ||
      !Object.hasOwn(item, "label")
    ) {
      if (!warnedInvalidEntry) {
        warnedInvalidEntry = true;
        context.logger.warn(
          `[admin-dashboard] ${entryLabel} returned an invalid field`
        );
      }
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.label !== "string" || !record.label.trim()) {
      if (!warnedInvalidEntry) {
        warnedInvalidEntry = true;
        context.logger.warn(
          `[admin-dashboard] ${entryLabel} returned an invalid field`
        );
      }
      continue;
    }
    const label = record.label.trim();
    const rawValue = Object.hasOwn(record, "value") ? record.value : null;
    const checked = sanitizeCell(rawValue, options);
    if (checked.ok) {
      result.push({ label, value: checked.value });
    } else {
      result.push({ label, value: null });
      if (!warnedFields.has(label)) {
        warnedFields.add(label);
        context.logger.warn(
          `[admin-dashboard] ${entryLabel} field "${label}" returned an invalid value`
        );
      }
    }
  }
  return result;
}

async function runSection(
  section: ResolvedSection,
  arg: UserSectionLoadContext | OrganizationSectionLoadContext,
  cellOptions: CellSanitizeOptions,
  context: AuthContext
): Promise<SerializedSection | null> {
  const entryLabel = `${section.target} section "${section.id}"`;
  try {
    const result: unknown = await section.load(arg);

    if (result === null || result === undefined) {
      return null;
    }

    if (typeof result !== "object" || Array.isArray(result)) {
      context.logger.error(
        `[admin-dashboard] ${entryLabel} returned an invalid result`
      );
      return {
        id: section.id,
        label: section.label,
        description: section.description,
        error: SECTION_LOAD_FAILED_MESSAGE,
      };
    }

    if ("error" in result) {
      const error = (result as { error?: unknown }).error;
      if (typeof error === "string") {
        return {
          id: section.id,
          label: section.label,
          description: section.description,
          error: error.trim() || SECTION_LOAD_FAILED_MESSAGE,
        };
      }
      if (error !== undefined && error !== null && error !== false) {
        context.logger.error(`[admin-dashboard] ${entryLabel} failed`, error);
        return {
          id: section.id,
          label: section.label,
          description: section.description,
          error: SECTION_LOAD_FAILED_MESSAGE,
        };
      }
    }

    const payload = result as Record<string, unknown>;
    let rawRows: unknown[] = [];
    if (Object.hasOwn(payload, "rows") && payload.rows !== undefined) {
      if (!Array.isArray(payload.rows)) {
        context.logger.error(
          `[admin-dashboard] ${entryLabel} returned invalid rows`
        );
        return {
          id: section.id,
          label: section.label,
          description: section.description,
          error: SECTION_LOAD_FAILED_MESSAGE,
        };
      }
      rawRows = payload.rows;
    }

    const fields = sanitizeFields(
      entryLabel,
      Object.hasOwn(payload, "fields") ? payload.fields : undefined,
      cellOptions,
      context
    );
    const rows = sanitizeRows(
      entryLabel,
      section.columns,
      rawRows,
      cellOptions,
      context
    );

    if (fields.length === 0 && section.columns.length === 0) {
      return null;
    }

    return {
      id: section.id,
      label: section.label,
      description: section.description,
      empty: section.empty,
      columns: section.columns,
      fields,
      rows,
    };
  } catch (error) {
    context.logger.error(`[admin-dashboard] ${entryLabel} failed`, error);
    return {
      id: section.id,
      label: section.label,
      description: section.description,
      error: SECTION_LOAD_FAILED_MESSAGE,
    };
  }
}

function selectAllowedSections(
  registry: SectionRegistry,
  target: SectionTarget,
  powers: Powers,
  requestedId: string | undefined
): ResolvedSection[] {
  if (requestedId !== undefined) {
    const section = registry.get(target, requestedId);
    if (!section || !canViewSection(powers, target, section.id)) {
      throw new APIError("NOT_FOUND", {
        code: "SECTION_NOT_FOUND",
        message: "Section not found",
      });
    }
    return [section];
  }
  const bucket = target === "user" ? registry.user : registry.organization;
  return [...bucket.values()].filter((section) =>
    canViewSection(powers, target, section.id)
  );
}

export function createSectionEndpoints(
  access: ReturnType<typeof createAccessMiddleware>,
  registry: SectionRegistry
) {
  return {
    dashboardListUserSections: createAuthEndpoint(
      "/admin-dashboard/user/sections",
      {
        method: "GET",
        use: [access, listUsersMiddleware],
        query: z.object({
          userId: z.string().min(1),
          id: z.string().min(1).optional(),
        }),
      },
      async (ctx) => {
        const selected = selectAllowedSections(
          registry,
          "user",
          ctx.context.access.powers,
          ctx.query.id
        );
        const user = (await ctx.context.internalAdapter.findUserById(
          ctx.query.userId
        )) as SectionUser | null;
        if (!user) {
          throw new APIError("NOT_FOUND", {
            code: "USER_NOT_FOUND",
            message: "User not found",
          });
        }
        if (selected.length === 0) {
          return ctx.json({ sections: [] });
        }
        const admin = toSectionAdmin(ctx.context.access.user);
        const cellOptions: CellSanitizeOptions = {
          canListUsers: ctx.context.access.canListUsers,
          hasOrganizations: getPluginOptions(ctx.context, "organization") !== null,
        };
        const results = await Promise.all(
          selected.map((section) =>
            runSection(
              section,
              { user, admin, context: ctx.context },
              cellOptions,
              ctx.context
            )
          )
        );
        return ctx.json({
          sections: results.filter(
            (item): item is SerializedSection => item !== null
          ),
        });
      }
    ),

    dashboardListOrganizationSections: createAuthEndpoint(
      "/admin-dashboard/organization/sections",
      {
        method: "GET",
        use: [access],
        query: z.object({
          organizationId: z.string().min(1),
          id: z.string().min(1).optional(),
        }),
      },
      async (ctx) => {
        getOrganizationOptions(ctx.context);
        const selected = selectAllowedSections(
          registry,
          "organization",
          ctx.context.access.powers,
          ctx.query.id
        );
        const organization = toSectionOrganization(
          await requireOrganization(ctx.context, ctx.query.organizationId)
        );
        if (selected.length === 0) {
          return ctx.json({ sections: [] });
        }
        const admin = toSectionAdmin(ctx.context.access.user);
        const cellOptions: CellSanitizeOptions = {
          canListUsers: ctx.context.access.canListUsers,
          hasOrganizations: true,
        };
        const results = await Promise.all(
          selected.map((section) =>
            runSection(
              section,
              { organization, admin, context: ctx.context },
              cellOptions,
              ctx.context
            )
          )
        );
        return ctx.json({
          sections: results.filter(
            (item): item is SerializedSection => item !== null
          ),
        });
      }
    ),
  };
}
