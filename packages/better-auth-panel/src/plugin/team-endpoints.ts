import { APIError, createAuthEndpoint } from "better-auth/api";
import {
  getOrgAdapter,
  type Member,
  type Team,
  type TeamMember,
} from "better-auth/plugins/organization";
import * as z from "zod";
import {
  createAccessMiddleware,
  organizationManagerMiddleware,
  type AdminUser,
} from "./access.js";
import {
  saveCustomFields,
  validateCustomFields,
  type EditableFieldsOptions,
} from "./custom-fields.js";
import {
  badRequest,
  deleteTeam,
  findUsersById,
  getTeamsOptions,
  idSchema,
  pageSchema,
  requireOrganization,
  requireTeam,
  toTeam,
  toTeamMember,
} from "./organization-store.js";
import { findPage } from "./paging.js";

const id = idSchema;
const page = pageSchema;

export function createTeamEndpoints(
  access: ReturnType<typeof createAccessMiddleware>,
  editableFields?: EditableFieldsOptions
) {
  const read = [access];
  const write = [access, organizationManagerMiddleware];

  return {
    dashboardListTeams: createAuthEndpoint(
      "/admin-dashboard/organization/teams",
      {
        method: "GET",
        use: read,
        query: z.object({ organizationId: id, ...page }),
      },
      async (ctx) => {
        getTeamsOptions(ctx.context);
        const { organizationId, limit, offset } = ctx.query;
        await requireOrganization(ctx.context, organizationId);
        const where = [{ field: "organizationId", value: organizationId }];
        const [rows, total] = await Promise.all([
          findPage<Team & Record<string, any>>(ctx.context, {
            model: "team",
            where,
            limit,
            offset,
            sortBy: { field: "name", direction: "asc" },
          }),
          ctx.context.adapter.count({ model: "team", where }),
        ]);
        // Stored memberCount can be stale for older teams, so count directly.
        const teams = await Promise.all(
          rows.map(async (row) => ({
            ...toTeam(row),
            memberCount: await ctx.context.adapter.count({
              model: "teamMember",
              where: [{ field: "teamId", value: row.id }],
            }),
          }))
        );
        return ctx.json({ teams, total, limit, offset });
      }
    ),

    dashboardGetTeam: createAuthEndpoint(
      "/admin-dashboard/organization/team",
      {
        method: "GET",
        use: read,
        query: z.object({ organizationId: id, teamId: id }),
      },
      async (ctx) => {
        const options = getTeamsOptions(ctx.context);
        const { organizationId, teamId } = ctx.query;
        await requireOrganization(ctx.context, organizationId);
        const team = await requireTeam(
          ctx.context,
          options,
          organizationId,
          teamId
        );
        const memberCount = await ctx.context.adapter.count({
          model: "teamMember",
          where: [{ field: "teamId", value: team.id }],
        });
        return ctx.json({ ...toTeam(team, ctx.context), memberCount });
      }
    ),

    dashboardListTeamMembers: createAuthEndpoint(
      "/admin-dashboard/organization/team-members",
      {
        method: "GET",
        use: read,
        query: z.object({ organizationId: id, teamId: id, ...page }),
      },
      async (ctx) => {
        const options = getTeamsOptions(ctx.context);
        const { organizationId, teamId, limit, offset } = ctx.query;
        await requireOrganization(ctx.context, organizationId);
        await requireTeam(ctx.context, options, organizationId, teamId);
        const where = [{ field: "teamId", value: teamId }];
        const [members, total] = await Promise.all([
          findPage<TeamMember>(ctx.context, {
            model: "teamMember",
            where,
            limit,
            offset,
            sortBy: { field: "createdAt", direction: "asc" },
          }),
          ctx.context.adapter.count({ model: "teamMember", where }),
        ]);
        const { access: caller } = ctx.context;
        const usersById = await findUsersById(
          ctx.context,
          members.map((member) => member.userId),
          caller
        );
        return ctx.json({
          members: members.map((member) =>
            toTeamMember(member, usersById.get(member.userId), caller)
          ),
          total,
          limit,
          offset,
        });
      }
    ),

    dashboardCreateTeam: createAuthEndpoint(
      "/admin-dashboard/organization/create-team",
      {
        method: "POST",
        use: write,
        body: z.object({
          organizationId: id,
          name: z.string().trim().min(1),
          customFields: z.record(z.string(), z.unknown()).optional(),
        }),
      },
      async (ctx) => {
        const options = getTeamsOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { access: caller } = ctx.context;
        const { organizationId, name, customFields } = ctx.body;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );

        const validatedFields = await validateCustomFields(
          ctx.context,
          "team",
          customFields ?? {},
          editableFields,
          { mode: "create" }
        );

        const existingCount = await ctx.context.adapter.count({
          model: "team",
          where: [{ field: "organizationId", value: organizationId }],
        });
        const adminSession = { user: caller.user, session: caller.session };
        const maximum =
          typeof options.teams?.maximumTeams === "function"
            ? await options.teams.maximumTeams(
                { organizationId, session: adminSession },
                ctx
              )
            : options.teams?.maximumTeams;
        // Better Auth treats 0 as "no limit" too.
        if (maximum && existingCount >= maximum) {
          throw badRequest(
            "YOU_HAVE_REACHED_THE_MAXIMUM_NUMBER_OF_TEAMS",
            "You have reached the maximum number of teams"
          );
        }

        const now = new Date();
        let teamData: Record<string, any> = {
          name,
          organizationId,
          createdAt: now,
          updatedAt: now,
          ...validatedFields,
        };
        const result = await hooks?.beforeCreateTeam?.({
          team: { name, organizationId, ...validatedFields },
          user: caller.user,
          organization,
        });
        if (
          result &&
          typeof result === "object" &&
          "data" in result &&
          result.data
        ) {
          const {
            organizationId: _orgId,
            memberCount: _memberCount,
            ...hookData
          } = result.data;
          teamData = { ...teamData, ...hookData };
        }

        const orgAdapter = getOrgAdapter(ctx.context, options);
        const hasCustomFields = Object.keys(validatedFields).length > 0;
        const createTeam = () => orgAdapter.createTeam(teamData as any);
        const created = hasCustomFields
          ? await saveCustomFields(ctx.context, createTeam)
          : await createTeam();
        await hooks?.afterCreateTeam?.({
          team: created,
          user: caller.user,
          organization,
        });
        return ctx.json(toTeam(created, ctx.context));
      }
    ),

    dashboardUpdateTeam: createAuthEndpoint(
      "/admin-dashboard/organization/update-team",
      {
        method: "POST",
        use: write,
        body: z.object({
          organizationId: id,
          teamId: id,
          data: z
            .object({
              name: z.string().trim().min(1),
              customFields: z.record(z.string(), z.unknown()),
            })
            .partial()
            .refine((data) => Object.keys(data).length > 0, {
              message: "At least one field is required",
            }),
        }),
      },
      async (ctx) => {
        const options = getTeamsOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { user } = ctx.context.access;
        const { organizationId, teamId } = ctx.body;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );
        const team = await requireTeam(
          ctx.context,
          options,
          organizationId,
          teamId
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
              "team",
              customFields,
              editableFields,
              { mode: "update" }
            )
          : {};

        let updates: Record<string, any> = { ...standard, ...validatedFields };
        const result = await hooks?.beforeUpdateTeam?.({
          team,
          updates,
          user,
          organization,
        });
        if (
          result &&
          typeof result === "object" &&
          "data" in result &&
          result.data
        ) {
          const {
            id: _id,
            organizationId: _orgId,
            memberCount: _memberCount,
            ...hookData
          } = result.data;
          updates = { ...updates, ...hookData };
        }

        const orgAdapter = getOrgAdapter(ctx.context, options);
        const runUpdate = () => orgAdapter.updateTeam(team.id, updates);
        const updated = hasCustomFields
          ? await saveCustomFields(ctx.context, runUpdate)
          : await runUpdate();
        if (!updated) {
          throw new APIError("NOT_FOUND", {
            code: "TEAM_NOT_FOUND",
            message: "Team not found",
          });
        }
        await hooks?.afterUpdateTeam?.({ team: updated, user, organization });
        return ctx.json(toTeam(updated, ctx.context));
      }
    ),

    dashboardDeleteTeam: createAuthEndpoint(
      "/admin-dashboard/organization/delete-team",
      {
        method: "POST",
        use: write,
        body: z.object({ organizationId: id, teamId: id }),
      },
      async (ctx) => {
        const options = getTeamsOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { user, activeTeamId, sessionToken } = ctx.context.access;
        const { organizationId, teamId } = ctx.body;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );
        const team = await requireTeam(
          ctx.context,
          options,
          organizationId,
          teamId
        );

        if (!options.teams?.allowRemovingAllTeams) {
          const teamCount = await ctx.context.adapter.count({
            model: "team",
            where: [{ field: "organizationId", value: organizationId }],
          });
          if (teamCount <= 1) {
            throw badRequest(
              "UNABLE_TO_REMOVE_LAST_TEAM",
              "Cannot delete the last team of an organization"
            );
          }
        }

        await hooks?.beforeDeleteTeam?.({ team, user, organization });
        await deleteTeam(ctx.context, organizationId, team.id);
        if (activeTeamId === team.id) {
          await ctx.context.internalAdapter.updateSession(sessionToken, {
            activeTeamId: null,
          });
        }
        await hooks?.afterDeleteTeam?.({ team, user, organization });
        return ctx.json({ success: true });
      }
    ),

    dashboardAddTeamMember: createAuthEndpoint(
      "/admin-dashboard/organization/add-team-member",
      {
        method: "POST",
        use: write,
        body: z.object({
          organizationId: id,
          teamId: id,
          email: z.email().transform((email) => email.toLowerCase()),
        }),
      },
      async (ctx) => {
        const options = getTeamsOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { access: caller } = ctx.context;
        const { organizationId, teamId, email } = ctx.body;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );
        const team = await requireTeam(
          ctx.context,
          options,
          organizationId,
          teamId
        );

        const targetUser = await ctx.context.adapter.findOne<AdminUser>({
          model: "user",
          where: [{ field: "email", value: email }],
        });
        const membership =
          targetUser &&
          (await ctx.context.adapter.findOne<Member>({
            model: "member",
            where: [
              { field: "organizationId", value: organizationId },
              { field: "userId", value: targetUser.id },
            ],
          }));
        if (!targetUser || !membership) {
          throw badRequest(
            "NOT_A_MEMBER",
            "This email does not belong to a member of this organization"
          );
        }

        await hooks?.beforeAddTeamMember?.({
          teamMember: { teamId: team.id, userId: targetUser.id },
          team,
          user: targetUser,
          organization,
        });

        const orgAdapter = getOrgAdapter(ctx.context, options);
        let teamMember: TeamMember;
        if (options.teams?.maximumMembersPerTeam !== undefined) {
          const adminSession = { user: caller.user, session: caller.session };
          const maximumMembersPerTeam =
            typeof options.teams.maximumMembersPerTeam === "function"
              ? await options.teams.maximumMembersPerTeam({
                  teamId: team.id,
                  session: adminSession,
                  organizationId,
                })
              : options.teams.maximumMembersPerTeam;
          const result = await orgAdapter.addTeamMemberWithLimit({
            teamId: team.id,
            userId: targetUser.id,
            maximumMembersPerTeam,
          });
          if (result.status === "limitReached") {
            throw new APIError("FORBIDDEN", {
              code: "TEAM_MEMBER_LIMIT_REACHED",
              message: "This team has reached its member limit",
            });
          }
          teamMember = result.member;
        } else {
          teamMember = await orgAdapter.findOrCreateTeamMember({
            teamId: team.id,
            userId: targetUser.id,
          });
        }

        await hooks?.afterAddTeamMember?.({
          teamMember,
          team,
          user: targetUser,
          organization,
        });
        return ctx.json(toTeamMember(teamMember, targetUser, caller));
      }
    ),

    dashboardRemoveTeamMember: createAuthEndpoint(
      "/admin-dashboard/organization/remove-team-member",
      {
        method: "POST",
        use: write,
        body: z.object({ organizationId: id, teamId: id, userId: id }),
      },
      async (ctx) => {
        const options = getTeamsOptions(ctx.context);
        const hooks = options.organizationHooks;
        const { access: caller } = ctx.context;
        const { organizationId, teamId, userId } = ctx.body;
        const organization = await requireOrganization(
          ctx.context,
          organizationId
        );
        const team = await requireTeam(
          ctx.context,
          options,
          organizationId,
          teamId
        );
        const orgAdapter = getOrgAdapter(ctx.context, options);
        const teamMember = await orgAdapter.findTeamMember({
          teamId: team.id,
          userId,
        });
        if (!teamMember) {
          throw badRequest(
            "USER_IS_NOT_A_MEMBER_OF_THE_TEAM",
            "User is not a member of the team"
          );
        }
        // Databases without foreign keys keep team members of deleted users.
        // Hooks expect a user, so they do not run for these.
        const targetUser =
          await ctx.context.internalAdapter.findUserById(userId);

        if (targetUser) {
          await hooks?.beforeRemoveTeamMember?.({
            teamMember,
            team,
            user: targetUser,
            organization,
          });
        }
        await orgAdapter.removeTeamMember({ teamId: team.id, userId });
        if (caller.user.id === userId && caller.activeTeamId === team.id) {
          await ctx.context.internalAdapter.updateSession(caller.sessionToken, {
            activeTeamId: null,
          });
        }
        if (targetUser) {
          await hooks?.afterRemoveTeamMember?.({
            teamMember,
            team,
            user: targetUser,
            organization,
          });
        }
        return ctx.json({ success: true });
      }
    ),
  };
}
