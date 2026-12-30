import { APIError, createAuthEndpoint, createAuthMiddleware } from "better-auth/api";
import type { Member, Organization } from "better-auth/plugins/organization";
import * as z from "zod";
import {
  getPluginOptions,
  type AdminUser,
  type createAccessMiddleware,
  type DashboardAccess,
} from "./access.js";
import { createUserFilter, USER_STATUSES } from "./user-filter.js";

const MAX_ORGANIZATIONS = 100;

type UserRow = AdminUser & { banReason?: string | null };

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

function toUser(user: UserRow) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    image: user.image ?? null,
    emailVerified: user.emailVerified,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    role: user.role ?? null,
    banned: user.banned ?? false,
    banReason: user.banReason ?? null,
    banExpires: user.banExpires ?? null,
  };
}

export function createUserEndpoints(
  access: ReturnType<typeof createAccessMiddleware>
) {
  const use = [access, listUsersMiddleware];

  return {
    dashboardListUsers: createAuthEndpoint(
      "/admin-dashboard/users",
      {
        method: "GET",
        use,
        query: z.object({
          limit: z.coerce.number().int().min(1).max(100).default(20),
          offset: z.coerce.number().int().min(0).default(0),
          search: z.string().trim().max(200).optional(),
          status: z.enum(USER_STATUSES).optional(),
          sortBy: z.enum(["name", "email", "createdAt"]).default("createdAt"),
          sortDirection: z.enum(["asc", "desc"]).default("desc"),
        }),
      },
      async (ctx) => {
        const { limit, offset, search, status, sortBy, sortDirection } =
          ctx.query;
        const where = await createUserFilter(ctx.context, search, status);
        if (!where) return ctx.json({ users: [], total: 0, limit, offset });
        const [users, total] = await Promise.all([
          ctx.context.adapter.findMany<UserRow>({
            model: "user",
            where,
            limit,
            offset,
            sortBy: { field: sortBy, direction: sortDirection },
          }),
          ctx.context.adapter.count({ model: "user", where }),
        ]);
        return ctx.json({ users: users.map(toUser), total, limit, offset });
      }
    ),

    dashboardGetUserSummary: createAuthEndpoint(
      "/admin-dashboard/user/summary",
      { method: "GET", use, query: z.object({ userId: z.string().min(1) }) },
      async (ctx) => {
        const { adapter } = ctx.context;
        const where = [{ field: "userId", value: ctx.query.userId }];
        const hasOrganizations =
          getPluginOptions(ctx.context, "organization") !== null;
        const [accounts, members] = await Promise.all([
          adapter.findMany<{ providerId: string }>({
            model: "account",
            where,
            select: ["providerId"],
          }),
          hasOrganizations
            ? adapter.findMany<Member>({
                model: "member",
                where,
                limit: MAX_ORGANIZATIONS,
              })
            : [],
        ]);
        const organizations = members.length
          ? await adapter.findMany<Organization>({
              model: "organization",
              where: [
                {
                  field: "id",
                  operator: "in",
                  value: members.map((member) => member.organizationId),
                },
              ],
              limit: MAX_ORGANIZATIONS,
            })
          : [];
        return ctx.json({
          signInMethods: [
            ...new Set(accounts.map((account) => account.providerId)),
          ],
          organizations: hasOrganizations
            ? members.flatMap((member) => {
                const organization = organizations.find(
                  (item) => item.id === member.organizationId
                );
                return organization
                  ? {
                      id: organization.id,
                      name: organization.name,
                      slug: organization.slug,
                      role: member.role,
                      joinedAt: member.createdAt,
                    }
                  : [];
              })
            : null,
        });
      }
    ),
  };
}
