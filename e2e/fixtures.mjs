import { randomUUID } from "node:crypto";
import { test as base, expect } from "@playwright/test";

export { expect };
export const DASHBOARD = "/api/auth/dashboard";
export const PASSWORD = "e2e-password";

export const test = base.extend({
  /** A page that fails the test on script errors and blocked content. */
  page: async ({ page }, use) => {
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      // Requests that the server rejects on purpose are also logged as errors.
      if (message.type() === "error" && !message.text().startsWith("Failed to load resource")) {
        errors.push(message.text());
      }
    });
    await use(page);
    expect(errors).toEqual([]);
  },
  /** Unique per test, so tests do not see each other's data. */
  id: async ({}, use) => use(randomUUID().slice(0, 8)),
  createUser: async ({ request, id }, use) =>
    use(async (name, role) => {
      const data = {
        name: `${name} ${id}`,
        email: `${name.toLowerCase()}-${id}@example.com`,
        password: PASSWORD,
        role,
      };
      const response = await request.post("/test/user", { data });
      expect(response.ok(), await response.text()).toBe(true);
      return { ...data, ...(await response.json()) };
    }),
  createOrganization: async ({ request, id }, use) =>
    use(async (name, owner, members = []) => {
      const data = {
        name: `${name} ${id}`,
        slug: `${name.toLowerCase()}-${id}`,
        ownerId: owner.id,
        memberIds: members.map((member) => member.id),
      };
      const response = await request.post("/test/organization", { data });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    }),
  signIn: async ({ page }, use) =>
    use(async (email, password = PASSWORD, path = "") => {
      await page.goto(DASHBOARD + path);
      await page.getByLabel("Email address").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
    }),
  /**
   * Searches the users and waits for the filtered list. A test that goes on
   * earlier can act on the old list, and loses its selection when the list changes.
   */
  searchUsers: async ({ page }, use) =>
    use(async (text) => {
      const filtered = page.waitForResponse((response) =>
        [...new URL(response.url()).searchParams.values()].includes(text)
      );
      await page.getByLabel("Search users").fill(text);
      await filtered;
    }),
  signOut: async ({ page }, use) =>
    use(async () => {
      await page.getByRole("button", { name: "Account menu" }).click();
      await page.getByRole("menuitem", { name: "Sign out" }).click();
      await expect(page).toHaveURL(`${DASHBOARD}/login`);
    }),
  /** Signs in as a new admin and opens a dashboard page. */
  asAdmin: async ({ createUser, signIn, page }, use) =>
    use(async (path) => {
      const admin = await createUser("Admin", "admin");
      await signIn(admin.email, PASSWORD, path);
      await expect(page).toHaveURL(DASHBOARD + path);
      return admin;
    }),
});
