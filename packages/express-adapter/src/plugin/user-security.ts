import type { AuthContext } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import * as z from "zod";
import {
  getPluginOptions,
  type createAccessMiddleware,
  type DashboardAccess,
} from "./access.js";
import { badRequest } from "./organization-store.js";

const MAX_PASSKEYS = 100;
/** How the two-factor plugin names devices that skip the second step. */
const TRUSTED_DEVICE_PREFIX = "trust-device-";

interface TwoFactorRow {
  id: string;
  lockedUntil?: Date | string | null;
}

interface PasskeyRow {
  id: string;
  name?: string | null;
  createdAt?: Date | string | null;
  backedUp: boolean;
}

const hasPlugin = (context: AuthContext, id: string) =>
  getPluginOptions(context, id) !== null;

const byUser = (userId: string) => [{ field: "userId", value: userId }];

/** Leaves out everything that helps to sign in as the user. */
export async function getUserSecurity(context: AuthContext, userId: string) {
  const { adapter, internalAdapter } = context;
  const getTwoFactor = async () => {
    const [user, row] = await Promise.all([
      internalAdapter.findUserById(userId),
      adapter.findOne<TwoFactorRow>({
        model: "twoFactor",
        where: byUser(userId),
      }),
    ]);
    // The row also exists while the user is still setting it up.
    const isEnabled = Boolean(
      (user as { twoFactorEnabled?: boolean | null } | null)?.twoFactorEnabled
    );
    const lockedUntil = row?.lockedUntil ? new Date(row.lockedUntil) : null;
    return {
      isEnabled,
      lockedUntil:
        isEnabled && lockedUntil && lockedUntil.getTime() > Date.now()
          ? lockedUntil
          : null,
    };
  };
  const getPasskeys = async () => {
    const rows = await adapter.findMany<PasskeyRow>({
      model: "passkey",
      where: byUser(userId),
      limit: MAX_PASSKEYS,
    });
    return rows.map(({ id, name, createdAt, backedUp }) => ({
      id,
      name: name || null,
      createdAt: createdAt ?? null,
      isSynced: Boolean(backedUp),
    }));
  };
  const [twoFactor, passkeys] = await Promise.all([
    hasPlugin(context, "two-factor") ? getTwoFactor() : null,
    hasPlugin(context, "passkey") ? getPasskeys() : null,
  ]);
  return { twoFactor, passkeys };
}

/** Removing a second factor is as powerful as setting a password. */
const securityMiddleware = createAuthMiddleware(async (ctx) => {
  const { access } = ctx.context as unknown as { access?: DashboardAccess };
  if (!access?.permissions.user?.includes("set-password")) {
    throw new APIError("FORBIDDEN", {
      code: "USER_SECURITY_DENIED",
      message: "Your role cannot change how users sign in",
    });
  }
  // A stolen admin session must not be able to remove its own second factor.
  if (ctx.body?.userId === access.user.id) {
    throw new APIError("FORBIDDEN", {
      code: "OWN_ACCOUNT",
      message: "Change your own sign-in security in your app",
    });
  }
});

/**
 * The admin plugin's `/admin/update-user` writes any field, so it could turn
 * two-factor authentication off without the checks above, and would leave the
 * secret and the trusted devices behind.
 */
export const twoFactorFieldGuard = createAuthMiddleware(async (ctx) => {
  const data = ctx.body?.data;
  if (
    !data ||
    typeof data !== "object" ||
    !Object.hasOwn(data, "twoFactorEnabled") ||
    !hasPlugin(ctx.context, "two-factor")
  ) {
    return;
  }
  // Trusted server code. The endpoint refuses requests without a session.
  if (!(await getSessionFromCtx(ctx, { disableCookieCache: true }))) return;
  throw new APIError("FORBIDDEN", {
    code: "TWO_FACTOR_FIELD_PROTECTED",
    message:
      "Use /admin-dashboard/user/disable-two-factor to turn off two-factor authentication",
  });
});

async function requireUser(context: AuthContext, userId: string) {
  const user = await context.internalAdapter.findUserById(userId);
  if (!user) {
    throw new APIError("NOT_FOUND", {
      code: "USER_NOT_FOUND",
      message: "User not found",
    });
  }
}

function requirePlugin(context: AuthContext, id: string) {
  if (!hasPlugin(context, id)) {
    throw badRequest(
      "PLUGIN_MISSING",
      `This app does not use the ${id} plugin`
    );
  }
}

type StoreIdentifier = NonNullable<
  AuthContext["options"]["verification"]
>["storeIdentifier"];

/** Follows how Better Auth picks the option for an identifier. */
function hasHashedDevices(option: StoreIdentifier) {
  if (!option) return false;
  if (typeof option === "object" && "default" in option) {
    const override = Object.entries(option.overrides ?? {}).find(([prefix]) =>
      TRUSTED_DEVICE_PREFIX.startsWith(prefix)
    );
    return (override ? override[1] : option.default) !== "plain";
  }
  return option !== "plain";
}

/**
 * Better Auth keeps these when two-factor authentication is turned off. They
 * would then skip the second step when the user sets it up again. Returns false
 * when the app stores them in a way that cannot be searched.
 */
async function forgetTrustedDevices(context: AuthContext, userId: string) {
  const { secondaryStorage, verification } = context.options;
  // Then there is no table, and secondary storage cannot be searched.
  if (secondaryStorage && !verification?.storeInDatabase) return false;
  if (hasHashedDevices(verification?.storeIdentifier)) return false;
  const where = [
    { field: "value", value: userId },
    {
      field: "identifier",
      operator: "starts_with" as const,
      value: TRUSTED_DEVICE_PREFIX,
    },
  ];
  if (secondaryStorage) {
    // Better Auth reads secondary storage before the database, so remove each
    // stored identifier from both locations before reporting success.
    const seen = new Set<string>();
    while (true) {
      const rows = await context.adapter.findMany<{
        id: string;
        identifier: string;
      }>({
        model: "verification",
        where,
        limit: 100,
        sortBy: { field: "id", direction: "asc" },
      });
      const next = rows.filter((row) => !seen.has(row.id));
      if (next.length === 0) break;
      for (const row of next) seen.add(row.id);
      await Promise.all(
        next.map((row) =>
          context.internalAdapter.deleteVerificationByIdentifier(row.identifier)
        )
      );
      if (rows.length < 100) break;
    }
  }
  await context.adapter.deleteMany({ model: "verification", where });
  return true;
}

export function createUserSecurityEndpoints(
  access: ReturnType<typeof createAccessMiddleware>
) {
  const use = [access, securityMiddleware];
  const id = z.string().min(1);

  return {
    dashboardDisableUserTwoFactor: createAuthEndpoint(
      "/admin-dashboard/user/disable-two-factor",
      { method: "POST", use, body: z.object({ userId: id }) },
      async (ctx) => {
        const { adapter, internalAdapter } = ctx.context;
        const { userId } = ctx.body;
        requirePlugin(ctx.context, "two-factor");
        await requireUser(ctx.context, userId);
        // In this order, a failure never locks the user out, and the admin can
        // try again.
        const hasForgottenDevices = await forgetTrustedDevices(
          ctx.context,
          userId
        );
        await internalAdapter.updateUser(userId, { twoFactorEnabled: false });
        await adapter.deleteMany({ model: "twoFactor", where: byUser(userId) });
        return ctx.json({
          success: true,
          /** The dashboard warns the admin when this is false. */
          hasForgottenDevices,
        });
      }
    ),

    dashboardUnlockUserTwoFactor: createAuthEndpoint(
      "/admin-dashboard/user/unlock-two-factor",
      { method: "POST", use, body: z.object({ userId: id }) },
      async (ctx) => {
        const { userId } = ctx.body;
        requirePlugin(ctx.context, "two-factor");
        await requireUser(ctx.context, userId);
        await ctx.context.adapter.updateMany({
          model: "twoFactor",
          where: byUser(userId),
          update: { lockedUntil: null, failedVerificationCount: 0 },
        });
        return ctx.json({ success: true });
      }
    ),

    dashboardDeleteUserPasskey: createAuthEndpoint(
      "/admin-dashboard/user/delete-passkey",
      { method: "POST", use, body: z.object({ userId: id, passkeyId: id }) },
      async (ctx) => {
        const { adapter } = ctx.context;
        const { userId, passkeyId } = ctx.body;
        requirePlugin(ctx.context, "passkey");
        // The role guard checked this user, so the passkey must be theirs.
        const where = [{ field: "id", value: passkeyId }, ...byUser(userId)];
        const passkey = await adapter.findOne({ model: "passkey", where });
        if (!passkey) {
          throw new APIError("NOT_FOUND", {
            code: "PASSKEY_NOT_FOUND",
            message: "This user does not have this passkey",
          });
        }
        await adapter.deleteMany({ model: "passkey", where });
        return ctx.json({ success: true });
      }
    ),
  };
}
