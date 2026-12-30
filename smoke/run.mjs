// Packs better-auth-admin like npm does, installs it in small Next.js, Hono,
// Express and Cloudflare Workers apps, and checks the dashboard over HTTP. Run it with "pnpm test:smoke".
// Pass app names to test only those: "node smoke/run.mjs hono".
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import pg from "pg";

const SERVER_URL =
  process.env.SMOKE_DATABASE_URL ||
  "postgres://postgres:postgres@localhost:5432/postgres";
const PORTS = { next: 4201, hono: 4202, express: 4203, workers: 4204 };

const root = fileURLToPath(new URL(".", import.meta.url));
const packageDir = join(root, "../packages/express-adapter");
const exec = promisify(execFile);

const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(PORTS);
for (const name of names) assert(PORTS[name], `Unknown app "${name}"`);

async function runSql(sql) {
  const client = new pg.Client(SERVER_URL);
  await client.connect();
  await client.query(sql).finally(() => client.end());
}

async function run(command, args, options) {
  try {
    await exec(command, args, { maxBuffer: 50_000_000, ...options });
  } catch (error) {
    throw new Error(`${command} ${args.join(" ")}\n${error.stdout}\n${error.stderr}`);
  }
}

async function createTables(dir, databaseUrl) {
  const require = createRequire(join(dir, "package.json"));
  const load = (id) => import(pathToFileURL(require.resolve(id)).href);
  const { getMigrations } = await load("better-auth/db/migration");
  const { admin, organization } = await load("better-auth/plugins");
  const { adminDashboard } = await load("better-auth-admin/plugin");
  const database = new pg.Pool({ connectionString: databaseUrl });
  try {
    const plugins = [admin(), organization(), adminDashboard({ auditLog: true, analytics: true })];
    await (await getMigrations({ database, plugins })).runMigrations();
  } finally {
    await database.end();
  }
}

/** Starts the app in its own process group, so its child processes stop too. */
function start(dir, env) {
  let output = "";
  const child = spawn("npm", ["start"], { cwd: dir, env, detached: true });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on("data", (chunk) => (output += chunk));
  }
  const exited = new Promise((resolve) => child.once("close", resolve));
  return {
    output: () => output,
    hasExited: () => child.exitCode !== null || child.signalCode !== null,
    async stop() {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // Already stopped.
      }
      await exited;
    },
  };
}

async function waitUntilReady(url, server) {
  for (let i = 0; i < 60; i++) {
    if (server.hasExited()) break;
    const response = await fetch(url).catch(() => null);
    if (response?.ok) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`The app did not start:\n${server.output()}`);
}

/** The code for the first admin only appears in the output of the app. */
async function waitForCode(server) {
  for (let i = 0; i < 20; i++) {
    const code = server.output().match(/(?:[A-Z2-9]{4}-){3}[A-Z2-9]{4}/)?.[0];
    if (code) return code;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("The log has no code for the first admin");
}

async function check(origin, server) {
  const api = `${origin}/api/auth`;
  const get = (path, cookie = "") => fetch(api + path, { headers: { cookie } });
  const post = (path, body, cookie = "") =>
    fetch(api + path, {
      method: "POST",
      headers: { "content-type": "application/json", origin, cookie },
      body: JSON.stringify(body),
    });
  const signUp = async (name) => {
    const response = await post("/sign-up/email", {
      name,
      email: `${name}@example.com`,
      password: "smoke-password",
    });
    assert.equal(response.status, 200, `sign up ${name}`);
    const { user } = await response.json();
    const cookies = response.headers.getSetCookie();
    return {
      id: user.id,
      cookie: cookies.map((cookie) => cookie.split(";")[0]).join("; "),
    };
  };

  // The page and its assets are served, also for links to a page inside the UI.
  const page = await get("/dashboard/users/1");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy"), /frame-ancestors 'none'/);
  const html = await page.text();
  for (const pattern of [/src="([^"]+\.js)"/, /href="([^"]+\.css)"/]) {
    const asset = await fetch(origin + html.match(pattern)[1]);
    assert.equal(asset.status, 200);
    assert((await asset.text()).length > 1000);
  }

  const { cookie: admin } = await signUp("admin");
  const { id: ownerId, cookie: owner } = await signUp("owner");
  assert.equal((await post("/admin-dashboard/setup/code", {}, admin)).status, 200);
  const code = await waitForCode(server);
  const setup = await post("/admin-dashboard/setup/complete", { code }, admin);
  assert.equal(setup.status, 200, "become the first admin");

  const session = await (await get("/admin-dashboard/session", admin)).json();
  assert.deepEqual(session.actions, { hasUser: true, hasOrganization: false });
  const actionsRes = await (
    await get(`/admin-dashboard/user/actions?userId=${encodeURIComponent(ownerId)}`, admin)
  ).json();
  assert.deepEqual(actionsRes.actions.map((a) => a.id), ["ping"]);
  const actionBody = {
    userId: ownerId,
    action: "ping",
    input: { note: "hello" },
    runId: randomUUID(),
  };
  assert.equal((await post("/admin-dashboard/user/run-action", actionBody, owner)).status, 403);
  const actionRun = await post("/admin-dashboard/user/run-action", actionBody, admin);
  assert.equal(actionRun.status, 200);
  assert.deepEqual(await actionRun.json(), { message: "owner@example.com: hello" });

  const created = await post("/organization/create", { name: "Acme", slug: "acme" }, owner);
  const { id } = await created.json();
  const list = async () =>
    (await (await get("/admin-dashboard/organizations", admin)).json()).organizations;

  for (const cookie of ["", owner]) {
    const denied = await get("/admin-dashboard/users", cookie);
    assert.equal(denied.status, cookie ? 403 : 401);
  }
  assert.deepEqual((await list()).map((o) => o.id), [id]);

  const path = "/admin-dashboard/organization";
  const update = { organizationId: id, data: { name: "New" } };
  assert.equal((await post(`${path}/update`, update, owner)).status, 403);
  assert.equal((await post(`${path}/update`, update, admin)).status, 200);
  assert.deepEqual((await list()).map((o) => o.name), ["New"]);
  assert.equal((await post(`${path}/delete`, { organizationId: id }, admin)).status, 200);
  assert.deepEqual(await list(), []);

  // Both sign-ups created a session.
  const analytics = await (await get("/admin-dashboard/analytics", admin)).json();
  assert.equal(analytics.signIns.current, 2);

  const log = await (await get("/admin-dashboard/audit-log", admin)).json();
  assert.deepEqual(
    log.entries.map((entry) => `${entry.action} ${entry.status}`),
    [
      "organization.delete success",
      "organization.update success",
      "user.run-action success",
      "user.become-first-admin success",
    ]
  );
}

async function testApp(name, workDir, tarball) {
  const dir = join(workDir, name);
  const source = join(root, name);
  await cp(source, dir, {
    recursive: true,
    filter: (path) => !/[\\/](node_modules|\.next|\.wrangler)$/.test(path),
  });
  await run("npm", ["install", "--no-audit", "--no-fund", tarball], { cwd: dir });

  const database = `smoke_${name}_${randomUUID().slice(0, 8)}`;
  const url = new URL(SERVER_URL);
  url.pathname = `/${database}`;
  const origin = `http://localhost:${PORTS[name]}`;
  const env = {
    ...process.env,
    PORT: String(PORTS[name]),
    DATABASE_URL: url.href,
    BETTER_AUTH_URL: origin,
    BETTER_AUTH_SECRET: randomUUID() + randomUUID(),
    NEXT_TELEMETRY_DISABLED: "1",
  };

  await runSql(`create database ${database}`);
  let server;
  try {
    await createTables(dir, url.href);
    await run("npm", ["run", "build", "--if-present"], { cwd: dir, env });
    // Otherwise the checks could reach an app that is already running.
    await assert.rejects(fetch(origin), `Port ${PORTS[name]} is in use`);
    server = start(dir, env);
    await waitUntilReady(`${origin}/api/auth/dashboard`, server);
    try {
      await check(origin, server);
    } catch (error) {
      error.message += `\nServer output:\n${server.output()}`;
      throw error;
    }
  } finally {
    await server?.stop();
    await runSql(`drop database ${database} with (force)`);
  }
}

await runSql("select 1").catch((error) => {
  console.error(`Cannot reach PostgreSQL. Start it with "pnpm db:up".\n${error}`);
  process.exit(1);
});

const workDir = await mkdtemp(join(tmpdir(), "better-auth-admin-smoke-"));
try {
  await run("npm", ["pack", "--pack-destination", workDir], { cwd: packageDir });
  const file = (await readdir(workDir)).find((entry) => entry.endsWith(".tgz"));
  const results = await Promise.allSettled(
    names.map((name) => testApp(name, workDir, join(workDir, file)))
  );
  results.forEach((result, index) => {
    if (result.status === "fulfilled") return console.log(`ok    ${names[index]}`);
    console.error(`FAIL  ${names[index]}\n${result.reason.stack}`);
    process.exitCode = 1;
  });
} finally {
  await rm(workDir, { recursive: true, force: true });
}
