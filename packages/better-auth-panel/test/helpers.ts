import { randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { betterAuth, type BetterAuthOptions } from "better-auth";
import { getMigrations } from "better-auth/db/migration";
import { admin, organization } from "better-auth/plugins";
import mysql from "mysql2/promise";
import pg from "pg";
import { onTestFinished } from "vitest";
import { adminPanel, type AdminPanelOptions } from "../src/plugin/index.js";

export const ORIGIN = "http://localhost:3000";

type OrganizationConfig = NonNullable<Parameters<typeof organization>[0]>;
type AdminConfig = NonNullable<Parameters<typeof admin>[0]>;

interface SetupOptions {
  admin?: AdminConfig;
  organization?: OrganizationConfig | false;
  dashboard?: AdminPanelOptions;
  session?: BetterAuthOptions["session"];
  plugins?: BetterAuthOptions["plugins"];
  /** Plugins after the dashboard. */
  lastPlugins?: BetterAuthOptions["plugins"];
  secondaryStorage?: BetterAuthOptions["secondaryStorage"];
  /** Extra fields sent when setup signs up initial users. */
  signUpData?: Record<string, unknown>;
  /** Extra fields sent when setup creates the initial organization. */
  organizationData?: Record<string, unknown>;
  /** Other options of Better Auth. */
  auth?: Partial<BetterAuthOptions>;
}

export interface TestResponse {
  status: number;
  body: any;
}

export interface TestUser {
  id: string;
  email: string;
  cookie: string;
}

type Value = string | number | boolean | Date | null;

/**
 * Tests use in-memory SQLite, or the PostgreSQL or MySQL server in
 * TEST_DATABASE_URL. Each app gets its own database there: Better Auth's
 * migrations inspect all schemas, so tests that share a database would affect
 * each other. Queries use "?" and double-quoted identifiers in all of them.
 */
async function openDatabase() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const db = new Database(":memory:");
    onTestFinished(() => void db.close());
    const toSqlite = (value: Value) =>
      typeof value === "boolean"
        ? Number(value)
        : value instanceof Date
          ? value.toISOString()
          : value;
    return {
      database: db as BetterAuthOptions["database"],
      query: async (sql: string, ...params: Value[]) => {
        const statement = db.prepare(sql);
        const values = params.map(toSqlite);
        if (statement.reader) return statement.all(...values) as any[];
        statement.run(...values);
        return [];
      },
    };
  }

  const name = `test_${randomUUID().replaceAll("-", "")}`;
  const databaseUrl = new URL(url);
  databaseUrl.pathname = `/${name}`;

  if (databaseUrl.protocol === "mysql:") {
    const runAsServer = async (sql: string) => {
      const connection = await mysql.createConnection(url);
      await connection.query(sql).finally(() => connection.end());
    };
    await runAsServer(`create database ${name}`);
    const options = {
      uri: databaseUrl.href,
      timezone: "Z",
      connectionLimit: 4,
    };
    const pool = mysql.createPool(options);
    // Double-quoted identifiers need a separate connection with ANSI_QUOTES.
    const connection = await mysql.createConnection(options);
    await connection.query(
      "set session sql_mode = concat(@@sql_mode, ',ANSI_QUOTES')"
    );
    onTestFinished(async () => {
      await Promise.all([pool.end(), connection.end()]);
      await runAsServer(`drop database ${name}`);
    });
    return {
      database: pool as BetterAuthOptions["database"],
      query: async (sql: string, ...params: Value[]) =>
        (await connection.query(sql, params))[0] as any[],
    };
  }

  const runAsServer = async (sql: string) => {
    const client = new pg.Client(url);
    await client.connect();
    await client.query(sql).finally(() => client.end());
  };
  await runAsServer(`create database ${name}`);
  const pool = new pg.Pool({ connectionString: databaseUrl.href, max: 4 });
  onTestFinished(async () => {
    await pool.end();
    await runAsServer(`drop database ${name}`);
  });
  return {
    database: pool as BetterAuthOptions["database"],
    query: async (sql: string, ...params: Value[]) => {
      let index = 0;
      const text = sql.replace(/\?/g, () => `$${++index}`);
      return (await pool.query(text, params)).rows as any[];
    },
  };
}

/** Like a browser: the last value of a cookie wins, and an empty one deletes it. */
function toCookieHeader(setCookies: string[]) {
  const cookies = new Map<string, string>();
  for (const setCookie of setCookies) {
    const pair = setCookie.split(";")[0];
    const separator = pair.indexOf("=");
    cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
  return [...cookies]
    .filter(([, value]) => value)
    .map((cookie) => cookie.join("="))
    .join("; ");
}

/** An app with a system admin and an organization the admin does not belong to. */
export async function setup(options: SetupOptions = {}) {
  const { database, query } = await openDatabase();
  const plugins: any[] = [admin(options.admin)];
  if (options.organization !== false) {
    plugins.push(organization(options.organization));
  }
  plugins.push(
    ...(options.plugins ?? []),
    adminPanel(options.dashboard),
    ...(options.lastPlugins ?? [])
  );

  const config = {
    baseURL: ORIGIN,
    secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
    database,
    ...options.auth,
    emailAndPassword: { enabled: true, ...options.auth?.emailAndPassword },
    rateLimit: { enabled: false },
    session: options.session,
    secondaryStorage: options.secondaryStorage,
    // Better Auth turns this check off in test environments. Keep it as in production.
    advanced: { disableOriginCheck: false, ...options.auth?.advanced },
    plugins,
  } satisfies BetterAuthOptions;
  await (await getMigrations(config)).runMigrations();
  const auth = betterAuth(config);

  async function request(
    method: "GET" | "POST",
    path: string,
    init: {
      user?: TestUser;
      data?: Record<string, any>;
      origin?: string;
      headers?: Record<string, string>;
    } = {}
  ): Promise<TestResponse & { cookie: string }> {
    const url = new URL(`${ORIGIN}/api/auth${path}`);
    if (method === "GET") {
      for (const [key, value] of Object.entries(init.data ?? {})) {
        url.searchParams.set(key, String(value));
      }
    }
    const response = await auth.handler(
      new Request(url, {
        method,
        headers: {
          origin: init.origin ?? ORIGIN,
          ...(method === "POST" ? { "content-type": "application/json" } : {}),
          ...(init.user ? { cookie: init.user.cookie } : {}),
          ...init.headers,
        },
        body: method === "POST" ? JSON.stringify(init.data ?? {}) : undefined,
      })
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text ? JSON.parse(text) : null,
      cookie: toCookieHeader(response.headers.getSetCookie()),
    };
  }

  async function signUp(
    name: string,
    role = "user",
    extra: Record<string, unknown> = {}
  ): Promise<TestUser> {
    const email = `${name}@example.com`;
    const response = await request("POST", "/sign-up/email", {
      data: {
        email,
        password: "password-123",
        name,
        ...options.signUpData,
        ...extra,
      },
    });
    if (response.status !== 200) {
      throw new Error(`Sign up failed: ${JSON.stringify(response.body)}`);
    }
    const id = response.body.user.id as string;
    await query('update "user" set role = ? where id = ?', role, id);
    return { id, email, cookie: response.cookie };
  }

  async function createOrganization(
    owner: TestUser,
    name: string,
    extra: Record<string, unknown> = {}
  ) {
    const response = await request("POST", "/organization/create", {
      user: owner,
      data: {
        name,
        slug: name.toLowerCase(),
        ...options.organizationData,
        ...extra,
      },
    });
    if (response.status !== 200) {
      throw new Error(`Create failed: ${JSON.stringify(response.body)}`);
    }
    return response.body as { id: string; name: string; slug: string };
  }

  async function addMember(
    organizationId: string,
    userId: string,
    role = "member"
  ) {
    const id = randomUUID(); // MySQL IDs have at most 36 characters.
    await query(
      'insert into member (id, "organizationId", "userId", role, "createdAt") values (?, ?, ?, ?, ?)',
      id,
      organizationId,
      userId,
      role,
      new Date()
    );
    return id;
  }

  async function addInvitation(
    id: string,
    organizationId: string,
    inviterId: string
  ) {
    await query(
      `insert into invitation (id, "organizationId", email, role, status, "expiresAt", "createdAt", "inviterId")
       values (?, ?, 'x@example.com', 'member', 'pending', ?, ?, ?)`,
      id,
      organizationId,
      new Date(Date.now() + 86_400_000),
      new Date(),
      inviterId
    );
  }

  async function memberId(organizationId: string, userId: string) {
    const [row] = await query(
      'select id from member where "organizationId" = ? and "userId" = ?',
      organizationId,
      userId
    );
    return row.id as string;
  }

  const systemAdmin = await signUp("admin", "admin");
  const owner = await signUp("owner");
  const org =
    options.organization === false
      ? { id: "none", name: "", slug: "" }
      : await createOrganization(owner, "Acme");

  return {
    query,
    request,
    signUp,
    createOrganization,
    addMember,
    addInvitation,
    memberId,
    admin: systemAdmin,
    owner,
    org,
    get: (path: string, user?: TestUser, data?: Record<string, any>) =>
      request("GET", `/admin-dashboard${path}`, { user, data }),
    post: (path: string, user?: TestUser, data?: Record<string, any>) =>
      request("POST", `/admin-dashboard${path}`, { user, data }),
  };
}
