import { BetterAuthError, type AuthContext } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import type { Organization } from "better-auth/plugins/organization";
import * as z from "zod";
import {
  getAdminOptions,
  getPluginOptions,
  getUserPowers,
  hasMorePower,
  listUsersMiddleware,
  type AccessRoles,
  type ActionPowerRule,
  type AdminUser,
  type createAccessMiddleware,
  type Powers,
} from "./access.js";
import {
  getFieldType,
  validateFieldValue,
  type FieldInputValidator,
} from "./field-validation.js";
import {
  badRequest,
  getOrganizationOptions,
  parseMetadata,
  requireOrganization,
} from "./organization-store.js";

export type ActionTarget = "user" | "organization";

export type ActionFieldType =
  | "string"
  | "number"
  | "boolean"
  | "date"
  | "select";

export type ActionFieldValidator = FieldInputValidator;

interface ActionFieldBase {
  /** Text shown above the input. Defaults to a readable form of the name. */
  label?: string;
  /** Helper text shown under the input. */
  description?: string;
  /**
   * Whether the admin must provide a value.
   * @default true
   */
  required?: boolean;
  /**
   * Record the value in the audit log instead of only the field name.
   * @default false
   */
  audit?: boolean;
  validator?: {
    input?: ActionFieldValidator;
  };
}

export type ActionField =
  | (ActionFieldBase & {
      type: "string";
      /** Show a multi-line text area instead of a single-line input. */
      multiline?: boolean;
    })
  | (ActionFieldBase & {
      type: "number" | "boolean" | "date" | readonly string[];
      multiline?: never;
    });

export type ActionFields = Record<string, ActionField>;

type BaseFieldValue<F extends ActionField> = F["type"] extends "string"
  ? string
  : F["type"] extends "number"
    ? number
    : F["type"] extends "boolean"
      ? boolean
      : F["type"] extends "date"
        ? Date
        : F["type"] extends readonly (infer Option extends string)[]
          ? Option
          : never;

type RequiredFlag<F> = "required" extends keyof F ? F["required"] : true;

export type InferActionInput<TFields extends ActionFields> = {
  [K in keyof TFields]: false extends RequiredFlag<TFields[K]>
    ? BaseFieldValue<TFields[K]> | null
    : BaseFieldValue<TFields[K]>;
};

export interface ActionAdmin {
  id: string;
  name: string;
  email: string;
  role: string | null;
}

export type ActionUser = AdminUser & {
  banReason?: string | null;
} & Record<string, unknown>;

export type ActionOrganization = Omit<Organization, "metadata"> & {
  metadata: Record<string, unknown> | null;
} & Record<string, unknown>;

export type ActionResult =
  | void
  | { message?: string; error?: never }
  | { error: string; message?: never };

export interface UserActionAvailabilityContext {
  user: ActionUser;
  admin: ActionAdmin;
  context: AuthContext;
}

export interface OrganizationActionAvailabilityContext {
  organization: ActionOrganization;
  admin: ActionAdmin;
  context: AuthContext;
}

export interface UserActionContext<
  TFields extends ActionFields = Record<never, never>,
> {
  user: ActionUser;
  input: InferActionInput<TFields>;
  admin: ActionAdmin;
  runId: string;
  context: AuthContext;
}

export interface OrganizationActionContext<
  TFields extends ActionFields = Record<never, never>,
> {
  organization: ActionOrganization;
  input: InferActionInput<TFields>;
  admin: ActionAdmin;
  runId: string;
  context: AuthContext;
}

interface ActionOptionsBase<TFields extends ActionFields> {
  /** Lowercase letters, digits and dashes. Unique per target type. */
  id: string;
  /** Text of the button and the dialog's title. */
  label: string;
  /** Shown in the Actions panel and in the dialog. */
  description?: string;
  /**
   * Dashboard roles that may run this action. Users in `adminUserIds` always
   * may.
   * @default ["admin"]
   */
  roles?: string[];
  /**
   * Style the button as destructive.
   * @default false
   */
  destructive?: boolean;
  /** Input to ask the admin for before running. */
  fields?: TFields;
}

export interface UserActionOptions<
  TFields extends ActionFields = Record<never, never>,
> extends ActionOptionsBase<TFields> {
  isAvailable?: (
    ctx: UserActionAvailabilityContext
  ) => boolean | Promise<boolean>;
  run: (
    ctx: UserActionContext<TFields>
  ) => ActionResult | Promise<ActionResult>;
}

export interface OrganizationActionOptions<
  TFields extends ActionFields = Record<never, never>,
> extends ActionOptionsBase<TFields> {
  isAvailable?: (
    ctx: OrganizationActionAvailabilityContext
  ) => boolean | Promise<boolean>;
  run: (
    ctx: OrganizationActionContext<TFields>
  ) => ActionResult | Promise<ActionResult>;
}

export interface ActionDefinition {
  target: ActionTarget;
  id: string;
  label: string;
  description?: string;
  roles?: string[];
  destructive?: boolean;
  fields?: ActionFields;
  isAvailable?: (ctx: any) => boolean | Promise<boolean>;
  run: (ctx: any) => ActionResult | Promise<ActionResult>;
}

export interface ResolvedActionField {
  name: string;
  label: string;
  description: string | null;
  type: ActionField["type"];
  fieldType: ActionFieldType;
  options: string[] | null;
  required: boolean;
  multiline: boolean;
  audit: boolean;
  validator?: {
    input?: ActionFieldValidator;
  };
}

export interface ResolvedAction {
  target: ActionTarget;
  id: string;
  label: string;
  description: string | null;
  roles: string[];
  hasExplicitRoles: boolean;
  isDestructive: boolean;
  fields: Map<string, ResolvedActionField>;
  isAvailable?: (ctx: any) => boolean | Promise<boolean>;
  run: (ctx: any) => ActionResult | Promise<ActionResult>;
}

export interface ActionRegistry {
  user: Map<string, ResolvedAction>;
  organization: Map<string, ResolvedAction>;
  get: (target: ActionTarget, id: string) => ResolvedAction | undefined;
  getPowerRules: () => ActionPowerRule[];
  hasAllowed: (powers: Powers, target: ActionTarget) => boolean;
}

const ACTION_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ALLOWED_FIELD_TYPES = new Set<string>([
  "string",
  "number",
  "boolean",
  "date",
  "select",
]);
export const RESERVED_AUDIT_FIELD_NAMES = new Set([
  "action",
  "fields",
  "from",
  "to",
  "impersonatedBy",
]);

/** Define a custom action for the user page, with typed `input` and `user`. */
export function userAction<
  const TFields extends ActionFields = Record<never, never>,
>(definition: UserActionOptions<TFields>): ActionDefinition {
  return {
    ...definition,
    target: "user",
  };
}

/** Define a custom action for the organization page, with typed `input` and `organization`. */
export function organizationAction<
  const TFields extends ActionFields = Record<never, never>,
>(definition: OrganizationActionOptions<TFields>): ActionDefinition {
  return {
    ...definition,
    target: "organization",
  };
}

export function getActionPower(target: ActionTarget, id: string) {
  return `dashboard:run-${target}-action:${id}`;
}

export function canRunAction(powers: Powers, target: ActionTarget, id: string) {
  return powers === "all" || powers.has(getActionPower(target, id));
}

/** Turns `companyName` or `first_name` into "Company name" or "First name". */
export function formatFieldLabel(name: string) {
  const words = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .split(/\s+/);
  if (words.length === 0 || !words[0]) return name;
  return words
    .map((word, index) => {
      if (word.length > 1 && word === word.toUpperCase()) return word;
      const lower = word.toLowerCase();
      return index === 0
        ? lower.charAt(0).toUpperCase() + lower.slice(1)
        : lower;
    })
    .join(" ");
}

export function validateActionFields(
  actionLabel: string,
  fields: ActionFields | undefined,
  extraReservedAuditFields?: ReadonlySet<string>
): Map<string, ResolvedActionField> {
  const resolved = new Map<string, ResolvedActionField>();
  if (fields === undefined) return resolved;
  if (!fields || typeof fields !== "object" || Array.isArray(fields)) {
    throw new BetterAuthError(
      `adminPanel: ${actionLabel} fields must be an object`
    );
  }
  for (const [name, field] of Object.entries(fields)) {
    if (!name.trim() || name === "__proto__") {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} has an invalid field name "${name}"`
      );
    }
    if (!field || typeof field !== "object" || Array.isArray(field)) {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} field "${name}" must be an object`
      );
    }
    const { type, options } = getFieldType(field.type);
    if (
      !ALLOWED_FIELD_TYPES.has(type) ||
      (type === "select" && options?.some((option) => option.length === 0))
    ) {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} field "${name}" has an unsupported type`
      );
    }
    if (
      field.label !== undefined &&
      (typeof field.label !== "string" || !field.label.trim())
    ) {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} field "${name}" label must be a non-empty string`
      );
    }
    if (
      field.description !== undefined &&
      typeof field.description !== "string"
    ) {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} field "${name}" description must be a string`
      );
    }
    if (field.required !== undefined && typeof field.required !== "boolean") {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} field "${name}" required must be a boolean`
      );
    }
    if (field.multiline !== undefined && typeof field.multiline !== "boolean") {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} field "${name}" multiline must be a boolean`
      );
    }
    if (field.multiline && type !== "string") {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} field "${name}" can only use multiline with type "string"`
      );
    }
    if (field.audit !== undefined && typeof field.audit !== "boolean") {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} field "${name}" audit must be a boolean`
      );
    }
    if (
      field.audit &&
      (RESERVED_AUDIT_FIELD_NAMES.has(name) ||
        extraReservedAuditFields?.has(name))
    ) {
      throw new BetterAuthError(
        `adminPanel: ${actionLabel} field "${name}" cannot use audit: true because "${name}" is reserved in the audit log`
      );
    }
    if (field.validator !== undefined) {
      if (
        !field.validator ||
        typeof field.validator !== "object" ||
        Array.isArray(field.validator)
      ) {
        throw new BetterAuthError(
          `adminPanel: ${actionLabel} field "${name}" validator must be an object`
        );
      }
      if (
        field.validator.input !== undefined &&
        typeof field.validator.input?.["~standard"]?.validate !== "function"
      ) {
        throw new BetterAuthError(
          `adminPanel: ${actionLabel} field "${name}" validator.input must be a Standard Schema validator`
        );
      }
    }
    resolved.set(name, {
      name,
      label: field.label?.trim() || formatFieldLabel(name),
      description: field.description ?? null,
      type: field.type,
      fieldType: type as ActionFieldType,
      options,
      required: field.required !== false,
      multiline: Boolean(field.multiline),
      audit: Boolean(field.audit),
      validator: field.validator,
    });
  }
  return resolved;
}

export function createActionRegistry(
  actions: ActionDefinition[] | undefined
): ActionRegistry {
  const user = new Map<string, ResolvedAction>();
  const organization = new Map<string, ResolvedAction>();

  if (actions !== undefined) {
    if (!Array.isArray(actions)) {
      throw new BetterAuthError(
        "adminPanel: actions must be an array created with userAction() or organizationAction()"
      );
    }
    for (const action of actions) {
      if (!action || typeof action !== "object" || Array.isArray(action)) {
        throw new BetterAuthError(
          "adminPanel: each action must be created with userAction() or organizationAction()"
        );
      }
      if (action.target !== "user" && action.target !== "organization") {
        throw new BetterAuthError(
          "adminPanel: each action must be created with userAction() or organizationAction()"
        );
      }
      if (typeof action.id !== "string" || !ACTION_ID_PATTERN.test(action.id)) {
        throw new BetterAuthError(
          `adminPanel: action id "${String(action.id)}" must use lowercase letters, digits and dashes`
        );
      }
      const bucket = action.target === "user" ? user : organization;
      if (bucket.has(action.id)) {
        throw new BetterAuthError(
          `adminPanel: duplicate ${action.target} action id "${action.id}"`
        );
      }
      if (typeof action.label !== "string" || !action.label.trim()) {
        throw new BetterAuthError(
          `adminPanel: action "${action.id}" label must be a non-empty string`
        );
      }
      if (
        action.description !== undefined &&
        typeof action.description !== "string"
      ) {
        throw new BetterAuthError(
          `adminPanel: action "${action.id}" description must be a string`
        );
      }
      if (
        action.destructive !== undefined &&
        typeof action.destructive !== "boolean"
      ) {
        throw new BetterAuthError(
          `adminPanel: action "${action.id}" destructive must be a boolean`
        );
      }
      if (
        action.roles !== undefined &&
        (!Array.isArray(action.roles) ||
          action.roles.some((role) => typeof role !== "string" || !role.trim()))
      ) {
        throw new BetterAuthError(
          `adminPanel: action "${action.id}" roles must be an array of role names`
        );
      }
      if (
        action.isAvailable !== undefined &&
        typeof action.isAvailable !== "function"
      ) {
        throw new BetterAuthError(
          `adminPanel: action "${action.id}" isAvailable must be a function`
        );
      }
      if (typeof action.run !== "function") {
        throw new BetterAuthError(
          `adminPanel: action "${action.id}" run must be a function`
        );
      }

      const fields = validateActionFields(`action "${action.id}"`, action.fields);
      bucket.set(action.id, {
        target: action.target,
        id: action.id,
        label: action.label.trim(),
        description: action.description ?? null,
        roles: (action.roles ?? ["admin"]).map((role) => role.trim()),
        hasExplicitRoles: action.roles !== undefined,
        isDestructive: Boolean(action.destructive),
        fields,
        isAvailable: action.isAvailable,
        run: action.run,
      });
    }
  }

  const get = (target: ActionTarget, id: string) =>
    (target === "user" ? user : organization).get(id);

  const getPowerRules = (): ActionPowerRule[] => [
    ...[...user.values()].map((action) => ({
      power: getActionPower("user", action.id),
      roles: action.roles,
    })),
    ...[...organization.values()].map((action) => ({
      power: getActionPower("organization", action.id),
      roles: action.roles,
    })),
  ];

  const hasAllowed = (powers: Powers, target: ActionTarget) => {
    const bucket = target === "user" ? user : organization;
    for (const action of bucket.values()) {
      if (canRunAction(powers, target, action.id)) return true;
    }
    return false;
  };

  return { user, organization, get, getPowerRules, hasAllowed };
}

export function validateActionsContext(
  context: AuthContext,
  registry: ActionRegistry
) {
  if (
    registry.organization.size > 0 &&
    getPluginOptions(context, "organization") === null
  ) {
    const first = registry.organization.keys().next().value as string;
    throw new BetterAuthError(
      `adminPanel: organizationAction "${first}" requires the organization plugin`
    );
  }
  const { adminRoles } = getAdminOptions(context);
  for (const action of [
    ...registry.user.values(),
    ...registry.organization.values(),
  ]) {
    if (!action.hasExplicitRoles) continue;
    for (const role of action.roles) {
      if (!adminRoles.includes(role)) {
        throw new BetterAuthError(
          `adminPanel: action "${action.id}" includes role "${role}", which cannot open the dashboard`
        );
      }
    }
  }
}

function toActionAdmin(user: AdminUser): ActionAdmin {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role ?? null,
  };
}

function toActionOrganization(
  organization: Awaited<ReturnType<typeof requireOrganization>>
): ActionOrganization {
  return {
    ...organization,
    metadata: parseMetadata(organization.metadata),
  };
}

export function serializeAction(action: {
  id: string;
  label: string;
  description: string | null;
  isDestructive: boolean;
  fields: Map<string, ResolvedActionField>;
}) {
  return {
    id: action.id,
    label: action.label,
    description: action.description,
    isDestructive: action.isDestructive,
    fields: [...action.fields.values()].map((field) => ({
      name: field.name,
      label: field.label,
      description: field.description,
      type: field.fieldType,
      options: field.options,
      isRequired: field.required,
      isMultiline: field.multiline,
    })),
  };
}

async function checkAvailable(
  action: ResolvedAction,
  arg: UserActionAvailabilityContext | OrganizationActionAvailabilityContext,
  context: AuthContext
) {
  if (!action.isAvailable) return true;
  try {
    return Boolean(await action.isAvailable(arg));
  } catch (error) {
    context.logger.error(
      `[admin-dashboard] isAvailable failed for ${action.target} action "${action.id}"`,
      error
    );
    return false;
  }
}

async function listAvailableActions(
  bucket: Map<string, ResolvedAction>,
  powers: Powers,
  buildArg: () =>
    | UserActionAvailabilityContext
    | OrganizationActionAvailabilityContext,
  context: AuthContext
) {
  const allowed = [...bucket.values()].filter((action) =>
    canRunAction(powers, action.target, action.id)
  );
  if (allowed.length === 0) return [];
  const arg = buildArg();
  const availability = await Promise.all(
    allowed.map((action) => checkAvailable(action, arg, context))
  );
  return allowed.filter((_, index) => availability[index]).map(serializeAction);
}

export async function validateActionInput(
  action: { fields: Map<string, ResolvedActionField> },
  rawInput: Record<string, unknown>
) {
  for (const name of Object.keys(rawInput)) {
    if (!action.fields.has(name)) {
      throw badRequest("FIELD_UNKNOWN", `Unknown field "${name}"`);
    }
  }
  const validated: Record<string, unknown> = {};
  for (const [name, field] of action.fields) {
    const rawValue = Object.hasOwn(rawInput, name) ? rawInput[name] : undefined;
    const normalized =
      field.fieldType === "string" && rawValue === "" ? null : rawValue;
    validated[name] = await validateFieldValue(name, field, normalized);
  }
  return validated;
}

export async function executeAction(
  action: {
    logLabel: string;
    run: (ctx: any) => ActionResult | Promise<ActionResult>;
  },
  arg: Record<string, unknown>,
  context: AuthContext
) {
  let result: ActionResult;
  try {
    result = await action.run(arg);
  } catch (error) {
    context.logger.error(
      `[admin-dashboard] ${action.logLabel} failed`,
      error
    );
    throw new APIError("INTERNAL_SERVER_ERROR", {
      code: "ACTION_FAILED",
      message: "The action failed",
    });
  }
  if (result && typeof result === "object" && "error" in result) {
    const error = (result as { error?: unknown }).error;
    if (typeof error === "string") {
      throw badRequest(
        "ACTION_REFUSED",
        error.trim() || "The action was refused"
      );
    }
    if (error !== undefined && error !== null && error !== false) {
      context.logger.error(
        `[admin-dashboard] ${action.logLabel} failed`,
        error
      );
      throw new APIError("INTERNAL_SERVER_ERROR", {
        code: "ACTION_FAILED",
        message: "The action failed",
      });
    }
  }
  const message =
    result &&
    typeof result === "object" &&
    "message" in result &&
    typeof result.message === "string" &&
    result.message.trim()
      ? result.message
      : null;
  return { message };
}

/** Preserves own keys such as `__proto__` so unknown fields are refused. */
export const rawInputSchema = z
  .unknown()
  .refine(
    (value): value is Record<string, unknown> =>
      Boolean(value) && typeof value === "object" && !Array.isArray(value),
    "Input must be an object"
  );

function requireAllowedAction(
  registry: ActionRegistry,
  target: ActionTarget,
  id: string,
  powers: Powers
) {
  const action = registry.get(target, id);
  if (!action || !canRunAction(powers, target, action.id)) {
    throw new APIError("NOT_FOUND", {
      code: "ACTION_NOT_FOUND",
      message: "Action not found",
    });
  }
  return action;
}

export function createActionEndpoints(
  access: ReturnType<typeof createAccessMiddleware>,
  registry: ActionRegistry,
  {
    protectHigherRoles,
    roles,
  }: { protectHigherRoles: boolean; roles: AccessRoles }
) {
  return {
    dashboardListUserActions: createAuthEndpoint(
      "/admin-dashboard/user/actions",
      {
        method: "GET",
        use: [access, listUsersMiddleware],
        query: z.object({ userId: z.string().min(1) }),
      },
      async (ctx) => {
        const user = (await ctx.context.internalAdapter.findUserById(
          ctx.query.userId
        )) as ActionUser | null;
        if (!user) {
          throw new APIError("NOT_FOUND", {
            code: "USER_NOT_FOUND",
            message: "User not found",
          });
        }
        if (
          protectHigherRoles &&
          hasMorePower(
            ctx.context,
            roles,
            getUserPowers(ctx.context, roles, user),
            ctx.context.access.powers
          )
        ) {
          return ctx.json({ actions: [] });
        }
        const actions = await listAvailableActions(
          registry.user,
          ctx.context.access.powers,
          () => ({
            user,
            admin: toActionAdmin(ctx.context.access.user),
            context: ctx.context,
          }),
          ctx.context
        );
        return ctx.json({ actions });
      }
    ),

    dashboardRunUserAction: createAuthEndpoint(
      "/admin-dashboard/user/run-action",
      {
        method: "POST",
        use: [access, listUsersMiddleware],
        body: z.object({
          userId: z.string().min(1),
          action: z.string().min(1),
          input: rawInputSchema.optional().default({}),
          runId: z.uuid(),
        }),
      },
      async (ctx) => {
        const action = requireAllowedAction(
          registry,
          "user",
          ctx.body.action,
          ctx.context.access.powers
        );
        const user = (await ctx.context.internalAdapter.findUserById(
          ctx.body.userId
        )) as ActionUser | null;
        if (!user) {
          throw new APIError("NOT_FOUND", {
            code: "USER_NOT_FOUND",
            message: "User not found",
          });
        }
        const admin = toActionAdmin(ctx.context.access.user);
        if (
          !(await checkAvailable(
            action,
            { user, admin, context: ctx.context },
            ctx.context
          ))
        ) {
          throw badRequest(
            "ACTION_UNAVAILABLE",
            "This action is not available"
          );
        }
        const input = await validateActionInput(action, ctx.body.input);
        return ctx.json(
          await executeAction(
            {
              logLabel: `${action.target} action "${action.id}"`,
              run: action.run,
            },
            {
              user,
              input,
              admin,
              runId: ctx.body.runId,
              context: ctx.context,
            },
            ctx.context
          )
        );
      }
    ),

    dashboardListOrganizationActions: createAuthEndpoint(
      "/admin-dashboard/organization/actions",
      {
        method: "GET",
        use: [access],
        query: z.object({ organizationId: z.string().min(1) }),
      },
      async (ctx) => {
        getOrganizationOptions(ctx.context);
        const organization = toActionOrganization(
          await requireOrganization(ctx.context, ctx.query.organizationId)
        );
        const actions = await listAvailableActions(
          registry.organization,
          ctx.context.access.powers,
          () => ({
            organization,
            admin: toActionAdmin(ctx.context.access.user),
            context: ctx.context,
          }),
          ctx.context
        );
        return ctx.json({ actions });
      }
    ),

    dashboardRunOrganizationAction: createAuthEndpoint(
      "/admin-dashboard/organization/run-action",
      {
        method: "POST",
        use: [access],
        body: z.object({
          organizationId: z.string().min(1),
          action: z.string().min(1),
          input: rawInputSchema.optional().default({}),
          runId: z.uuid(),
        }),
      },
      async (ctx) => {
        getOrganizationOptions(ctx.context);
        const action = requireAllowedAction(
          registry,
          "organization",
          ctx.body.action,
          ctx.context.access.powers
        );
        const organization = toActionOrganization(
          await requireOrganization(ctx.context, ctx.body.organizationId)
        );
        const admin = toActionAdmin(ctx.context.access.user);
        if (
          !(await checkAvailable(
            action,
            { organization, admin, context: ctx.context },
            ctx.context
          ))
        ) {
          throw badRequest(
            "ACTION_UNAVAILABLE",
            "This action is not available"
          );
        }
        const input = await validateActionInput(action, ctx.body.input);
        return ctx.json(
          await executeAction(
            {
              logLabel: `${action.target} action "${action.id}"`,
              run: action.run,
            },
            {
              organization,
              input,
              admin,
              runId: ctx.body.runId,
              context: ctx.context,
            },
            ctx.context
          )
        );
      }
    ),
  };
}
