import type {
  Account,
  AuthContext,
  BetterAuthOptions,
  BetterAuthPlugin,
  Session,
  User,
} from "better-auth";
import { createAuthMiddleware, isAPIError } from "better-auth/api";

/** The part of an endpoint's context that is used after it ran. */
export interface RequestContext {
  context: AuthContext;
  path?: string;
  body?: any;
  query?: any;
  params?: any;
  request?: Request;
  headers?: Headers;
}

/** What a request changed in the database. */
export interface RequestChanges {
  sessions: Session[];
  deletedTokens: Set<string>;
  createdUser?: User;
  updatedUser?: User;
  deletedUser?: User;
  createdAccounts: Account[];
  deletedAccounts: Account[];
}

export interface FinishedRequest {
  changes: RequestChanges;
  /** A new session of someone who was not signed in before. */
  signIn: Session | null;
  /** Sessions that still exist when the request ends. */
  newSessions: Session[];
  /** Set when the endpoint refused the request. Redirects are not errors. */
  error: { status: number; code?: string } | null;
}

export interface RequestListener {
  onFinished?: (
    ctx: RequestContext,
    request: FinishedRequest
  ) => Promise<unknown>;
  /** A session that was created outside of an endpoint. */
  onSessionWithoutRequest?: (
    ctx: RequestContext,
    session: Session
  ) => Promise<unknown>;
  onSessionRefreshed?: (
    ctx: RequestContext,
    session: Session
  ) => Promise<unknown>;
  onUserDeleted?: (ctx: RequestContext, user: User) => Promise<unknown>;
}

/**
 * Tells what a request did once it is finished. Database hooks alone are too
 * early: with two-factor authentication, Better Auth creates a session after the
 * password step, and deletes it again in a hook of the two-factor plugin.
 */
export function createRequestTracker(listeners: RequestListener[]) {
  const requests = new WeakMap<object, RequestChanges>();
  const getChanges = (ctx: RequestContext) => {
    const existing = requests.get(ctx.context);
    if (existing) return existing;
    const changes: RequestChanges = {
      sessions: [],
      deletedTokens: new Set(),
      createdAccounts: [],
      deletedAccounts: [],
    };
    requests.set(ctx.context, changes);
    return changes;
  };
  const notify = (call: (listener: RequestListener) => unknown) =>
    Promise.all(listeners.map(call));
  /** Updates of several rows pass a number instead of a row. */
  const collect =
    <Row>(add: (changes: RequestChanges, row: Row) => unknown) =>
    async (row: any, ctx: any) => {
      if (ctx && row && typeof row === "object") add(getChanges(ctx), row);
    };

  /** The context is for changes that code makes outside of an endpoint. */
  const createDatabaseHooks = (context: AuthContext) =>
    ({
      session: {
        create: {
          after: async (session: any, ctx: any) => {
            if (ctx) getChanges(ctx).sessions.push(session);
            else
              await notify((item) =>
                item.onSessionWithoutRequest?.({ context }, session)
              );
          },
        },
        update: {
          after: async (session: any, ctx: any) => {
            if (!session?.userId) return;
            await notify((item) =>
              item.onSessionRefreshed?.(ctx ?? { context }, session)
            );
          },
        },
        delete: {
          after: collect<Session>((changes, session) =>
            changes.deletedTokens.add(session.token)
          ),
        },
      },
      user: {
        create: {
          after: collect<User>((changes, user) => (changes.createdUser = user)),
        },
        update: {
          after: collect<User>((changes, user) => (changes.updatedUser = user)),
        },
        delete: {
          after: async (user: any, ctx: any) => {
            if (ctx) getChanges(ctx).deletedUser = user;
            await notify((item) =>
              item.onUserDeleted?.(ctx ?? { context }, user)
            );
          },
        },
      },
      account: {
        create: {
          after: collect<Account>((changes, account) =>
            changes.createdAccounts.push(account)
          ),
        },
        delete: {
          after: collect<Account>((changes, account) =>
            changes.deletedAccounts.push(account)
          ),
        },
      },
    }) satisfies BetterAuthOptions["databaseHooks"];

  const finish = createAuthMiddleware(async (ctx) => {
    const changes = getChanges(ctx);
    requests.delete(ctx.context);
    const result: any = ctx.context.returned;
    const error =
      isAPIError(result) && result.statusCode >= 400
        ? { status: result.statusCode, code: result.body?.code }
        : null;
    const newSessions = result?.twoFactorRedirect
      ? []
      : changes.sessions.filter(
          (session) => !changes.deletedTokens.has(session.token)
        );
    // Changing a password, for example, replaces the session of the user.
    const previousUserId = ctx.context.session?.user.id;
    const signIn =
      newSessions.find(
        (session) =>
          session.userId !== previousUserId &&
          !(session as { impersonatedBy?: string | null }).impersonatedBy
      ) ?? null;
    await notify((item) =>
      item.onFinished?.(ctx, { changes, signIn, newSessions, error })
    );
  });

  const lastPlugin = {
    id: "admin-dashboard-last",
    hooks: { after: [{ matcher: () => true, handler: finish }] },
  } satisfies BetterAuthPlugin;

  return {
    createDatabaseHooks,
    /** Hooks run in the order of the plugins, and this one must be the last. */
    install(context: AuthContext) {
      const plugins = context.options.plugins as BetterAuthPlugin[];
      if (!plugins.includes(lastPlugin)) plugins.push(lastPlugin);
    },
  };
}
