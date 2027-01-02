import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HELP = `Usage:
  better-auth-panel eject-ui [dir] [options]

Copies the Better Auth Panel UI source into your project as a standalone
Vite + React + Tailwind project while keeping the server plugin as an npm
dependency.

Arguments:
  dir                    Target directory (default: admin-ui)

Options:
  --auth-url <url>       Better Auth URL or same-origin path (default: http://localhost:3000)
  --base-path <path>     Mount path if hosted under a subpath (e.g. /admin)
  --title <title>        Dashboard title (default: Better Auth Panel)
  --login-url <url>      Your app's login page URL or path
  -f, --force            Overwrite files in an existing non-empty directory
  -v, --version          Print the package version
  -h, --help             Show this help message

Examples:
  npx better-auth-panel eject-ui
  npx better-auth-panel eject-ui apps/admin-ui --auth-url /api/auth --base-path /admin
`;

function readPackageVersion(packageDir: string): string {
  const pkg = JSON.parse(
    readFileSync(join(packageDir, "package.json"), "utf8")
  ) as { version?: string };
  return pkg.version ?? "0.0.0";
}

function hasControlChars(value: string) {
  return /[\r\n\0]/.test(value);
}

function validateUrlOrPath(name: string, value: string): string {
  const trimmed = value.trim();
  if (!trimmed || hasControlChars(trimmed)) {
    throw new Error(
      `${name} must be a path starting with "/" (such as "/api/auth") or an http(s) URL`
    );
  }
  if (/^\/(?![/\\])/.test(trimmed)) {
    return trimmed;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`${name} must be a valid http(s) URL with a host`);
    }
    if (
      (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
      !parsed.host
    ) {
      throw new Error(`${name} must be a valid http(s) URL with a host`);
    }
    return trimmed;
  }
  throw new Error(
    `${name} must be a path starting with "/" (such as "/api/auth") or an http(s) URL`
  );
}

function validateBasePath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed === "/") return "";
  if (hasControlChars(trimmed) || !/^\/(?![/\\])/.test(trimmed)) {
    throw new Error(
      '--base-path must start with "/" (such as "/admin")'
    );
  }
  return trimmed.replace(/\/+$/, "");
}

function toPackageName(dirName: string) {
  const slug = dirName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "");
  return slug || "better-auth-panel-ui";
}

function formatEnvValue(name: string, value: string) {
  if (!value) return "";
  // dotenv-expand expands $VAR inside single, double, and backtick quotes
  // unless escaped with \$, while dotenv keeps backslashes and quotes literal.
  const escaped = value.replaceAll("$", "\\$");
  if (!/[#"'`\\]/.test(value)) return escaped;
  if (!value.includes("'")) return `'${escaped}'`;
  if (!value.includes('"')) return `"${escaped}"`;
  if (!value.includes("`")) return `\`${escaped}\``;
  throw new Error(
    `${name} cannot contain all three quote characters (', ", and \`) in .env.example`
  );
}

function buildEnvExample(options: {
  authUrl: string;
  basePath: string;
  title: string;
  loginUrl: string;
}) {
  return `# Better Auth server URL (e.g. http://localhost:3000) or same-origin base path (e.g. /api/auth)
VITE_AUTH_API_URL=${formatEnvValue("--auth-url", options.authUrl)}

# Optional: mount path if hosted under a subpath (e.g. /admin). Leave empty for root (/).
VITE_BASE_PATH=${formatEnvValue("--base-path", options.basePath)}

# Optional: title shown in the header and browser tab.
VITE_TITLE=${formatEnvValue("--title", options.title)}

# Optional: your app's login page. Leave empty to use the built-in form.
VITE_LOGIN_URL=${formatEnvValue("--login-url", options.loginUrl)}
`;
}

function buildReadme(options: {
  version: string;
  authUrl: string;
  basePath: string;
}) {
  const isCrossOrigin = /^https?:\/\//.test(options.authUrl);
  const originNote = isCrossOrigin
    ? `Make sure this UI's origin (for example \`http://localhost:5173\` in development) is listed in your Better Auth \`trustedOrigins\`.`
    : `Because \`VITE_AUTH_API_URL\` is a same-origin path (\`${options.authUrl}\`), serve this UI on the same origin as your Better Auth server (or proxy \`${options.authUrl}\` during development).`;

  return `# Better Auth Panel UI

Ejected from \`better-auth-panel@${options.version}\`. The UI source is now yours to edit, while the server plugin (\`better-auth-panel/plugin\`) stays an npm dependency in your backend.

## Run locally

\`\`\`bash
npm install
cp .env.example .env
npm run dev
\`\`\`

## Build for production

\`\`\`bash
npm run build
\`\`\`

This outputs a static SPA in \`dist/\`${options.basePath ? ` configured for \`${options.basePath}\`` : ""}. Serve \`index.html\` for client-side routes.

## Backend setup

1. Keep \`adminPanel()\` mounted in your Better Auth server so all \`/admin-dashboard/*\` API endpoints, role checks, audit log, custom actions, sections, and pages keep working.
2. Optional: pass \`ui: false\` to \`adminPanel({ ui: false, ... })\` to turn off the built-in \`/api/auth/dashboard\` routes once you serve this UI yourself.
3. ${originNote}

## Upgrading \`better-auth-panel\`

Your ejected version is recorded in \`package.json\` under \`betterAuthPanel.ejectedFrom\`. When you upgrade \`better-auth-panel\` on the server, you can diff upstream UI changes between \`v${options.version}\` and the new tag in the Better Auth Panel repository.
`;
}

function main(argv: string[]) {
  const distDir = dirname(fileURLToPath(import.meta.url));
  const packageDir = join(distDir, "..");
  const version = readPackageVersion(packageDir);

  let parsed: ReturnType<typeof parseArgs>;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        "auth-url": { type: "string" },
        "base-path": { type: "string" },
        title: { type: "string" },
        "login-url": { type: "string" },
        force: { type: "boolean", short: "f", default: false },
        help: { type: "boolean", short: "h", default: false },
        version: { type: "boolean", short: "v", default: false },
      },
    });
  } catch (error) {
    console.error(
      `Error: ${error instanceof Error ? error.message : String(error)}`
    );
    console.error("\nRun `better-auth-panel --help` for usage.");
    process.exit(1);
  }

  if (parsed.values.version) {
    console.log(version);
    return;
  }

  const [command, dirArg, ...extra] = parsed.positionals;
  if (parsed.values.help || !command) {
    console.log(HELP);
    return;
  }

  if (command !== "eject-ui") {
    console.error(`Error: Unknown command "${command}".`);
    console.error("\nRun `better-auth-panel --help` for usage.");
    process.exit(1);
  }

  if (extra.length > 0) {
    console.error(`Error: Unexpected argument "${extra[0]}".`);
    console.error("\nRun `better-auth-panel eject-ui --help` for usage.");
    process.exit(1);
  }

  const rawAuthUrl = parsed.values["auth-url"];
  const rawBasePath = parsed.values["base-path"];
  const rawTitle = parsed.values.title;
  const rawLoginUrl = parsed.values["login-url"];
  const force = Boolean(parsed.values.force);

  let authUrl = "http://localhost:3000";
  let basePath = "";
  let title = "Better Auth Panel";
  let loginUrl = "";

  try {
    if (typeof rawAuthUrl === "string") {
      authUrl = validateUrlOrPath("--auth-url", rawAuthUrl);
    }
    if (typeof rawBasePath === "string") {
      basePath = validateBasePath(rawBasePath);
    }
    if (typeof rawTitle === "string") {
      const trimmed = rawTitle.trim();
      if (!trimmed || hasControlChars(trimmed)) {
        throw new Error("--title must be a non-empty single-line string");
      }
      title = trimmed;
    }
    if (typeof rawLoginUrl === "string" && rawLoginUrl.trim()) {
      loginUrl = validateUrlOrPath("--login-url", rawLoginUrl);
    }
  } catch (error) {
    console.error(
      `Error: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }

  const templateDir = join(distDir, "ui-template");
  if (!existsSync(templateDir)) {
    console.error(
      "Error: UI template files are missing from this package installation."
    );
    process.exit(1);
  }

  let envExampleContent: string;
  try {
    envExampleContent = buildEnvExample({ authUrl, basePath, title, loginUrl });
  } catch (error) {
    console.error(
      `Error: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }

  const targetDir = resolve(process.cwd(), dirArg || "admin-ui");
  if (existsSync(targetDir)) {
    const stat = statSync(targetDir);
    if (!stat.isDirectory()) {
      console.error(`Error: "${targetDir}" exists and is not a directory.`);
      process.exit(1);
    }
    if (!force && readdirSync(targetDir).length > 0) {
      console.error(
        `Error: Target directory "${targetDir}" is not empty. Pass --force to overwrite.`
      );
      process.exit(1);
    }
  } else {
    mkdirSync(targetDir, { recursive: true });
  }

  cpSync(templateDir, targetDir, { recursive: true, force: true });

  const gitignoreTemplate = join(targetDir, "_gitignore");
  if (existsSync(gitignoreTemplate)) {
    renameSync(gitignoreTemplate, join(targetDir, ".gitignore"));
  }

  const pkgPath = join(targetDir, "package.json");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<
    string,
    unknown
  >;
  pkg.name = toPackageName(basename(targetDir));
  pkg.betterAuthPanel = { ejectedFrom: version };
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  writeFileSync(join(targetDir, ".env.example"), envExampleContent);
  writeFileSync(
    join(targetDir, "README.md"),
    buildReadme({ version, authUrl, basePath })
  );

  const displayDir = relative(process.cwd(), targetDir) || ".";
  console.log(
    `Ejected Better Auth Panel UI (v${version}) to ${displayDir}/\n`
  );
  console.log("Next steps:");
  if (displayDir !== ".") {
    console.log(`  cd ${displayDir}`);
  }
  console.log("  npm install");
  console.log("  cp .env.example .env");
  console.log("  npm run dev\n");
  console.log(
    "Keep `adminPanel()` installed on your server (set `ui: false` to disable the built-in `/dashboard` routes)."
  );
}

main(process.argv.slice(2));
