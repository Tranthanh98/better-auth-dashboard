import {
  BetterAuthError,
  type AuthContext,
  type BetterAuthPlugin,
  type User,
  type Where,
} from "better-auth";
import {
  APIError,
  createAuthEndpoint,
  createAuthMiddleware,
  getIP,
  getSessionFromCtx,
  isAPIError,
} from "better-auth/api";
import * as z from "zod";
import {
  findDashboardAdmin,
  type createAccessMiddleware,
  type DashboardAccess,
} from "./access.js";
import { exportLimits, toCsv } from "./csv.js";
import { auditActions, type AuditDescription } from "./audit-actions.js";
import type { ActionRegistry } from "./actions.js";
import type { PageRegistry } from "./pages.js";
import { findPage } from "./paging.js";

const MODEL = "adminAuditLog";
const DAY = 24 * 60 * 60 * 1000;
/** Share of recorded actions that also delete expired entries. */
const CLEANUP_RATE = 0.01;
const HOUR = 60 * 60 * 1000;
const ACCOUNT_EVENT_DAYS = 90;
/** Failed sign-ins of one account in 24 hours that need attention. */
const MANY_FAILURES = 10;
const FAILED_SIGN_IN = "account.sign-in-failed";
const MAX_FAILURE_ROWS = 1000;
/** Indexed text columns hold 255 characters on MySQL. */
const MAX_TEXT_LENGTH = 255;

export type AuditLogCategory = "admin" | "account";
export type AuditLogEntryStatus = "success" | "failed";

/** Built-in audit log action names, with open string compatibility. */
export type AuditLogActionName =
  | "user.create"
  | "user.update"
  | "user.set-role"
  | "user.ban"
  | "user.unban"
  | "user.delete"
  | "user.set-password"
  | "user.impersonate"
  | "user.stop-impersonating"
  | "user.revoke-session"
  | "user.revoke-sessions"
  | "user.disable-two-factor"
  | "user.unlock-two-factor"
  | "user.delete-passkey"
  | "user.disable-api-key"
  | "user.enable-api-key"
  | "user.delete-api-key"
  | "user.become-first-admin"
  | "user.run-action"
  | "user.export"
  | "organization.create"
  | "organization.update"
  | "organization.delete"
  | "organization.run-action"
  | "organization.update-member"
  | "organization.update-member-role"
  | "organization.remove-member"
  | "organization.invite"
  | "organization.cancel-invitation"
  | "organization.create-team"
  | "organization.update-team"
  | "organization.delete-team"
  | "organization.add-team-member"
  | "organization.remove-team-member"
  | "audit-log.export"
  | "page.run-action"
  | "page.export"
  | "account.sign-up"
  | "account.sign-in"
  | "account.sign-in-failed"
  | "account.link"
  | "account.unlink"
  | "account.delete"
  | "account.change-email"
  | "account.change-password"
  | "account.reset-password"
  | "account.enable-two-factor"
  | "account.disable-two-factor"
  | "account.add-passkey"
  | "account.delete-passkey"
  | (string & {});

/** A finalized audit log entry passed to `auditLog.onEntry`. */
export interface AuditLogHookEntry {
  id: string;
  createdAt: Date;
  lastAt: Date;
  category: AuditLogCategory;
  action: AuditLogActionName;
  status: AuditLogEntryStatus;
  errorCode: string | null;
  actorId: string | null;
  actorLabel: string | null;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  details: Record<string, unknown> | null;
  attempts: number;
}

export interface AuditLogEntryContext {
  context: AuthContext;
}

export type AuditLogEntryHandler = (
  entry: AuditLogHookEntry,
  ctx: AuditLogEntryContext
) => void | Promise<void>;

export interface AuditLogOptions {
  /**
   * Turns the log on or off, for example per environment.
   * @default true
   */
  enabled?: boolean;
  /**
   * What to do when an entry cannot be written. By default, the error is logged
   * on the server and the admin's action continues without an entry. Set to
   * `false` to reject the action instead.
   * @default true
   */
  ignoreErrors?: boolean;
  /** Days to keep entries. By default, they are kept forever. */
  retentionDays?: number;
  /**
   * Roles that can read and export the log. Users in the admin plugin's
   * `adminUserIds` always can.
   * @default ["admin"]
   */
  viewerRoles?: string[];
  /**
   * Also records what happens to user accounts: sign-ins, failed sign-ins,
   * sign-ups, and changes to passwords, emails and other ways to sign in.
   * @default false
   */
  accountEvents?: boolean | AccountEventOptions;
  /**
   * Server callback invoked after each audit log entry finishes being saved
   * (`"success"` or `"failed"`). Errors thrown here are logged and never affect
   * the underlying request.
   */
  onEntry?: AuditLogEntryHandler;
}

export interface AccountEventOptions {
  /**
   * Set to `false` to record only failed sign-ins, for apps with many users.
   * @default true
   */
  successfulSignIns?: boolean;
  /**
   * Days to keep account events. Admin actions follow `auditLog.retentionDays`.
   * @default 90
   */
  retentionDays?: number;
}

export interface AuditLogConfig {
  ignoreErrors: boolean;
  retentionDays: number | null;
  viewerRoles: string[];
  accountEvents: { successfulSignIns: boolean; retentionDays: number } | null;
  onEntry: AuditLogEntryHandler | null;
}

const CATEGORIES = ["admin", "account"] as const;
type Category = AuditLogCategory;

interface AuditLogEntry {
  id: string;
  createdAt: Date;
  /** Actions of admins, or events of user accounts. */
  category: Category;
  action: string;
  /** Stays "started" if the server stopped before the result was known. */
  status: "started" | "success" | "failed";
  errorCode?: string | null;
  actorId?: string | null;
  /** Labels are copies, so entries stay readable after a deletion. */
  actorLabel?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  targetLabel?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  details?: string | null;
  /** Failed sign-ins of an account within an hour share an entry. */
  attempts: number;
  /** Time of the latest attempt. */
  lastAt: Date;
  /** Unique. Random for entries that are never combined. */
  mergeKey: string;
}

export const auditLogSchema = {
  [MODEL]: {
    fields: {
      createdAt: { type: "date", required: true, index: true },
      category: { type: "string", required: true },
      action: { type: "string", required: true },
      status: { type: "string", required: true },
      errorCode: { type: "string", required: false },
      actorId: { type: "string", required: false, index: true },
      actorLabel: { type: "string", required: false },
      targetType: { type: "string", required: false },
      targetId: { type: "string", required: false, index: true },
      targetLabel: { type: "string", required: false },
      ipAddress: { type: "string", required: false },
      userAgent: { type: "string", required: false },
      details: { type: "string", required: false },
      attempts: { type: "number", required: true },
      lastAt: { type: "date", required: true },
      mergeKey: { type: "string", required: true, unique: true },
    },
  },
} satisfies BetterAuthPlugin["schema"];

export function resolveAuditLogOptions(
  options: boolean | AuditLogOptions | undefined
): AuditLogConfig | null {
  if (!options) return null;
  const {
    enabled = true,
    ignoreErrors = true,
    retentionDays,
    viewerRoles = ["admin"],
    accountEvents = false,
    onEntry,
  } = options === true ? {} : options;
  const events = accountEvents === true ? {} : accountEvents || null;
  for (const [name, days] of [
    ["retentionDays", retentionDays],
    ["accountEvents.retentionDays", events?.retentionDays],
  ] as const) {
    if (days !== undefined && !(Number.isFinite(days) && days > 0)) {
      throw new BetterAuthError(
        `adminPanel: auditLog.${name} must be a positive number`
      );
    }
  }
  if (
    !Array.isArray(viewerRoles) ||
    viewerRoles.some((role) => typeof role !== "string" || !role.trim())
  ) {
    throw new BetterAuthError(
      "adminPanel: auditLog.viewerRoles must be an array of role names"
    );
  }
  if (onEntry !== undefined && typeof onEntry !== "function") {
    throw new BetterAuthError(
      "adminPanel: auditLog.onEntry must be a function"
    );
  }
  if (!enabled) return null;
  return {
    ignoreErrors,
    retentionDays: retentionDays ?? null,
    viewerRoles: viewerRoles.map((role) => role.trim()),
    accountEvents: events && {
      successfulSignIns: events.successfulSignIns ?? true,
      retentionDays: events.retentionDays ?? ACCOUNT_EVENT_DAYS,
    },
    onEntry: onEntry ?? null,
  };
}

function toText(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  return String(value).slice(0, MAX_TEXT_LENGTH) || null;
}

function cleanDetails(
  details: Record<string, unknown> | undefined
): Record<string, unknown> | null {
  if (!details) return null;
  const defined = Object.entries(details).filter(
    ([, value]) => value !== undefined && value !== null
  );
  return defined.length > 0 ? Object.fromEntries(defined) : null;
}

function toDate(value: Date | string | number, fallback: Date): Date {
  if (value instanceof Date) return value;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

async function invokeOnEntry(
  onEntry: AuditLogEntryHandler,
  entry: AuditLogHookEntry,
  context: AuthContext
) {
  try {
    await onEntry(entry, { context });
  } catch (error) {
    context.logger.error(
      `[admin-dashboard] auditLog.onEntry failed for "${entry.action}"`,
      error
    );
  }
}

/** Fields that describe the action, ready to be stored. */
function toColumns({ target, details }: AuditDescription) {
  const cleaned = cleanDetails(details);
  return {
    ...(target && {
      targetType: target.type,
      targetId: toText(target.id),
      targetLabel: toText(target.label),
    }),
    ...(cleaned && {
      details: JSON.stringify(cleaned),
    }),
  };
}

function getExpiryDate(config: AuditLogConfig, category: Category) {
  const days =
    category === "admin"
      ? config.retentionDays
      : (config.accountEvents?.retentionDays ?? ACCOUNT_EVENT_DAYS);
  return days === null ? null : new Date(Date.now() - days * DAY);
}

async function deleteExpiredEntries(
  context: AuthContext,
  config: AuditLogConfig
) {
  if (Math.random() >= CLEANUP_RATE) return;
  for (const category of CATEGORIES) {
    const expiry = getExpiryDate(config, category);
    if (!expiry) continue;
    await context.adapter.deleteMany({
      model: MODEL,
      where: [
        { field: "category", value: category },
        { field: "createdAt", operator: "lt", value: expiry },
      ],
    });
  }
}

export interface AccountEvent {
  action: string;
  user: Pick<User, "id" | "email">;
  details?: Record<string, unknown>;
}

/** Columns that every new entry needs. */
function createBaseColumns(ctx: EntryContext) {
  const now = new Date();
  return {
    createdAt: now,
    lastAt: now,
    attempts: 1,
    mergeKey: crypto.randomUUID() as string,
    ...getSource(ctx),
  };
}

function getSource(ctx: EntryContext) {
  const source = ctx.request ?? ctx.headers;
  return {
    ipAddress: source ? toText(getIP(source, ctx.context.options)) : null,
    userAgent: toText(ctx.headers?.get("user-agent")),
  };
}

interface PreparedEntry {
  actor: Pick<User, "id" | "email">;
  description: AuditDescription;
}

interface EntryContext {
  context: AuthContext;
  request?: Request;
  headers?: Headers;
}

interface StartedEntry {
  id: string;
  createdAt: Date;
  lastAt: Date;
  attempts: number;
  action: string;
  actorId: string | null;
  actorLabel: string | null;
  targetType: string | null;
  targetId: string | null;
  targetLabel: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  details?: Record<string, unknown>;
  detailsJson: string | null;
}

/**
 * Writes an entry before an admin action runs and adds the result afterwards, so
 * an interrupted action still leaves a trace. Only actions by dashboard admins
 * are recorded: otherwise any visitor could fill the table.
 */
export function createAuditLogRecorder(
  config: AuditLogConfig,
  actions?: ActionRegistry,
  pages?: PageRegistry
) {
  /**
   * Entries of running requests, by their headers. Better Auth copies these for
   * each request, while the organization plugin replaces the context.
   */
  const started = new WeakMap<object, StartedEntry>();
  /** Writes the entry. The after hook adds the result of the request. */
  const start = async (
    ctx: EntryContext,
    action: string,
    /** Returns null when the action should not be recorded. */
    prepare: () => Promise<PreparedEntry | null>
  ) => {
    try {
      const prepared = await prepare();
      if (!prepared) return;
      const { actor, description } = prepared;
      const base = createBaseColumns(ctx);
      const actorLabel = toText(actor.email);
      const columns = toColumns(description);
      const entry = await ctx.context.adapter.create<
        Omit<AuditLogEntry, "id">,
        AuditLogEntry
      >({
        model: MODEL,
        data: {
          ...base,
          category: "admin",
          action,
          status: "started",
          actorId: actor.id,
          actorLabel,
          ...columns,
        },
      });
      if (ctx.headers) {
        started.set(ctx.headers, {
          id: entry.id,
          createdAt: toDate(entry.createdAt, base.createdAt),
          lastAt: toDate(entry.lastAt, base.lastAt),
          attempts: Number(entry.attempts ?? base.attempts),
          action,
          actorId: actor.id,
          actorLabel,
          targetType: columns.targetType ?? null,
          targetId: columns.targetId ?? null,
          targetLabel: columns.targetLabel ?? null,
          ipAddress: base.ipAddress,
          userAgent: base.userAgent,
          details: description.details,
          detailsJson: columns.details ?? null,
        });
      }
    } catch (error) {
      ctx.context.logger.error(
        `[admin-dashboard] Could not write "${action}" to the audit log. Check that the ${MODEL} table exists.`,
        error
      );
      if (config.ignoreErrors) return;
      throw new APIError("INTERNAL_SERVER_ERROR", {
        code: "AUDIT_LOG_UNAVAILABLE",
        message: "The action was stopped because it could not be recorded",
      });
    }
  };

  /** The caller handles errors, because users must never notice them. */
  const recordAccountEvent = async (
    ctx: EntryContext,
    { action, user, details }: AccountEvent
  ) => {
    const base = createBaseColumns(ctx);
    const actorLabel = toText(user.email);
    const cleanedDetails = cleanDetails(details);
    const created = await ctx.context.adapter.create<
      Omit<AuditLogEntry, "id">,
      AuditLogEntry
    >({
      model: MODEL,
      data: {
        ...base,
        category: "account",
        action,
        status: "success",
        actorId: user.id,
        actorLabel,
        ...toColumns({
          target: { type: "user", id: user.id, label: user.email },
          details: cleanedDetails ?? undefined,
        }),
      },
    });
    if (config.onEntry) {
      await invokeOnEntry(
        config.onEntry,
        {
          id: created.id,
          createdAt: toDate(created.createdAt, base.createdAt),
          lastAt: toDate(created.lastAt, base.lastAt),
          category: "account",
          action,
          status: "success",
          errorCode: null,
          actorId: user.id,
          actorLabel,
          targetType: "user",
          targetId: toText(user.id),
          targetLabel: actorLabel,
          ipAddress: base.ipAddress,
          userAgent: base.userAgent,
          details: cleanedDetails,
          attempts: Number(created.attempts ?? base.attempts),
        },
        ctx.context
      );
    }
    await deleteExpiredEntries(ctx.context, config);
  };

  /**
   * Adds an attempt to the entry of this hour. All unknown accounts share one,
   * so nobody can fill the table by trying many addresses.
   */
  const recordFailedSignIn = async (
    ctx: EntryContext,
    {
      user,
      method,
      errorCode,
    }: { user: AccountEvent["user"] | null; method: string; errorCode?: string }
  ) => {
    const { context } = ctx;
    const base = createBaseColumns(ctx);
    const hour = Math.floor(base.createdAt.getTime() / HOUR);
    const mergeKey = `sign-in-failed:${hour}:${user?.id ?? "unknown"}`;
    const normalizedErrorCode = toText(errorCode);
    const cleanedDetails = cleanDetails({ method });
    const latest = {
      lastAt: base.lastAt,
      errorCode: normalizedErrorCode,
      ipAddress: base.ipAddress,
      userAgent: base.userAgent,
      ...toColumns({ details: cleanedDetails ?? undefined }),
    };
    const addAttempt = () =>
      context.adapter.incrementOne<AuditLogEntry>({
        model: MODEL,
        where: [{ field: "mergeKey", value: mergeKey }],
        increment: { attempts: 1 },
        set: latest,
      });
    const actorLabel = toText(user?.email);
    let saved = await addAttempt();
    if (!saved) {
      const data: Omit<AuditLogEntry, "id"> = {
        ...base,
        ...latest,
        mergeKey,
        category: "account",
        action: FAILED_SIGN_IN,
        status: "failed",
        actorId: user?.id ?? null,
        actorLabel,
        ...(user &&
          toColumns({
            target: { type: "user", id: user.id, label: user.email },
          })),
      };
      try {
        saved = await context.adapter.create<
          Omit<AuditLogEntry, "id">,
          AuditLogEntry
        >({
          model: MODEL,
          data,
        });
      } catch (error) {
        // Adapters report duplicates in different ways, so retry the increment.
        saved = await addAttempt();
        if (!saved) throw error;
      }
    }
    if (config.onEntry) {
      await invokeOnEntry(
        config.onEntry,
        {
          id: saved.id,
          createdAt: toDate(saved.createdAt, base.createdAt),
          lastAt: toDate(saved.lastAt, base.lastAt),
          category: "account",
          action: FAILED_SIGN_IN,
          status: "failed",
          errorCode: normalizedErrorCode,
          actorId: saved.actorId ?? null,
          actorLabel: saved.actorLabel ?? null,
          targetType: saved.targetType ?? null,
          targetId: saved.targetId ?? null,
          targetLabel: saved.targetLabel ?? null,
          ipAddress: base.ipAddress,
          userAgent: base.userAgent,
          details: cleanedDetails,
          attempts: Number(saved.attempts ?? 1),
        },
        context
      );
    }
    await deleteExpiredEntries(context, config);
  };

  const createMiddleware = (path: string) =>
    createAuthMiddleware(async (ctx) => {
      // The endpoint repeats this check and reports the problem to the caller.
      const session = await getSessionFromCtx(ctx, {
        disableCookieCache: true,
      }).catch(() => null);
      if (!session) return;
      const { impersonatedBy } = session.session as {
        impersonatedBy?: string | null;
      };
      const { name, describe, isByImpersonator } = auditActions[path];
      await start(ctx, name, async () => {
        const admin = await findDashboardAdmin(
          ctx.context,
          isByImpersonator && impersonatedBy ? impersonatedBy : session.user.id
        );
        if (!admin) return null;
        const description = await describe({
          context: ctx.context,
          body: ctx.body && typeof ctx.body === "object" ? ctx.body : {},
          query: ctx.query ?? {},
          sessionUser: session.user,
          actorRoles: admin.roles,
          actorIsAdminById: admin.isAdminById,
          actions,
          pages,
        });
        if (impersonatedBy && !isByImpersonator) {
          description.details = { ...description.details, impersonatedBy };
        }
        return { actor: admin.user, description };
      });
    });

  const after = createAuthMiddleware(async (ctx) => {
    const entry = ctx.headers && started.get(ctx.headers);
    if (!ctx.headers || !entry) return;
    started.delete(ctx.headers);
    const result = ctx.context.returned;
    const error = isAPIError(result) ? result : null;
    let completed: AuditLogHookEntry | null = null;
    // The action is done, so a failure here must not change its response.
    try {
      const describeResult = auditActions[ctx.path]?.describeResult;
      const resultDescription = error ? null : describeResult?.(result);
      const mergedDetails = resultDescription?.details
        ? { ...entry.details, ...resultDescription.details }
        : entry.details;
      const mergedResult =
        resultDescription &&
        (resultDescription.details
          ? { ...resultDescription, details: mergedDetails }
          : resultDescription);
      const errorCode = error
        ? (toText(error.body?.code) ?? toText(error.status))
        : null;
      const resultColumns =
        !error && mergedResult ? toColumns(mergedResult) : undefined;
      const update = error
        ? {
            status: "failed",
            errorCode,
          }
        : {
            status: "success",
            ...resultColumns,
          };
      const updated = await ctx.context.adapter.update({
        model: MODEL,
        where: [{ field: "id", value: entry.id }],
        update,
      });
      if (updated) {
        completed = {
          id: entry.id,
          createdAt: entry.createdAt,
          lastAt: entry.lastAt,
          category: "admin",
          action: entry.action,
          status: error ? "failed" : "success",
          errorCode,
          actorId: entry.actorId,
          actorLabel: entry.actorLabel,
          targetType:
            resultColumns?.targetType !== undefined
              ? resultColumns.targetType
              : entry.targetType,
          targetId:
            resultColumns?.targetType !== undefined
              ? (resultColumns.targetId ?? null)
              : entry.targetId,
          targetLabel:
            resultColumns?.targetType !== undefined
              ? (resultColumns.targetLabel ?? null)
              : entry.targetLabel,
          ipAddress: entry.ipAddress,
          userAgent: entry.userAgent,
          details:
            resultColumns?.details !== undefined
              ? parseDetails(resultColumns.details)
              : parseDetails(entry.detailsJson),
          attempts: entry.attempts,
        };
      }
    } catch (err) {
      ctx.context.logger.error(
        `[admin-dashboard] Could not complete the audit log entry for "${entry.action}".`,
        err
      );
    }
    if (completed && config.onEntry) {
      await ctx.context.runInBackgroundOrAwait(
        invokeOnEntry(config.onEntry, completed, ctx.context)
      );
    }
    if (completed) {
      try {
        await deleteExpiredEntries(ctx.context, config);
      } catch (err) {
        ctx.context.logger.error(
          "[admin-dashboard] Could not clean up expired audit log entries.",
          err
        );
      }
    }
  });

  return {
    /** Must run before the middleware that can refuse the action. */
    createMiddleware,
    start,
    recordAccountEvent,
    recordFailedSignIn,
    hooks: { after: [{ matcher: () => true, handler: after }] },
  };
}

export type AuditLogRecorder = ReturnType<typeof createAuditLogRecorder>;

const filters = {
  category: z.enum(CATEGORIES).default("admin"),
  search: z.string().trim().max(200).optional(),
  action: z.string().max(100).optional(),
  status: z.enum(["started", "success", "failed"]).optional(),
  actorId: z.string().max(MAX_TEXT_LENGTH).optional(),
  targetId: z.string().max(MAX_TEXT_LENGTH).optional(),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
};
type Filters = z.infer<z.ZodObject<typeof filters>>;

function createFilter(
  { search, from, to, ...equal }: Filters,
  config: AuditLogConfig
) {
  const where: Where[] = [];
  for (const [field, value] of Object.entries(equal)) {
    if (value) where.push({ field, value });
  }
  const expiry = getExpiryDate(config, equal.category);
  const start = expiry && (!from || expiry > from) ? expiry : from;
  if (start) where.push({ field: "createdAt", operator: "gte", value: start });
  if (to) where.push({ field: "createdAt", operator: "lte", value: to });
  if (search) {
    for (const field of ["actorLabel", "targetLabel"]) {
      where.push({
        field,
        value: search,
        operator: "contains",
        connector: "OR",
        mode: "insensitive",
      });
    }
  }
  return where;
}

function parseDetails(details: string | null | undefined) {
  try {
    return details ? (JSON.parse(details) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const CSV_COLUMNS = [
  "createdAt",
  "category",
  "action",
  "status",
  "errorCode",
  "actorId",
  "actorLabel",
  "targetType",
  "targetId",
  "targetLabel",
  "ipAddress",
  "userAgent",
  "details",
  "attempts",
  "lastAt",
] as const satisfies (keyof AuditLogEntry)[];

const viewerMiddleware = createAuthMiddleware(async (ctx) => {
  const { access } = ctx.context as unknown as { access?: DashboardAccess };
  if (!access?.canViewAuditLog) {
    throw new APIError("FORBIDDEN", {
      code: "AUDIT_LOG_DENIED",
      message: "Your role cannot view the audit log",
    });
  }
});

export function createAuditLogEndpoints(
  access: ReturnType<typeof createAccessMiddleware>,
  config: AuditLogConfig
) {
  const use = [access, viewerMiddleware];

  return {
    dashboardListAuditLog: createAuthEndpoint(
      "/admin-dashboard/audit-log",
      {
        method: "GET",
        use,
        query: z.object({
          ...filters,
          limit: z.coerce.number().int().min(1).max(100).default(20),
          offset: z.coerce.number().int().min(0).default(0),
        }),
      },
      async (ctx) => {
        const { limit, offset, ...query } = ctx.query;
        const where = createFilter(query, config);
        const [entries, total] = await Promise.all([
          findPage<AuditLogEntry>(ctx.context, {
            model: MODEL,
            where,
            limit,
            offset,
            sortBy: { field: "createdAt", direction: "desc" },
          }),
          ctx.context.adapter.count({ model: MODEL, where }),
        ]);
        return ctx.json({
          entries: entries.map(({ mergeKey: _, ...entry }) => ({
            ...entry,
            details: parseDetails(entry.details),
          })),
          total,
          limit,
          offset,
        });
      }
    ),

    dashboardExportAuditLog: createAuthEndpoint(
      "/admin-dashboard/audit-log/export",
      { method: "GET", use, query: z.object(filters) },
      async (ctx) => {
        const maxRows = exportLimits.maxRows;
        const entries = await ctx.context.adapter.findMany<AuditLogEntry>({
          model: MODEL,
          where: createFilter(ctx.query, config),
          limit: maxRows + 1,
          sortBy: { field: "createdAt", direction: "desc" },
        });
        const rows = entries
          .slice(0, maxRows)
          .map((entry) => CSV_COLUMNS.map((column) => entry[column]));
        return ctx.json({
          csv: toCsv(CSV_COLUMNS, rows),
          rows: rows.length,
          /** True when only the newest rows are included. */
          isTruncated: entries.length > maxRows,
        });
      }
    ),
  };
}

export function countFailedActions(context: AuthContext, since: Date) {
  return context.adapter
    .count({
      model: MODEL,
      where: [
        { field: "category", value: "admin" },
        { field: "status", value: "failed" },
        { field: "createdAt", operator: "gte", value: since },
      ],
    })
    .catch((error) => {
      // The Audit Log page reports a missing table; the home page still works.
      context.logger.error("adminPanel: could not read the audit log", error);
      return 0;
    });
}

/** Users with many failed sign-ins, which may be an attack. */
export async function countAttackedAccounts(context: AuthContext, since: Date) {
  const rows = await context.adapter
    .findMany<AuditLogEntry>({
      model: MODEL,
      where: [
        { field: "action", value: FAILED_SIGN_IN },
        { field: "createdAt", operator: "gte", value: since },
      ],
      sortBy: { field: "attempts", direction: "desc" },
      limit: MAX_FAILURE_ROWS,
    })
    .catch((error) => {
      context.logger.error("adminPanel: could not read the audit log", error);
      return [];
    });
  const attempts = new Map<string, number>();
  for (const row of rows) {
    if (!row.targetId) continue;
    attempts.set(
      row.targetId,
      (attempts.get(row.targetId) ?? 0) + row.attempts
    );
  }
  return [...attempts.values()].filter((count) => count >= MANY_FAILURES)
    .length;
}
