import type { User } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import type { AccountEvent, AuditLogRecorder } from "./audit-log.js";
import type {
  FinishedRequest,
  RequestContext,
  RequestListener,
} from "./request-tracker.js";

type Person = Pick<User, "id" | "email">;

/** Names of sign-in methods whose path does not say it. */
const METHODS: Record<string, string> = {
  "/verify-email": "email",
  "/email-otp/verify-email": "email-otp",
  "/magic-link/verify": "magic-link",
  "/phone-number/verify": "phone-number",
  "/passkey/verify-authentication": "passkey",
};

function getMethod({ path = "", params, body }: RequestContext): string {
  if (path.startsWith("/two-factor/")) return "two-factor";
  if (path === "/sign-in/social") return String(body?.provider);
  // The routes are "/callback/:id" and "/oauth2/callback/:providerId".
  const provider = params?.providerId ?? params?.id;
  if (path.includes("/callback/") && provider) return String(provider);
  return METHODS[path] ?? path.replace(/^\/(sign-(in|up)\/)?/, "");
}

const findByField = (field: string) => (ctx: RequestContext) => {
  const value: unknown = ctx.body?.[field];
  return typeof value === "string"
    ? ctx.context.adapter.findOne<Person>({
        model: "user",
        where: [
          {
            field,
            value: field === "phoneNumber" ? value : value.toLowerCase(),
          },
        ],
      })
    : null;
};

/** After the password step, a signed cookie points to the user. */
async function findTwoFactorUser(ctx: RequestContext) {
  const { context } = ctx;
  // Signed-in users enter a code to set two-factor authentication up.
  if (context.session) return undefined;
  const { name } = context.createAuthCookie("two_factor");
  const { getSignedCookie } = ctx as unknown as {
    getSignedCookie: (
      name: string,
      secret: string
    ) => Promise<string | null | false>;
  };
  const identifier = await getSignedCookie(name, context.secret);
  const found =
    identifier &&
    (await context.internalAdapter.findVerificationValue(identifier));
  return found
    ? await context.internalAdapter.findUserById(found.value)
    : undefined;
}

/**
 * Finds whose sign-in failed: null for an account that does not exist, and
 * undefined when the attempt should not be recorded.
 */
const FAILED_SIGN_INS: Record<
  string,
  (
    ctx: RequestContext
  ) => Promise<Person | null | undefined> | Person | null | undefined
> = {
  "/sign-in/email": findByField("email"),
  "/sign-in/email-otp": findByField("email"),
  "/sign-in/username": findByField("username"),
  "/sign-in/phone-number": findByField("phoneNumber"),
  "/two-factor/verify-totp": findTwoFactorUser,
  "/two-factor/verify-otp": findTwoFactorUser,
  "/two-factor/verify-backup-code": findTwoFactorUser,
};

/** Refusals that are about the account or the code, besides status 401. */
const FAILURE_CODES = new Set([
  "BANNED_USER",
  "EMAIL_NOT_VERIFIED",
  "PHONE_NUMBER_NOT_VERIFIED",
  "INVALID_OTP",
  "OTP_EXPIRED",
  "TOO_MANY_ATTEMPTS",
  "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE",
  "ACCOUNT_TEMPORARILY_LOCKED",
]);

const PASSWORD_CHANGES = ["/change-password", "/set-password"];
const RESET_PATH = "/reset-password";
const PASSWORD_RESETS: Record<string, ReturnType<typeof findByField>> = {
  "/email-otp/reset-password": findByField("email"),
  "/phone-number/reset-password": findByField("phoneNumber"),
};
const EMAIL_CHANGES = ["/change-email", "/email-otp/change-email"];

/** The token was already verified by the endpoint. */
function readEmailToken(token: unknown) {
  try {
    const [, payload] = String(token).split(".");
    const text = atob(payload.replaceAll("-", "+").replaceAll("_", "/"));
    return JSON.parse(text) as { email?: string; updateTo?: string };
  } catch {
    return {};
  }
}

export function createAccountEventListener(
  recorder: AuditLogRecorder,
  { successfulSignIns }: { successfulSignIns: boolean }
) {
  /** Users of password reset links, which stop working once they are used. */
  const resetUserIds = new WeakMap<object, string>();

  async function getEvents(
    ctx: RequestContext,
    { changes, signIn, error }: FinishedRequest
  ): Promise<AccountEvent[]> {
    const { context, path = "" } = ctx;
    const events: AccountEvent[] = [];
    const add = (
      action: string,
      user: Person | null | undefined,
      details?: AccountEvent["details"]
    ) => {
      if (user) events.push({ action: `account.${action}`, user, details });
    };
    const current = context.session?.user as
      | (User & { twoFactorEnabled?: boolean | null })
      | undefined;
    const findUser = async (id: string) =>
      current?.id === id ? current : context.internalAdapter.findUserById(id);
    const { createdUser, updatedUser, deletedUser } = changes;

    if (createdUser) {
      add("sign-up", createdUser, { method: getMethod(ctx) });
    } else {
      if (signIn && successfulSignIns) {
        add("sign-in", await findUser(signIn.userId), {
          method: getMethod(ctx),
        });
      }
      for (const { providerId, userId } of changes.createdAccounts) {
        if (providerId === "credential") continue;
        add("link", await findUser(userId), { provider: providerId });
      }
    }
    if (path === "/unlink-account") {
      for (const { providerId } of changes.deletedAccounts) {
        add("unlink", current, { provider: providerId });
      }
    }
    if (deletedUser && path.startsWith("/delete-user")) {
      add("delete", deletedUser);
    }
    if (updatedUser && EMAIL_CHANGES.includes(path)) {
      if (current && current.email !== updatedUser.email) {
        add("change-email", updatedUser, {
          fromEmail: current.email,
          toEmail: updatedUser.email,
        });
      }
    }
    if (updatedUser && path === "/verify-email") {
      const { email, updateTo } = readEmailToken(ctx.query?.token);
      if (updateTo && updateTo === updatedUser.email) {
        add("change-email", updatedUser, {
          fromEmail: email,
          toEmail: updateTo,
        });
      }
    }
    if (error) return events;

    if (PASSWORD_CHANGES.includes(path)) add("change-password", current);
    if (path === RESET_PATH) {
      const userId = ctx.headers && resetUserIds.get(ctx.headers);
      if (userId) add("reset-password", await findUser(userId));
    }
    if (Object.hasOwn(PASSWORD_RESETS, path)) {
      add("reset-password", await PASSWORD_RESETS[path](ctx));
    }
    if (path === "/two-factor/disable") add("disable-two-factor", current);
    if (
      path.startsWith("/two-factor/") &&
      (updatedUser as typeof current)?.twoFactorEnabled
    ) {
      add("enable-two-factor", updatedUser);
    }
    if (path === "/passkey/verify-registration") {
      // Apps can let people add a passkey before they have a session.
      const { returned } = context as { returned?: { userId?: string } };
      const userId = returned?.userId;
      add("add-passkey", userId ? await findUser(userId) : current);
    }
    if (path === "/passkey/delete-passkey") add("delete-passkey", current);
    return events;
  }

  async function record(ctx: RequestContext, request: FinishedRequest) {
    const { path = "" } = ctx;
    const { error } = request;
    const events = await getEvents(ctx, request);
    const impersonatedBy = (
      ctx.context.session?.session as
        | { impersonatedBy?: string | null }
        | undefined
    )?.impersonatedBy;
    for (const { action, user, details } of events) {
      await recorder.recordAccountEvent(ctx, {
        action,
        user,
        details: { ...details, impersonatedBy },
      });
    }
    if (
      error &&
      Object.hasOwn(FAILED_SIGN_INS, path) &&
      (error.status === 401 || FAILURE_CODES.has(error.code ?? ""))
    ) {
      const user = await FAILED_SIGN_INS[path](ctx);
      if (user === undefined) return;
      await recorder.recordFailedSignIn(ctx, {
        user,
        method: getMethod(ctx),
        errorCode: error.code,
      });
    }
  }

  const listener: RequestListener = {
    async onFinished(ctx, request) {
      // Actions of admins have their own entries.
      if (!ctx.path || ctx.path.startsWith("/admin")) return;
      const { context } = ctx;
      await context.runInBackgroundOrAwait(
        record(ctx, request).catch((error) => {
          context.logger.error(
            "[admin-dashboard] Could not write an account event to the audit log. Check that its table is up to date.",
            error
          );
        })
      );
    },
  };

  /** Remembers whose password a reset link changes. */
  const beforeReset = createAuthMiddleware(async (ctx) => {
    const token = ctx.body?.token || ctx.query?.token;
    if (typeof token !== "string" || !ctx.headers) return;
    const found = await ctx.context.internalAdapter
      .findVerificationValue(`reset-password:${token}`)
      .catch(() => null);
    if (found) resetUserIds.set(ctx.headers, found.value);
  });

  return {
    listener,
    hooks: {
      before: [
        {
          matcher: (ctx: { path?: string }) => ctx.path === RESET_PATH,
          handler: beforeReset,
        },
      ],
    },
  };
}
