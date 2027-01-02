import type { AuthContext, User } from "better-auth";
import {
  RESERVED_AUDIT_FIELD_NAMES,
  type ActionRegistry,
  type ActionTarget,
  type ResolvedActionField,
} from "./actions.js";
import { findApiKey } from "./api-keys.js";
import { parseDateValue } from "./field-validation.js";
import {
  PAGE_RESERVED_AUDIT_FIELD_NAMES,
  parsePageFilters,
  type PageRegistry,
} from "./pages.js";

export interface AuditDescription {
  target?: { type: "user" | "organization"; id: unknown; label?: unknown };
  /** Never copy whole requests: they contain passwords and session tokens. */
  details?: Record<string, unknown>;
}

interface AuditInput {
  context: AuthContext;
  body: Record<string, unknown>;
  query: Record<string, unknown>;
  sessionUser: User;
  actorRoles: string[];
  actorIsAdminById: boolean;
  actions?: ActionRegistry;
  pages?: PageRegistry;
}

interface AuditAction {
  name: string;
  describe: (input: AuditInput) => Promise<AuditDescription> | AuditDescription;
  /** Adds what is only known after a successful action, such as a new ID. */
  describeResult?: (result: any) => AuditDescription;
  /** The actor is the admin behind an impersonated session. */
  isByImpersonator?: boolean;
}

type Row = Record<string, unknown>;

const MAX_DETAIL_LENGTH = 500;

function toDetail(value: unknown) {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value.slice(0, MAX_DETAIL_LENGTH);
  return typeof value === "number" ? value : undefined;
}

function toRole(value: unknown) {
  return toDetail(Array.isArray(value) ? value.join(",") : value);
}

/** A failed lookup only makes the entry less detailed. */
async function find(context: AuthContext, model: string, id: unknown) {
  if (typeof id !== "string" && typeof id !== "number") return null;
  try {
    return await context.adapter.findOne<Row>({
      model,
      where: [{ field: "id", value: id }],
    });
  } catch {
    return null;
  }
}

async function getUser({ context, body }: AuditInput) {
  const user = await find(context, "user", body.userId);
  return {
    user,
    target: { type: "user", id: body.userId, label: user?.email },
  } as const;
}

async function getOrganization({ context, body }: AuditInput) {
  const id = body.organizationId;
  const organization = await find(context, "organization", id);
  return {
    organization,
    target: { type: "organization", id, label: organization?.name },
  } as const;
}

async function getMember({ context, body }: AuditInput) {
  const member = await find(context, "member", body.memberId);
  const user = await find(context, "user", member?.userId);
  return { member, label: toDetail(user?.email ?? body.memberId) };
}

async function getTeam({ context, body }: AuditInput) {
  const team = await find(context, "team", body.teamId);
  const inOrg = team?.organizationId === body.organizationId ? team : null;
  return { team: inOrg, name: toDetail(inOrg?.name) };
}

function flattenUpdateData(data: unknown) {
  const record = data && typeof data === "object" ? (data as Row) : {};
  const { customFields, ...rest } = record;
  return {
    ...rest,
    ...(customFields &&
    typeof customFields === "object" &&
    !Array.isArray(customFields)
      ? (customFields as Row)
      : {}),
  };
}

function serializeValue(value: unknown) {
  if (value === undefined || value === null) return "null";
  if (typeof value === "bigint") return value.toString();
  return JSON.stringify(value);
}

function getChangedFields(current: Row | null, data: unknown) {
  if (!data || typeof data !== "object") return undefined;
  return Object.entries(data)
    .filter(
      ([field, value]) =>
        !current || serializeValue(current[field]) !== serializeValue(value)
    )
    .map(([field]) => field.slice(0, 100))
    .slice(0, 50);
}

const describeUser = async (input: AuditInput) => {
  const { target } = await getUser(input);
  return { target };
};

const describeApiKey = async (input: AuditInput) => {
  const { context, body } = input;
  // A failed lookup only makes the entry less detailed.
  const apiKey = await findApiKey(context, body.userId, body.keyId).catch(
    () => undefined
  );
  return {
    ...(await describeUser(input)),
    details: {
      apiKey: toDetail(apiKey?.name ?? undefined),
      start: toDetail(apiKey?.start ?? undefined),
    },
  };
};

const describeOrganization = async (input: AuditInput) => {
  const { target } = await getOrganization(input);
  return { target };
};

function toAuditFieldValue(
  field: ResolvedActionField,
  raw: unknown
): string | number | boolean | undefined {
  switch (field.fieldType) {
    case "string":
      return typeof raw === "string"
        ? raw.slice(0, MAX_DETAIL_LENGTH)
        : undefined;
    case "select":
      return typeof raw === "string" && field.options?.includes(raw)
        ? raw.slice(0, MAX_DETAIL_LENGTH)
        : undefined;
    case "number":
      return typeof raw === "number" && Number.isFinite(raw) ? raw : undefined;
    case "boolean":
      return typeof raw === "boolean" ? raw : undefined;
    case "date": {
      const date = parseDateValue(raw);
      return date ? date.toISOString() : undefined;
    }
  }
}

function appendAuditActionFields(
  details: Record<string, unknown>,
  fieldDefs: Map<string, ResolvedActionField> | undefined,
  rawInput: unknown,
  extraReserved?: ReadonlySet<string>
) {
  if (
    !fieldDefs ||
    !rawInput ||
    typeof rawInput !== "object" ||
    Array.isArray(rawInput)
  ) {
    return details;
  }
  const input = rawInput as Row;
  const fields: string[] = [];
  for (const [name, field] of fieldDefs) {
    if (!Object.hasOwn(input, name)) continue;
    const raw = input[name];
    if (raw === undefined || raw === null || raw === "") continue;
    if (
      field.audit &&
      !RESERVED_AUDIT_FIELD_NAMES.has(name) &&
      !extraReserved?.has(name)
    ) {
      const value = toAuditFieldValue(field, raw);
      if (value !== undefined) {
        details[name] = value;
        continue;
      }
    }
    fields.push(name);
  }
  if (fields.length > 0) details.fields = fields;
  return details;
}

function describeActionRun(target: ActionTarget, input: AuditInput) {
  const { body, actions } = input;
  const actionId = typeof body.action === "string" ? body.action : undefined;
  const details: Record<string, unknown> = {
    action: toDetail(actionId),
  };
  const definition = actionId ? actions?.get(target, actionId) : undefined;
  return appendAuditActionFields(details, definition?.fields, body.input);
}

function actorHasRole(input: AuditInput, allowed: string[]) {
  return (
    input.actorIsAdminById ||
    input.actorRoles.some((role) => allowed.includes(role))
  );
}

function describePageActionRun(input: AuditInput) {
  const { body, pages } = input;
  const pageId = typeof body.page === "string" ? body.page : undefined;
  const actionId = typeof body.action === "string" ? body.action : undefined;
  const rowId = typeof body.rowId === "string" ? body.rowId : undefined;
  const details: Record<string, unknown> = {
    page: toDetail(pageId),
    action: toDetail(actionId),
    rowId: toDetail(rowId),
  };
  const pageDef = pageId ? pages?.getPage(pageId) : undefined;
  const definition =
    pageDef && actionId ? pageDef.rowActions.get(actionId) : undefined;
  if (
    !pageDef ||
    !definition ||
    !actorHasRole(input, pageDef.roles) ||
    !actorHasRole(input, definition.roles)
  ) {
    return details;
  }
  return appendAuditActionFields(
    details,
    definition.fields,
    body.input,
    PAGE_RESERVED_AUDIT_FIELD_NAMES
  );
}

/** Every endpoint that is recorded, by path. */
export const auditActions: Record<string, AuditAction> = {
  "/admin/create-user": {
    name: "user.create",
    describe: ({ body }) => ({
      target: { type: "user", id: null, label: body.email },
      // Better Auth accepts the role in both places.
      details: { role: toRole(body.role ?? (body.data as Row | undefined)?.role) },
    }),
    describeResult: (result) => ({
      target: {
        type: "user",
        id: result?.user?.id,
        label: result?.user?.email,
      },
    }),
  },
  "/admin/update-user": {
    name: "user.update",
    describe: async (input) => {
      const { user, target } = await getUser(input);
      const fields = getChangedFields(user, input.body.data);
      const role = (input.body.data as Row | undefined)?.role;
      return {
        target,
        details: {
          fields,
          ...(fields?.includes("role") && {
            from: toRole(user?.role),
            to: toRole(role),
          }),
        },
      };
    },
  },
  "/admin/set-role": {
    name: "user.set-role",
    describe: async (input) => {
      const { user, target } = await getUser(input);
      return {
        target,
        details: { from: toRole(user?.role), to: toRole(input.body.role) },
      };
    },
  },
  "/admin/ban-user": {
    name: "user.ban",
    describe: async (input) => ({
      ...(await describeUser(input)),
      details: {
        reason: toDetail(input.body.banReason),
        expiresInSeconds: toDetail(input.body.banExpiresIn),
      },
    }),
  },
  "/admin/unban-user": { name: "user.unban", describe: describeUser },
  "/admin/remove-user": { name: "user.delete", describe: describeUser },
  "/admin/set-user-password": {
    name: "user.set-password",
    describe: describeUser,
  },
  "/admin/impersonate-user": {
    name: "user.impersonate",
    describe: describeUser,
  },
  "/admin/stop-impersonating": {
    name: "user.stop-impersonating",
    isByImpersonator: true,
    describe: ({ sessionUser }) => ({
      target: { type: "user", id: sessionUser.id, label: sessionUser.email },
    }),
  },
  "/admin/revoke-user-session": {
    name: "user.revoke-session",
    describe: async ({ context, body }) => {
      const session =
        typeof body.sessionToken === "string"
          ? await context.internalAdapter
              .findSession(body.sessionToken)
              .catch(() => null)
          : null;
      return session
        ? {
            target: {
              type: "user",
              id: session.user.id,
              label: session.user.email,
            },
          }
        : {};
    },
  },
  "/admin/revoke-user-sessions": {
    name: "user.revoke-sessions",
    describe: describeUser,
  },
  "/admin-dashboard/user/disable-two-factor": {
    name: "user.disable-two-factor",
    describe: describeUser,
  },
  "/admin-dashboard/user/unlock-two-factor": {
    name: "user.unlock-two-factor",
    describe: describeUser,
  },
  "/admin-dashboard/user/delete-passkey": {
    name: "user.delete-passkey",
    describe: async (input) => {
      const { context, body } = input;
      const passkey = await find(context, "passkey", body.passkeyId);
      return {
        ...(await describeUser(input)),
        details: {
          passkey:
            passkey?.userId === body.userId
              ? toDetail(passkey?.name)
              : undefined,
        },
      };
    },
  },
  "/admin-dashboard/user/disable-api-key": {
    name: "user.disable-api-key",
    describe: describeApiKey,
  },
  "/admin-dashboard/user/enable-api-key": {
    name: "user.enable-api-key",
    describe: describeApiKey,
  },
  "/admin-dashboard/user/delete-api-key": {
    name: "user.delete-api-key",
    describe: describeApiKey,
  },
  "/admin-dashboard/user/update-fields": {
    name: "user.update",
    describe: async (input) => {
      const { user, target } = await getUser(input);
      return {
        target,
        details: { fields: getChangedFields(user, input.body.fields) },
      };
    },
  },
  "/admin-dashboard/user/run-action": {
    name: "user.run-action",
    describe: async (input) => ({
      ...(await describeUser(input)),
      details: describeActionRun("user", input),
    }),
  },
  "/organization/create": {
    name: "organization.create",
    describe: ({ body }) => ({
      target: { type: "organization", id: null, label: body.name },
    }),
    describeResult: (result) => ({
      target: { type: "organization", id: result?.id, label: result?.name },
    }),
  },
  "/admin-dashboard/organization/update": {
    name: "organization.update",
    describe: async (input) => {
      const { organization, target } = await getOrganization(input);
      return {
        target,
        details: {
          fields: getChangedFields(
            organization,
            flattenUpdateData(input.body.data)
          ),
        },
      };
    },
  },
  "/admin-dashboard/organization/update-member-fields": {
    name: "organization.update-member",
    describe: async (input) => {
      const { member, label } = await getMember(input);
      return {
        ...(await describeOrganization(input)),
        details: {
          member: label,
          fields: getChangedFields(member, input.body.fields),
        },
      };
    },
  },
  "/admin-dashboard/organization/delete": {
    name: "organization.delete",
    describe: describeOrganization,
  },
  "/admin-dashboard/organization/run-action": {
    name: "organization.run-action",
    describe: async (input) => ({
      ...(await describeOrganization(input)),
      details: describeActionRun("organization", input),
    }),
  },
  "/admin-dashboard/organization/update-member-role": {
    name: "organization.update-member-role",
    describe: async (input) => {
      const { member, label } = await getMember(input);
      return {
        ...(await describeOrganization(input)),
        details: {
          member: label,
          from: toRole(member?.role),
          to: toRole(input.body.role),
        },
      };
    },
  },
  "/admin-dashboard/organization/remove-member": {
    name: "organization.remove-member",
    describe: async (input) => ({
      ...(await describeOrganization(input)),
      details: { member: (await getMember(input)).label },
    }),
  },
  "/admin-dashboard/organization/invite": {
    name: "organization.invite",
    describe: async (input) => ({
      ...(await describeOrganization(input)),
      details: {
        email: toDetail(input.body.email),
        role: toRole(input.body.role),
      },
    }),
  },
  "/admin-dashboard/organization/cancel-invitation": {
    name: "organization.cancel-invitation",
    describe: async (input) => {
      const { context, body } = input;
      const invitation = await find(context, "invitation", body.invitationId);
      return {
        ...(await describeOrganization(input)),
        details: {
          email: toDetail(invitation?.email),
          role: toRole(invitation?.role),
        },
      };
    },
  },
  "/admin-dashboard/organization/create-team": {
    name: "organization.create-team",
    describe: async (input) => ({
      ...(await describeOrganization(input)),
      details: { team: toDetail(input.body.name) },
    }),
    describeResult: (result) => ({
      details: { team: toDetail(result?.name) },
    }),
  },
  "/admin-dashboard/organization/update-team": {
    name: "organization.update-team",
    describe: async (input) => {
      const { team, name } = await getTeam(input);
      return {
        ...(await describeOrganization(input)),
        details: {
          team: name,
          fields: getChangedFields(team, flattenUpdateData(input.body.data)),
        },
      };
    },
  },
  "/admin-dashboard/organization/delete-team": {
    name: "organization.delete-team",
    describe: async (input) => ({
      ...(await describeOrganization(input)),
      details: { team: (await getTeam(input)).name },
    }),
  },
  "/admin-dashboard/organization/add-team-member": {
    name: "organization.add-team-member",
    describe: async (input) => ({
      ...(await describeOrganization(input)),
      details: {
        team: (await getTeam(input)).name,
        member: toDetail(
          typeof input.body.email === "string"
            ? input.body.email.toLowerCase()
            : undefined
        ),
      },
    }),
  },
  "/admin-dashboard/organization/remove-team-member": {
    name: "organization.remove-team-member",
    describe: async (input) => {
      const user = await find(input.context, "user", input.body.userId);
      return {
        ...(await describeOrganization(input)),
        details: {
          team: (await getTeam(input)).name,
          member: toDetail(user?.email ?? input.body.userId),
        },
      };
    },
  },
  "/admin-dashboard/audit-log/export": {
    name: "audit-log.export",
    describe: ({ query }) => ({
      details: Object.fromEntries(
        ["search", "action", "status", "actorId", "targetId", "from", "to"].map(
          (name) => [name, toDetail(query[name])]
        )
      ),
    }),
  },
  "/admin-dashboard/users/export": {
    name: "user.export",
    describe: ({ query }) => ({
      details: {
        search: toDetail(query.search) || undefined,
        status: toDetail(query.status) || undefined,
      },
    }),
    describeResult: (result) => ({
      details: { rows: toDetail(result?.rows) },
    }),
  },
  "/admin-dashboard/page/run-action": {
    name: "page.run-action",
    describe: (input) => ({
      details: describePageActionRun(input),
    }),
  },
  "/admin-dashboard/page/export": {
    name: "page.export",
    describe: (input) => {
      const { query, pages } = input;
      const pageId = typeof query.id === "string" ? query.id : undefined;
      const pageDef = pageId ? pages?.getPage(pageId) : undefined;
      const canExport =
        Boolean(pageDef) &&
        pageDef!.exportRoles !== null &&
        actorHasRole(input, pageDef!.roles) &&
        actorHasRole(input, pageDef!.exportRoles);
      const rawFilters =
        typeof query.filters === "string" ? query.filters : undefined;
      const activeFilters =
        canExport && pageDef
          ? Object.entries(parsePageFilters(pageDef, rawFilters)).filter(
              ([, value]) => value !== null
            )
          : [];
      return {
        details: {
          page: toDetail(pageId),
          search: toDetail(query.search) || undefined,
          ...(activeFilters.length > 0 && {
            filters: activeFilters
              .map(([key, value]) => `${key}=${value}`)
              .join(", ")
              .slice(0, MAX_DETAIL_LENGTH),
          }),
        },
      };
    },
    describeResult: (result) => ({
      details: { rows: toDetail(result?.rows) },
    }),
  },
};
