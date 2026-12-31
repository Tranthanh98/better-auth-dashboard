import { createAuthEndpoint } from "better-auth/api";
import type { Member, Organization } from "better-auth/plugins/organization";
import * as z from "zod";
import {
  getPluginOptions,
  getUserRestrictions,
  listUsersMiddleware,
  type AccessRoles,
  type AdminUser,
  type createAccessMiddleware,
} from "./access.js";
import { getLastActivity } from "./analytics.js";
import { exportLimits, toCsv } from "./csv.js";
import {
  getCustomFieldDefinitions,
  getCustomFieldValues,
} from "./custom-fields.js";
import { findPage } from "./paging.js";
import { getUserSecurity } from "./user-security.js";
import { createUserFilter, USER_STATUSES } from "./user-filter.js";

const MAX_ORGANIZATIONS = 100;

const EXPORT_COLUMNS = [
  "id",
  "name",
  "email",
  "emailVerified",
  "role",
  "banned",
  "banReason",
  "banExpires",
  "createdAt",
  "updatedAt",
] as const;
const STANDARD_EXPORT_COLUMNS = new Set<string>(EXPORT_COLUMNS);

const userListQuery = {
  search: z.string().trim().max(200).optional(),
  status: z.enum(USER_STATUSES).optional(),
  sortBy: z.enum(["name", "email", "createdAt"]).default("createdAt"),
  sortDirection: z.enum(["asc", "desc"]).default("desc"),
};

type UserRow = AdminUser & { banReason?: string | null };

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
  access: ReturnType<typeof createAccessMiddleware>,
  {
    hasAnalytics,
    protectHigherRoles,
    roles,
  }: { hasAnalytics: boolean; protectHigherRoles: boolean; roles: AccessRoles }
) {
  const use = [access, listUsersMiddleware];

  return {
    dashboardListUsers: createAuthEndpoint(
      "/admin-dashboard/users",
      {
        method: "GET",
        use,
        query: z.object({
          ...userListQuery,
          limit: z.coerce.number().int().min(1).max(100).default(20),
          offset: z.coerce.number().int().min(0).default(0),
        }),
      },
      async (ctx) => {
        const { limit, offset, search, status, sortBy, sortDirection } =
          ctx.query;
        const where = await createUserFilter(ctx.context, search, status);
        if (!where) return ctx.json({ users: [], total: 0, limit, offset });
        const [users, total] = await Promise.all([
          findPage<UserRow>(ctx.context, {
            model: "user",
            where,
            limit,
            offset,
            sortBy: { field: sortBy, direction: sortDirection },
          }),
          ctx.context.adapter.count({ model: "user", where }),
        ]);
        const activity = hasAnalytics
          ? await getLastActivity(
              ctx.context,
              users.map((user) => String(user.id))
            )
          : null;
        return ctx.json({
          users: users.map((user) => ({
            ...toUser(user),
            ...(activity && {
              lastSeenAt: activity.get(String(user.id))?.lastSeenAt ?? null,
            }),
          })),
          total,
          limit,
          offset,
        });
      }
    ),

    dashboardExportUsers: createAuthEndpoint(
      "/admin-dashboard/users/export",
      {
        method: "GET",
        use,
        query: z.object(userListQuery),
      },
      async (ctx) => {
        const { search, status, sortBy, sortDirection } = ctx.query;
        const extraColumns = getCustomFieldDefinitions(
          ctx.context,
          "user",
          undefined
        )
          .map((field) => field.name)
          .filter((name) => !STANDARD_EXPORT_COLUMNS.has(name));
        const columns = [...EXPORT_COLUMNS, ...extraColumns];
        const where = await createUserFilter(ctx.context, search, status);
        if (!where) {
          return ctx.json({
            csv: toCsv(columns, []),
            rows: 0,
            isTruncated: false,
          });
        }
        const maxRows = exportLimits.maxRows;
        const users = await ctx.context.adapter.findMany<UserRow>({
          model: "user",
          where,
          limit: maxRows + 1,
          sortBy: { field: sortBy, direction: sortDirection },
        });
        const rows = users.slice(0, maxRows).map((user) => {
          const base = toUser(user);
          const custom =
            extraColumns.length > 0
              ? getCustomFieldValues(ctx.context, "user", user)
              : null;
          return [
            ...EXPORT_COLUMNS.map((column) => base[column]),
            ...extraColumns.map((column) => custom?.[column] ?? null),
          ];
        });
        return ctx.json({
          csv: toCsv(columns, rows),
          rows: rows.length,
          isTruncated: users.length > maxRows,
        });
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
        const [user, accounts, members, activity, restrictions, security] =
          await Promise.all([
            ctx.context.internalAdapter.findUserById(ctx.query.userId),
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
            hasAnalytics
              ? getLastActivity(ctx.context, [ctx.query.userId])
              : null,
            getUserRestrictions(
              ctx.context,
              roles,
              ctx.context.access,
              ctx.query.userId,
              protectHigherRoles
            ),
            getUserSecurity(ctx.context, ctx.query.userId),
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
          ...restrictions,
          /** Each is null when the app does not use the plugin. */
          security,
          customFields: getCustomFieldValues(ctx.context, "user", user),
          activity: activity && {
            lastSeenAt: activity.get(ctx.query.userId)?.lastSeenAt ?? null,
            country: activity.get(ctx.query.userId)?.country ?? null,
          },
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
