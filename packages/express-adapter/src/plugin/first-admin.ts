import type { AuthContext } from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import * as z from "zod";
import {
  getAdminOptions,
  isBanned,
  parseRoleList,
  type AdminUser,
} from "./access.js";
import type { AuditLogRecorder } from "./audit-log.js";

export const SETUP_PATH = "/admin-dashboard/setup";
const MINUTE = 60 * 1000;
const CODE_LIFETIME = 15 * MINUTE;
const MAX_ATTEMPTS = 5;
/** 32 characters without look-alikes, so each one adds 5 random bits. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 16;
const MAX_CANDIDATES = 1000;

/** What is stored for a code, as JSON. */
interface StoredCode {
  hash: string;
  createdAt: number;
  attempts: number;
}

function createCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

async function hash(code: string) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(code)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

function parseStoredCode(value: string | undefined): StoredCode | null {
  try {
    return value ? (JSON.parse(value) as StoredCode) : null;
  } catch {
    return null;
  }
}

/** Banned admins count too. When in doubt, the answer is yes. */
async function hasAdmin(context: AuthContext) {
  const { adminRoles, adminUserIds, defaultRole } = getAdminOptions(context);
  if (adminUserIds.length > 0 || adminRoles.includes(defaultRole)) return true;
  for (const role of adminRoles) {
    const find = (operator: "eq" | "contains", limit: number) =>
      context.adapter.findMany<AdminUser>({
        model: "user",
        where: [{ field: "role", operator, value: role }],
        limit,
      });
    if ((await find("eq", 1)).length > 0) return true;
    // Several roles are stored as "support,admin". This also finds roles with a
    // similar name, such as "administrator".
    const candidates = await find("contains", MAX_CANDIDATES);
    if (
      candidates.length === MAX_CANDIDATES ||
      candidates.some((user) => parseRoleList(user.role).includes(role))
    ) {
      return true;
    }
  }
  return false;
}

function getFirstAdminRole(context: AuthContext) {
  const { adminRoles } = getAdminOptions(context);
  return adminRoles.includes("admin") ? "admin" : adminRoles[0];
}

/**
 * Lets a signed-in user of an app without admins become the first one, with a
 * code that only appears in the server's log.
 */
export function createFirstAdminEndpoints({
  isEnabled,
  recorder,
}: {
  isEnabled: boolean;
  recorder: AuditLogRecorder | null;
}) {
  const visitor = createAuthMiddleware(async (ctx) => {
    const session = await getSessionFromCtx(ctx, { disableCookieCache: true });
    if (!session) throw new APIError("UNAUTHORIZED");
    const user = (await ctx.context.internalAdapter.findUserById(
      session.user.id
    )) as AdminUser | null;
    const { impersonatedBy } = session.session as {
      impersonatedBy?: string | null;
    };
    const role = getFirstAdminRole(ctx.context);
    const isAvailable =
      isEnabled &&
      Boolean(user && role && !isBanned(user) && !impersonatedBy) &&
      !(await hasAdmin(ctx.context));
    return { setup: { user: user!, session, role, isAvailable } };
  });
  const available = createAuthMiddleware(async (ctx) => {
    const { setup } = ctx.context as unknown as {
      setup: { isAvailable: boolean };
    };
    if (!setup.isAvailable) {
      throw new APIError("FORBIDDEN", {
        code: "SETUP_UNAVAILABLE",
        message: "This app already has an admin, or its setup is turned off",
      });
    }
  });
  const getIdentifier = (userId: string) => `admin-dashboard-setup:${userId}`;

  return {
    dashboardGetSetup: createAuthEndpoint(
      SETUP_PATH,
      { method: "GET", use: [visitor] },
      async (ctx) => {
        const { isAvailable, role } = ctx.context.setup;
        return ctx.json({ isAvailable, role: isAvailable ? role : null });
      }
    ),

    dashboardCreateSetupCode: createAuthEndpoint(
      `${SETUP_PATH}/code`,
      { method: "POST", use: [visitor, available] },
      async (ctx) => {
        const { internalAdapter, logger } = ctx.context;
        const { user, role } = ctx.context.setup;
        const identifier = getIdentifier(user.id);
        const previous = parseStoredCode(
          (await internalAdapter.findVerificationValue(identifier))?.value
        );
        if (previous && Date.now() - previous.createdAt < MINUTE) {
          throw new APIError("TOO_MANY_REQUESTS", {
            code: "SETUP_CODE_TOO_SOON",
            message:
              "A code was written to the log less than a minute ago. Use that one, or try again soon.",
          });
        }
        if (previous) {
          await internalAdapter.deleteVerificationByIdentifier(identifier);
        }
        const code = createCode();
        const stored: StoredCode = {
          hash: await hash(code),
          createdAt: Date.now(),
          attempts: 0,
        };
        await internalAdapter.createVerificationValue({
          identifier,
          value: JSON.stringify(stored),
          expiresAt: new Date(stored.createdAt + CODE_LIFETIME),
        });
        logger.warn(
          `[admin-dashboard] Code to make ${user.email} the first admin, with the role "${role}": ${code.match(/.{4}/g)!.join("-")}. It works for 15 minutes. If you did not ask for it, ignore it.`
        );
        return ctx.json({ success: true });
      }
    ),

    dashboardCompleteSetup: createAuthEndpoint(
      `${SETUP_PATH}/complete`,
      {
        method: "POST",
        use: [visitor, available],
        body: z.object({ code: z.string().min(1).max(100) }),
      },
      async (ctx) => {
        const { internalAdapter } = ctx.context;
        const { user, session, role } = ctx.context.setup;
        const identifier = getIdentifier(user.id);
        // Taking the code out makes parallel attempts wait for their turn or
        // fail, so they cannot get around the limit.
        const found =
          await internalAdapter.consumeVerificationValue(identifier);
        const stored = parseStoredCode(found?.value);
        const code = ctx.body.code.toUpperCase().replace(/[^A-Z0-9]/g, "");
        const isValid =
          stored !== null &&
          stored.attempts < MAX_ATTEMPTS &&
          stored.hash === (await hash(code));
        if (!isValid) {
          if (found && stored) {
            await internalAdapter.createVerificationValue({
              identifier,
              value: JSON.stringify({
                ...stored,
                attempts: stored.attempts + 1,
              } satisfies StoredCode),
              expiresAt: new Date(found.expiresAt),
            });
          }
          throw new APIError("BAD_REQUEST", {
            code: "INVALID_SETUP_CODE",
            message:
              !stored || stored.attempts + 1 >= MAX_ATTEMPTS
                ? "This code no longer works. Ask for a new one."
                : "This code is wrong. Use the latest one from the log.",
          });
        }

        await recorder?.start(ctx, "user.become-first-admin", async () => ({
          actor: user,
          description: {
            target: { type: "user", id: user.id, label: user.email },
            details: { role },
          },
        }));
        const { defaultRole } = getAdminOptions(ctx.context);
        const roles = parseRoleList(user.role).filter(
          (item) => item !== defaultRole
        );
        const updated = await internalAdapter.updateUser(user.id, {
          role: [...roles, role].join(","),
        });
        // Apps can keep a copy of the user in a cookie.
        await setSessionCookie(ctx, {
          session: session.session,
          user: updated ?? { ...user, role },
        });
        return ctx.json({ success: true });
      }
    ),
  };
}
