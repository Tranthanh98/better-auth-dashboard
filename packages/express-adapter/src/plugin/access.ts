import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import type { AuthContext, Session, User } from "better-auth";
import {
  defaultRoles,
  defaultStatements,
} from "better-auth/plugins/admin/access";

export interface AdminUser extends User {
  role?: string | null;
  banned?: boolean | null;
  banExpires?: Date | string | null;
}

export interface DashboardAccess {
  user: AdminUser;
  session: Session & {
    activeOrganizationId?: string | null;
    activeTeamId?: string | null;
  };
  sessionToken: string;
  isImpersonated: boolean;
  activeOrganizationId: string | null;
  activeTeamId: string | null;
  canManageOrganizations: boolean;
  canListUsers: boolean;
  canViewAuditLog: boolean;
  /** Actions of the admin plugin that the user may take, by resource. */
  permissions: Record<string, string[]>;
  powers: Powers;
}

/** Everything a user may do, or "all" for users in `adminUserIds`. */
export type Powers = Set<string> | "all";

interface AdminPluginOptions {
  roles?: Record<
    string,
    | {
        authorize: (request: any) => { success: boolean };
        statements?: Record<string, readonly string[]>;
      }
    | undefined
  >;
  adminRoles?: string | string[];
  adminUserIds?: string[];
  defaultRole?: string;
  allowImpersonatingAdmins?: boolean;
}

/** Roles that can be assigned to users. */
export function getUserRoles(context: AuthContext) {
  const admin = getPluginOptions<AdminPluginOptions>(context, "admin");
  return Object.keys(admin?.roles ?? defaultRoles);
}

export function parseRoleList(roles: string | string[] | null | undefined) {
  if (!roles) return [];
  return (Array.isArray(roles) ? roles : [roles])
    .flatMap((role) => role.split(","))
    .map((role) => role.trim())
    .filter(Boolean);
}

/** Who can open the dashboard, with the admin plugin's defaults. */
export function getAdminOptions(context: AuthContext) {
  const options = getPluginOptions<AdminPluginOptions>(context, "admin");
  return {
    adminRoles: parseRoleList(options?.adminRoles ?? "admin"),
    adminUserIds: options?.adminUserIds ?? [],
    defaultRole: options?.defaultRole || "user",
  };
}

export function getPluginOptions<T>(context: AuthContext, id: string) {
  const plugin = context.options.plugins?.find((item) => item.id === id);
  return plugin ? ((plugin.options ?? {}) as T) : null;
}

export function isBanned(user: AdminUser) {
  if (!user.banned) return false;
  return !user.banExpires || new Date(user.banExpires).getTime() > Date.now();
}

/**
 * Returns null unless the user may use the dashboard. The user is read from the
 * database, so removing a role takes effect immediately even if the session is
 * cached in a cookie or in secondary storage.
 */
export async function findDashboardAdmin(context: AuthContext, userId: string) {
  const options = getPluginOptions<AdminPluginOptions>(context, "admin");
  const user = (await context.internalAdapter.findUserById(
    userId
  )) as AdminUser | null;
  if (!options || !user || isBanned(user)) return null;

  const { adminRoles, adminUserIds, defaultRole } = getAdminOptions(context);
  const roles = parseRoleList(user.role || defaultRole);
  const isAdminById = adminUserIds.includes(user.id);
  if (!isAdminById && !roles.some((role) => adminRoles.includes(role))) {
    return null;
  }
  return { user, roles, isAdminById, options };
}

export interface ActionPowerRule {
  power: string;
  roles: string[];
}

export interface AccessRoles {
  managerRoles: string[];
  viewerRoles: string[];
  actionRoles: ActionPowerRule[];
  pageRoles?: ActionPowerRule[];
  sectionRoles?: ActionPowerRule[];
}

/** Permissions of roles, and what they allow in the dashboard. */
export function getRolePowers(
  context: AuthContext,
  { managerRoles, viewerRoles, actionRoles, pageRoles, sectionRoles }: AccessRoles,
  roles: string[]
): Powers {
  const options = getPluginOptions<AdminPluginOptions>(context, "admin");
  const definitions =
    options?.roles ?? (defaultRoles as AdminPluginOptions["roles"]);
  const powers = new Set<string>();
  for (const role of roles) {
    const statements = definitions?.[role]?.statements ?? {};
    for (const [resource, actions] of Object.entries(statements)) {
      for (const action of actions) powers.add(`${resource}:${action}`);
    }
  }
  const hasRole = (allowed: string[]) =>
    roles.some((role) => allowed.includes(role));
  if (hasRole(getAdminOptions(context).adminRoles)) {
    powers.add("dashboard:open");
    if (hasRole(managerRoles)) powers.add("dashboard:manage-organizations");
    if (hasRole(viewerRoles)) powers.add("dashboard:view-audit-log");
    for (const { power, roles: allowed } of actionRoles) {
      if (hasRole(allowed)) powers.add(power);
    }
    for (const { power, roles: allowed } of pageRoles ?? []) {
      if (hasRole(allowed)) powers.add(power);
    }
    for (const { power, roles: allowed } of sectionRoles ?? []) {
      if (hasRole(allowed)) powers.add(power);
    }
  }
  return powers;
}

export function getUserPowers(
  context: AuthContext,
  config: AccessRoles,
  user: AdminUser
): Powers {
  const { adminUserIds, defaultRole } = getAdminOptions(context);
  return adminUserIds.includes(user.id)
    ? "all"
    : getRolePowers(context, config, parseRoleList(user.role || defaultRole));
}

/** Ignores what every new user may do, because that is not a higher role. */
export function hasMorePower(
  context: AuthContext,
  config: AccessRoles,
  powers: Powers,
  than: Powers
) {
  if (than === "all") return false;
  if (powers === "all") return true;
  const { defaultRole } = getAdminOptions(context);
  const common = getRolePowers(context, config, parseRoleList(defaultRole));
  return [...powers].some(
    (power) => !than.has(power) && !(common as Set<string>).has(power)
  );
}

/** What the admin can do with a user besides what their permissions say. */
export async function getUserRestrictions(
  context: AuthContext,
  config: AccessRoles,
  access: DashboardAccess,
  userId: string,
  protectHigherRoles: boolean
) {
  const user = (await context.internalAdapter.findUserById(
    userId
  )) as AdminUser | null;
  if (!user) return { isProtected: false, canImpersonate: false };
  const powers = getUserPowers(context, config, user);
  const isAdmin = powers === "all" || powers.has("dashboard:open");
  const options = getPluginOptions<AdminPluginOptions>(context, "admin");
  const isProtected =
    protectHigherRoles && hasMorePower(context, config, powers, access.powers);
  return {
    isProtected,
    canImpersonate:
      !isProtected &&
      (!isAdmin ||
        options?.allowImpersonatingAdmins === true ||
        access.powers === "all" ||
        access.powers.has("user:impersonate-admins")),
  };
}

/** The only gate in front of dashboard data. */
export function createAccessMiddleware(config: AccessRoles) {
  const { managerRoles, viewerRoles } = config;
  return createAuthMiddleware(async (ctx) => {
    const session = await getSessionFromCtx(ctx, { disableCookieCache: true });
    if (!session) throw new APIError("UNAUTHORIZED");

    const admin = await findDashboardAdmin(ctx.context, session.user.id);
    if (!admin) {
      throw new APIError("FORBIDDEN", {
        code: "DASHBOARD_ACCESS_DENIED",
        message: "Admin access is required",
      });
    }

    const { user, roles, isAdminById, options } = admin;
    const rolePermissions =
      options.roles ?? (defaultRoles as AdminPluginOptions["roles"]);
    const hasRole = (allowed: string[]) =>
      isAdminById || roles.some((role) => allowed.includes(role));
    // The same check as in the admin plugin.
    const isAllowed = (resource: string, action: string) =>
      isAdminById ||
      roles.some(
        (role) =>
          rolePermissions?.[role]?.authorize({ [resource]: [action] }).success
      );
    const access: DashboardAccess = {
      user,
      session: session.session,
      sessionToken: session.session.token,
      isImpersonated: Boolean(
        (session.session as { impersonatedBy?: string | null }).impersonatedBy
      ),
      activeOrganizationId:
        (session.session as { activeOrganizationId?: string | null })
          .activeOrganizationId ?? null,
      activeTeamId:
        (session.session as { activeTeamId?: string | null }).activeTeamId ??
        null,
      canManageOrganizations: hasRole(managerRoles),
      canListUsers: isAllowed("user", "list"),
      canViewAuditLog: hasRole(viewerRoles),
      permissions: Object.fromEntries(
        Object.entries(defaultStatements).map(([resource, actions]) => [
          resource,
          actions.filter((action) => isAllowed(resource, action)),
        ])
      ),
      powers: getUserPowers(ctx.context, config, user),
    };
    return { access };
  });
}

/** Must run after the access middleware. */
export const organizationManagerMiddleware = createAuthMiddleware(
  async (ctx) => {
    const { access } = ctx.context as unknown as { access?: DashboardAccess };
    if (!access?.canManageOrganizations) {
      throw new APIError("FORBIDDEN", {
        code: "ORGANIZATION_MANAGEMENT_DENIED",
        message: "Your role cannot manage organizations",
      });
    }
  }
);

/**
 * Apps can give an admin role limited permissions in the admin plugin. These
 * endpoints return the same data as its user list, so they follow that rule.
 */
export const listUsersMiddleware = createAuthMiddleware(async (ctx) => {
  const { access } = ctx.context as unknown as { access?: DashboardAccess };
  if (!access?.canListUsers) {
    throw new APIError("FORBIDDEN", {
      code: "USER_LIST_DENIED",
      message: "Your role cannot list users",
    });
  }
});
