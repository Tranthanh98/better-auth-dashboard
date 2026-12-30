import { DASHBOARD, expect, PASSWORD, test } from "./fixtures.mjs";

test("sign in, open the requested page and sign out", async ({ page, createUser, signIn }) => {
  const admin = await createUser("Admin", "admin");
  await signIn(admin.email, "wrong-password", "/users");
  await expect(page.getByText(/invalid email or password/i)).toBeVisible();

  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/users`);
  await expect(page.getByRole("heading", { name: "Users" })).toBeVisible();

  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/login`);
  await page.goto(`${DASHBOARD}/users`);
  await expect(page).toHaveURL(`${DASHBOARD}/login`);
});

test("regular users are denied", async ({ page, createUser, signIn }) => {
  const user = await createUser("Regular");
  await signIn(user.email);
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
});

test("the menu works on a phone", async ({ page, asAdmin }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await asAdmin("/users");
  const link = page.getByRole("link", { name: "Organizations" });
  await expect(link).not.toBeInViewport();
  await page.getByRole("button", { name: "Open menu" }).click();
  await link.click();
  await expect(page).toHaveURL(`${DASHBOARD}/organizations`);
  await expect(link).not.toBeInViewport();
});
