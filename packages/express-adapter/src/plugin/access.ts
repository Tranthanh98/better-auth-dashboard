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
  activeOrganizationId: string | null;
  canManageOrganizations: boolean;
  canListUsers: boolean;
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

export function getPluginOptions<T>(context: AuthContext, id: string) {
  const plugin = context.options.plugins?.find((item) => item.id === id);
  return plugin ? ((plugin.options ?? {}) as T) : null;
}

function isBanned(user: AdminUser) {
  if (!user.banned) return false;
  return !user.banExpires || new Date(user.banExpires).getTime() > Date.now();
}

/**
 * The only gate in front of dashboard data. The user is read from the database
 * on every request, so removing a role takes effect immediately even if the
 * session is cached in a cookie or in secondary storage.
 */
export function createAccessMiddleware(managerRoles: string[]) {
  return createAuthMiddleware(async (ctx) => {
    const session = await getSessionFromCtx(ctx, { disableCookieCache: true });
    if (!session) throw new APIError("UNAUTHORIZED");

    const user = (await ctx.context.internalAdapter.findUserById(
      session.user.id
    )) as AdminUser | null;
    if (!user) throw new APIError("UNAUTHORIZED");

    const admin = getPluginOptions<AdminPluginOptions>(ctx.context, "admin");
    const roles = parseRoleList(user.role || admin?.defaultRole || "user");
    const adminRoles = parseRoleList(admin?.adminRoles ?? "admin");
    const isAdminById = admin?.adminUserIds?.includes(user.id) ?? false;
    const isAdmin =
      isAdminById || roles.some((role) => adminRoles.includes(role));

    if (!admin || !isAdmin || isBanned(user)) {
      throw new APIError("FORBIDDEN", {
        code: "DASHBOARD_ACCESS_DENIED",
        message: "Admin access is required",
      });
    }

    const access: DashboardAccess = {
      user,
      sessionToken: session.session.token,
      activeOrganizationId:
        (session.session as { activeOrganizationId?: string | null })
          .activeOrganizationId ?? null,
      canManageOrganizations:
        isAdminById || roles.some((role) => managerRoles.includes(role)),
      canListUsers:
        isAdminById ||
        roles.some(
          (role) =>
            (admin.roles ?? (defaultRoles as AdminPluginOptions["roles"]))?.[
              role
            ]?.authorize({ user: ["list"] }).success
        ),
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
