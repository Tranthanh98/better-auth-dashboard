import { BetterAuthError, type AuthContext } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
} from "better-auth/api";
import type { OrganizationOptions } from "better-auth/plugins/organization";
import * as z from "zod";
import {
  getPluginOptions,
  type createAccessMiddleware,
  type DashboardAccess,
} from "./access.js";
import {
  getFieldType,
  validateFieldValue,
  type FieldType,
} from "./field-validation.js";
import { badRequest } from "./organization-store.js";

export type CustomFieldModel = "user" | "organization" | "member" | "team";

export type CustomFieldType = FieldType;

export interface CustomFieldDefinition {
  name: string;
  type: CustomFieldType;
  options: string[] | null;
  isRequired: boolean;
  hasDefault: boolean;
  isEditable: boolean;
}

export interface EditableFieldsOptions {
  user?: string[];
  organization?: string[];
  member?: string[];
  team?: string[];
}

type FieldAttribute = NonNullable<
  NonNullable<AuthContext["options"]["user"]>["additionalFields"]
>[string];

const MODELS: CustomFieldModel[] = ["user", "organization", "member", "team"];

export function validateEditableFieldsOption(
  editableFields: EditableFieldsOptions | undefined
) {
  if (editableFields === undefined) return;
  if (
    !editableFields ||
    typeof editableFields !== "object" ||
    Array.isArray(editableFields)
  ) {
    throw new BetterAuthError(
      "adminDashboard: editableFields must be an object with user, organization, member or team arrays"
    );
  }
  for (const [key, value] of Object.entries(editableFields)) {
    if (!MODELS.includes(key as CustomFieldModel)) {
      throw new BetterAuthError(
        `adminDashboard: editableFields contains unknown model "${key}"`
      );
    }
    if (
      value !== undefined &&
      (!Array.isArray(value) ||
        value.some((name) => typeof name !== "string" || !name.trim()))
    ) {
      throw new BetterAuthError(
        `adminDashboard: editableFields.${key} must be an array of field names`
      );
    }
  }
}

function getRawFields(
  context: AuthContext,
  model: CustomFieldModel
): Record<string, FieldAttribute> {
  if (model === "user") {
    return (context.options.user?.additionalFields ?? {}) as Record<
      string,
      FieldAttribute
    >;
  }
  const organization = getPluginOptions<OrganizationOptions>(
    context,
    "organization"
  );
  if (model === "team" && !organization?.teams?.enabled) return {};
  return (organization?.schema?.[model]?.additionalFields ?? {}) as Record<
    string,
    FieldAttribute
  >;
}

export function validateEditableFields(
  context: AuthContext,
  editableFields: EditableFieldsOptions | undefined
) {
  if (!editableFields) return;
  for (const model of MODELS) {
    const names = editableFields[model];
    if (!names?.length) continue;
    const raw = getRawFields(context, model);
    for (const name of names) {
      if (!Object.hasOwn(raw, name)) {
        throw new BetterAuthError(
          `adminDashboard: editableFields.${model} contains unknown field "${name}"`
        );
      }
      if (raw[name]?.returned === false) {
        throw new BetterAuthError(
          `adminDashboard: editableFields.${model} cannot include hidden field "${name}"`
        );
      }
    }
  }
}

function isFieldEditable(
  name: string,
  field: FieldAttribute,
  allowed: Set<string>
) {
  const { type } = getFieldType(field.type);
  if (type === "unknown" || field.bigint) return false;
  return field.input !== false || allowed.has(name);
}

export function getCustomFieldDefinitions(
  context: AuthContext,
  model: CustomFieldModel,
  editableFields: EditableFieldsOptions | undefined
): CustomFieldDefinition[] {
  const allowed = new Set(editableFields?.[model] ?? []);
  const definitions: CustomFieldDefinition[] = [];
  for (const [name, field] of Object.entries(getRawFields(context, model))) {
    if (!field || field.returned === false) continue;
    const { type, options } = getFieldType(field.type);
    definitions.push({
      name,
      type,
      options,
      isRequired: field.required !== false,
      hasDefault:
        field.defaultValue !== undefined && field.defaultValue !== null,
      isEditable: isFieldEditable(name, field, allowed),
    });
  }
  return definitions;
}

export function getAllCustomFieldDefinitions(
  context: AuthContext,
  editableFields: EditableFieldsOptions | undefined
) {
  return {
    user: getCustomFieldDefinitions(context, "user", editableFields),
    organization: getCustomFieldDefinitions(
      context,
      "organization",
      editableFields
    ),
    member: getCustomFieldDefinitions(context, "member", editableFields),
    team: getCustomFieldDefinitions(context, "team", editableFields),
  };
}

function formatFieldValue(field: FieldAttribute, value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (field.type === "date") {
    const date =
      value instanceof Date ? value : new Date(value as string | number);
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }
  if (typeof value === "bigint") return value.toString();
  if (field.type === "boolean" && typeof value === "number") {
    return value !== 0;
  }
  if (
    (field.type === "string[]" || field.type === "number[]") &&
    typeof value === "string"
  ) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return null;
    }
  }
  return value;
}

export function getCustomFieldValues(
  context: AuthContext,
  model: CustomFieldModel,
  record: Record<string, any> | null | undefined
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  if (!record) return values;
  for (const [name, field] of Object.entries(getRawFields(context, model))) {
    if (!field || field.returned === false) continue;
    values[name] = formatFieldValue(field, record[name]);
  }
  return values;
}

export async function validateCustomFields(
  context: AuthContext,
  model: CustomFieldModel,
  input: Record<string, unknown>,
  editableFields: EditableFieldsOptions | undefined,
  { mode }: { mode: "create" | "update" }
): Promise<Record<string, unknown>> {
  const entries = Object.entries(input);
  if (mode === "update" && entries.length === 0) {
    throw badRequest("NO_FIELDS", "At least one field is required");
  }
  const raw = getRawFields(context, model);
  const allowed = new Set(editableFields?.[model] ?? []);
  const validated: Record<string, unknown> = {};

  for (const [name, rawValue] of entries) {
    const field = Object.hasOwn(raw, name) ? raw[name] : undefined;
    if (
      !field ||
      field.returned === false ||
      !isFieldEditable(name, field, allowed)
    ) {
      throw badRequest(
        "FIELD_NOT_EDITABLE",
        `Field "${name}" cannot be edited`
      );
    }
    validated[name] = await validateFieldValue(name, field, rawValue);
  }

  if (mode === "create") {
    const hasBeforeCreateOrganization =
      model === "organization" &&
      Boolean(
        getPluginOptions<OrganizationOptions>(context, "organization")
          ?.organizationHooks?.beforeCreateOrganization
      );
    for (const [name, field] of Object.entries(raw)) {
      if (!field) continue;
      const isRequired = field.required !== false;
      const hasDefault =
        field.defaultValue !== undefined && field.defaultValue !== null;
      if (!isRequired || hasDefault) continue;

      if (model === "organization") {
        const { type } = getFieldType(field.type);
        const isEditable =
          field.returned !== false && isFieldEditable(name, field, allowed);
        if (
          (type === "date" && field.input !== false) ||
          (field.input === false &&
            (isEditable || !hasBeforeCreateOrganization))
        ) {
          const label =
            field.returned === false
              ? "a required field"
              : `required field "${name}"`;
          throw badRequest(
            "FIELD_UNSUPPORTED_ON_CREATE",
            `Cannot create an organization here because ${label} has no default value`
          );
        }
      }
      if (field.returned === false || !isFieldEditable(name, field, allowed)) {
        continue;
      }
      if (!Object.hasOwn(validated, name)) {
        throw badRequest("FIELD_REQUIRED", `Field "${name}" is required`);
      }
    }
  }

  return validated;
}

/**
 * Turns database errors (such as unique constraints) into a safe 400 error and
 * logs the real failure on the server.
 */
export async function saveCustomFields<T>(
  context: AuthContext,
  action: () => Promise<T>
): Promise<T> {
  try {
    return await action();
  } catch (error) {
    if (error instanceof APIError) throw error;
    context.logger.error("adminDashboard: could not save custom fields", error);
    throw badRequest(
      "FIELDS_NOT_SAVED",
      "Could not save fields. A value may already be in use."
    );
  }
}

function requireUserPermission(action: "create" | "update") {
  return createAuthMiddleware(async (ctx) => {
    const { access } = ctx.context as unknown as { access?: DashboardAccess };
    if (!access?.permissions.user?.includes(action)) {
      throw new APIError("FORBIDDEN", {
        code: action === "update" ? "USER_UPDATE_DENIED" : "USER_CREATE_DENIED",
        message:
          action === "update"
            ? "Your role cannot update users"
            : "Your role cannot create users",
      });
    }
  });
}

export function createCheckFieldsEndpoint(
  path: string,
  model: CustomFieldModel,
  use: ReturnType<typeof createAuthMiddleware>[],
  editableFields: EditableFieldsOptions | undefined,
  beforeCheck?: (context: AuthContext) => void
) {
  return createAuthEndpoint(
    path,
    {
      method: "POST",
      use,
      body: z.object({
        fields: z.record(z.string(), z.unknown()),
      }),
    },
    async (ctx) => {
      beforeCheck?.(ctx.context);
      const validated = await validateCustomFields(
        ctx.context,
        model,
        ctx.body.fields,
        editableFields,
        { mode: "create" }
      );
      return ctx.json({ fields: validated });
    }
  );
}

export function createCustomFieldEndpoints(
  access: ReturnType<typeof createAccessMiddleware>,
  editableFields: EditableFieldsOptions | undefined
) {
  return {
    dashboardUpdateUserFields: createAuthEndpoint(
      "/admin-dashboard/user/update-fields",
      {
        method: "POST",
        use: [access, requireUserPermission("update")],
        body: z.object({
          userId: z.string().min(1),
          fields: z.record(z.string(), z.unknown()),
        }),
      },
      async (ctx) => {
        const { userId, fields } = ctx.body;
        const user = await ctx.context.internalAdapter.findUserById(userId);
        if (!user) {
          throw new APIError("NOT_FOUND", {
            code: "USER_NOT_FOUND",
            message: "User not found",
          });
        }
        const validated = await validateCustomFields(
          ctx.context,
          "user",
          fields,
          editableFields,
          { mode: "update" }
        );
        const updated = await saveCustomFields(ctx.context, () =>
          ctx.context.internalAdapter.updateUser(userId, validated)
        );
        return ctx.json({
          customFields: getCustomFieldValues(ctx.context, "user", updated),
        });
      }
    ),

    dashboardCheckUserFields: createCheckFieldsEndpoint(
      "/admin-dashboard/user/check-fields",
      "user",
      [access, requireUserPermission("create")],
      editableFields
    ),
  };
}
