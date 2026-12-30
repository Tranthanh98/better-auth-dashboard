import {
  BetterAuthError,
  type AuthContext,
  type BetterAuthPlugin,
} from "better-auth";
import type { createAuthMiddleware } from "better-auth/api";

type Middleware = ReturnType<typeof createAuthMiddleware>;

interface Attachment {
  middleware: Middleware;
  /** "first" also sees requests that the endpoint's own middleware refuses. */
  position: "first" | "last";
}

/**
 * Adds middleware to endpoints of other plugins. A `before` hook is not enough:
 * hooks do not see each other's changes, so requests with a bearer token look
 * like they have no session. Middleware runs after all of them.
 */
export function attachMiddleware(
  context: AuthContext,
  pluginIds: string[],
  attachments: Record<string, Attachment[]>,
  attached: WeakSet<object>
) {
  for (const plugin of context.options.plugins ?? []) {
    if (!pluginIds.includes(plugin.id)) continue;
    for (const endpoint of Object.values(
      (plugin as BetterAuthPlugin).endpoints ?? {}
    )) {
      const added =
        endpoint.path && Object.hasOwn(attachments, endpoint.path)
          ? attachments[endpoint.path]
          : [];
      // Apps can create two auth instances with the same plugins.
      if (!added.length || attached.has(endpoint)) continue;
      if (!endpoint.options) {
        throw new BetterAuthError(
          `adminDashboard: this version of Better Auth is not supported, because "${endpoint.path}" cannot be protected`
        );
      }
      const get = (position: Attachment["position"]) =>
        added
          .filter((item) => item.position === position)
          .map((item) => item.middleware);
      endpoint.options.use = [
        ...get("first"),
        ...(endpoint.options.use ?? []),
        ...get("last"),
      ];
      attached.add(endpoint);
    }
  }
}
