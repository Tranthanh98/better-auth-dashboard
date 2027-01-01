import type { AddressInfo } from "node:net";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { admin } from "better-auth/plugins";
import express from "express";
import { describe, expect, it } from "vitest";
import { ui } from "../src/generated/ui.js";
import { betterAuthAdmin } from "../src/index.js";
import {
  adminDashboard,
  adminPanel,
  type AdminPanelOptions,
} from "../src/plugin/index.js";

function createApp(options?: AdminPanelOptions, basePath?: string) {
  const auth = betterAuth({
    baseURL: "http://localhost:3000",
    basePath,
    secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
    database: memoryAdapter({}),
    plugins: [admin(), adminPanel(options)],
  });
  return (path: string) =>
    auth.handler(new Request(`http://localhost:3000${path}`));
}

function readConfig(html: string) {
  const json = html.match(/type="application\/json">(.*?)<\/script>/s)![1];
  return JSON.parse(json);
}

describe("plugin UI", () => {
  it("serves the page and deep links with security headers", async () => {
    const get = createApp({ loginUrl: "/login" });
    for (const path of [
      "/api/auth/dashboard",
      "/api/auth/dashboard/users/123",
    ]) {
      const response = await get(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(response.headers.get("x-frame-options")).toBe("DENY");
      const csp = response.headers.get("content-security-policy")!;
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).toContain("script-src 'self'");
      expect(csp).not.toContain("unsafe-inline");
      expect(readConfig(await response.text())).toEqual({
        basePath: "/api/auth/dashboard",
        authUrl: "/api/auth",
        loginUrl: "/login",
        title: "Better Auth Panel",
      });
    }
  });

  it("follows a custom base path", async () => {
    const get = createApp({}, "/custom");
    const html = await (await get("/custom/dashboard")).text();
    expect(readConfig(html)).toMatchObject({
      basePath: "/custom/dashboard",
      authUrl: "/custom",
    });
    const script = html.match(/<script type="module" src="([^"]+)"/)![1];
    const style = html.match(/<link rel="stylesheet" href="([^"]+)"/)![1];
    const scriptResponse = await get(script);
    expect(scriptResponse.headers.get("content-type")).toContain(
      "text/javascript"
    );
    expect(scriptResponse.headers.get("cache-control")).toContain("immutable");
    expect(await scriptResponse.text()).toBe(ui.script.content);
    expect((await get(style)).headers.get("content-type")).toContain(
      "text/css"
    );
  });

  it("returns 404 for unknown assets", async () => {
    const response = await createApp()("/api/auth/dashboard/assets/nope.js");
    expect(response.status).toBe(404);
  });

  it("never lets the title break out of the page", async () => {
    const title = `</script></title><img src=x onerror=alert(1)>`;
    const html = await (
      await createApp({ title })("/api/auth/dashboard")
    ).text();
    expect(html).not.toContain("<img");
    expect(html.match(/<\/script>/g)).toHaveLength(2);
    expect(readConfig(html).title).toBe(title);
  });

  it("passes the theme to the page", async () => {
    const theme = {
      accent: "#7c3aed",
      logo: "/logo.svg",
      radius: 8,
      defaultMode: "dark",
    } as const;
    const html = await (
      await createApp({ theme })("/api/auth/dashboard")
    ).text();
    expect(readConfig(html).theme).toEqual(theme);
  });

  it("uses the logo as the browser tab icon, or its own icon without one", async () => {
    const readIcon = async (options = {}) => {
      const html = await (
        await createApp(options)("/api/auth/dashboard")
      ).text();
      return html.match(/<link rel="icon" href="([^"]+)"/)![1];
    };
    expect(await readIcon()).toMatch(/^data:image\/svg\+xml,%3Csvg/);
    expect(await readIcon({ theme: { logo: "/logo.svg?a=1&b=2" } })).toBe(
      "/logo.svg?a=1&amp;b=2"
    );
  });

  it.each([
    ["accent", "red"],
    ["accent", "#fff;background:url(x)"],
    ["logo", "javascript:alert(1)"],
    ["logo", "//example.com/logo.svg"],
    ["radius", 40],
    ["radius", "4"],
    ["defaultMode", "sepia"],
  ])("rejects an invalid theme.%s: %s", (name, value) => {
    expect(() => adminPanel({ theme: { [name]: value } })).toThrow(
      `adminPanel: theme.${name}`
    );
  });

  it("does not load anything from other sites", () => {
    expect(ui.style.content).not.toMatch(/@import|url\(["']?(https?:)?\/\//);
    expect(ui.script.content).not.toMatch(
      /fonts\.googleapis|cdn\.jsdelivr|unpkg\.com/
    );
  });

  it("can disable embedded UI routes with ui: false while keeping API endpoints active", async () => {
    const get = createApp({ ui: false });
    for (const path of [
      "/api/auth/dashboard",
      "/api/auth/dashboard/users",
      `/api/auth/dashboard/assets/${ui.script.name}`,
    ]) {
      expect((await get(path)).status).toBe(404);
    }
    // API endpoints stay mounted (401 unauthenticated instead of 404).
    expect((await get("/api/auth/admin-dashboard/session")).status).toBe(401);
  });

  it("rejects non-boolean ui option", () => {
    expect(() => adminPanel({ ui: "false" as any })).toThrow(
      "adminPanel: ui must be a boolean"
    );
  });
});

describe("deprecated adminDashboard alias", () => {
  it("exports the exact same function as adminPanel and serves a working app", async () => {
    expect(adminDashboard).toBe(adminPanel);
    const auth = betterAuth({
      baseURL: "http://localhost:3000",
      secret: "test-secret-3f9a1c7e5b2d8f6a4c0e9b7d",
      database: memoryAdapter({}),
      plugins: [admin(), adminDashboard()],
    });
    const page = await auth.handler(
      new Request("http://localhost:3000/api/auth/dashboard")
    );
    expect(page.status).toBe(200);
    expect(readConfig(await page.text())).toMatchObject({
      basePath: "/api/auth/dashboard",
      authUrl: "/api/auth",
      title: "Better Auth Panel",
    });
    const session = await auth.handler(
      new Request("http://localhost:3000/api/auth/admin-dashboard/session")
    );
    expect(session.status).toBe(401);
  });
});

describe("deprecated Express adapter", () => {
  it("serves the same UI at the mount path", async () => {
    const app = express();
    app.use("/admin", betterAuthAdmin({ authUrl: "https://auth.example.com" }));
    const server = app.listen(0);
    try {
      const { port } = server.address() as AddressInfo;
      const get = (path: string) => fetch(`http://localhost:${port}${path}`);
      const page = await get("/admin/users/1");
      const csp = page.headers.get("content-security-policy")!;
      expect(csp).toContain("connect-src 'self' https://auth.example.com");
      expect(readConfig(await page.text())).toMatchObject({
        basePath: "/admin",
        authUrl: "https://auth.example.com",
      });
      const script = await get(`/admin/assets/${ui.script.name}`);
      expect(await script.text()).toBe(ui.script.content);
      expect((await get("/admin/assets/nope.js")).status).toBe(404);
    } finally {
      server.close();
    }
  });
});
