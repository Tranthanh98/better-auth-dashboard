import { DASHBOARD, expect, PASSWORD, test } from "./fixtures.mjs";

test("sign in, open the requested page and sign out", async ({ page, createUser, signIn, signOut }) => {
  const admin = await createUser("Admin", "admin");
  await signIn(admin.email, "wrong-password", "/users");
  await expect(page.getByText(/invalid email or password/i)).toBeVisible();

  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/users`);
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();

  await signOut();
  await page.goto(`${DASHBOARD}/users`);
  await expect(page).toHaveURL(`${DASHBOARD}/login`);
});

test("regular users are denied", async ({ page, createUser, signIn }) => {
  const user = await createUser("Regular");
  await signIn(user.email);
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
});

test("every page fits a phone", async ({ page, asAdmin, createOrganization }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const admin = await asAdmin("/users");
  const organization = await createOrganization("Globex", admin);
  await page.getByRole("link", { name: "Organizations" }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/organizations`);

  for (const [path, heading] of [
    ["", "Overview"],
    ["/users", "Users"],
    ["/users/new", "Create user"],
    [`/users/${admin.id}`, admin.name],
    ["/organizations", "Organizations"],
    [`/organizations/${organization.id}`, organization.name],
    ["/audit-log", "Audit log"],
  ]) {
    await page.goto(DASHBOARD + path);
    await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBe(390);
  }
});
