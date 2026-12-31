import { defineConfig, devices } from "@playwright/test";

const PORT = 4300;
/** Its database has no admin until the test for that creates one. */
const EMPTY_APP_PORT = 4301;
/** An app with additionalFields on users, organizations and members. */
const CUSTOM_FIELDS_PORT = 4302;
/** An app with custom actions on users and organizations. */
const CUSTOM_ACTIONS_PORT = 4303;
/** An app with custom pages and menu links. */
const CUSTOM_PAGES_PORT = 4304;
/** Static build of the in-browser live demo served from /demo/. */
const DEMO_PORT = 4305;
/** An app with custom sections and actions on users and organizations. */
const CUSTOM_SECTIONS_PORT = 4306;

const startServer = (port, extra = {}) => ({
  command: "node server.mjs",
  url: `http://localhost:${port}/api/auth/dashboard`,
  env: { PORT: String(port), ...extra },
});

const startDemoServer = (port) => ({
  command: "node demo-server.mjs",
  url: `http://localhost:${port}/demo/`,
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
  webServer: [
    startServer(PORT),
    startServer(EMPTY_APP_PORT),
    startServer(CUSTOM_FIELDS_PORT, { CUSTOM_FIELDS: "1" }),
    startServer(CUSTOM_ACTIONS_PORT, { CUSTOM_ACTIONS: "1" }),
    startServer(CUSTOM_PAGES_PORT, { CUSTOM_PAGES: "1" }),
    startServer(CUSTOM_SECTIONS_PORT, {
      CUSTOM_ACTIONS: "1",
      CUSTOM_SECTIONS: "1",
    }),
    startDemoServer(DEMO_PORT),
  ],
});
