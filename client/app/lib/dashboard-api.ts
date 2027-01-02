import {
  adminApi,
  authClient,
  type Invitation,
  type Member,
  type Organization,
  type Team,
  type TeamMember,
  type User,
} from "./auth-client";

export type CustomFieldType =
  | "string"
  | "number"
  | "boolean"
  | "date"
  | "json"
  | "string[]"
  | "number[]"
  | "select"
  | "unknown";

export interface CustomFieldDefinition {
  name: string;
  type: CustomFieldType;
  options: string[] | null;
  isRequired: boolean;
  hasDefault: boolean;
  isEditable: boolean;
}

export interface CustomActionField {
  name: string;
  label: string;
  description: string | null;
  type: "string" | "number" | "boolean" | "date" | "select";
  options: string[] | null;
  isRequired: boolean;
  isMultiline: boolean;
}

export interface CustomAction {
  id: string;
  label: string;
  description: string | null;
  isDestructive: boolean;
  fields: CustomActionField[];
}

export interface CustomPageColumn {
  key: string;
  label: string;
}

export interface CustomPageFilterOption {
  value: string;
  label: string;
}

export interface CustomPageFilter {
  key: string;
  label: string;
  options: CustomPageFilterOption[];
}

export interface CustomPageRowMeta {
  id: string;
  actions: string[];
}

export type MenuEntry =
  | {
      kind: "page";
      id: string;
      label: string;
      description: string | null;
      search: string | null;
      filters: CustomPageFilter[];
      columns: CustomPageColumn[];
      canExport: boolean;
      rowActions: CustomAction[];
    }
  | {
      kind: "link";
      label: string;
      href: string;
    };

export type CustomPageEntry = Extract<MenuEntry, { kind: "page" }>;

export interface CustomPageStat {
  label: string;
  value: string | number;
}

export type CustomPageCell =
  | string
  | number
  | boolean
  | null
  | { type: "date"; value: string }
  | { type: "user"; text: string; userId: string }
  | { type: "organization"; text: string; organizationId: string }
  | { type: "link"; text: string; href: string };

export interface CustomPageData {
  id: string;
  stats: CustomPageStat[];
  rows: Record<string, CustomPageCell>[];
  rowMeta?: (CustomPageRowMeta | null)[];
  total: number | null;
  page: number;
  pageSize: number;
}

export interface CustomSectionField {
  label: string;
  value: CustomPageCell;
}

export type CustomSection =
  | {
      id: string;
      label: string;
      description: string | null;
      empty: string;
      columns: CustomPageColumn[];
      fields: CustomSectionField[];
      rows: Record<string, CustomPageCell>[];
    }
  | {
      id: string;
      label: string;
      description: string | null;
      error: string;
    };

export interface Access {
  user: Pick<User, "id" | "name" | "email" | "image" | "role">;
  canListUsers: boolean;
  canViewAuditLog: boolean;
  /** True when the log has account events and this admin can view them. */
  hasAccountEvents: boolean;
  /** The app uses the API key plugin. */
  hasApiKeys: boolean;
  isImpersonated: boolean;
  /** Null when the `analytics` option is off. */
  analytics: { hasCountries: boolean } | null;
  /** Actions of the admin plugin that this admin may take, by resource. */
  permissions: Record<string, string[]>;
  /** The role of new users when none is chosen. */
  defaultRole: string;
  /** Roles that this admin can assign. */
  userRoles: string[];
  organizations: {
    canManage: boolean;
    canDelete: boolean;
    hasTeams: boolean;
    creatorRole: string;
    roles: string[];
  } | null;
  customFields: {
    user: CustomFieldDefinition[];
    organization: CustomFieldDefinition[];
    member: CustomFieldDefinition[];
    team: CustomFieldDefinition[];
  };
  actions: {
    hasUser: boolean;
    hasOrganization: boolean;
  };
  sections: {
    hasUser: boolean;
    hasOrganization: boolean;
  };
  pages: MenuEntry[];
  /**
   * False when the server lacks the adminPanel() plugin. That only happens
   * with the deprecated Express adapter or a standalone build.
   */
  hasPlugin: boolean;
}

export const can = (
  access: Access,
  resource: "user" | "session",
  action: string
) => access.permissions[resource]?.includes(action) ?? false;

/** Without the plugin, the server is only asked when an action runs. */
const ALL_PERMISSIONS = {
  user: [
    "create",
    "list",
    "get",
    "update",
    "set-role",
    "set-email",
    "set-password",
    "ban",
    "impersonate",
    "delete",
  ],
  session: ["list", "revoke"],
};

export type UserStatus =
  | "active"
  | "banned"
  | "unverified"
  | "admins"
  | "admins-without-two-factor"
  | "bans-ending";
export type SortDirection = "asc" | "desc";

export interface Page {
  limit: number;
  offset: number;
}

interface UserQuery extends Page {
  search?: string;
  status?: UserStatus;
  sortBy: "name" | "email" | "createdAt";
  sortDirection: SortDirection;
}

/** A day, or a week in a long range. Dates are UTC and `to` is included. */
export interface Period {
  from: string;
  to: string;
  /** Null for times before collection began. */
  count: number | null;
}

/** Records created in the range and in the same number of days before it. */
export interface Created {
  current: number;
  previous: number;
  points: (Period & { count: number })[];
}

export interface Overview {
  days: number;
  users: {
    total: number;
    active: number;
    banned: number;
    unverified: number;
    created: Created;
  };
  organizations: { total: number; created: Created } | null;
  /** Null when sessions are only kept in secondary storage. */
  sessions: {
    total: number;
    isSample: boolean;
    browsers: { name: string; count: number }[];
  } | null;
  signInMethods: { id: string; count: number }[];
  /** Sign-ups by weekday and hour in UTC, or null when there are too many. */
  heatmap: number[][] | null;
}

export interface AttentionItem {
  type:
    | "admins-without-two-factor"
    | "failed-actions"
    | "failed-sign-ins"
    | "sign-up-spike"
    | "invitations-expiring"
    | "bans-ending";
  count: number;
}

export interface Analytics {
  /** Null until something was recorded. */
  startedAt: string | null;
  /** `previous` is null when that period began before collection. */
  signIns: { current: number; previous: number | null; points: Period[] };
  activeUsers: Period[];
  /** Users of a sign-up week who were active 1, 2, 3... weeks later. */
  retention: { from: string; users: number; active: number[] }[];
  countries: { code: string; count: number }[] | null;
}

export interface Passkey {
  id: string;
  name: string | null;
  createdAt: string | null;
  isSynced: boolean;
}

export interface ApiKey {
  id: string;
  name: string | null;
  /** The first characters, if the app stores them. */
  start: string | null;
  isEnabled: boolean;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
}

export interface ApiKeyList {
  /** The newest ones. */
  apiKeys: ApiKey[];
  total: number;
  active: number;
}

export interface UserSummary {
  /** Each is null when the app does not use the plugin. */
  security: {
    twoFactor: { isEnabled: boolean; lockedUntil: string | null } | null;
    passkeys: Passkey[] | null;
  };
  customFields: Record<string, unknown>;
  /** True when the user has permissions that this admin lacks. */
  isProtected: boolean;
  /** False for other admins, unless the app allows it. */
  canImpersonate: boolean;
  /** Null without the `analytics` option. */
  activity: { lastSeenAt: string | null; country: string | null } | null;
  signInMethods: string[];
  /** Null without the organization plugin. */
  organizations:
    | {
        id: string;
        name: string;
        slug: string;
        role: string;
        joinedAt: string;
      }[]
    | null;
}

/** Actions of admins, or events of user accounts. */
export type AuditCategory = "admin" | "account";

export interface AuditLogEntry {
  id: string;
  createdAt: string;
  category: AuditCategory;
  /** Failed sign-ins within an hour share an entry. */
  attempts: number;
  /** Time of the latest attempt. */
  lastAt: string;
  action: string;
  /** "started" means the server stopped before the result was known. */
  status: "started" | "success" | "failed";
  errorCode: string | null;
  actorId: string | null;
  actorLabel: string | null;
  targetType: "user" | "organization" | null;
  targetId: string | null;
  targetLabel: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  details: Record<string, unknown> | null;
}

export interface AuditLogQuery {
  category?: AuditCategory;
  search?: string;
  action?: string;
  status?: string;
  targetId?: string;
  from?: string;
  to?: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfter?: number
  ) {
    super(message);
  }
}

type Result<T> = {
  data: T | null;
  error: { status: number; message?: string } | null;
};

function parseRetryAfter(response: Response) {
  const header = response.headers.get("X-Retry-After");
  if (!header?.trim()) return undefined;
  const seconds = Number(header);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

/** Better Auth client calls return errors; the dashboard throws them. */
export async function unwrap<T>(result: Promise<Result<T>>): Promise<T> {
  const { data, error } = await result;
  if (error) {
    throw new ApiError(
      error.message || `Request failed (${error.status})`,
      error.status
    );
  }
  return data as T;
}

type ResponseHook = {
  onResponse: (context: { response: Response }) => void;
};

async function callAdmin<T>(
  run: (fetchOptions: ResponseHook) => Promise<Result<T>>
): Promise<T> {
  let retryAfter: number | undefined;
  const { data, error } = await run({
    onResponse({ response }) {
      retryAfter = parseRetryAfter(response);
    },
  });
  if (error) {
    throw new ApiError(
      error.message || `Request failed (${error.status})`,
      error.status,
      retryAfter
    );
  }
  return data as T;
}

export const bulkUserApi = {
  ban: (userId: string, banReason?: string, banExpiresIn?: number) =>
    callAdmin((fetchOptions) =>
      adminApi.banUser({ userId, banReason, banExpiresIn }, fetchOptions)
    ),
  unban: (userId: string) =>
    callAdmin((fetchOptions) => adminApi.unbanUser({ userId }, fetchOptions)),
  revokeSessions: (userId: string) =>
    callAdmin((fetchOptions) =>
      adminApi.revokeUserSessions({ userId }, fetchOptions)
    ),
  remove: (userId: string) =>
    callAdmin((fetchOptions) => adminApi.removeUser({ userId }, fetchOptions)),
};

type FetchOptions = { retry?: number };

/**
 * Parses JSON without Better Auth's date reviver. Custom fields can hold text
 * that looks like a date, and it must stay as it is.
 */
function parsePlainJson(text: string) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function get<T>(path: string, query: object = {}, options?: FetchOptions) {
  const defined = Object.fromEntries(
    Object.entries(query).filter(
      ([, value]) => value !== undefined && value !== ""
    )
  );
  return unwrap<T>(
    authClient.$fetch<T>(`/admin-dashboard${path}`, {
      method: "GET",
      query: defined,
      jsonParser: parsePlainJson,
      ...options,
    }) as Promise<Result<T>>
  );
}

function post<T>(path: string, body: object, options?: FetchOptions) {
  return unwrap<T>(
    authClient.$fetch<T>(`/admin-dashboard${path}`, {
      method: "POST",
      body,
      jsonParser: parsePlainJson,
      ...options,
    }) as Promise<Result<T>>
  );
}

/** Returns null when nobody is signed in, and throws a 403 for non-admins. */
export async function fetchAccess(): Promise<Access | null> {
  try {
    const session = await get<
      Omit<Access, "hasPlugin" | "actions" | "sections" | "pages"> & {
        actions?: { hasUser?: boolean; hasOrganization?: boolean };
        sections?: { hasUser?: boolean; hasOrganization?: boolean };
        pages?: MenuEntry[];
      }
    >("/session");
    return {
      ...session,
      actions: {
        hasUser: Boolean(session.actions?.hasUser),
        hasOrganization: Boolean(session.actions?.hasOrganization),
      },
      sections: {
        hasUser: Boolean(session.sections?.hasUser),
        hasOrganization: Boolean(session.sections?.hasOrganization),
      },
      pages: Array.isArray(session.pages)
        ? session.pages.map((entry) =>
            entry.kind === "page"
              ? {
                  ...entry,
                  filters: Array.isArray(entry.filters) ? entry.filters : [],
                  canExport: Boolean(entry.canExport),
                  rowActions: Array.isArray(entry.rowActions)
                    ? entry.rowActions
                    : [],
                }
              : entry
          )
        : [],
      hasPlugin: true,
    };
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) return null;
    if (error.status !== 404) throw error;
  }

  const session = await unwrap(authClient.getSession());
  if (!session) return null;
  const permission = await unwrap(
    adminApi.hasPermission({ permissions: { user: ["list"] } })
  );
  if (!permission.success) throw new ApiError("Admin access is required", 403);
  const user = session.user as User;
  return {
    user,
    canListUsers: true,
    canViewAuditLog: false,
    hasAccountEvents: false,
    hasApiKeys: false,
    isImpersonated: false,
    analytics: null,
    permissions: ALL_PERMISSIONS,
    defaultRole: "user",
    userRoles: ["user", "admin"],
    organizations: null,
    customFields: { user: [], organization: [], member: [], team: [] },
    actions: { hasUser: false, hasOrganization: false },
    sections: { hasUser: false, hasOrganization: false },
    pages: [],
    hasPlugin: false,
  };
}

export const firstAdminSetup = {
  /** The role that the first admin gets, or null if the app has an admin. */
  getRole: () =>
    get<{ role: string | null }>("/setup").then(({ role }) => role),
  createCode: () => post("/setup/code", {}),
  complete: (code: string) => post("/setup/complete", { code }),
};

/** `lastSeenAt` is only present with the `analytics` option. */
export type ListedUser = User & { lastSeenAt?: string | null };

export async function fetchUsers(
  access: Access,
  query: UserQuery
): Promise<{ users: ListedUser[]; total: number }> {
  if (access.hasPlugin) {
    return get<{ users: ListedUser[]; total: number }>("/users", query);
  }
  const { search, status, ...page } = query;
  // Better Auth's own endpoint supports one search field and one filter.
  const filter =
    status === "banned"
      ? { filterField: "banned", filterValue: true }
      : status === "unverified"
        ? { filterField: "emailVerified", filterValue: false }
        : {};
  const data = await unwrap(
    adminApi.listUsers({
      query: {
        ...page,
        ...filter,
        ...(search
          ? { searchField: "email" as const, searchValue: search }
          : {}),
      },
    })
  );
  return { users: data.users as unknown as User[], total: data.total };
}

export interface UserExportQuery {
  search?: string;
  status?: UserStatus;
  sortBy: "name" | "email" | "createdAt";
  sortDirection: SortDirection;
}

export const exportUsers = (query: UserExportQuery) =>
  get<{ csv: string; rows: number; isTruncated: boolean }>(
    "/users/export",
    query
  );

export const fetchOverview = (days: number) =>
  get<Overview>("/overview", { days });

export const fetchAnalytics = (days: number) =>
  get<Analytics>("/analytics", { days });

export const fetchAttention = () =>
  get<{ items: AttentionItem[] }>("/attention");

export const fetchUserSummary = (userId: string) =>
  get<UserSummary>("/user/summary", { userId });

export const userSecurity = {
  disableTwoFactor: (userId: string) =>
    post<{ hasForgottenDevices: boolean }>("/user/disable-two-factor", {
      userId,
    }),
  unlockTwoFactor: (userId: string) =>
    post("/user/unlock-two-factor", { userId }),
  deletePasskey: (userId: string, passkeyId: string) =>
    post("/user/delete-passkey", { userId, passkeyId }),
};

export const userApiKeys = {
  list: (userId: string) => get<ApiKeyList>("/user/api-keys", { userId }),
  disable: (userId: string, keyId: string) =>
    post("/user/disable-api-key", { userId, keyId }),
  enable: (userId: string, keyId: string) =>
    post("/user/enable-api-key", { userId, keyId }),
  remove: (userId: string, keyId: string) =>
    post("/user/delete-api-key", { userId, keyId }),
};

export const userCustomFields = {
  update: (userId: string, fields: Record<string, unknown>) =>
    post<{ customFields: Record<string, unknown> }>("/user/update-fields", {
      userId,
      fields,
    }),
  check: (fields: Record<string, unknown>) =>
    post<{ fields: Record<string, unknown> }>("/user/check-fields", {
      fields,
    }),
};

export const customActions = {
  listForUser: (userId: string) =>
    get<{ actions: CustomAction[] }>(
      "/user/actions",
      { userId }
    ).then(({ actions }) => actions),
  runForUser: (
    userId: string,
    action: string,
    input: Record<string, unknown>,
    runId: string
  ) =>
    post<{ message: string | null }>(
      "/user/run-action",
      { userId, action, input, runId },
      { retry: 0 }
    ),
  listForOrganization: (organizationId: string) =>
    get<{ actions: CustomAction[] }>(
      "/organization/actions",
      { organizationId }
    ).then(({ actions }) => actions),
  runForOrganization: (
    organizationId: string,
    action: string,
    input: Record<string, unknown>,
    runId: string
  ) =>
    post<{ message: string | null }>(
      "/organization/run-action",
      { organizationId, action, input, runId },
      { retry: 0 }
    ),
};

export async function fetchUser(userId: string) {
  const data = await unwrap(
    adminApi.listUsers({
      query: {
        filterField: "id",
        filterValue: userId,
        filterOperator: "eq",
        limit: 1,
      },
    })
  );
  const user = data.users[0] as unknown as User | undefined;
  if (!user) throw new ApiError("User not found", 404);
  return user;
}

export const organizations = {
  list: (
    query: Page & {
      search?: string;
      invitations?: "expiring";
      sortBy: "name" | "slug" | "createdAt";
      sortDirection: SortDirection;
    }
  ) =>
    get<{ organizations: Organization[]; total: number }>(
      "/organizations",
      query
    ),
  get: (organizationId: string) =>
    get<Organization>("/organization", { organizationId }),
  members: (organizationId: string, page: Page) =>
    get<{ members: Member[]; total: number }>("/organization/members", {
      organizationId,
      ...page,
    }),
  pendingInvitations: (organizationId: string, page: Page) =>
    get<{ invitations: Invitation[]; total: number }>(
      "/organization/invitations",
      { organizationId, status: "pending", ...page }
    ),
  checkFields: (fields: Record<string, unknown>) =>
    post<{ fields: Record<string, unknown> }>("/organization/check-fields", {
      fields,
    }),
  update: (
    organizationId: string,
    data: {
      name?: string;
      slug?: string;
      logo?: string | null;
      customFields?: Record<string, unknown>;
    }
  ) => post<Organization>("/organization/update", { organizationId, data }),
  delete: (organizationId: string) =>
    post("/organization/delete", { organizationId }),
  updateMemberRole: (organizationId: string, memberId: string, role: string) =>
    post("/organization/update-member-role", {
      organizationId,
      memberId,
      role,
    }),
  updateMemberFields: (
    organizationId: string,
    memberId: string,
    fields: Record<string, unknown>
  ) =>
    post<Member>("/organization/update-member-fields", {
      organizationId,
      memberId,
      fields,
    }),
  removeMember: (organizationId: string, memberId: string) =>
    post("/organization/remove-member", { organizationId, memberId }),
  invite: (organizationId: string, email: string, role: string) =>
    post("/organization/invite", { organizationId, email, role }),
  cancelInvitation: (organizationId: string, invitationId: string) =>
    post("/organization/cancel-invitation", { organizationId, invitationId }),
  teams: (organizationId: string, page: Page) =>
    get<{ teams: Team[]; total: number }>("/organization/teams", {
      organizationId,
      ...page,
    }),
  getTeam: (organizationId: string, teamId: string) =>
    get<Team>("/organization/team", { organizationId, teamId }),
  teamMembers: (organizationId: string, teamId: string, page: Page) =>
    get<{ members: TeamMember[]; total: number }>(
      "/organization/team-members",
      { organizationId, teamId, ...page }
    ),
  createTeam: (
    organizationId: string,
    data: { name: string; customFields?: Record<string, unknown> }
  ) => post<Team>("/organization/create-team", { organizationId, ...data }),
  updateTeam: (
    organizationId: string,
    teamId: string,
    data: { name?: string; customFields?: Record<string, unknown> }
  ) =>
    post<Team>("/organization/update-team", { organizationId, teamId, data }),
  deleteTeam: (organizationId: string, teamId: string) =>
    post("/organization/delete-team", { organizationId, teamId }),
  addTeamMember: (organizationId: string, teamId: string, email: string) =>
    post<TeamMember>("/organization/add-team-member", {
      organizationId,
      teamId,
      email,
    }),
  removeTeamMember: (organizationId: string, teamId: string, userId: string) =>
    post("/organization/remove-team-member", {
      organizationId,
      teamId,
      userId,
    }),
};

export const customSections = {
  listForUser: (userId: string, id?: string) =>
    get<{ sections: CustomSection[] }>("/user/sections", { userId, id }).then(
      ({ sections }) => sections
    ),
  listForOrganization: (organizationId: string, id?: string) =>
    get<{ sections: CustomSection[] }>("/organization/sections", {
      organizationId,
      id,
    }).then(({ sections }) => sections),
};

function serializePageFilters(
  filters: Record<string, string | null> | undefined
) {
  if (!filters) return undefined;
  const active = Object.fromEntries(
    Object.entries(filters).filter(([, value]) => Boolean(value))
  );
  return Object.keys(active).length > 0 ? JSON.stringify(active) : undefined;
}

export const fetchCustomPage = (
  id: string,
  query: {
    search?: string;
    filters?: Record<string, string | null>;
    page?: number;
  } = {}
) =>
  get<CustomPageData>("/page", {
    id,
    search: query.search,
    filters: serializePageFilters(query.filters),
    page: query.page,
  });

export const runCustomPageAction = (
  page: string,
  action: string,
  rowId: string,
  input: Record<string, unknown>,
  runId: string
) =>
  post<{ message: string | null }>(
    "/page/run-action",
    { page, action, rowId, input, runId },
    { retry: 0 }
  );

export const exportCustomPage = (
  id: string,
  query: {
    search?: string;
    filters?: Record<string, string | null>;
  } = {}
) =>
  get<{ csv: string; rows: number; isTruncated: boolean }>("/page/export", {
    id,
    search: query.search,
    filters: serializePageFilters(query.filters),
  });

export const auditLog = {
  list: (query: AuditLogQuery & Page) =>
    get<{ entries: AuditLogEntry[]; total: number }>("/audit-log", query),
  export: (query: AuditLogQuery) =>
    get<{ csv: string; rows: number; isTruncated: boolean }>(
      "/audit-log/export",
      query
    ),
};
