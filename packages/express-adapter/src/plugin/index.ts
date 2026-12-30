import { BetterAuthError, type BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { createAccessMiddleware } from "./access.js";
import { createOrganizationEndpoints } from "./organization-endpoints.js";

export interface AdminDashboardOptions {
  /**
   * Roles that may change organizations they do not belong to. Every dashboard
   * admin can view organizations. Users in the admin plugin's `adminUserIds`
   * can always change them.
   * @default ["admin"]
   */
  organizationManagerRoles?: string[];
}

/**
 * Self-hosted admin dashboard for Better Auth. Requires the `admin()` plugin.
 */
export const adminDashboard = (options: AdminDashboardOptions = {}) => {
  const managerRoles = options.organizationManagerRoles ?? ["admin"];
  if (
    !Array.isArray(managerRoles) ||
    managerRoles.some((role) => typeof role !== "string" || !role.trim())
  ) {
    throw new BetterAuthError(
      "adminDashboard: organizationManagerRoles must be an array of role names"
    );
  }
  const access = createAccessMiddleware(managerRoles.map((r) => r.trim()));

  return {
    id: "admin-dashboard",
    init(context) {
      if (!context.options.plugins?.some((plugin) => plugin.id === "admin")) {
        throw new BetterAuthError(
          'adminDashboard requires the admin plugin. Add admin() from "better-auth/plugins" to your plugins.'
        );
      }
    },
    endpoints: {
      dashboardGetSession: createAuthEndpoint(
        "/admin-dashboard/session",
        { method: "GET", use: [access] },
        async (ctx) => {
          const { user, canManageOrganizations } = ctx.context.access;
          return ctx.json({
            user: {
              id: user.id,
              name: user.name,
              email: user.email,
              image: user.image ?? null,
              role: user.role ?? null,
            },
            canManageOrganizations,
            organizationsEnabled:
              ctx.context.options.plugins?.some(
                (plugin) => plugin.id === "organization"
              ) ?? false,
          });
        }
      ),
      ...createOrganizationEndpoints(access),
    },
  } satisfies BetterAuthPlugin;
};
