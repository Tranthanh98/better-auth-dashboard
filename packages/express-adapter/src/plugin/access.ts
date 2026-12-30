import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import type { AuthContext, User } from "better-auth";
import { defaultRoles } from "better-auth/plugins/admin/access";

export interface AdminUser extends User {
  role?: string | null;
  banned?: boolean | null;
  banExpires?: Date | string | null;
}

export interface DashboardAccess {
  user: AdminUser;
  sessionToken: string;
  isImpersonated: boolean;
  activeOrganizationId: string | null;
  canManageOrganizations: boolean;
  canListUsers: boolean;
  canViewAuditLog: boolean;
}

interface AdminPluginOptions {
  roles?: Record<
    string,
    { authorize: (request: any) => { success: boolean } } | undefined
  >;
  adminRoles?: string | string[];
  adminUserIds?: string[];
  defaultRole?: string;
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

function isBanned(user: AdminUser) {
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

interface AccessRoles {
  managerRoles: string[];
  viewerRoles: string[];
}

/** The only gate in front of dashboard data. */
export function createAccessMiddleware({
  managerRoles,
  viewerRoles,
}: AccessRoles) {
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
    const access: DashboardAccess = {
      user,
      sessionToken: session.session.token,
      isImpersonated: Boolean(
        (session.session as { impersonatedBy?: string | null }).impersonatedBy
      ),
      activeOrganizationId:
        (session.session as { activeOrganizationId?: string | null })
          .activeOrganizationId ?? null,
      canManageOrganizations: hasRole(managerRoles),
      canListUsers:
        isAdminById ||
        roles.some(
          (role) =>
            rolePermissions?.[role]?.authorize({ user: ["list"] }).success
        ),
      canViewAuditLog: hasRole(viewerRoles),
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
