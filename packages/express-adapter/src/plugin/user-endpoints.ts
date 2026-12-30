import type { AuthContext, Where } from "better-auth";
import { APIError, createAuthEndpoint, createAuthMiddleware } from "better-auth/api";
import * as z from "zod";
import type { AdminUser, createAccessMiddleware, DashboardAccess } from "./access.js";
import { badRequest } from "./organization-store.js";

const MAX_EXCLUDED_USERS = 1000;

type UserRow = AdminUser & { banReason?: string | null };
type UserStatus = "active" | "banned" | "unverified";

/**
 * Apps can give an admin role limited permissions in the admin plugin. These
 * endpoints return the same data as its user list, so they follow that rule.
 */
const listUsersMiddleware = createAuthMiddleware(async (ctx) => {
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

/**
 * `banned` is NULL for users created before the admin plugin was added, and SQL
 * comparisons skip NULL. Adapters allow a single OR group, which the search may
 * already use, so in that case matching banned users are excluded by ID.
 */
async function createUserFilter(
  context: AuthContext,
  search?: string,
  status?: UserStatus
) {
  const searchFilter: Where[] = search
    ? (["name", "email"] as const).map((field) => ({
        field,
        value: search,
        operator: "contains",
        connector: "OR",
        mode: "insensitive",
      }))
    : [];
  if (status === "banned") {
    return [...searchFilter, { field: "banned", value: true }];
  }
  if (status === "unverified") {
    return [...searchFilter, { field: "emailVerified", value: false }];
  }
  if (status !== "active") return searchFilter;

  const verified: Where = { field: "emailVerified", value: true };
  if (!search) {
    return [
      verified,
      { field: "banned", value: false, connector: "OR" },
      { field: "banned", value: null, connector: "OR" },
    ] satisfies Where[];
  }
  const banned = await context.adapter.findMany<{ id: string }>({
    model: "user",
    where: [...searchFilter, verified, { field: "banned", value: true }],
    limit: MAX_EXCLUDED_USERS + 1,
    select: ["id"],
  });
  if (banned.length > MAX_EXCLUDED_USERS) {
    throw badRequest("SEARCH_TOO_BROAD", "Use a more specific search");
  }
  const filter: Where[] = [...searchFilter, verified];
  if (banned.length > 0) {
    filter.push({
      field: "id",
      operator: "not_in",
      value: banned.map((user) => user.id),
    });
  }
  return filter;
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
          status: z.enum(["active", "banned", "unverified"]).optional(),
          sortBy: z.enum(["name", "email", "createdAt"]).default("createdAt"),
          sortDirection: z.enum(["asc", "desc"]).default("desc"),
        }),
      },
      async (ctx) => {
        const { limit, offset, search, status, sortBy, sortDirection } =
          ctx.query;
        const where = await createUserFilter(ctx.context, search, status);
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

    dashboardGetStats: createAuthEndpoint(
      "/admin-dashboard/stats",
      { method: "GET", use },
      async (ctx) => {
        const count = (where?: Where[]) =>
          ctx.context.adapter.count({ model: "user", where });
        const [total, banned, verified, verifiedAndBanned] = await Promise.all([
          count(),
          count([{ field: "banned", value: true }]),
          count([{ field: "emailVerified", value: true }]),
          count([
            { field: "emailVerified", value: true },
            { field: "banned", value: true },
          ]),
        ]);
        return ctx.json({
          total,
          banned,
          unverified: total - verified,
          active: verified - verifiedAndBanned,
        });
      }
    ),
  };
}
