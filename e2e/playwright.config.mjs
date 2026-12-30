import { defineConfig, devices } from "@playwright/test";

const PORT = 4300;
/** Its database has no admin until the test for that creates one. */
const EMPTY_APP_PORT = 4301;

const startServer = (port) => ({
  command: "node server.mjs",
  url: `http://localhost:${port}/api/auth/dashboard`,
  env: { PORT: String(port) },
});

export default defineConfig({
  testDir: ".",
  fullyParallel: true,
  workers: 3,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  webServer: [startServer(PORT), startServer(EMPTY_APP_PORT)],
});
