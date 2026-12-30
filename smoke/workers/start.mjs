// Runs the Worker locally in workerd, the Cloudflare Workers runtime.
import { spawn } from "node:child_process";

const names = ["DATABASE_URL", "BETTER_AUTH_URL", "BETTER_AUTH_SECRET"];
const vars = names.flatMap((name) => ["--var", `${name}:${process.env[name]}`]);
const args = ["dev", "--port", process.env.PORT, "--show-interactive-dev-session=false"];
spawn("npx", ["wrangler", ...args, ...vars], {
  stdio: "inherit",
  env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
});
