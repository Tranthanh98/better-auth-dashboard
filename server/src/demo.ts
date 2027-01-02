// Fills a local database with a few thousand made-up users and three months of
// activity, so every chart has something to show. Running it again replaces the
// demo data. Never run it against a real database.
import "dotenv/config";
import { createHash } from "node:crypto";
import { eq, like } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { auth } from "./auth.js";
import { databaseUrl, db, pool, schema } from "./db/index.js";

if (!["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("The demo script only runs against a local database");
}

const PASSWORD = "demo-password";
const USERS = 3000;
const ORGANIZATIONS = 60;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = DAY / 24;
/** Every ID starts with this, so a new run can find the old data. */
const PREFIX = "demo-";
/** Rows per insert; PostgreSQL limits the values in one query. */
const BATCH_SIZE = 500;

const FIRST_NAMES = "Aisha Ben Chloe Diego Elena Farid Grace Hiro Ines Jonas Kavya Liam Mai Noah Olga Pedro Quinn Rosa Samir Tuan Uma Viktor Wei Yara Zoe".split(" ");
const LAST_NAMES = "Almeida Bauer Costa Dubois Evans Fischer Garcia Haddad Ito Jensen Kim Lopez Mehta Nguyen Okafor Petrov Rossi Sato Tran Weber".split(" ");
const COMPANIES = "Bright Cedar Delta Ember Falcon Granite Harbor Indigo Juniper Kite".split(" ");
const COMPANY_TYPES = "Labs Studio Health Robotics Foods Travel".split(" ");
const PLANS = { free: 65, pro: 28, enterprise: 7 };
const DEPARTMENTS = ["Engineering", "Product", "Design", "Sales", "Support", "Operations"];
const TEAM_NAMES = ["Core", "Platform", "Product", "Design", "Support", "Growth"];
/** How common each value is, compared with the others. */
const COUNTRIES = { US: 24, IN: 13, DE: 11, VN: 10, BR: 7, GB: 7, JP: 5, FR: 5, SG: 4, CA: 4, AU: 3, NG: 3, ES: 2, ID: 2, PL: 1, MX: 1, KR: 1, ZA: 1 };
const PROVIDERS = { credential: 5, google: 4, github: 3 };
const BROWSERS = {
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36": 6,
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1": 4,
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0": 2,
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0": 2,
};

let seed = 1;
/** Like Math.random(), but the same on every run (mulberry32). */
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
  return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
}

function pick<T>(items: T[]) {
  return items[Math.floor(random() * items.length)];
}

function pickWeighted(weights: Record<string, number>) {
  const entries = Object.entries(weights);
  let rest = random() * entries.reduce((sum, [, weight]) => sum + weight, 0);
  return (entries.find(([, weight]) => (rest -= weight) < 0) ?? entries[0])[0];
}

const now = Date.now();
const today = Math.floor(now / DAY);

/** A time on a day, mostly during working hours and never in the future. */
function getTime(day: number) {
  const hour = 14 + (random() + random() + random() - 1.5) * 8;
  const time = day * DAY + hour * HOUR;
  return time < now ? time : now - random() * (now - today * DAY);
}

// Days and weeks as the analytics of the plugin count them: in UTC, with weeks
// that start on Monday.
const toDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
const getWeek = (day: number) => Math.floor((day + 3) / 7);
const getMonday = (week: number) => week * 7 - 3;
/** A Monday, so the first week is complete. */
const startDay = getMonday(getWeek(today) - 12);

const metrics = new Map<string, number>([["started", startDay]]);
function count(key: string) {
  metrics.set(key, (metrics.get(key) ?? 0) + 1);
}

const users: (typeof schema.user.$inferInsert)[] = [];
const accounts: (typeof schema.account.$inferInsert)[] = [];
const sessions: (typeof schema.session.$inferInsert)[] = [];
const twoFactors: (typeof schema.twoFactor.$inferInsert)[] = [];
const passkeys: (typeof schema.passkey.$inferInsert)[] = [];
const apiKeys: (typeof schema.apikey.$inferInsert)[] = [];
const activities: (typeof schema.adminUserActivity.$inferInsert)[] = [];

const passwordHash = await (await auth.$context).password.hash(PASSWORD);

for (let index = 1; index <= USERS; index++) {
  const id = `${PREFIX}user-${index}`;
  const name = `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
  // More sign-ups recently, and fewer at weekends.
  let signUpDay = today - Math.floor(random() ** 1.25 * 365);
  if ([0, 6].includes(new Date(signUpDay * DAY).getUTCDay()) && random() < 0.5) {
    signUpDay -= 2;
  }
  const createdAt = new Date(getTime(signUpDay));
  const isBanned = index % 75 === 0;
  const plan = pickWeighted(PLANS);
  users.push({
    id,
    name,
    email: `${name.toLowerCase().replace(" ", ".")}.${index}@example.com`,
    emailVerified: random() < 0.88,
    createdAt,
    updatedAt: createdAt,
    role: "user",
    company: random() < 0.7 ? `${pick(COMPANIES)} ${pick(COMPANY_TYPES)}` : null,
    plan,
    credits: plan === "enterprise" ? 500 : plan === "pro" ? 100 : Math.floor(random() * 25),
    banned: isBanned,
    ...(isBanned && {
      banReason: pick(["Spam", "Abusive messages", "Payment fraud"]),
      // Some bans end soon, which the home page mentions.
      banExpires: index % 600 === 0 ? new Date(now + 3 * DAY) : null,
    }),
  });

  const providerId = pickWeighted(PROVIDERS);
  accounts.push({
    id: `${PREFIX}account-${index}`,
    accountId: id,
    providerId,
    userId: id,
    password: providerId === "credential" ? passwordHash : null,
    createdAt,
    updatedAt: createdAt,
  });

  if (index % 6 === 0) {
    users[index - 1].twoFactorEnabled = true;
    twoFactors.push({
      id: `${PREFIX}two-factor-${index}`,
      userId: id,
      // Not real, so nobody can pass the second step.
      secret: "demo",
      backupCodes: "demo",
      lockedUntil: index % 60 === 0 ? new Date(now + DAY) : null,
    });
  }
  if (index % 7 === 0) {
    apiKeys.push({
      id: `${PREFIX}api-key-${index}`,
      name: "CI pipeline",
      start: "acme_x",
      referenceId: id,
      // Not a hash, so no key can match it.
      key: `demo-${index}`,
      enabled: index % 21 !== 0,
      lastRequest:
        index % 2 === 0
          ? new Date(Math.max(now - 3 * HOUR, createdAt.getTime()))
          : null,
      createdAt,
      updatedAt: createdAt,
    });
  }
  if (index % 5 === 0) {
    passkeys.push({
      id: `${PREFIX}passkey-${index}`,
      userId: id,
      name: pick(["iPhone", "MacBook", "Security key", null]),
      publicKey: "demo",
      credentialID: id,
      counter: 0,
      deviceType: "multiDevice",
      backedUp: random() < 0.7,
      createdAt,
    });
  }

  const signUpWeek = getWeek(signUpDay);
  let lastDay: number | null = null;
  for (
    let week = Math.max(signUpWeek, getWeek(startDay));
    week <= getWeek(today);
    week++
  ) {
    const age = week - signUpWeek;
    // Fewer users come back as time passes.
    if (age > 0 && random() > 0.2 + 0.4 / age ** 0.7) continue;
    const first = Math.max(getMonday(week), signUpDay);
    const last = Math.min(getMonday(week) + 6, today);
    const days = age === 0 ? [signUpDay] : [];
    for (let i = random() * 3; i > 0; i--) {
      days.push(first + Math.floor(random() * (last - first + 1)));
    }
    for (const day of days) count(`sign-in:${toDate(day)}`);
    count(`active:${toDate(getMonday(week))}`);
    if (age >= 1 && age <= 8) {
      count(`retained:${toDate(getMonday(signUpWeek))}:${age}`);
    }
    lastDay = Math.max(...days);
  }
  if (lastDay === null) continue;

  const country = pickWeighted(COUNTRIES);
  count(`country:${country}`);
  const lastSeenAt = new Date(Math.max(getTime(lastDay), createdAt.getTime()));
  activities.push({
    id: `${PREFIX}activity-${index}`,
    userId: id,
    lastSeenAt,
    activeWeek: getWeek(lastDay),
    country,
    version: 1,
  });
  // Sessions last 7 days.
  if (lastDay > today - 6 && !isBanned) {
    sessions.push({
      id: `${PREFIX}session-${index}`,
      token: `${PREFIX}${crypto.randomUUID()}`,
      userId: id,
      createdAt: lastSeenAt,
      updatedAt: lastSeenAt,
      expiresAt: new Date(lastSeenAt.getTime() + 7 * DAY),
      ipAddress: `203.0.113.${1 + (index % 250)}`,
      userAgent: pickWeighted(BROWSERS),
    });
  }
}

const organizations: (typeof schema.organization.$inferInsert)[] = [];
const members: (typeof schema.member.$inferInsert)[] = [];
const teams: (typeof schema.team.$inferInsert)[] = [];
const teamMembers: (typeof schema.teamMember.$inferInsert)[] = [];
const invitations: (typeof schema.invitation.$inferInsert)[] = [];
for (let index = 0; index < ORGANIZATIONS; index++) {
  const id = `${PREFIX}organization-${index}`;
  const industry = COMPANY_TYPES[Math.floor(index / COMPANIES.length)];
  const name = `${COMPANIES[index % COMPANIES.length]} ${industry}`;
  const createdAt = new Date(getTime(today - Math.floor(random() ** 1.5 * 200)));
  organizations.push({
    id,
    name,
    slug: `${PREFIX}${name.toLowerCase().replace(" ", "-")}`,
    industry,
    seats: pick([5, 10, 25, 50]),
    createdAt,
  });
  const size = 1 + Math.floor(random() ** 2 * 30);
  const orgUserIds: string[] = [];
  for (let i = 0; i < size; i++) {
    const userId = users[index * 40 + i].id;
    orgUserIds.push(userId);
    members.push({
      id: `${PREFIX}member-${index}-${i}`,
      organizationId: id,
      userId,
      role: i === 0 ? "owner" : random() < 0.15 ? "admin" : "member",
      department: random() < 0.8 ? pick(DEPARTMENTS) : null,
      createdAt,
    });
  }
  const teamCount = 1 + (index % 4);
  for (let t = 0; t < teamCount; t++) {
    const teamId = `${PREFIX}team-${index}-${t}`;
    const teamName = t === 0 ? name : TEAM_NAMES[(index + t) % TEAM_NAMES.length];
    let countInTeam = 0;
    for (let i = 0; i < orgUserIds.length; i++) {
      if (t === 0 ? i === 0 || random() < 0.5 : random() < 0.35) {
        const userId = orgUserIds[i];
        teamMembers.push({
          id: `${PREFIX}tm-${index}-${t}-${i}`,
          teamId,
          userId,
          membershipKey: createHash("sha256")
            .update(JSON.stringify([teamId, userId]))
            .digest("base64url"),
          createdAt,
        });
        countInTeam++;
      }
    }
    teams.push({
      id: teamId,
      name: teamName,
      organizationId: id,
      memberCount: countInTeam,
      description: t === 0 ? "Default team" : `${teamName} team at ${name}`,
      createdAt,
      updatedAt: createdAt,
    });
  }
  if (index % 5 === 0) {
    invitations.push({
      id: `${PREFIX}invitation-${index}`,
      organizationId: id,
      inviterId: users[index * 40].id,
      email: `invited.${index}@example.com`,
      status: "pending",
      // Half of them expire within a day, which the home page mentions.
      expiresAt: new Date(now + (index % 10 === 0 ? 10 : 40) * HOUR),
      createdAt: new Date(now - 6 * HOUR),
    });
  }
}

const [admin] = await db
  .select()
  .from(schema.user)
  .where(eq(schema.user.email, "admin@example.com"));
if (!admin) {
  throw new Error('No admin found. Run "pnpm server:setup" first');
}
const ACTIONS = ["user.ban", "user.unban", "user.set-password", "user.revoke-sessions", "user.update"];
const adminActions = Array.from({ length: 80 }, (_, index) => {
  const target = pick(users);
  const action = pick(ACTIONS);
  const isFailed = index % 20 === 0;
  const id = `${PREFIX}log-${index}`;
  const createdAt = new Date(now - (index * 7 + random() * 6) * HOUR);
  return {
    id,
    createdAt,
    lastAt: createdAt,
    attempts: 1,
    mergeKey: id,
    category: "admin",
    action,
    status: isFailed ? "failed" : "success",
    errorCode: isFailed ? "USER_NOT_FOUND" : null,
    actorId: admin.id,
    actorLabel: admin.email,
    targetType: "user",
    targetId: target.id,
    targetLabel: target.email,
    ipAddress: "203.0.113.10",
    details: action === "user.ban" ? JSON.stringify({ reason: "Spam" }) : null,
  };
});
const EVENTS: [action: string, details: Record<string, string> | null][] = [
  ["sign-in", { method: "email" }],
  ["sign-in", { method: "google" }],
  ["sign-in", { method: "two-factor" }],
  ["sign-in-failed", { method: "email" }],
  ["change-password", null],
  ["enable-two-factor", null],
  ["link", { provider: "github" }],
];
const accountEvents = Array.from({ length: 200 }, (_, index) => {
  const id = `${PREFIX}event-${index}`;
  // The first entries show an attack on one account and on unknown ones.
  const isAttack = index < 2;
  const user = index === 1 ? null : pick(users);
  const [event, details] = isAttack ? EVENTS[3] : pick(EVENTS);
  const isFailed = event === "sign-in-failed";
  const attempts = isAttack ? 40 + index * 85 : isFailed ? 1 + Math.floor(random() * 3) : 1;
  const createdAt = new Date(now - (1 + index * 2 + random()) * HOUR);
  return {
    id,
    createdAt,
    lastAt: new Date(createdAt.getTime() + (attempts - 1) * 20_000),
    attempts,
    mergeKey: id,
    category: "account",
    action: `account.${event}`,
    status: isFailed ? "failed" : "success",
    errorCode: isFailed ? "INVALID_EMAIL_OR_PASSWORD" : null,
    actorId: user?.id,
    actorLabel: user?.email,
    targetType: user && "user",
    targetId: user?.id,
    targetLabel: user?.email,
    ipAddress: `198.51.100.${1 + Math.floor(random() * 250)}`,
    details: details && JSON.stringify(details),
  };
});

await db.transaction(async (tx) => {
  const insert = async <T extends PgTable>(
    table: T,
    rows: T["$inferInsert"][]
  ) => {
    for (let i = 0; i < rows.length; i += BATCH_SIZE) {
      await tx.insert(table).values(rows.slice(i, i + BATCH_SIZE));
    }
  };
  // Related rows are deleted with their user or organization.
  await tx.delete(schema.organization).where(like(schema.organization.id, `${PREFIX}%`));
  await tx.delete(schema.user).where(like(schema.user.id, `${PREFIX}%`));
  await tx.delete(schema.adminAuditLog).where(like(schema.adminAuditLog.id, `${PREFIX}%`));
  await tx.delete(schema.apikey).where(like(schema.apikey.id, `${PREFIX}%`));
  // Totals cannot be told apart, so all analytics start again.
  await tx.delete(schema.adminUserActivity);
  await tx.delete(schema.adminMetric);

  await insert(schema.user, users);
  await insert(schema.account, accounts);
  await insert(schema.session, sessions);
  await insert(schema.twoFactor, twoFactors);
  await insert(schema.passkey, passkeys);
  await insert(schema.apikey, apiKeys);
  await insert(schema.organization, organizations);
  await insert(schema.member, members);
  await insert(schema.team, teams);
  await insert(schema.teamMember, teamMembers);
  await insert(schema.invitation, invitations);
  await insert(schema.adminUserActivity, activities);
  await insert(
    schema.adminMetric,
    [...metrics].map(([key, value]) => ({ id: `${PREFIX}${key}`, key, value }))
  );
  await insert(schema.adminAuditLog, [...adminActions, ...accountEvents]);
});

console.log(
  `Added ${users.length} users and ${organizations.length} organizations. Sign in as admin@example.com with password "${PASSWORD}"`
);
await pool.end();
