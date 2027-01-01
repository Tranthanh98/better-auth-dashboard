import type { AuthContext, Where } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import * as z from "zod";
import {
  getPluginOptions,
  listUsersMiddleware,
  type createAccessMiddleware,
} from "./access.js";
import { countAttackedAccounts, countFailedActions } from "./audit-log.js";
import { countUsersByStatus, createUserFilter } from "./user-filter.js";
import { countExpiringInvitations } from "./organization-store.js";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const HISTORY_DAYS = 180;
/** Better Auth's adapters cannot group rows, so the server groups up to this many. */
const MAX_DATES = 50_000;
const MAX_SESSIONS = 10_000;
const CACHE_TIME = 5 * 60 * 1000;
/** Fast queries are not cached, so small apps always see current figures. */
const SLOW_QUERY = 500;
const SPIKE_MINIMUM = 20;
const SPIKE_FACTOR = 3;
const SPIKE_BASE_DAYS = 28;

type Model = "user" | "organization";

function startOfDay(time: number) {
  return Math.floor(time / DAY) * DAY; // Days are UTC.
}

function createCache() {
  const entries = new Map<string, { expires: number; value: Promise<any> }>();
  return <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const cached = entries.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    const start = Date.now();
    const value = load();
    entries.set(key, { expires: start + CACHE_TIME, value });
    const forget = () => {
      if (entries.get(key)?.value === value) entries.delete(key);
    };
    value.then(() => {
      if (Date.now() - start < SLOW_QUERY) forget();
    }, forget);
    return value;
  };
}

export function countBetween(
  context: AuthContext,
  model: Model,
  from: number,
  to: number
) {
  return context.adapter.count({
    model,
    where: [
      { field: "createdAt", operator: "gte", value: new Date(from) },
      { field: "createdAt", operator: "lt", value: new Date(to) },
    ],
  });
}

/** Creation times since a date, or null when there are too many to read. */
async function getCreationTimes(
  context: AuthContext,
  model: Model,
  since: number
) {
  const rows = await context.adapter.findMany<{ createdAt: Date | string }>({
    model,
    where: [{ field: "createdAt", operator: "gte", value: new Date(since) }],
    select: ["createdAt"],
    limit: MAX_DATES + 1,
  });
  if (rows.length > MAX_DATES) return null;
  return rows.map((row) => new Date(row.createdAt).getTime());
}

/** One bucket per day, or per week for long ranges. The last one ends today. */
export function createBuckets(days: number, end: number) {
  const size = (days > 31 ? 7 : 1) * DAY;
  const start = end - days * DAY;
  const buckets: { from: number; to: number }[] = [];
  for (let to = end; to > start; to -= size) {
    buckets.unshift({ from: Math.max(to - size, start), to });
  }
  return buckets;
}

async function countCreated(
  context: AuthContext,
  model: Model,
  times: number[] | null,
  days: number,
  end: number
) {
  const buckets = createBuckets(days, end);
  const previousFrom = end - 2 * days * DAY;
  const previousTo = end - days * DAY;
  const ranges = [{ from: previousFrom, to: previousTo }, ...buckets];
  let counts: number[];
  if (times) {
    counts = ranges.map(
      ({ from, to }) => times.filter((time) => time >= from && time < to).length
    );
  } else {
    counts = [];
    // A few at a time, to leave database connections for the app.
    for (let i = 0; i < ranges.length; i += 4) {
      counts.push(
        ...(await Promise.all(
          ranges
            .slice(i, i + 4)
            .map(({ from, to }) => countBetween(context, model, from, to))
        ))
      );
    }
  }
  const [previous, ...values] = counts;
  return {
    previous,
    current: values.reduce((sum, value) => sum + value, 0),
    points: buckets.map(({ from, to }, index) => ({
      from: new Date(from).toISOString(),
      to: new Date(to - DAY).toISOString(),
      count: values[index],
    })),
  };
}

/** Sign-ups by weekday, starting on Monday, and hour, in UTC. */
function createHeatmap(times: number[]) {
  const heatmap = Array.from({ length: 7 }, () =>
    new Array<number>(24).fill(0)
  );
  for (const time of times) {
    const date = new Date(time);
    heatmap[(date.getUTCDay() + 6) % 7][date.getUTCHours()]++;
  }
  return heatmap;
}

const BROWSERS: [string, RegExp][] = [
  ["Edge", /\bEdg(e|A|iOS)?\//],
  ["Opera", /\bOPR\//],
  ["Samsung Internet", /\bSamsungBrowser\//],
  ["Firefox", /\b(Firefox|FxiOS)\//],
  ["Chrome", /\b(Chrome|CriOS)\//],
  ["Safari", /\bSafari\//],
];

export function getBrowser(userAgent: string | null | undefined) {
  return (
    BROWSERS.find(([, pattern]) => pattern.test(userAgent ?? ""))?.[0] ??
    "Other"
  );
}

async function getSessions(context: AuthContext) {
  const { secondaryStorage, session } = context.options;
  if (secondaryStorage && !session?.storeSessionInDatabase) return null;
  const where: Where[] = [
    { field: "expiresAt", operator: "gt", value: new Date() },
  ];
  const [total, rows] = await Promise.all([
    context.adapter.count({ model: "session", where }),
    context.adapter.findMany<{ userAgent?: string | null }>({
      model: "session",
      where,
      select: ["userAgent"],
      limit: MAX_SESSIONS,
    }),
  ]);
  const counts = new Map<string, number>();
  for (const { userAgent } of rows) {
    const browser = getBrowser(userAgent);
    counts.set(browser, (counts.get(browser) ?? 0) + 1);
  }
  return {
    total,
    isSample: total > rows.length,
    browsers: [...counts]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
  };
}

async function getSignInMethods(context: AuthContext) {
  const ids = [
    ...new Set([
      ...(context.options.emailAndPassword?.enabled ? ["credential"] : []),
      ...context.socialProviders.map((provider) => provider.id),
    ]),
  ];
  const [total, ...counts] = await Promise.all([
    context.adapter.count({ model: "account" }),
    ...ids.map((id) =>
      context.adapter.count({
        model: "account",
        where: [{ field: "providerId", value: id }],
      })
    ),
  ]);
  const methods = ids.map((id, index) => ({ id, count: counts[index] }));
  const other = total - counts.reduce((sum, count) => sum + count, 0);
  if (other > 0) methods.push({ id: "other", count: other });
  return methods.sort((a, b) => b.count - a.count);
}

export type AttentionType =
  | "admins-without-two-factor"
  | "failed-actions"
  | "failed-sign-ins"
  | "sign-up-spike"
  | "invitations-expiring"
  | "bans-ending";

/** Compares the last 24 hours with the average day of the four weeks before. */
async function getSignUpSpike(context: AuthContext) {
  const dayAgo = Date.now() - DAY;
  const recent = await countBetween(context, "user", dayAgo, Date.now() + HOUR);
  if (recent < SPIKE_MINIMUM) return 0;
  const before = await countBetween(
    context,
    "user",
    dayAgo - SPIKE_BASE_DAYS * DAY,
    dayAgo
  );
  // A new app has no usual number yet.
  if (before < SPIKE_BASE_DAYS) return 0;
  return recent >= (before / SPIKE_BASE_DAYS) * SPIKE_FACTOR ? recent : 0;
}

export function createOverviewEndpoints(
  access: ReturnType<typeof createAccessMiddleware>,
  {
    hasAuditLog,
    hasAccountEvents,
  }: { hasAuditLog: boolean; hasAccountEvents: boolean }
) {
  const cached = createCache();

  return {
    dashboardGetOverview: createAuthEndpoint(
      "/admin-dashboard/overview",
      {
        method: "GET",
        use: [access, listUsersMiddleware],
        query: z.object({
          days: z.enum(["7", "30", "90"]).default("30").transform(Number),
        }),
      },
      async (ctx) => {
        const { context } = ctx;
        const { days } = ctx.query;
        const end = startOfDay(Date.now()) + DAY;
        const hasOrganizations =
          getPluginOptions(context, "organization") !== null;
        const getTimes = (model: Model) =>
          cached(`times:${model}`, () =>
            getCreationTimes(context, model, end - HISTORY_DAYS * DAY)
          );
        const getCreated = async (model: Model) => {
          const times = await getTimes(model);
          return cached(`created:${model}:${days}`, () =>
            countCreated(context, model, times, days, end)
          );
        };

        const [users, created, organizations, sessions, signInMethods] =
          await Promise.all([
            cached("users", () => countUsersByStatus(context)),
            getCreated("user"),
            hasOrganizations
              ? Promise.all([
                  context.adapter.count({ model: "organization" }),
                  getCreated("organization"),
                ])
              : null,
            cached("sessions", () => getSessions(context)),
            cached("sign-in-methods", () => getSignInMethods(context)),
          ]);
        const times = await getTimes("user");
        return ctx.json({
          days,
          users: { ...users, created },
          organizations: organizations && {
            total: organizations[0],
            created: organizations[1],
          },
          sessions,
          signInMethods,
          heatmap:
            times &&
            createHeatmap(times.filter((time) => time >= end - 90 * DAY)),
        });
      }
    ),

    dashboardGetAttention: createAuthEndpoint(
      "/admin-dashboard/attention",
      { method: "GET", use: [access, listUsersMiddleware] },
      async (ctx) => {
        const { context } = ctx;
        const { canViewAuditLog } = ctx.context.access;
        const countUsers = async (
          status: "admins-without-two-factor" | "bans-ending"
        ) => {
          const where = await createUserFilter(context, undefined, status);
          return where ? context.adapter.count({ model: "user", where }) : 0;
        };
        const checks: [AttentionType, Promise<number>][] = [
          [
            "admins-without-two-factor",
            cached("two-factor", () => countUsers("admins-without-two-factor")),
          ],
          [
            "failed-actions",
            hasAuditLog && canViewAuditLog
              ? countFailedActions(context, new Date(Date.now() - DAY))
              : Promise.resolve(0),
          ],
          [
            "failed-sign-ins",
            hasAccountEvents && canViewAuditLog
              ? cached("failed-sign-ins", () =>
                  countAttackedAccounts(context, new Date(Date.now() - DAY))
                )
              : Promise.resolve(0),
          ],
          ["sign-up-spike", cached("spike", () => getSignUpSpike(context))],
          [
            "invitations-expiring",
            getPluginOptions(context, "organization")
              ? cached("invitations", () => countExpiringInvitations(context))
              : Promise.resolve(0),
          ],
          ["bans-ending", cached("bans", () => countUsers("bans-ending"))],
        ];
        const items = await Promise.all(
          checks.map(async ([type, count]) => ({ type, count: await count }))
        );
        return ctx.json({ items: items.filter((item) => item.count > 0) });
      }
    ),
  };
}
