import type { Where } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import type {
  Invitation,
  Member,
  Organization,
} from "better-auth/plugins/organization";
import * as z from "zod";
import {
  createAccessMiddleware,
  organizationManagerMiddleware,
  parseRoleList,
  type AdminUser,
} from "./access.js";
import {
  createCheckFieldsEndpoint,
  saveCustomFields,
  validateCustomFields,
  type EditableFieldsOptions,
} from "./custom-fields.js";
import {
  assertAnotherOwner,
  badRequest,
  deleteMember,
  deleteOrganization,
  findOrganizationsWithExpiringInvitations,
  findUsersById,
  getActingMember,
  getCreatorRole,
  getOrganizationOptions,
  idSchema,
  pageSchema,
  replaceOwnerRole,
  requireMember,
  requireOrganization,
  resolveRoles,
  restoreDemotedOwnerRole,
  toInvitation,
  toMember,
  toOrganization,
} from "./organization-store.js";
import { findPage } from "./paging.js";

const DEFAULT_INVITATION_LIFETIME_SECONDS = 60 * 60 * 48;
const DEFAULT_INVITATION_LIMIT = 100;

const id = idSchema;
const page = pageSchema;
const role = z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]);

export function createOrganizationEndpoints(
  access: ReturnType<typeof createAccessMiddleware>,
  editableFields?: EditableFieldsOptions
) {
  const read = [access];
  const write = [access, organizationManagerMiddleware];

  return {
    dashboardListOrganizations: createAuthEndpoint(
      "/admin-dashboard/organizations",
      {
        method: "GET",
        use: read,
        query: z.object({
          ...page,
          search: z.string().trim().max(200).optional(),
          invitations: z.literal("expiring").optional(),
          sortBy: z.enum(["name", "slug", "createdAt"]).default("createdAt"),
          sortDirection: z.enum(["asc", "desc"]).default("desc"),
        }),
      },
      async (ctx) => {
        getOrganizationOptions(ctx.context);
        const { limit, offset, search, invitations, sortBy, sortDirection } =
          ctx.query;
        const where: Where[] = search
          ? (["name", "slug"] as const).map((field) => ({
              field,
              value: search,
              operator: "contains",
              connector: "OR",
              mode: "insensitive",
            }))
          : [];
        if (invitations) {
          const ids = await findOrganizationsWithExpiringInvitations(
            ctx.context
          );
          if (ids.length === 0) {
            return ctx.json({ organizations: [], total: 0, limit, offset });
          }
          where.push({ field: "id", operator: "in", value: ids });
        }

        const [rows, total] = await Promise.all([
          findPage<Organization>(ctx.context, {
            model: "organization",
            where,
            limit,
            offset,
            sortBy: { field: sortBy, direction: sortDirection },
          }),
          ctx.context.adapter.count({ model: "organization", where }),
        ]);
        const organizations = await Promise.all(
          rows.map(async (row) => ({
            ...toOrganization(row),
            memberCount: await ctx.context.adapter.count({
              model: "member",
              where: [{ field: "organizationId", value: row.id }],
            }),
          }))
        );
        return ctx.json({ organizations, total, limit, offset });
      }
    ),

    dashboardGetOrganization: createAuthEndpoint(
      "/admin-dashboard/organization",
      { method: "GET", use: read, query: z.object({ organizationId: id }) },
      async (ctx) => {
        getOrganizationOptions(ctx.context);
        const { organizationId } = ctx.query;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );
        const memberCount = await ctx.context.adapter.count({
          model: "member",
          where: [{ field: "organizationId", value: organizationId }],
        });
        return ctx.json({
          ...toOrganization(organization, ctx.context),
          memberCount,
        });
      }
    ),

    dashboardListMembers: createAuthEndpoint(
      "/admin-dashboard/organization/members",
      {
        method: "GET",
        use: read,
        query: z.object({ organizationId: id, ...page }),
      },
      async (ctx) => {
        getOrganizationOptions(ctx.context);
        const { organizationId, limit, offset } = ctx.query;
        await requireOrganization(ctx.context, organizationId);
        const where = [{ field: "organizationId", value: organizationId }];
        const [members, total] = await Promise.all([
          findPage<Member>(ctx.context, {
            model: "member",
            where,
            limit,
            offset,
            sortBy: { field: "createdAt", direction: "asc" },
          }),
          ctx.context.adapter.count({ model: "member", where }),
        ]);
        const { access: caller } = ctx.context;
        const usersById = await findUsersById(
          ctx.context,
          members.map((member) => member.userId),
          caller
        );
        return ctx.json({
          members: members.map((member) =>
            toMember(member, usersById.get(member.userId), caller, ctx.context)
          ),
          total,
          limit,
          offset,
        });
      }
    ),

    dashboardListInvitations: createAuthEndpoint(
      "/admin-dashboard/organization/invitations",
      {
        method: "GET",
        use: read,
        query: z.object({
          organizationId: id,
          ...page,
          status: z
            .enum(["pending", "accepted", "rejected", "canceled"])
            .optional(),
        }),
      },
      async (ctx) => {
        getOrganizationOptions(ctx.context);
        const { organizationId, limit, offset, status } = ctx.query;
        await requireOrganization(ctx.context, organizationId);
        const where: Where[] = [
          { field: "organizationId", value: organizationId },
        ];
        if (status) where.push({ field: "status", value: status });
        const [invitations, total] = await Promise.all([
          findPage<Invitation>(ctx.context, {
            model: "invitation",
            where,
            limit,
            offset,
            sortBy: { field: "expiresAt", direction: "desc" },
          }),
          ctx.context.adapter.count({ model: "invitation", where }),
        ]);
        return ctx.json({
          invitations: invitations.map((invitation) =>
            toInvitation(invitation, ctx.context.access)
          ),
          total,
          limit,
          offset,
        });
      }
    ),

    dashboardCheckOrganizationFields: createCheckFieldsEndpoint(
      "/admin-dashboard/organization/check-fields",
      "organization",
      write,
      editableFields,
      getOrganizationOptions
    ),

    dashboardUpdateOrganization: createAuthEndpoint(
      "/admin-dashboard/organization/update",
      {
        method: "POST",
        use: write,
        body: z.object({
          organizationId: id,
          data: z
            .object({
              name: z.string().trim().min(1),
              slug: z.string().trim().min(1),
              logo: z.string().nullable(),
              metadata: z.record(z.string(), z.any()),
              customFields: z.record(z.string(), z.unknown()),
            })
            .partial()
            .refine((data) => Object.keys(data).length > 0, {
              message: "At least one field is required",
            }),
        }),
      },
      async (ctx) => {
        const options = getOrganizationOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { user } = ctx.context.access;
        const { organizationId } = ctx.body;
        await requireOrganization(ctx.context, organizationId);
        const member = await getActingMember(
          ctx.context,
          options,
          organizationId,
          user
        );

        const { customFields, ...standard } = ctx.body.data;
        const hasCustomFields =
          customFields !== undefined && Object.keys(customFields).length > 0;
        if (Object.keys(standard).length === 0 && !hasCustomFields) {
          throw badRequest("NO_FIELDS", "At least one field is required");
        }
        const validatedFields = hasCustomFields
          ? await validateCustomFields(
              ctx.context,
              "organization",
              customFields,
              editableFields,
              { mode: "update" }
            )
          : {};

        let data: Record<string, any> = { ...standard, ...validatedFields };
        const result = await hooks?.beforeUpdateOrganization?.({
          organization: data,
          user,
          member,
        });
        if (result?.data) data = { ...data, ...result.data };

        // Checked after the hook, because the hook may change the slug.
        if (typeof data.slug === "string") {
          const existing = await ctx.context.adapter.findOne<Organization>({
            model: "organization",
            where: [{ field: "slug", value: data.slug }],
          });
          if (existing && existing.id !== organizationId) {
            throw badRequest(
              "ORGANIZATION_SLUG_ALREADY_TAKEN",
              "Organization slug already taken"
            );
          }
        }

        const updateOrganization = () =>
          ctx.context.adapter.update<Organization>({
            model: "organization",
            where: [{ field: "id", value: organizationId }],
            update: {
              ...data,
              ...(data.metadata && typeof data.metadata === "object"
                ? { metadata: JSON.stringify(data.metadata) }
                : {}),
            },
          });
        const updated = hasCustomFields
          ? await saveCustomFields(ctx.context, updateOrganization)
          : await updateOrganization();
        if (!updated) {
          throw badRequest("ORGANIZATION_NOT_FOUND", "Organization not found");
        }
        const response = toOrganization(updated, ctx.context);
        await hooks?.afterUpdateOrganization?.({
          organization: { ...updated, metadata: response.metadata },
          user,
          member,
        });
        return ctx.json(response);
      }
    ),

    dashboardDeleteOrganization: createAuthEndpoint(
      "/admin-dashboard/organization/delete",
      {
        method: "POST",
        use: write,
        body: z.object({ organizationId: id }),
      },
      async (ctx) => {
        const options = getOrganizationOptions(ctx.context);
        if (options.disableOrganizationDeletion) {
          throw new APIError("FORBIDDEN", {
            code: "ORGANIZATION_DELETION_DISABLED",
            message: "Organization deletion is disabled",
          });
        }
        const hooks = options.organizationHooks;
        const { user, activeOrganizationId, sessionToken } = ctx.context.access;
        const { organizationId } = ctx.body;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );

        await hooks?.beforeDeleteOrganization?.({ organization, user }, ctx);
        await deleteOrganization(ctx.context, organizationId);
        if (activeOrganizationId === organizationId) {
          await ctx.context.internalAdapter.updateSession(sessionToken, {
            activeOrganizationId: null,
            ...(options.teams?.enabled ? { activeTeamId: null } : {}),
          });
        }
        await hooks?.afterDeleteOrganization?.({ organization, user }, ctx);
        return ctx.json({ success: true });
      }
    ),

    dashboardUpdateMemberRole: createAuthEndpoint(
      "/admin-dashboard/organization/update-member-role",
      {
        method: "POST",
        use: write,
        body: z.object({ organizationId: id, memberId: id, role }),
      },
      async (ctx) => {
        const options = getOrganizationOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { organizationId, memberId } = ctx.body;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );
        const member = await requireMember(
          ctx.context,
          organizationId,
          memberId
        );
        const user = await ctx.context.internalAdapter.findUserById(
          member.userId
        );
        if (!user) throw badRequest("USER_NOT_FOUND", "User not found");

        let roles = await resolveRoles(
          ctx.context,
          options,
          organizationId,
          ctx.body.role
        );
        const result = await hooks?.beforeUpdateMemberRole?.({
          member,
          newRole: roles.join(","),
          user,
          organization,
        });
        // As in Better Auth, a hook may choose a role that is not registered.
        if (result?.data?.role) roles = parseRoleList(result.data.role);

        const creatorRole = getCreatorRole(options);
        const newRole = roles.join(",");
        let updated: Member | null;
        if (
          parseRoleList(member.role).includes(creatorRole) &&
          !roles.includes(creatorRole)
        ) {
          await assertAnotherOwner(ctx.context, options, member);
          updated = await replaceOwnerRole(
            ctx.context,
            options,
            member,
            newRole
          );
        } else {
          updated = await ctx.context.adapter.update<Member>({
            model: "member",
            where: [{ field: "id", value: memberId }],
            update: { role: newRole },
          });
        }
        if (!updated) throw badRequest("MEMBER_NOT_FOUND", "Member not found");
        await hooks?.afterUpdateMemberRole?.({
          member: updated,
          previousRole: member.role,
          user,
          organization,
        });
        return ctx.json(
          toMember(updated, user, ctx.context.access, ctx.context)
        );
      }
    ),

    dashboardUpdateMemberFields: createAuthEndpoint(
      "/admin-dashboard/organization/update-member-fields",
      {
        method: "POST",
        use: write,
        body: z.object({
          organizationId: id,
          memberId: id,
          fields: z.record(z.string(), z.unknown()),
        }),
      },
      async (ctx) => {
        getOrganizationOptions(ctx.context);
        const { organizationId, memberId, fields } = ctx.body;
        await requireOrganization(ctx.context, organizationId);
        const member = await requireMember(
          ctx.context,
          organizationId,
          memberId
        );
        const validated = await validateCustomFields(
          ctx.context,
          "member",
          fields,
          editableFields,
          { mode: "update" }
        );
        const updated = await saveCustomFields(ctx.context, () =>
          ctx.context.adapter.update<Member>({
            model: "member",
            where: [{ field: "id", value: memberId }],
            update: validated,
          })
        );
        if (!updated) throw badRequest("MEMBER_NOT_FOUND", "Member not found");
        const user = ctx.context.access.canListUsers
          ? await ctx.context.internalAdapter.findUserById(member.userId)
          : null;
        return ctx.json(
          toMember(updated, user, ctx.context.access, ctx.context)
        );
      }
    ),

    dashboardRemoveMember: createAuthEndpoint(
      "/admin-dashboard/organization/remove-member",
      {
        method: "POST",
        use: write,
        body: z.object({ organizationId: id, memberId: id }),
      },
      async (ctx) => {
        const options = getOrganizationOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { access: caller } = ctx.context;
        const { organizationId, memberId } = ctx.body;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );
        const member = await requireMember(
          ctx.context,
          organizationId,
          memberId
        );
        const creatorRole = getCreatorRole(options);
        const currentRoles = parseRoleList(member.role);
        const isOwner = currentRoles.includes(creatorRole);
        if (isOwner) await assertAnotherOwner(ctx.context, options, member);
        // Databases without foreign keys keep members of deleted users. Hooks
        // expect a user, so they do not run for these.
        const user = await ctx.context.internalAdapter.findUserById(
          member.userId
        );

        if (user) {
          await hooks?.beforeRemoveMember?.({ member, user, organization });
        }
        const demotedRole = currentRoles
          .filter((item) => item !== creatorRole)
          .join(",");
        if (isOwner) {
          const updated = await replaceOwnerRole(
            ctx.context,
            options,
            member,
            demotedRole
          );
          if (!updated) throw badRequest("MEMBER_NOT_FOUND", "Member not found");
        }
        try {
          await deleteMember(ctx.context, options, member);
        } catch (error) {
          if (isOwner) {
            await restoreDemotedOwnerRole(
              ctx.context,
              member,
              demotedRole
            ).catch(() => {});
          }
          throw error;
        }
        if (
          caller.user.id === member.userId &&
          caller.activeOrganizationId === organizationId
        ) {
          await ctx.context.internalAdapter.updateSession(caller.sessionToken, {
            activeOrganizationId: null,
            ...(options.teams?.enabled ? { activeTeamId: null } : {}),
          });
        }
        if (user) {
          await hooks?.afterRemoveMember?.({ member, user, organization });
        }
        return ctx.json({ success: true });
      }
    ),

    dashboardInviteMember: createAuthEndpoint(
      "/admin-dashboard/organization/invite",
      {
        method: "POST",
        use: write,
        body: z.object({
          organizationId: id,
          email: z.email().transform((email) => email.toLowerCase()),
          role,
        }),
      },
      async (ctx) => {
        const options = getOrganizationOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { user } = ctx.context.access;
        const { organizationId, email } = ctx.body;
        const { adapter } = ctx.context;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );
        const roles = await resolveRoles(
          ctx.context,
          options,
          organizationId,
          ctx.body.role
        );

        const invitedUser = await adapter.findOne<AdminUser>({
          model: "user",
          where: [{ field: "email", value: email }],
        });
        const existingMember =
          invitedUser &&
          (await adapter.findOne<Member>({
            model: "member",
            where: [
              { field: "organizationId", value: organizationId },
              { field: "userId", value: invitedUser.id },
            ],
          }));
        if (existingMember) {
          throw badRequest(
            "USER_IS_ALREADY_A_MEMBER_OF_THIS_ORGANIZATION",
            "User is already a member of this organization"
          );
        }

        const pending: Where[] = [
          { field: "organizationId", value: organizationId },
          { field: "status", value: "pending" },
          { field: "expiresAt", operator: "gt", value: new Date() },
        ];
        const alreadyInvited = await adapter.findOne<Invitation>({
          model: "invitation",
          where: [...pending, { field: "email", value: email }],
        });
        if (alreadyInvited && !options.cancelPendingInvitationsOnReInvite) {
          throw badRequest(
            "USER_IS_ALREADY_INVITED_TO_THIS_ORGANIZATION",
            "User is already invited to this organization"
          );
        }

        const member = await getActingMember(
          ctx.context,
          options,
          organizationId,
          user
        );
        const limit =
          typeof options.invitationLimit === "function"
            ? await options.invitationLimit(
                { user, organization, member },
                ctx.context
              )
            : (options.invitationLimit ?? DEFAULT_INVITATION_LIMIT);
        const pendingCount = await adapter.count({
          model: "invitation",
          where: pending,
        });
        // The invitation being replaced does not use up another slot.
        if (pendingCount - (alreadyInvited ? 1 : 0) >= limit) {
          throw new APIError("FORBIDDEN", {
            code: "INVITATION_LIMIT_REACHED",
            message: "Invitation limit reached",
          });
        }

        let data: Record<string, any> = {
          email,
          role: roles.join(","),
          organizationId,
        };
        const result = await hooks?.beforeCreateInvitation?.({
          invitation: {
            email,
            role: roles.join(","),
            organizationId,
            inviterId: user.id,
          },
          inviter: user,
          organization,
        });
        if (result?.data) data = { ...data, ...result.data };

        if (alreadyInvited) {
          await adapter.update({
            model: "invitation",
            where: [{ field: "id", value: alreadyInvited.id }],
            update: { status: "canceled" },
          });
        }
        const lifetime =
          options.invitationExpiresIn || DEFAULT_INVITATION_LIFETIME_SECONDS;
        const invitation = await adapter.create<
          Record<string, any>,
          Invitation
        >({
          model: "invitation",
          data: {
            status: "pending",
            expiresAt: new Date(Date.now() + lifetime * 1000),
            createdAt: new Date(),
            inviterId: user.id,
            ...data,
          },
        });

        if (options.sendInvitationEmail) {
          await ctx.context.runInBackgroundOrAwait(
            options.sendInvitationEmail(
              {
                id: invitation.id,
                role: invitation.role,
                email: invitation.email,
                organization,
                invitation,
                inviter: { ...member, user },
              },
              ctx.request
            )
          );
        }
        await hooks?.afterCreateInvitation?.({
          invitation,
          inviter: user,
          organization,
        });
        return ctx.json(toInvitation(invitation, ctx.context.access));
      }
    ),

    dashboardCancelInvitation: createAuthEndpoint(
      "/admin-dashboard/organization/cancel-invitation",
      {
        method: "POST",
        use: write,
        body: z.object({ organizationId: id, invitationId: id }),
      },
      async (ctx) => {
        const options = getOrganizationOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { user } = ctx.context.access;
        const { organizationId, invitationId } = ctx.body;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );
        const invitation = await ctx.context.adapter.findOne<Invitation>({
          model: "invitation",
          where: [
            { field: "id", value: invitationId },
            { field: "organizationId", value: organizationId },
          ],
        });
        if (!invitation || invitation.status !== "pending") {
          throw badRequest("INVITATION_NOT_FOUND", "Invitation not found");
        }
        await hooks?.beforeCancelInvitation?.({
          invitation,
          cancelledBy: user,
          organization,
        });
        const canceled = await ctx.context.adapter.update<Invitation>({
          model: "invitation",
          where: [{ field: "id", value: invitationId }],
          update: { status: "canceled" },
        });
        await hooks?.afterCancelInvitation?.({
          invitation: canceled ?? invitation,
          cancelledBy: user,
          organization,
        });
        return ctx.json(
          toInvitation(
            canceled ?? { ...invitation, status: "canceled" },
            ctx.context.access
          )
        );
      }
    ),
  };
}
