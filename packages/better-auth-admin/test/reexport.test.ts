import { createRequire } from "node:module";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin } from "better-auth/plugins";
import { describe, expect, it } from "vitest";
import defaultBetterAuthAdmin, { betterAuthAdmin } from "better-auth-admin";
import {
  adminDashboard,
  adminPanel,
  customPage,
  menuLink,
  organizationAction,
  userAction,
  type AuditLogActionName,
  type AuditLogEntryHandler,
  type AuditLogHookEntry,
} from "better-auth-admin/plugin";
import panelDefaultBetterAuthAdmin, {
  betterAuthAdmin as panelBetterAuthAdmin,
} from "better-auth-panel";
import {
  adminDashboard as panelAdminDashboard,
  adminPanel as panelAdminPanel,
} from "better-auth-panel/plugin";

const require = createRequire(import.meta.url);

describe("better-auth-admin compatibility package", () => {
  it("re-exports the same plugin and adapter functions from better-auth-panel", () => {
    expect(adminPanel).toBe(panelAdminPanel);
    expect(adminDashboard).toBe(panelAdminPanel);
    expect(adminDashboard).toBe(panelAdminDashboard);
    expect(adminDashboard).toBe(adminPanel);
    expect(betterAuthAdmin).toBe(panelBetterAuthAdmin);
    expect(defaultBetterAuthAdmin).toBe(panelDefaultBetterAuthAdmin);
    expect(defaultBetterAuthAdmin).toBe(betterAuthAdmin);
    expect(typeof userAction).toBe("function");
    expect(typeof organizationAction).toBe("function");
    expect(typeof customPage).toBe("function");
    expect(typeof menuLink).toBe("function");
  });

  it("works from CommonJS require() for both root and ./plugin", () => {
    const cjsRoot = require("better-auth-admin");
    const cjsPlugin = require("better-auth-admin/plugin");
    expect(cjsRoot.betterAuthAdmin).toBe(cjsRoot.default);
    expect(cjsPlugin.adminDashboard).toBe(cjsPlugin.adminPanel);
    expect(typeof cjsPlugin.userAction).toBe("function");
    expect(typeof cjsPlugin.customPage).toBe("function");
    expect(typeof cjsPlugin.menuLink).toBe("function");
  });

  it("runs a Better Auth app with adminDashboard() from better-auth-admin/plugin", async () => {
    const onEntry: AuditLogEntryHandler = (entry: AuditLogHookEntry) => {
      const action: AuditLogActionName = entry.action;
      void action;
    };
    const auth = betterAuth({
      baseURL: "http://localhost:3000",
      secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
      database: memoryAdapter({}),
      plugins: [
        admin(),
        adminDashboard({
          auditLog: { onEntry },
          actions: [
            userAction({
              id: "ping",
              label: "Ping",
              fields: { note: { type: "string" } },
              run: async ({ user, input }) => ({
                message: `${user.email}: ${input.note}`,
              }),
            }),
          ],
        }),
      ],
    });

    const response = await auth.handler(
      new Request("http://localhost:3000/api/auth/dashboard")
    );
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("<title>Better Auth Panel</title>");
  });
});
