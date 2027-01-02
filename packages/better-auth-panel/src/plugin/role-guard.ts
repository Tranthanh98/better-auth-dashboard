import type { AuthContext } from "better-auth";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import {
  getUserPowers,
  hasMorePower,
  getRolePowers,
  parseRoleList,
  type AccessRoles,
  type AdminUser,
} from "./access.js";

type Body = Record<string, any>;

interface GuardedAction {
  /** The user that the action changes. */
  getTarget?: (
    context: AuthContext,
    body: Body
  ) => Promise<AdminUser | null | undefined>;
  /** The role that the action gives to a user. */
  getRole?: (body: Body) => unknown;
}

const getTarget: GuardedAction["getTarget"] = (context, body) =>
  context.internalAdapter.findUserById(body.userId);

/** Endpoints that act on a user, or assign a role. */
export const guardedActions: Record<string, GuardedAction> = {
  "/admin/create-user": { getRole: (body) => body.role ?? body.data?.role },
  "/admin/update-user": { getTarget, getRole: (body) => body.data?.role },
  "/admin/set-role": { getTarget, getRole: (body) => body.role },
  "/admin/ban-user": { getTarget },
  "/admin/unban-user": { getTarget },
  "/admin/remove-user": { getTarget },
  "/admin/set-user-password": { getTarget },
  "/admin/impersonate-user": { getTarget },
  "/admin-dashboard/user/disable-two-factor": { getTarget },
  "/admin-dashboard/user/unlock-two-factor": { getTarget },
  "/admin-dashboard/user/delete-passkey": { getTarget },
  "/admin-dashboard/user/disable-api-key": { getTarget },
  "/admin-dashboard/user/enable-api-key": { getTarget },
  "/admin-dashboard/user/delete-api-key": { getTarget },
  "/admin-dashboard/user/update-fields": { getTarget },
  "/admin-dashboard/user/run-action": { getTarget },
  // The response contains session tokens, which are enough to sign in as the
  // user in apps with the bearer plugin.
  "/admin/list-user-sessions": { getTarget },
  "/admin/revoke-user-sessions": { getTarget },
  "/admin/revoke-user-session": {
    getTarget: async (context, body) => {
      const found = await context.internalAdapter.findSession(
        body.sessionToken
      );
      // Secondary storage keeps a copy of the user with their role at sign-in.
      return found && context.internalAdapter.findUserById(found.user.id);
    },
  },
};

function toRoles(value: unknown) {
  const roles = Array.isArray(value) ? value : [value];
  // The endpoint rejects anything that is not text.
  return parseRoleList(roles.filter((role) => typeof role === "string"));
}

/**
 * Better Auth checks what an admin may do, but mostly not to whom. This refuses
 * actions on users who can do more than the admin, and assigning such a role.
 */
export function createRoleGuard(
  { getTarget, getRole }: GuardedAction,
  config: AccessRoles
) {
  return createAuthMiddleware(async (ctx) => {
    const session = await getSessionFromCtx(ctx, { disableCookieCache: true });
    // Trusted server code. The endpoint refuses requests without a session.
    if (!session) return;
    const caller = await ctx.context.internalAdapter.findUserById(
      session.user.id
    );
    if (!caller) throw new APIError("UNAUTHORIZED");
    const powers = getUserPowers(ctx.context, config, caller);

    const target = await getTarget?.(ctx.context, ctx.body);
    if (
      target &&
      hasMorePower(
        ctx.context,
        config,
        getUserPowers(ctx.context, config, target),
        powers
      )
    ) {
      throw new APIError("FORBIDDEN", {
        code: "HIGHER_ROLE_PROTECTED",
        message: "This user has permissions that you do not have",
      });
    }
    const roles = toRoles(getRole?.(ctx.body));
    if (
      hasMorePower(
        ctx.context,
        config,
        getRolePowers(ctx.context, config, roles),
        powers
      )
    ) {
      throw new APIError("FORBIDDEN", {
        code: "ROLE_NOT_ASSIGNABLE",
        message:
          "You cannot assign a role with permissions that you do not have",
      });
    }
  });
}
