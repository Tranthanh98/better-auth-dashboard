import { DASHBOARD, expect, test } from "./fixtures.mjs";

test("find, ban and unban a user", async ({ page, id, asAdmin, createUser }) => {
  const user = await createUser("Marco");
  await createUser("Priya");
  await asAdmin("/users");

  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("3 users found")).toBeVisible();
  await page.getByLabel("Search users").fill(user.name);
  await expect(page.getByText("1 user found")).toBeVisible();
  await page.getByRole("link", { name: "View" }).click();

  await page.getByRole("button", { name: "Ban User" }).click();
  const dialog = page.getByRole("dialog", { name: "Ban user" });
  await dialog.getByLabel(/Ban Reason/).fill("Spam");
  await dialog.getByRole("button", { name: "Ban User" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Spam", { exact: true })).toBeVisible();

  await page.goto(`${DASHBOARD}/users`);
  await page.getByLabel("Search users").fill(id);
  await page.getByLabel("Filter by status").selectOption("banned");
  await expect(page.getByText("1 user found")).toBeVisible();
  await page.getByRole("link", { name: "View" }).click();
  await page.getByRole("button", { name: "Unban User" }).click();
  await expect(page.getByRole("button", { name: "Ban User", exact: true })).toBeVisible();
});

test("create a user, set a new password and sign in with it", async ({
  page,
  id,
  asAdmin,
  signIn,
}) => {
  const email = `new-${id}@example.com`;
  await asAdmin("/users/new");
  await page.getByLabel("Full Name").fill(`New ${id}`);
  await page.getByLabel("Email Address").fill(email);
  await page.getByLabel(/^Password/).fill("first-password");
  await page.getByLabel(/^Confirm Password/).fill("first-password");
  await page.getByLabel("Role").selectOption("admin");
  await page.getByRole("button", { name: "Create User" }).click();
  await expect(page).not.toHaveURL(/\/new$/);

  await page.goto(`${DASHBOARD}/users`);
  await page.getByLabel("Search users").fill(email);
  await expect(page.getByText("1 user found")).toBeVisible();
  await page.getByRole("link", { name: "View" }).click();
  await page.getByRole("button", { name: "Update Password" }).click();
  const dialog = page.getByRole("dialog", { name: "Set user password" });
  await dialog.getByLabel("New Password").fill("second-password");
  await dialog.getByLabel("Confirm Password").fill("second-password");
  await dialog.getByRole("button", { name: "Set Password" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Logout" }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/login`);
  await signIn(email, "second-password", "/users");
  await expect(page).toHaveURL(`${DASHBOARD}/users`);
});

test("delete a user", async ({ page, asAdmin, createUser }) => {
  const user = await createUser("Marco");
  await asAdmin(`/users/${user.id}`);
  await page.getByRole("button", { name: "Delete User" }).click();
  await page
    .getByRole("dialog", { name: "Delete user" })
    .getByRole("button", { name: "Delete User" })
    .click();
  await expect(page).toHaveURL(`${DASHBOARD}/users`);
  await page.getByLabel("Search users").fill(user.email);
  await expect(page.getByText("0 users found")).toBeVisible();
});

test("impersonate a user", async ({ page, asAdmin, createUser }) => {
  const user = await createUser("Marco");
  await asAdmin(`/users/${user.id}`);
  await page.getByRole("button", { name: "Impersonate User" }).click();
  await expect(page.getByText("App home page")).toBeVisible();
  const session = await (await page.request.get("/api/auth/get-session")).json();
  expect(session.user.id).toBe(user.id);
});
