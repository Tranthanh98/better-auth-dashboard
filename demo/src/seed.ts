const USERS = 1500;
const ORGANIZATIONS = 40;
const PAYMENTS = 80;
const DAY = 24 * 60 * 60 * 1000;
const HOUR = DAY / 24;
const PREFIX = "demo-";

export const DEMO_ADMIN_ID = `${PREFIX}admin`;

const FIRST_NAMES =
  "Aisha Ben Chloe Diego Elena Farid Grace Hiro Ines Jonas Kavya Liam Mai Noah Olga Pedro Quinn Rosa Samir Tuan Uma Viktor Wei Yara Zoe".split(
    " "
  );
const LAST_NAMES =
  "Almeida Bauer Costa Dubois Evans Fischer Garcia Haddad Ito Jensen Kim Lopez Mehta Nguyen Okafor Petrov Rossi Sato Tran Weber".split(
    " "
  );
const COMPANIES =
  "Bright Cedar Delta Ember Falcon Granite Harbor Indigo Juniper Kite".split(
    " "
  );
const COMPANY_TYPES = "Labs Studio Health Robotics Foods Travel".split(" ");
const PLANS: Record<string, number> = { free: 64, pro: 28, enterprise: 8 };
const DEPARTMENTS = [
  "Engineering",
  "Product",
  "Design",
  "Sales",
  "Support",
  "Operations",
];
const TEAM_NAMES = [
  "Core",
  "Platform",
  "Product",
  "Design",
  "Support",
  "Growth",
];
const COUNTRIES: Record<string, number> = {
  US: 24,
  IN: 13,
  DE: 11,
  VN: 10,
  BR: 7,
  GB: 7,
  JP: 5,
  FR: 5,
  SG: 4,
  CA: 4,
  AU: 3,
  NG: 3,
  ES: 2,
  ID: 2,
  PL: 1,
  MX: 1,
  KR: 1,
  ZA: 1,
};
const PROVIDERS: Record<string, number> = {
  credential: 5,
  google: 4,
  github: 3,
};
const BROWSERS: Record<string, number> = {
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36": 6,
  "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1": 4,
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:145.0) Gecko/20100101 Firefox/145.0": 2,
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0": 2,
};

export interface DemoPayment {
  id: string;
  invoice: string;
  userId: string;
  userName: string;
  userEmail: string;
  plan: "pro" | "enterprise";
  amount: number;
  status: "Paid" | "Refunded" | "Failed";
  createdAt: Date;
}

export type DemoDatabase = Record<string, Record<string, unknown>[]>;

export interface SeedResult {
  db: DemoDatabase;
  payments: DemoPayment[];
}

export function createSeedData(now = Date.now()): SeedResult {
  let seed = 1;
  /** Deterministic PRNG (mulberry32) so IDs and data stay stable across reloads. */
  function random() {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  }

  function pick<T>(items: T[]): T {
    return items[Math.floor(random() * items.length)];
  }

  function pickWeighted(weights: Record<string, number>): string {
    const entries = Object.entries(weights);
    let rest = random() * entries.reduce((sum, [, weight]) => sum + weight, 0);
    return (entries.find(([, weight]) => (rest -= weight) < 0) ??
      entries[0])[0];
  }

  const today = Math.floor(now / DAY);

  /** A time on a day, mostly during working hours and never in the future. */
  function getTime(day: number) {
    const hour = 14 + (random() + random() + random() - 1.5) * 8;
    const time = day * DAY + hour * HOUR;
    return time < now ? time : now - random() * Math.max(now - today * DAY, 1);
  }

  // UTC days and Monday-start weeks, matching the analytics plugin.
  const toDate = (day: number) =>
    new Date(day * DAY).toISOString().slice(0, 10);
  const getWeek = (day: number) => Math.floor((day + 3) / 7);
  const getMonday = (week: number) => week * 7 - 3;
  const startDay = getMonday(getWeek(today) - 12);

  const metrics = new Map<string, number>([["started", startDay]]);
  function count(key: string) {
    metrics.set(key, (metrics.get(key) ?? 0) + 1);
  }

  const users: Record<string, unknown>[] = [];
  const accounts: Record<string, unknown>[] = [];
  const sessions: Record<string, unknown>[] = [];
  const twoFactors: Record<string, unknown>[] = [];
  const passkeys: Record<string, unknown>[] = [];
  const apiKeys: Record<string, unknown>[] = [];
  const activities: Record<string, unknown>[] = [];

  const adminCreatedAt = new Date(now - 380 * DAY);
  const adminUser = {
    id: DEMO_ADMIN_ID,
    name: "Alex Rivera",
    email: "admin@example.com",
    emailVerified: true,
    image: null,
    createdAt: adminCreatedAt,
    updatedAt: adminCreatedAt,
    role: "admin",
    company: "Bright Labs",
    plan: "enterprise",
    credits: 500,
    banned: false,
    banReason: null,
    banExpires: null,
    twoFactorEnabled: true,
  };
  users.push(adminUser);
  accounts.push({
    id: `${PREFIX}account-admin`,
    accountId: DEMO_ADMIN_ID,
    providerId: "credential",
    userId: DEMO_ADMIN_ID,
    password: null,
    createdAt: adminCreatedAt,
    updatedAt: adminCreatedAt,
  });
  twoFactors.push({
    id: `${PREFIX}two-factor-admin`,
    userId: DEMO_ADMIN_ID,
    secret: "demo",
    backupCodes: "demo",
    lockedUntil: null,
  });

  const supportStaff = [
    {
      id: `${PREFIX}support-1`,
      name: "Nadia Okafor",
      email: "nadia.okafor@example.com",
      twoFactorEnabled: false,
      daysAgo: 210,
    },
    {
      id: `${PREFIX}support-2`,
      name: "Owen Sato",
      email: "owen.sato@example.com",
      twoFactorEnabled: true,
      daysAgo: 155,
    },
  ];
  for (const staff of supportStaff) {
    const createdAt = new Date(now - staff.daysAgo * DAY);
    users.push({
      id: staff.id,
      name: staff.name,
      email: staff.email,
      emailVerified: true,
      image: null,
      createdAt,
      updatedAt: createdAt,
      role: "support",
      company: "Bright Labs",
      plan: "enterprise",
      credits: 250,
      banned: false,
      banReason: null,
      banExpires: null,
      twoFactorEnabled: staff.twoFactorEnabled,
    });
    accounts.push({
      id: `${PREFIX}account-${staff.id}`,
      accountId: staff.id,
      providerId: "credential",
      userId: staff.id,
      password: null,
      createdAt,
      updatedAt: createdAt,
    });
    if (staff.twoFactorEnabled) {
      twoFactors.push({
        id: `${PREFIX}two-factor-${staff.id}`,
        userId: staff.id,
        secret: "demo",
        backupCodes: "demo",
        lockedUntil: null,
      });
    }
  }

  const regularUsers: Record<string, unknown>[] = [];
  for (let index = 1; index <= USERS; index++) {
    const id = `${PREFIX}user-${index}`;
    const isFeatured = index === 1;
    const name = isFeatured
      ? "Clara Almeida"
      : `${pick(FIRST_NAMES)} ${pick(LAST_NAMES)}`;
    let signUpDay = isFeatured
      ? today - 1
      : today - Math.floor(random() ** 1.25 * 365);
    if (
      !isFeatured &&
      [0, 6].includes(new Date(signUpDay * DAY).getUTCDay()) &&
      random() < 0.5
    ) {
      signUpDay -= 2;
    }
    const createdAt = isFeatured
      ? new Date(now - 3 * HOUR)
      : new Date(getTime(signUpDay));
    const isBanned = !isFeatured && index % 75 === 0;
    const plan = isFeatured ? "pro" : pickWeighted(PLANS);
    const credits = isFeatured
      ? 120
      : plan === "enterprise"
        ? 500
        : plan === "pro"
          ? 100
          : Math.floor(random() * 25);
    const hasTwoFactor = isFeatured || index % 6 === 0;

    const userRecord: Record<string, unknown> = {
      id,
      name,
      email: `${name.toLowerCase().replace(" ", ".")}.${index}@example.com`,
      emailVerified: isFeatured ? true : random() < 0.88,
      image: null,
      createdAt,
      updatedAt: createdAt,
      role: "user",
      company: isFeatured
        ? "Bright Labs"
        : random() < 0.7
          ? `${pick(COMPANIES)} ${pick(COMPANY_TYPES)}`
          : null,
      plan,
      credits,
      banned: isBanned,
      banReason: isBanned
        ? pick(["Spam", "Abusive messages", "Payment fraud"])
        : null,
      banExpires:
        isBanned && index % 300 === 0 ? new Date(now + 3 * DAY) : null,
      twoFactorEnabled: hasTwoFactor,
    };
    users.push(userRecord);
    regularUsers.push(userRecord);

    const providerId = isFeatured ? "credential" : pickWeighted(PROVIDERS);
    accounts.push({
      id: `${PREFIX}account-${index}`,
      accountId: id,
      providerId,
      userId: id,
      password: null,
      createdAt,
      updatedAt: createdAt,
    });
    if (isFeatured || index % 9 === 0) {
      const secondary = providerId === "google" ? "github" : "google";
      accounts.push({
        id: `${PREFIX}account-${index}-linked`,
        accountId: `${id}-${secondary}`,
        providerId: secondary,
        userId: id,
        password: null,
        createdAt,
        updatedAt: createdAt,
      });
    }

    if (hasTwoFactor) {
      twoFactors.push({
        id: `${PREFIX}two-factor-${index}`,
        userId: id,
        secret: "demo",
        backupCodes: "demo",
        lockedUntil:
          !isFeatured && index % 60 === 0 ? new Date(now + DAY) : null,
      });
    }
    const addApiKey = (
      name: string,
      data: { start: string; enabled?: boolean; usedAgo?: number; endsIn?: number }
    ) =>
      apiKeys.push({
        id: `${PREFIX}api-key-${index}-${data.start}`,
        configId: "default",
        name,
        start: data.start,
        referenceId: id,
        // Not a hash, so no key can match it.
        key: `demo-${index}-${data.start}`,
        enabled: data.enabled ?? true,
        lastRequest: data.usedAgo
          ? new Date(Math.max(now - data.usedAgo, createdAt.getTime()))
          : null,
        expiresAt: data.endsIn ? new Date(now + data.endsIn) : null,
        createdAt,
        updatedAt: createdAt,
      });
    if (isFeatured) {
      addApiKey("CI pipeline", { start: "acme_x", usedAgo: 2 * HOUR });
      addApiKey("Reporting script", {
        start: "acme_q",
        usedAgo: 3 * DAY,
        endsIn: 60 * DAY,
      });
      addApiKey("Old laptop", { start: "acme_t", enabled: false });
    } else if (index % 7 === 0) {
      addApiKey("CI pipeline", { start: "acme_m", usedAgo: 5 * HOUR });
    }

    if (isFeatured) {
      passkeys.push(
        {
          id: `${PREFIX}passkey-1-a`,
          userId: id,
          name: "MacBook Pro",
          publicKey: "demo",
          credentialID: `${id}-cred-a`,
          counter: 4,
          deviceType: "multiDevice",
          backedUp: true,
          transports: "internal",
          createdAt,
        },
        {
          id: `${PREFIX}passkey-1-b`,
          userId: id,
          name: "Security key",
          publicKey: "demo",
          credentialID: `${id}-cred-b`,
          counter: 2,
          deviceType: "singleDevice",
          backedUp: false,
          transports: "usb",
          createdAt,
        }
      );
    } else if (index % 5 === 0) {
      passkeys.push({
        id: `${PREFIX}passkey-${index}`,
        userId: id,
        name: pick(["iPhone", "MacBook", "Security key", null]),
        publicKey: "demo",
        credentialID: `${id}-cred`,
        counter: 0,
        deviceType: "multiDevice",
        backedUp: random() < 0.7,
        transports: "internal",
        createdAt,
      });
    }

    const signUpWeek = getWeek(signUpDay);
    let lastDay: number | null = isFeatured ? today : null;
    for (
      let week = Math.max(signUpWeek, getWeek(startDay));
      week <= getWeek(today);
      week++
    ) {
      const age = week - signUpWeek;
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
      lastDay = Math.max(lastDay ?? -Infinity, ...days);
    }
    if (lastDay === null) continue;

    const country = isFeatured ? "US" : pickWeighted(COUNTRIES);
    count(`country:${country}`);
    const lastSeenAt = isFeatured
      ? new Date(now - 25 * 60 * 1000)
      : new Date(Math.max(getTime(lastDay), createdAt.getTime()));
    activities.push({
      id: `${PREFIX}activity-${index}`,
      userId: id,
      lastSeenAt,
      activeWeek: getWeek(lastDay),
      country,
      version: 1,
    });

    if ((isFeatured || lastDay > today - 6) && !isBanned) {
      sessions.push({
        id: `${PREFIX}session-${index}`,
        token: `${PREFIX}tok-${index}`,
        userId: id,
        createdAt: lastSeenAt,
        updatedAt: lastSeenAt,
        expiresAt: new Date(lastSeenAt.getTime() + 7 * DAY),
        ipAddress: `203.0.113.${1 + (index % 250)}`,
        userAgent: pickWeighted(BROWSERS),
        impersonatedBy: null,
      });
    }
  }

  const organizations: Record<string, unknown>[] = [];
  const members: Record<string, unknown>[] = [];
  const teams: Record<string, unknown>[] = [];
  const teamMembers: Record<string, unknown>[] = [];
  const invitations: Record<string, unknown>[] = [];

  for (let index = 0; index < ORGANIZATIONS; index++) {
    const id = `${PREFIX}org-${index}`;
    const industry = COMPANY_TYPES[Math.floor(index / COMPANIES.length)];
    const name = `${COMPANIES[index % COMPANIES.length]} ${industry}`;
    const createdAt = new Date(
      getTime(today - Math.floor(random() ** 1.5 * 200))
    );
    organizations.push({
      id,
      name,
      slug: name.toLowerCase().replace(" ", "-"),
      logo: null,
      metadata: null,
      industry,
      seats: index === 0 ? 25 : pick([5, 10, 25, 50]),
      createdAt,
    });

    const size = index === 0 ? 12 : 2 + Math.floor(random() ** 2 * 24);
    const orgUserIds: string[] = [];
    for (let i = 0; i < size; i++) {
      const userIndex = index * 35 + i;
      const userId = String(regularUsers[userIndex % regularUsers.length].id);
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
      const teamName =
        t === 0 ? "Core" : TEAM_NAMES[(index + t) % TEAM_NAMES.length];
      for (let i = 0; i < orgUserIds.length; i++) {
        if (t === 0 ? i === 0 || random() < 0.5 : random() < 0.35) {
          teamMembers.push({
            id: `${PREFIX}tm-${index}-${t}-${i}`,
            teamId,
            userId: orgUserIds[i],
            createdAt,
          });
        }
      }
      teams.push({
        id: teamId,
        name: teamName,
        organizationId: id,
        description: t === 0 ? "Default team" : `${teamName} team at ${name}`,
        createdAt,
        updatedAt: createdAt,
      });
    }

    if (index % 4 === 0) {
      invitations.push({
        id: `${PREFIX}invitation-${index}`,
        organizationId: id,
        inviterId: orgUserIds[0],
        email: `invited.${index}@example.com`,
        role: "member",
        status: "pending",
        expiresAt: new Date(now + (index % 8 === 0 ? 10 : 40) * HOUR),
        createdAt: new Date(now - 6 * HOUR),
      });
    }
  }

  const ADMIN_ACTIONS = [
    "user.ban",
    "user.unban",
    "user.set-password",
    "user.revoke-sessions",
    "user.update",
  ];
  const adminActions = Array.from({ length: 60 }, (_, index) => {
    const target = pick(regularUsers);
    const action = pick(ADMIN_ACTIONS);
    const isFailed = index % 15 === 0;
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
      actorId: adminUser.id,
      actorLabel: adminUser.email,
      targetType: "user",
      targetId: String(target.id),
      targetLabel: String(target.email),
      ipAddress: "203.0.113.10",
      userAgent: null,
      details:
        action === "user.ban" ? JSON.stringify({ reason: "Spam" }) : null,
    };
  });

  const ACCOUNT_EVENTS: [
    action: string,
    details: Record<string, string> | null,
  ][] = [
    ["sign-in", { method: "email" }],
    ["sign-in", { method: "google" }],
    ["sign-in", { method: "two-factor" }],
    ["sign-in-failed", { method: "email" }],
    ["change-password", null],
    ["enable-two-factor", null],
    ["link", { provider: "github" }],
  ];
  const accountEvents = Array.from({ length: 150 }, (_, index) => {
    const id = `${PREFIX}event-${index}`;
    const isAttack = index < 2;
    const user = index === 1 ? null : pick(regularUsers);
    const [event, details] = isAttack
      ? ACCOUNT_EVENTS[3]
      : pick(ACCOUNT_EVENTS);
    const isFailed = event === "sign-in-failed";
    const attempts = isAttack
      ? 40 + index * 85
      : isFailed
        ? 1 + Math.floor(random() * 3)
        : 1;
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
      actorId: user ? String(user.id) : null,
      actorLabel: user ? String(user.email) : null,
      targetType: user ? "user" : null,
      targetId: user ? String(user.id) : null,
      targetLabel: user ? String(user.email) : null,
      ipAddress: `198.51.100.${1 + Math.floor(random() * 250)}`,
      userAgent: null,
      details: details ? JSON.stringify(details) : null,
    };
  });

  const adminMetrics = [...metrics].map(([key, value]) => ({
    id: `${PREFIX}metric-${key}`,
    key,
    value,
  }));

  const payments: DemoPayment[] = Array.from(
    { length: PAYMENTS },
    (_, index) => {
      const user = regularUsers[index];
      const plan: "pro" | "enterprise" =
        user.plan === "enterprise" || index % 5 === 0 ? "enterprise" : "pro";
      const amount =
        plan === "enterprise" ? pick([199, 299]) : pick([29, 49, 79]);
      const status: DemoPayment["status"] =
        index === 0
          ? "Paid"
          : index % 11 === 0
            ? "Refunded"
            : index % 17 === 0
              ? "Failed"
              : "Paid";
      return {
        id: `${PREFIX}payment-${index + 1}`,
        invoice: `INV-${2080 - index}`,
        userId: String(user.id),
        userName: String(user.name),
        userEmail: String(user.email),
        plan,
        amount,
        status,
        createdAt: new Date(now - (index * 16 + 2) * HOUR),
      };
    }
  );

  const db: DemoDatabase = {
    user: users,
    account: accounts,
    session: sessions,
    verification: [],
    organization: organizations,
    member: members,
    team: teams,
    teamMember: teamMembers,
    invitation: invitations,
    twoFactor: twoFactors,
    passkey: passkeys,
    apikey: apiKeys,
    adminAuditLog: [...adminActions, ...accountEvents],
    adminMetric: adminMetrics,
    adminUserActivity: activities,
  };

  return { db, payments };
}
