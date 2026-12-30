import type { AuthContext, Where } from "better-auth";
import { getAdminOptions, getPluginOptions, parseRoleList } from "./access.js";
import { badRequest } from "./organization-store.js";

const MAX_IDS = 1000;
const DAY = 24 * 60 * 60 * 1000;
const BAN_ENDS_WITHIN = 7 * DAY;

export const USER_STATUSES = [
  "active",
  "banned",
  "unverified",
  "admins",
  "admins-without-two-factor",
  "bans-ending",
] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

interface AdminRow {
  id: string;
  role?: string | null;
  banned?: boolean | null;
  twoFactorEnabled?: boolean | null;
}

/** Everyone who can open the dashboard, except banned users. */
async function findAdmins(context: AuthContext) {
  const { adminRoles, adminUserIds, defaultRole } = getAdminOptions(context);
  const find = (where: Where[]) =>
    context.adapter.findMany<AdminRow>({ model: "user", where, limit: MAX_IDS });
  const found = await Promise.all([
    // A user can have several roles, stored as "admin,support".
    ...adminRoles.map((role) =>
      find([{ field: "role", operator: "contains", value: role }])
    ),
    ...(adminUserIds.length > 0
      ? [find([{ field: "id", operator: "in", value: adminUserIds }])]
      : []),
  ]);
  const admins = new Map<string, AdminRow>();
  for (const user of found.flat()) {
    const isAdmin =
      adminUserIds.includes(user.id) ||
      parseRoleList(user.role || defaultRole).some((role) =>
        adminRoles.includes(role)
      );
    if (isAdmin && !user.banned) admins.set(user.id, user);
  }
  return [...admins.values()];
}

/**
 * Returns null when nobody can match. `banned` is NULL for users created before
 * the admin plugin was added, and SQL comparisons skip NULL. Adapters allow a
 * single OR group, which the search may already use, so in that case matching
 * banned users are excluded by ID.
 */
export async function createUserFilter(
  context: AuthContext,
  search?: string,
  status?: UserStatus
): Promise<Where[] | null> {
  const searchFilter: Where[] = search
    ? (["name", "email"] as const).map((field) => ({
        field,
        value: search,
        operator: "contains",
        connector: "OR",
        mode: "insensitive",
      }))
    : [];
  switch (status) {
    case undefined:
      return searchFilter;
    case "banned":
      return [...searchFilter, { field: "banned", value: true }];
    case "unverified":
      return [...searchFilter, { field: "emailVerified", value: false }];
    case "bans-ending":
      return [
        ...searchFilter,
        { field: "banned", value: true },
        { field: "banExpires", operator: "gt", value: new Date() },
        {
          field: "banExpires",
          operator: "lt",
          value: new Date(Date.now() + BAN_ENDS_WITHIN),
        },
      ];
    case "admins":
    case "admins-without-two-factor": {
      const needsTwoFactor = status === "admins-without-two-factor";
      if (needsTwoFactor && !getPluginOptions(context, "two-factor")) {
        return null;
      }
      const ids = (await findAdmins(context))
        .filter((user) => !needsTwoFactor || !user.twoFactorEnabled)
        .map((user) => user.id);
      if (ids.length === 0) return null;
      return [...searchFilter, { field: "id", operator: "in", value: ids }];
    }
  }

  const verified: Where = { field: "emailVerified", value: true };
  if (!search) {
    return [
      verified,
      { field: "banned", value: false, connector: "OR" },
      { field: "banned", value: null, connector: "OR" },
    ];
  }
  const banned = await context.adapter.findMany<{ id: string }>({
    model: "user",
    where: [...searchFilter, verified, { field: "banned", value: true }],
    limit: MAX_IDS + 1,
    select: ["id"],
  });
  if (banned.length > MAX_IDS) {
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

export async function countUsersByStatus(context: AuthContext) {
  const count = (where?: Where[]) =>
    context.adapter.count({ model: "user", where });
  const [total, banned, verified, verifiedAndBanned] = await Promise.all([
    count(),
    count([{ field: "banned", value: true }]),
    count([{ field: "emailVerified", value: true }]),
    count([
      { field: "emailVerified", value: true },
      { field: "banned", value: true },
    ]),
  ]);
  return {
    total,
    banned,
    unverified: total - verified,
    active: verified - verifiedAndBanned,
  };
}
