import type { AuthContext, Where } from "better-auth";
import { APIError } from "better-auth/api";
import {
  getOrgAdapter,
  type Invitation,
  type Member,
  type Organization,
  type OrganizationOptions,
  type Team,
  type TeamMember,
} from "better-auth/plugins/organization";
import { defaultRoles } from "better-auth/plugins/organization/access";
import * as z from "zod";
import {
  getPluginOptions,
  parseRoleList,
  type AdminUser,
  type DashboardAccess,
} from "./access.js";
import { getCustomFieldValues } from "./custom-fields.js";

const BATCH_SIZE = 100;
const MAX_INVITATIONS = 1000;
/** Better Auth's invitations last 48 hours by default. */
const EXPIRES_WITHIN = 24 * 60 * 60 * 1000;

export const idSchema = z.string().min(1);
export const pageSchema = {
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
};

type StoredOrganization = Omit<Organization, "metadata"> & {
  metadata?: string | Record<string, unknown> | null;
};

type StoredTeam = Team & { memberCount?: number } & Record<string, any>;

export function badRequest(code: string, message: string) {
  return new APIError("BAD_REQUEST", { code, message });
}

export function getOrganizationOptions(context: AuthContext) {
  const options = getPluginOptions<OrganizationOptions>(
    context,
    "organization"
  );
  if (!options) {
    throw new APIError("NOT_FOUND", {
      code: "ORGANIZATION_PLUGIN_DISABLED",
      message: "The Better Auth organization plugin is not enabled",
    });
  }
  return options;
}

export function getTeamsOptions(context: AuthContext) {
  const options = getPluginOptions<OrganizationOptions>(
    context,
    "organization"
  );
  if (!options?.teams?.enabled) {
    throw new APIError("NOT_FOUND", {
      code: "TEAMS_NOT_ENABLED",
      message: "Teams are not enabled in this app",
    });
  }
  return options;
}

export function getCreatorRole(options: OrganizationOptions) {
  return options.creatorRole || "owner";
}

export function parseMetadata(metadata: StoredOrganization["metadata"]) {
  if (typeof metadata !== "string") return metadata ?? null;
  try {
    return JSON.parse(metadata) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** Explicit projections, so app-specific private fields are never exposed. */
export function toOrganization(
  organization: StoredOrganization,
  context?: AuthContext
) {
  return {
    id: organization.id,
    name: organization.name,
    slug: organization.slug,
    logo: organization.logo ?? null,
    metadata: parseMetadata(organization.metadata),
    createdAt: organization.createdAt,
    ...(context && {
      customFields: getCustomFieldValues(context, "organization", organization),
    }),
  };
}

export function toUserSummary(
  user: Pick<AdminUser, "id" | "name" | "email" | "image"> | null | undefined,
  { canListUsers }: DashboardAccess
) {
  return user && canListUsers
    ? {
        id: user.id,
        name: user.name,
        email: user.email,
        image: user.image ?? null,
      }
    : null;
}

export async function findUsersById(
  context: AuthContext,
  userIds: string[],
  { canListUsers }: DashboardAccess
) {
  if (userIds.length === 0 || !canListUsers) {
    return new Map<string, AdminUser>();
  }
  const uniqueIds = [...new Set(userIds)];
  const users = await context.adapter.findMany<AdminUser>({
    model: "user",
    where: [{ field: "id", operator: "in", value: uniqueIds }],
    limit: uniqueIds.length,
  });
  return new Map(users.map((user) => [user.id, user]));
}

/** User details follow the admin plugin's `user: list` permission. */
export function toMember(
  member: Member,
  user: Pick<AdminUser, "id" | "name" | "email" | "image"> | null | undefined,
  access: DashboardAccess,
  context?: AuthContext
) {
  return {
    id: member.id,
    userId: member.userId,
    organizationId: member.organizationId,
    role: member.role,
    createdAt: member.createdAt,
    user: toUserSummary(user, access),
    ...(context && {
      customFields: getCustomFieldValues(context, "member", member),
    }),
  };
}

/** Never exposes stored `memberCount` or hidden additional fields. */
export function toTeam(team: StoredTeam, context?: AuthContext) {
  return {
    id: team.id,
    name: team.name,
    organizationId: team.organizationId,
    createdAt: team.createdAt,
    updatedAt: team.updatedAt ?? null,
    ...(context && {
      customFields: getCustomFieldValues(context, "team", team),
    }),
  };
}

/** Never exposes stored `membershipKey`. */
export function toTeamMember(
  teamMember: TeamMember,
  user: Pick<AdminUser, "id" | "name" | "email" | "image"> | null | undefined,
  access: DashboardAccess
) {
  return {
    id: teamMember.id,
    teamId: teamMember.teamId,
    userId: teamMember.userId,
    createdAt: teamMember.createdAt ?? null,
    user: toUserSummary(user, access),
  };
}

export function toInvitation(
  invitation: Invitation,
  { canManageOrganizations, canListUsers }: DashboardAccess
) {
  return {
    // The ID works as the invitation link, so read-only admins do not get it.
    id: canManageOrganizations ? invitation.id : null,
    email: canListUsers ? invitation.email : null,
    role: invitation.role,
    status: invitation.status,
    organizationId: invitation.organizationId,
    inviterId: invitation.inviterId,
    expiresAt: invitation.expiresAt,
  };
}

export async function requireOrganization(context: AuthContext, id: string) {
  const organization = await context.adapter.findOne<StoredOrganization>({
    model: "organization",
    where: [{ field: "id", value: id }],
  });
  if (!organization) {
    throw new APIError("NOT_FOUND", {
      code: "ORGANIZATION_NOT_FOUND",
      message: "Organization not found",
    });
  }
  // Hooks receive the same shape Better Auth gives them.
  return organization as Organization & Record<string, any>;
}

export async function requireMember(
  context: AuthContext,
  organizationId: string,
  memberId: string
) {
  const member = await context.adapter.findOne<Member>({
    model: "member",
    where: [
      { field: "id", value: memberId },
      { field: "organizationId", value: organizationId },
    ],
  });
  if (!member) throw badRequest("MEMBER_NOT_FOUND", "Member not found");
  return member;
}

export async function requireTeam(
  context: AuthContext,
  options: OrganizationOptions,
  organizationId: string,
  teamId: string
) {
  const team = await getOrgAdapter(context, options).findTeamById({
    teamId,
    organizationId,
  });
  if (!team || team.organizationId !== organizationId) {
    throw new APIError("NOT_FOUND", {
      code: "TEAM_NOT_FOUND",
      message: "Team not found",
    });
  }
  return team as Team & Record<string, any>;
}

/**
 * Some hooks and callbacks expect the acting user's membership. A system admin
 * may not have one, so they act with the organization's creator role.
 */
export async function getActingMember(
  context: AuthContext,
  options: OrganizationOptions,
  organizationId: string,
  user: AdminUser
): Promise<Member> {
  const member = await context.adapter.findOne<Member>({
    model: "member",
    where: [
      { field: "organizationId", value: organizationId },
      { field: "userId", value: user.id },
    ],
  });
  return (
    member ?? {
      id: `dashboard-admin:${user.id}`,
      organizationId,
      userId: user.id,
      role: getCreatorRole(options),
      createdAt: new Date(),
    }
  );
}

export async function assertAnotherOwner(
  context: AuthContext,
  options: OrganizationOptions,
  member: Member
) {
  const creatorRole = getCreatorRole(options);
  const where: Where[] = [
    { field: "organizationId", value: member.organizationId },
    // Narrows the scan. "co-owner" also matches, so roles are parsed below.
    { field: "role", operator: "contains", value: creatorRole },
  ];
  for (let offset = 0; ; offset += BATCH_SIZE) {
    const candidates = await context.adapter.findMany<Member>({
      model: "member",
      where,
      limit: BATCH_SIZE,
      offset,
      sortBy: { field: "id", direction: "asc" },
    });
    const hasAnotherOwner = candidates.some(
      (item) =>
        item.id !== member.id && parseRoleList(item.role).includes(creatorRole)
    );
    if (hasAnotherOwner) return;
    if (candidates.length < BATCH_SIZE) break;
  }
  throw badRequest(
    "ORGANIZATION_NEEDS_OWNER",
    "An organization must keep at least one owner"
  );
}

const MAX_RESTORE_ATTEMPTS = 8;

/**
 * Restores ownership on a member whose demotion had to be rolled back,
 * without overwriting newer role changes made by concurrent requests.
 */
async function restoreOwnerRole(
  context: AuthContext,
  options: OrganizationOptions,
  member: Member,
  writtenRole: string
) {
  const creatorRole = getCreatorRole(options);
  for (let attempt = 0; attempt < MAX_RESTORE_ATTEMPTS; attempt++) {
    const current = await context.adapter.findOne<Member>({
      model: "member",
      where: [{ field: "id", value: member.id }],
    });
    if (!current) return;
    let nextRole: string;
    if (current.role === writtenRole) {
      nextRole = member.role;
    } else {
      const currentRoles = parseRoleList(current.role);
      if (currentRoles.includes(creatorRole)) return;
      nextRole = [...currentRoles, creatorRole].join(",");
    }
    const changed = await context.adapter.updateMany({
      model: "member",
      where: [
        { field: "id", value: member.id },
        { field: "role", value: current.role },
      ],
      update: { role: nextRole },
    });
    if (changed > 0) return;
  }
}

/**
 * Restores a demoted owner's previous role after a failed deletion, only if no
 * concurrent request has changed the role in the meantime.
 */
export async function restoreDemotedOwnerRole(
  context: AuthContext,
  member: Member,
  demotedRole: string
) {
  await context.adapter.updateMany({
    model: "member",
    where: [
      { field: "id", value: member.id },
      { field: "role", value: demotedRole },
    ],
    update: { role: member.role },
  });
}

/**
 * Takes the owner role from a member. Two admins can do this to different
 * owners at the same moment, so it checks again after the write and restores
 * the role if nobody else has it. This also works without transactions, which
 * several adapters do not use by default.
 */
export async function replaceOwnerRole(
  context: AuthContext,
  options: OrganizationOptions,
  member: Member,
  role: string
) {
  const updated = await context.adapter.update<Member>({
    model: "member",
    where: [{ field: "id", value: member.id }],
    update: { role },
  });
  if (!updated) return null;
  try {
    await assertAnotherOwner(context, options, member);
  } catch (error) {
    await restoreOwnerRole(context, options, member, role);
    throw error;
  }
  return updated;
}

export async function resolveRoles(
  context: AuthContext,
  options: OrganizationOptions,
  organizationId: string,
  input: string | string[]
) {
  const roles = parseRoleList(input);
  const known = new Set([
    ...Object.keys(defaultRoles),
    ...Object.keys(options.roles ?? {}),
  ]);
  let unknown = roles.filter((role) => !known.has(role));

  if (unknown.length > 0 && options.dynamicAccessControl?.enabled) {
    const dynamicRoles = await context.adapter.findMany<{ role: string }>({
      model: "organizationRole",
      where: [
        { field: "organizationId", value: organizationId },
        { field: "role", operator: "in", value: unknown },
      ],
    });
    const found = new Set(dynamicRoles.map((item) => item.role));
    unknown = unknown.filter((role) => !found.has(role));
  }
  if (roles.length === 0 || unknown.length > 0) {
    throw badRequest(
      "ROLE_NOT_FOUND",
      unknown.length > 0
        ? `Role not found: ${unknown.join(", ")}`
        : "Role is required"
    );
  }
  return roles;
}

export async function deleteMember(
  context: AuthContext,
  options: OrganizationOptions,
  member: Member
) {
  await context.adapter.transaction(async (trx) => {
    await trx.delete({
      model: "member",
      where: [{ field: "id", value: member.id }],
    });
    if (!options.teams?.enabled) return;

    for (let offset = 0; ; offset += BATCH_SIZE) {
      const teams = await trx.findMany<{ id: string }>({
        model: "team",
        where: [{ field: "organizationId", value: member.organizationId }],
        limit: BATCH_SIZE,
        offset,
        sortBy: { field: "id", direction: "asc" },
      });
      for (const team of teams) {
        const removed = await trx.deleteMany({
          model: "teamMember",
          where: [
            { field: "teamId", value: team.id },
            { field: "userId", value: member.userId },
          ],
        });
        if (removed > 0) {
          // Better Auth tracks used team seats in memberCount.
          await trx.incrementOne({
            model: "team",
            where: [
              { field: "id", value: team.id },
              { field: "memberCount", operator: "gte", value: removed },
            ],
            increment: { memberCount: -removed },
          });
        }
      }
      if (teams.length < BATCH_SIZE) break;
    }
  });
}

export async function deleteTeam(
  context: AuthContext,
  organizationId: string,
  teamId: string
) {
  await context.adapter.transaction(async (trx) => {
    await trx.deleteMany({
      model: "teamMember",
      where: [{ field: "teamId", value: teamId }],
    });
    await trx.delete({
      model: "team",
      where: [{ field: "id", value: teamId }],
    });
    for (let offset = 0; ; offset += BATCH_SIZE) {
      const invitations = await trx.findMany<
        Invitation & { teamId?: string | null }
      >({
        model: "invitation",
        where: [
          { field: "organizationId", value: organizationId },
          { field: "status", value: "pending" },
        ],
        limit: BATCH_SIZE,
        offset,
        sortBy: { field: "id", direction: "asc" },
      });
      for (const invitation of invitations) {
        if (!invitation.teamId) continue;
        const teamIds = invitation.teamId.split(",");
        if (!teamIds.includes(teamId)) continue;
        const remaining = teamIds.filter((value) => value !== teamId);
        await trx.update({
          model: "invitation",
          where: [{ field: "id", value: invitation.id }],
          update: {
            teamId: remaining.length > 0 ? remaining.join(",") : null,
          },
        });
      }
      if (invitations.length < BATCH_SIZE) break;
    }
  });
}

export async function deleteOrganization(context: AuthContext, id: string) {
  await context.adapter.transaction(async (trx) => {
    const where = [{ field: "organizationId", value: id }];
    await trx.deleteMany({ model: "member", where });
    await trx.deleteMany({ model: "invitation", where });
    await trx.delete({
      model: "organization",
      where: [{ field: "id", value: id }],
    });
  });
}

function createExpiringFilter(): Where[] {
  return [
    { field: "status", value: "pending" },
    { field: "expiresAt", operator: "gt", value: new Date() },
    {
      field: "expiresAt",
      operator: "lt",
      value: new Date(Date.now() + EXPIRES_WITHIN),
    },
  ];
}

export function countExpiringInvitations(context: AuthContext) {
  return context.adapter.count({
    model: "invitation",
    where: createExpiringFilter(),
  });
}

/** IDs of organizations with a pending invitation that expires within a day. */
export async function findOrganizationsWithExpiringInvitations(
  context: AuthContext
) {
  const invitations = await context.adapter.findMany<Invitation>({
    model: "invitation",
    where: createExpiringFilter(),
    limit: MAX_INVITATIONS,
  });
  return [...new Set(invitations.map((item) => item.organizationId))];
}
