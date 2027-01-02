import type { AuthContext } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
} from "better-auth/api";
import * as z from "zod";
import {
  listUsersMiddleware,
  type createAccessMiddleware,
  type DashboardAccess,
} from "./access.js";
import { badRequest } from "./organization-store.js";

const MAX_API_KEYS = 500;
/** How many rows Better Auth reads when a query sets no limit. */
const DEFAULT_FIND_LIMIT = 100;

interface ApiKeyRow {
  id: string;
  configId?: string | null;
  name?: string | null;
  /** The first characters of the key, if the app stores them. */
  start?: string | null;
  enabled?: boolean | null;
  createdAt: Date | string;
  expiresAt?: Date | string | null;
  lastRequest?: Date | string | null;
}

type PluginEndpoint<T> = (input: {
  context: AuthContext;
  query?: Record<string, unknown>;
  body?: Record<string, unknown>;
}) => Promise<T>;

interface ApiKeyEndpoints {
  listApiKeys: PluginEndpoint<{ apiKeys: ApiKeyRow[] }>;
  updateApiKey: PluginEndpoint<unknown>;
  deleteApiKey: PluginEndpoint<unknown>;
}

const findPlugin = (context: AuthContext) =>
  context.options.plugins?.find((plugin) => plugin.id === "api-key");

export const hasApiKeys = (context: AuthContext) =>
  findPlugin(context) !== undefined;

/**
 * The plugin does not say whether it keeps keys in the database, in secondary
 * storage or in both. Only its own endpoints change a key everywhere, and they
 * only accept keys of the session's user.
 */
function getEndpoints(context: AuthContext) {
  const plugin = findPlugin(context);
  if (!plugin) {
    throw badRequest(
      "PLUGIN_MISSING",
      "This app does not use the api-key plugin"
    );
  }
  const endpoints = plugin.endpoints as Partial<ApiKeyEndpoints> | undefined;
  if (
    !endpoints?.listApiKeys ||
    !endpoints.updateApiKey ||
    !endpoints.deleteApiKey
  ) {
    throw badRequest(
      "PLUGIN_UNSUPPORTED",
      "This version of the api-key plugin is not supported"
    );
  }
  return endpoints as ApiKeyEndpoints;
}

/**
 * Only for calls to the plugin, and never stored. It leaves out a ban, because
 * the plugin refuses to delete keys of banned users.
 */
const actAs = (context: AuthContext, userId: string) =>
  ({
    ...context,
    session: { user: { id: userId }, session: { userId } },
  }) as unknown as AuthContext;

/**
 * The plugin lists keys without a limit, so Better Auth cuts the list off.
 * Returns the rows after that, or nothing if the list is complete.
 */
async function findMoreRows(
  context: AuthContext,
  userId: string,
  listed: ApiKeyRow[]
) {
  const limit =
    context.options.advanced?.database?.defaultFindManyLimit ??
    DEFAULT_FIND_LIMIT;
  if (listed.length < limit) return [];
  const where = [{ field: "referenceId", value: userId }];
  const total = await context.adapter.count({ model: "apikey", where });
  const rows = await context.adapter.findMany<ApiKeyRow>({
    model: "apikey",
    where,
    limit: Math.max(total, 1),
  });
  const ids = new Set(listed.map(({ id }) => String(id)));
  // With numeric IDs, an organization can have the same ID as the user. Its
  // keys belong to another configuration.
  const configIds = new Set(listed.map(({ configId }) => configId ?? null));
  return rows.filter(
    (row) => !ids.has(String(row.id)) && configIds.has(row.configId ?? null)
  );
}

async function listApiKeys(context: AuthContext, userId: string) {
  const { apiKeys } = await getEndpoints(context).listApiKeys({
    context: actAs(context, userId),
    query: { sortBy: "createdAt", sortDirection: "desc" },
  });
  // The plugin sorts each storage on its own.
  return [
    ...apiKeys,
    ...(await findMoreRows(context, userId, apiKeys)),
  ].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

const byOwner = (userId: string, keyId: string) => [
  { field: "id", value: keyId },
  { field: "referenceId", value: userId },
];

/** Null when the app only keeps keys in secondary storage. */
async function findRow(context: AuthContext, userId: string, keyId: string) {
  try {
    return await context.adapter.findOne<{ key: string }>({
      model: "apikey",
      where: byOwner(userId, keyId),
    });
  } catch {
    // Such an app may not have the table.
    return null;
  }
}

/**
 * The plugin's list of a user's keys is a cache for keys in the database, but
 * the only way to find keys that are nowhere else.
 */
async function isOnlyCache(context: AuthContext, list: unknown) {
  let ids: unknown = list;
  try {
    if (typeof list === "string") ids = JSON.parse(list);
  } catch {
    return true;
  }
  if (!Array.isArray(ids) || ids.length === 0) return true;
  const rows = await context.adapter.count({
    model: "apikey",
    where: [{ field: "id", operator: "in", value: ids }],
  });
  return rows === ids.length;
}

/**
 * With several configurations, the plugin can cache a key for one that does not
 * own it, and then never updates that copy. Only for keys that are in the
 * database, because the copy is the only one otherwise.
 */
async function forgetCopies(
  context: AuthContext,
  {
    userId,
    keyId,
    hash,
    canForgetList,
  }: { userId: string; keyId: string; hash: string; canForgetList: boolean }
) {
  const { secondaryStorage } = context;
  if (!secondaryStorage) return;
  await Promise.all(
    [hash, `by-id:${keyId}`, ...(canForgetList ? [`by-ref:${userId}`] : [])].map(
      (name) => secondaryStorage.delete(`api-key:${name}`)
    )
  );
}

const isRejected = (error: unknown) =>
  error instanceof APIError &&
  (error.statusCode === 404 || error.statusCode === 400);

const isActive = ({ enabled, expiresAt }: ApiKeyRow) =>
  enabled !== false &&
  (!expiresAt || new Date(expiresAt).getTime() > Date.now());

/** For the audit log. Returns undefined for keys of someone else. */
export async function findApiKey(
  context: AuthContext,
  userId: unknown,
  keyId: unknown
) {
  if (typeof userId !== "string" || !userId) return undefined;
  const apiKeys = await listApiKeys(context, userId);
  return apiKeys.find((apiKey) => String(apiKey.id) === keyId);
}

/** A key gives access like a session does, so the same permission stops it. */
const apiKeyMiddleware = createAuthMiddleware(async (ctx) => {
  const { access } = ctx.context as unknown as { access?: DashboardAccess };
  if (!access?.permissions.session?.includes("revoke")) {
    throw new APIError("FORBIDDEN", {
      code: "API_KEYS_DENIED",
      message: "Your role cannot change API keys",
    });
  }
});

export function createApiKeyEndpoints(
  access: ReturnType<typeof createAccessMiddleware>
) {
  const id = z.string().min(1);
  const changeOptions = {
    method: "POST" as const,
    use: [access, apiKeyMiddleware],
    body: z.object({ userId: id, keyId: id }),
  };

  const change = async (
    context: AuthContext,
    { userId, keyId }: { userId: string; keyId: string },
    action: { enabled: boolean } | "delete"
  ) => {
    const endpoints = getEndpoints(context);
    // The role guard checked this user, so the key must be theirs.
    const apiKey = await findApiKey(context, userId, keyId);
    if (!apiKey) {
      throw new APIError("NOT_FOUND", {
        code: "API_KEY_NOT_FOUND",
        message: "This user does not have this API key",
      });
    }
    const row = await findRow(context, userId, keyId);
    // Before the change, because a deleted key has no row.
    const canForgetList =
      row !== null &&
      (await isOnlyCache(
        context,
        await context.secondaryStorage?.get(`api-key:by-ref:${userId}`)
      ));
    const target = { keyId, configId: apiKey.configId ?? undefined };
    const isDelete = action === "delete";
    try {
      const input = { context: actAs(context, userId) };
      await (isDelete
        ? endpoints.deleteApiKey({ ...input, body: target })
        : endpoints.updateApiKey({ ...input, body: { ...target, ...action } }));
    } catch (error) {
      // The plugin refuses keys of a configuration that the app has removed,
      // although they can still be valid.
      if (!row || !isRejected(error)) throw error;
      const query = { model: "apikey", where: byOwner(userId, keyId) };
      await (isDelete
        ? context.adapter.deleteMany(query)
        : context.adapter.updateMany({ ...query, update: { ...action } }));
    }
    if (row) {
      await forgetCopies(context, {
        userId,
        keyId,
        hash: row.key,
        canForgetList,
      });
    }

    // Never report a key as stopped while a copy of it still works.
    const current = await findApiKey(context, userId, keyId);
    const isChanged = isDelete
      ? !current
      : current && (current.enabled !== false) === action.enabled;
    if (!isChanged) {
      throw new APIError("CONFLICT", {
        code: "API_KEY_NOT_CHANGED",
        message:
          "The key could not be changed everywhere and may still work. Change it in your app",
      });
    }
    return { success: true };
  };

  return {
    dashboardListUserApiKeys: createAuthEndpoint(
      "/admin-dashboard/user/api-keys",
      {
        method: "GET",
        use: [access, listUsersMiddleware],
        query: z.object({ userId: id }),
      },
      async (ctx) => {
        const rows = await listApiKeys(ctx.context, ctx.query.userId);
        return ctx.json({
          // Leaves out metadata and permissions, which can be private.
          apiKeys: rows.slice(0, MAX_API_KEYS).map((row) => ({
            id: String(row.id),
            name: row.name || null,
            start: row.start || null,
            isEnabled: row.enabled !== false,
            createdAt: row.createdAt,
            expiresAt: row.expiresAt ?? null,
            lastUsedAt: row.lastRequest ?? null,
          })),
          total: rows.length,
          active: rows.filter(isActive).length,
        });
      }
    ),

    dashboardDisableUserApiKey: createAuthEndpoint(
      "/admin-dashboard/user/disable-api-key",
      changeOptions,
      async (ctx) =>
        ctx.json(await change(ctx.context, ctx.body, { enabled: false }))
    ),

    dashboardEnableUserApiKey: createAuthEndpoint(
      "/admin-dashboard/user/enable-api-key",
      changeOptions,
      async (ctx) =>
        ctx.json(await change(ctx.context, ctx.body, { enabled: true }))
    ),

    dashboardDeleteUserApiKey: createAuthEndpoint(
      "/admin-dashboard/user/delete-api-key",
      changeOptions,
      async (ctx) => ctx.json(await change(ctx.context, ctx.body, "delete"))
    ),
  };
}
