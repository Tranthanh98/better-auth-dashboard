import {
  BetterAuthError,
  type AuthContext,
  type BetterAuthOptions,
  type BetterAuthPlugin,
} from "better-auth";
import { APIError, createAuthEndpoint, getIP } from "better-auth/api";
import * as z from "zod";
import { listUsersMiddleware, type createAccessMiddleware } from "./access.js";
import { countBetween, createBuckets } from "./overview.js";

const METRIC = "adminMetric";
const ACTIVITY = "adminUserActivity";
const DAY = 24 * 60 * 60 * 1000;
const LOOKUP_TIMEOUT = 1000;
const MAX_ATTEMPTS = 5;
const ACTIVE_WEEKS = 12;
const RETENTION_WEEKS = 8;
const MAX_COUNTRIES = 300;
/** The counter that holds the first day of collection. */
const STARTED = "started";

export interface AnalyticsOptions {
  /**
   * Turns collection on or off, for example per environment.
   * @default true
   */
  enabled?: boolean;
  /**
   * Request header with a two-letter country code, set by your CDN:
   * `cf-ipcountry` on Cloudflare or `x-vercel-ip-country` on Vercel. Only use a
   * header that visitors cannot send themselves.
   */
  countryHeader?: string;
  /**
   * Finds the two-letter country code of an IP address, for example with a
   * GeoIP database on your server. The address is not stored.
   */
  getCountry?: (
    ip: string
  ) => string | null | undefined | Promise<string | null | undefined>;
}

export type AnalyticsConfig = Omit<AnalyticsOptions, "enabled">;

/** Counters, because Better Auth's adapters cannot group rows. */
interface Metric {
  key: string;
  value: number;
}

interface Activity {
  userId: string;
  lastSeenAt: Date;
  /** Number of the latest week, see `getWeek`. */
  activeWeek: number;
  country?: string | null;
  /** Goes up with every change, so parallel requests cannot count twice. */
  version: number;
}

export const analyticsSchema = {
  [METRIC]: {
    fields: {
      key: { type: "string", required: true, unique: true },
      value: { type: "number", required: true },
    },
  },
  [ACTIVITY]: {
    fields: {
      userId: { type: "string", required: true, unique: true },
      lastSeenAt: { type: "date", required: true },
      activeWeek: { type: "number", required: true },
      country: { type: "string", required: false },
      version: { type: "number", required: true },
    },
  },
} satisfies BetterAuthPlugin["schema"];

export function resolveAnalyticsOptions(
  options: boolean | AnalyticsOptions | undefined
): AnalyticsConfig | null {
  if (!options) return null;
  const { enabled = true, countryHeader, getCountry } =
    options === true ? {} : options;
  const fail = (message: string) => {
    throw new BetterAuthError(`adminDashboard: ${message}`);
  };
  if (countryHeader !== undefined && getCountry !== undefined) {
    fail("set analytics.countryHeader or analytics.getCountry, not both");
  }
  if (
    countryHeader !== undefined &&
    !/^[a-z0-9-]+$/i.test(String(countryHeader))
  ) {
    fail("analytics.countryHeader must be a header name");
  }
  if (getCountry !== undefined && typeof getCountry !== "function") {
    fail("analytics.getCountry must be a function");
  }
  return enabled ? { countryHeader, getCountry } : null;
}

export function hasCountrySource(config: AnalyticsConfig) {
  return Boolean(config.countryHeader || config.getCountry);
}

/** Days since 1970 in UTC. */
function getDay(time: number) {
  return Math.floor(time / DAY);
}

/** Weeks since the Monday before 1970, in UTC. */
function getWeek(time: number) {
  return Math.floor((getDay(time) + 3) / 7);
}

function getWeekStart(week: number) {
  return (week * 7 - 3) * DAY;
}

function toDate(time: number) {
  return new Date(time).toISOString().slice(0, 10);
}

const keys = {
  signIn: (day: number) => `sign-in:${toDate(day * DAY)}`,
  active: (week: number) => `active:${toDate(getWeekStart(week))}`,
  /** Users who signed up in a week and were active some weeks later. */
  retained: (week: number, later: number) =>
    `retained:${toDate(getWeekStart(week))}:${later}`,
  countryPrefix: "country:",
};

function increaseExisting(context: AuthContext, key: string, by: number) {
  return context.adapter.incrementOne<Metric>({
    model: METRIC,
    where: [{ field: "key", value: key }],
    increment: { value: by },
  });
}

/** Creates a row. Returns false if a parallel request was faster. */
async function createUnless<T extends Record<string, any>>(
  context: AuthContext,
  model: string,
  data: T,
  exists: () => Promise<unknown>
) {
  try {
    await context.adapter.create<T>({ model, data });
    return true;
  } catch (error) {
    // Adapters report duplicates in different ways, so look instead.
    if (await exists()) return false;
    throw error;
  }
}

async function increase(context: AuthContext, key: string) {
  if (await increaseExisting(context, key, 1)) return;
  const isCreated = await createUnless<Metric>(
    context,
    METRIC,
    { key, value: 1 },
    () => increaseExisting(context, key, 1)
  );
  if (isCreated) await rememberStart(context);
}

/** Runs only when a counter is new, which is at most a few times a day. */
async function rememberStart(context: AuthContext) {
  const find = () =>
    context.adapter.findOne<Metric>({
      model: METRIC,
      where: [{ field: "key", value: STARTED }],
    });
  if (await find()) return;
  await createUnless<Metric>(
    context,
    METRIC,
    { key: STARTED, value: getDay(Date.now()) },
    find
  );
}

function findActivity(context: AuthContext, userId: string) {
  return context.adapter.findOne<Activity>({
    model: ACTIVITY,
    where: [{ field: "userId", value: userId }],
  });
}

/**
 * Saves that a user is active now and returns what was known before, or null
 * for the first time. Each change is seen by exactly one request.
 */
async function updateActivity(
  context: AuthContext,
  userId: string,
  country: string | null
): Promise<Activity | null> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const lastSeenAt = new Date();
    const activeWeek = getWeek(lastSeenAt.getTime());
    const previous = await findActivity(context, userId);
    if (!previous) {
      const isCreated = await createUnless<Activity>(
        context,
        ACTIVITY,
        { userId, lastSeenAt, activeWeek, country, version: 1 },
        () => findActivity(context, userId)
      );
      if (isCreated) return null;
      continue;
    }
    const updated = await context.adapter.incrementOne<Activity>({
      model: ACTIVITY,
      where: [
        { field: "userId", value: userId },
        { field: "version", value: previous.version },
      ],
      increment: { version: 1 },
      set: { lastSeenAt, activeWeek, ...(country && { country }) },
    });
    if (updated) return previous;
  }
  throw new Error("Too many requests by the same user at once");
}

async function recordActivity(
  context: AuthContext,
  userId: string,
  country: string | null
) {
  const week = getWeek(Date.now());
  const previous = await updateActivity(context, userId, country);
  if (country && country !== previous?.country) {
    await increase(context, keys.countryPrefix + country);
    if (previous?.country) {
      await increaseExisting(context, keys.countryPrefix + previous.country, -1);
    }
  }
  if (previous && previous.activeWeek >= week) return;
  await increase(context, keys.active(week));
  const user = await context.adapter.findOne<{ createdAt: Date | string }>({
    model: "user",
    where: [{ field: "id", value: userId }],
    select: ["createdAt"],
  });
  if (!user) return;
  const signUpWeek = getWeek(new Date(user.createdAt).getTime());
  const later = week - signUpWeek;
  if (later >= 1 && later <= RETENTION_WEEKS) {
    await increase(context, keys.retained(signUpWeek, later));
  }
}

async function removeUser(context: AuthContext, userId: string) {
  const activity = await findActivity(context, userId);
  if (!activity) return;
  await context.adapter.delete({
    model: ACTIVITY,
    where: [{ field: "userId", value: userId }],
  });
  if (activity.country) {
    await increaseExisting(context, keys.countryPrefix + activity.country, -1);
  }
}

/** Cloudflare sends XX for an unknown country and T1 for Tor. */
function toCountryCode(value: unknown) {
  if (typeof value !== "string") return null;
  const code = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) && code !== "XX" ? code : null;
}

interface RequestContext {
  request?: Request;
  headers?: Headers;
  context: AuthContext;
}

async function findCountry(
  { countryHeader, getCountry }: AnalyticsConfig,
  ctx: RequestContext | null
) {
  const source = ctx?.request ?? ctx?.headers;
  if (!ctx || !source) return null;
  if (countryHeader) {
    const headers = source instanceof Headers ? source : source.headers;
    return toCountryCode(headers.get(countryHeader));
  }
  const ip = getCountry && getIP(source, ctx.context.options);
  if (!ip) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("getCountry took over 1 second")),
        LOOKUP_TIMEOUT
      );
    });
    return toCountryCode(await Promise.race([getCountry(ip), timeout]));
  } catch (error) {
    ctx.context.logger.error(
      "[admin-dashboard] analytics.getCountry failed.",
      error
    );
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Counts sign-ins and activity. A failure never affects the user's request. */
export function createAnalyticsHooks(
  config: AnalyticsConfig,
  initContext: AuthContext
) {
  const run = async (
    ctx: RequestContext | null,
    task: (context: AuthContext) => Promise<unknown>
  ) => {
    const context = ctx?.context ?? initContext;
    const promise = (async () => {
      try {
        await task(context);
      } catch (error) {
        context.logger.error(
          `[admin-dashboard] Could not record analytics. Check that the ${METRIC} and ${ACTIVITY} tables exist.`,
          error
        );
      }
    })();
    await context.runInBackgroundOrAwait(promise);
  };
  const onSession = (isNew: boolean) => async (session: any, ctx: any) => {
    // Updates of several sessions pass a number.
    const userId: unknown = session?.userId;
    if (!userId || session.impersonatedBy) return;
    await run(ctx, async (context) => {
      const country = await findCountry(config, ctx);
      await Promise.all([
        isNew && increase(context, keys.signIn(getDay(Date.now()))),
        recordActivity(context, String(userId), country),
      ]);
    });
  };

  return {
    session: {
      create: { after: onSession(true) },
      update: { after: onSession(false) },
    },
    user: {
      delete: {
        after: async (user: any, ctx: any) => {
          await run(ctx, (context) => removeUser(context, String(user.id)));
        },
      },
    },
  } satisfies BetterAuthOptions["databaseHooks"];
}

/** When users were last active. Empty if that cannot be read. */
export async function getLastActivity(context: AuthContext, userIds: string[]) {
  const rows =
    userIds.length === 0
      ? []
      : await context.adapter
          .findMany<Activity>({
            model: ACTIVITY,
            where: [{ field: "userId", operator: "in", value: userIds }],
            limit: userIds.length,
          })
          .catch((error) => {
            context.logger.error(
              "[admin-dashboard] Could not read when users were last active.",
              error
            );
            return [];
          });
  return new Map(
    rows.map(({ userId, lastSeenAt, country }) => [
      String(userId),
      { lastSeenAt, country: country ?? null },
    ])
  );
}

async function readCounters(context: AuthContext, names: string[]) {
  const rows = await context.adapter.findMany<Metric>({
    model: METRIC,
    where: [{ field: "key", operator: "in", value: names }],
    limit: names.length,
  });
  const values = new Map(rows.map((row) => [row.key, row.value]));
  return (name: string) => values.get(name) ?? 0;
}

/** Figures are null for times before collection began. */
async function getSignIns(
  context: AuthContext,
  days: number,
  startedDay: number
) {
  const end = getDay(Date.now()) + 1;
  const range = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, index) => from + index);
  const read = await readCounters(
    context,
    range(end - 2 * days, end).map(keys.signIn)
  );
  const count = (from: number, to: number) =>
    range(from, to).reduce((sum, day) => sum + read(keys.signIn(day)), 0);
  return {
    current: count(end - days, end),
    previous:
      startedDay <= end - 2 * days ? count(end - 2 * days, end - days) : null,
    points: createBuckets(days, end * DAY).map(({ from, to }) => ({
      from: new Date(from).toISOString(),
      to: new Date(to - DAY).toISOString(),
      count: to / DAY > startedDay ? count(from / DAY, to / DAY) : null,
    })),
  };
}

async function getActiveUsers(context: AuthContext, startedDay: number) {
  const current = getWeek(Date.now());
  const weeks = Array.from(
    { length: ACTIVE_WEEKS },
    (_, index) => current - ACTIVE_WEEKS + 1 + index
  );
  const read = await readCounters(context, weeks.map(keys.active));
  return weeks.map((week) => ({
    from: new Date(getWeekStart(week)).toISOString(),
    to: new Date(getWeekStart(week + 1) - DAY).toISOString(),
    count:
      getWeekStart(week + 1) / DAY > startedDay ? read(keys.active(week)) : null,
  }));
}

/** Only full weeks, of users who signed up after collection began. */
async function getRetention(context: AuthContext, startedDay: number) {
  const current = getWeek(Date.now());
  const weeks = Array.from(
    { length: RETENTION_WEEKS },
    (_, index) => current - RETENTION_WEEKS - 1 + index
  )
    .filter((week) => getWeekStart(week) / DAY >= startedDay)
    .map((week) => ({
      week,
      later: Array.from({ length: current - week - 1 }, (_, i) => i + 1),
    }));
  if (weeks.length === 0) return [];
  const [read, users] = await Promise.all([
    readCounters(
      context,
      weeks.flatMap(({ week, later }) =>
        later.map((number) => keys.retained(week, number))
      )
    ),
    Promise.all(
      weeks.map(({ week }) =>
        countBetween(context, "user", getWeekStart(week), getWeekStart(week + 1))
      )
    ),
  ]);
  return weeks.map(({ week, later }, index) => ({
    from: new Date(getWeekStart(week)).toISOString(),
    users: users[index],
    /** Deleted users stay in the counters, so a share could pass 100%. */
    active: later.map((number) =>
      Math.min(read(keys.retained(week, number)), users[index])
    ),
  }));
}

async function getCountries(context: AuthContext) {
  const rows = await context.adapter.findMany<Metric>({
    model: METRIC,
    where: [
      { field: "key", operator: "starts_with", value: keys.countryPrefix },
    ],
    limit: MAX_COUNTRIES,
  });
  return rows
    .filter((row) => row.value > 0)
    .map((row) => ({
      code: row.key.slice(keys.countryPrefix.length),
      count: row.value,
    }))
    .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code));
}

export function createAnalyticsEndpoints(
  access: ReturnType<typeof createAccessMiddleware>,
  config: AnalyticsConfig
) {
  return {
    dashboardGetAnalytics: createAuthEndpoint(
      "/admin-dashboard/analytics",
      {
        method: "GET",
        use: [access, listUsersMiddleware],
        query: z.object({
          days: z.enum(["7", "30", "90"]).default("30").transform(Number),
        }),
      },
      async (ctx) => {
        const { context } = ctx;
        try {
          const read = await readCounters(context, [STARTED]);
          const startedDay = read(STARTED) || null;
          // Nothing recorded yet: every day is before the start.
          const start = startedDay ?? Infinity;
          const [signIns, activeUsers, retention, countries] =
            await Promise.all([
              getSignIns(context, ctx.query.days, start),
              getActiveUsers(context, start),
              getRetention(context, start),
              hasCountrySource(config) ? getCountries(context) : null,
            ]);
          return ctx.json({
            startedAt: startedDay && new Date(startedDay * DAY).toISOString(),
            signIns,
            activeUsers,
            retention,
            countries,
          });
        } catch (error) {
          context.logger.error(
            "[admin-dashboard] Could not read analytics.",
            error
          );
          throw new APIError("INTERNAL_SERVER_ERROR", {
            code: "ANALYTICS_UNAVAILABLE",
            message: `Could not read analytics. Check that the ${METRIC} and ${ACTIVITY} tables exist.`,
          });
        }
      }
    ),
  };
}
