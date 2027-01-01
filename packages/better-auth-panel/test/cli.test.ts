import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(packageDir, "../..");
const cliPath = join(packageDir, "dist/cli.js");
const pkgVersion = (
  JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as {
    version: string;
  }
).version;

const tempDirs: string[] = [];

function makeTempDir() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "better-auth-panel-cli-")));
  tempDirs.push(dir);
  return dir;
}

function runCli(args: string[], cwd: string) {
  return spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: "utf8",
  });
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("better-auth-panel CLI", () => {
  it("prints help and version", () => {
    const cwd = makeTempDir();
    const help = runCli(["--help"], cwd);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("better-auth-panel eject-ui");

    const subHelp = runCli(["eject-ui", "--help"], cwd);
    expect(subHelp.status).toBe(0);
    expect(subHelp.stdout).toContain("--base-path");

    const version = runCli(["--version"], cwd);
    expect(version.status).toBe(0);
    expect(version.stdout.trim()).toBe(pkgVersion);
  });

  it("ejects a clean standalone UI project with custom flags", () => {
    const cwd = makeTempDir();
    const result = runCli(
      [
        "eject-ui",
        "apps/my-admin",
        "--auth-url",
        "/api/auth",
        "--base-path",
        "/admin/",
        "--title",
        "Acme Admin",
        "--login-url",
        "/login",
      ],
      cwd
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`v${pkgVersion}`);

    const target = join(cwd, "apps/my-admin");
    for (const file of [
      "app/main.tsx",
      "app/lib/config.ts",
      "app/app.css",
      "public/favicon.svg",
      "index.html",
      "vite.config.ts",
      "world-map-plugin.ts",
      "tsconfig.json",
      "components.json",
      ".gitignore",
      ".env.example",
      "package.json",
      "README.md",
    ]) {
      expect(existsSync(join(target, file)), `missing ${file}`).toBe(true);
    }

    // Template helper filename and monorepo-only files must not leak.
    for (const excluded of [
      "_gitignore",
      "Dockerfile",
      "nginx.conf",
      "AGENTS.md",
      "openspec",
      ".github",
      "dist",
    ]) {
      expect(existsSync(join(target, excluded)), `unexpected ${excluded}`).toBe(
        false
      );
    }

    const pkg = JSON.parse(readFileSync(join(target, "package.json"), "utf8"));
    expect(pkg.name).toBe("my-admin");
    expect(pkg.private).toBe(true);
    expect(pkg.betterAuthPanel).toEqual({ ejectedFrom: pkgVersion });
    expect(pkg.dependencies["better-auth"]).toEqual(expect.any(String));

    const envExample = readFileSync(join(target, ".env.example"), "utf8");
    expect(envExample).toContain("VITE_AUTH_API_URL=/api/auth");
    expect(envExample).toContain("VITE_BASE_PATH=/admin");
    expect(envExample).toContain("VITE_TITLE=Acme Admin");
    expect(envExample).toContain("VITE_LOGIN_URL=/login");

    const readme = readFileSync(join(target, "README.md"), "utf8");
    expect(readme).toContain(`better-auth-panel@${pkgVersion}`);
    expect(readme).toContain("ui: false");
  });

  it("preserves titles and URLs containing #, $, quotes, and backslashes when loaded by Vite", async () => {
    const { loadEnv } = (await import(
      new URL("../../../client/node_modules/vite/dist/node/index.js", import.meta.url)
        .href
    )) as {
      loadEnv: (mode: string, envDir: string, prefixes?: string) => Record<string, string>;
    };

    const cases = [
      {
        dir: "case-double-quote",
        title: 'Acme #1 "$USER" C:\\app',
        loginUrl: "/login#admin",
      },
      {
        dir: "case-single-quote",
        title: "Acme #1 'Ops' $USER C:\\app",
        loginUrl: "/login#ops",
      },
      {
        dir: "case-both-quotes",
        title: `Acme #1 'Ops' "Admin" $USER C:\\app`,
        loginUrl: "/login#both",
      },
    ];

    for (const testCase of cases) {
      const cwd = makeTempDir();
      const res = runCli(
        [
          "eject-ui",
          testCase.dir,
          "--title",
          testCase.title,
          "--login-url",
          testCase.loginUrl,
        ],
        cwd
      );
      expect(res.status).toBe(0);
      const target = join(cwd, testCase.dir);
      writeFileSync(
        join(target, ".env"),
        readFileSync(join(target, ".env.example"), "utf8")
      );
      const loaded = loadEnv("production", target, "VITE_");
      expect(loaded.VITE_TITLE).toBe(testCase.title);
      expect(loaded.VITE_LOGIN_URL).toBe(testCase.loginUrl);
    }
  });

  it("refuses non-empty directories unless --force is passed, and rejects file targets", () => {
    const cwd = makeTempDir();
    const target = join(cwd, "admin-ui");
    mkdirSync(target);
    writeFileSync(join(target, "keep.txt"), "existing");

    const refused = runCli(["eject-ui"], cwd);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("not empty");
    expect(existsSync(join(target, "package.json"))).toBe(false);
    expect(readFileSync(join(target, "keep.txt"), "utf8")).toBe("existing");

    const forced = runCli(["eject-ui", "--force"], cwd);
    expect(forced.status).toBe(0);
    expect(existsSync(join(target, "package.json"))).toBe(true);

    const fileTarget = join(cwd, "not-a-dir");
    writeFileSync(fileTarget, "file");
    const fileRes = runCli(["eject-ui", "not-a-dir", "--force"], cwd);
    expect(fileRes.status).toBe(1);
    expect(fileRes.stderr).toContain("not a directory");
  });

  it("rejects unknown commands, unknown options, and invalid flag values", () => {
    const cwd = makeTempDir();
    expect(runCli(["unknown"], cwd).status).toBe(1);
    expect(runCli(["eject-ui", "--nope"], cwd).status).toBe(1);
    expect(
      runCli(["eject-ui", "--auth-url", "javascript:alert(1)"], cwd).status
    ).toBe(1);
    expect(
      runCli(["eject-ui", "--auth-url", "https://"], cwd).status
    ).toBe(1);
    expect(
      runCli(["eject-ui", "--auth-url", "http://"], cwd).status
    ).toBe(1);
    expect(
      runCli(["eject-ui", "--login-url", "https://"], cwd).status
    ).toBe(1);
    expect(
      runCli(["eject-ui", "--auth-url", "http://localhost:3000\nBAD=1"], cwd)
        .status
    ).toBe(1);
    expect(runCli(["eject-ui", "--base-path", "admin"], cwd).status).toBe(1);
    expect(
      runCli(["eject-ui", "--title", "Line1\nLine2"], cwd).status
    ).toBe(1);
  });

  it("produces a standalone project that typechecks and builds with Vite under a subpath", () => {
    const cwd = makeTempDir();
    const res = runCli(
      ["eject-ui", "ejected-app", "--auth-url", "/api/auth", "--base-path", "/admin"],
      cwd
    );
    expect(res.status).toBe(0);

    const target = join(cwd, "ejected-app");
    // Reuse workspace client dependencies to verify standalone typecheck + Vite build offline.
    symlinkSync(
      join(repoRoot, "client/node_modules"),
      join(target, "node_modules"),
      "dir"
    );
    writeFileSync(
      join(target, ".env"),
      readFileSync(join(target, ".env.example"), "utf8")
    );

    const tscBin = join(target, "node_modules/.bin/tsc");
    const viteBin = join(target, "node_modules/.bin/vite");
    execFileSync(tscBin, ["--noEmit"], { cwd: target, stdio: "pipe" });
    // Build from parent cwd to verify vite.config.ts loads `.env` from its own directory.
    execFileSync(viteBin, ["build", "ejected-app"], { cwd, stdio: "pipe" });

    const builtHtml = readFileSync(join(target, "dist/index.html"), "utf8");
    expect(builtHtml).toContain('src="/admin/assets/');
    expect(builtHtml).toContain('href="/admin/assets/');
  }, 30_000);
});
