import { DASHBOARD, expect, test } from "./fixtures.mjs";

test("find, ban and unban a user", async ({ page, id, asAdmin, createUser }) => {
  const user = await createUser("Marco");
  await createUser("Priya");
  await asAdmin("/users");

  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("3 users")).toBeVisible();
  await page.getByLabel("Search users").fill(user.name);
  await expect(page.getByText("1 user")).toBeVisible();
  await page.getByRole("link", { name: user.name }).click();

  await page.getByRole("button", { name: "Ban user" }).click();
  const dialog = page.getByRole("dialog", { name: `Ban ${user.name}?` });
  await dialog.getByLabel("Reason").fill("Spam");
  await dialog.getByLabel("Duration").selectOption("7 days");
  await dialog.getByRole("button", { name: "Ban user" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Spam", { exact: true })).toBeVisible();

  await page.goto(`${DASHBOARD}/users`);
  await page.getByLabel("Search users").fill(id);
  await page.getByRole("button", { name: "Banned" }).click();
  await expect(page.getByText("1 user")).toBeVisible();
  await page.getByRole("link", { name: user.name }).click();
  await page.getByRole("button", { name: "Unban user" }).click();
  await expect(page.getByRole("button", { name: "Ban user", exact: true })).toBeVisible();
});

test("create a user, set a new password and sign in with it", async ({
  page,
  id,
  asAdmin,
  signIn,
  signOut,
}) => {
  const email = `new-${id}@example.com`;
  await asAdmin("/users/new");
  await page.getByLabel("Name").fill(`New ${id}`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill("first-password");
  await page.getByLabel("Confirm password").fill("first-password");
  await page.getByLabel("Role").selectOption("admin");
  await page.getByRole("button", { name: "Create user" }).click();
  await expect(page.getByRole("heading", { name: `New ${id}` })).toBeVisible();

  await page.getByRole("button", { name: "Set password" }).click();
  const dialog = page.getByRole("dialog", { name: `Set password for New ${id}` });
  await dialog.getByLabel("New password").fill("second-password");
  await dialog.getByLabel("Confirm password").fill("second-password");
  await dialog.getByRole("button", { name: "Set password" }).click();
  await expect(dialog).toBeHidden();

  await signOut();
  await signIn(email, "second-password", "/users");
  await expect(page).toHaveURL(`${DASHBOARD}/users`);
});

test("delete a user", async ({ page, asAdmin, createUser }) => {
  const user = await createUser("Marco");
  await asAdmin(`/users/${user.id}`);
  await page.getByRole("button", { name: "Delete user" }).click();
  await page
    .getByRole("dialog", { name: `Delete ${user.name}?` })
    .getByRole("button", { name: "Delete user" })
    .click();
  await expect(page).toHaveURL(`${DASHBOARD}/users`);
  await page.getByLabel("Search users").fill(user.email);
  await expect(page.getByText("0 users")).toBeVisible();
});

test("edit a user", async ({ page, id, asAdmin, createUser }) => {
  const user = await createUser("Marco");
  await asAdmin(`/users/${user.id}`);
  await page.getByRole("button", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit user" });
  await dialog.getByLabel("Name").fill(`Renamed ${id}`);
  await dialog.getByLabel("Email verified").check();
  await dialog.getByLabel("Role").selectOption("admin");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: `Renamed ${id}` })).toBeVisible();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  // Better Auth does not let admins impersonate each other.
  await expect(page.getByRole("button", { name: "Impersonate" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Delete user" })).toBeEnabled();
});

test("see the sessions and organizations of a user", async ({
  page,
  asAdmin,
  createUser,
  createOrganization,
}) => {
  const user = await createUser("Marco");
  const organization = await createOrganization("Globex", user);
  await asAdmin(`/users/${user.id}`);
  await page.getByRole("link", { name: "Sessions" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("No active sessions")).toBeVisible();
  await page.getByRole("navigation", { name: "User" }).getByRole("link", { name: "Organizations" }).click();
  await page.getByRole("link", { name: organization.name }).click();
  await expect(page.getByRole("heading", { name: organization.name })).toBeVisible();
});

test("impersonate a user and go back", async ({ page, asAdmin, createUser }) => {
  const user = await createUser("Marco");
  await asAdmin(`/users/${user.id}`);
  await page.getByRole("button", { name: "Impersonate" }).click();
  await expect(page.getByText("App home page")).toBeVisible();
  const session = await (await page.request.get("/api/auth/get-session")).json();
  expect(session.user.id).toBe(user.id);

  await page.goto(DASHBOARD);
  await expect(page.getByText(user.email)).toBeVisible();
  await page.getByRole("button", { name: "Stop impersonating" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
});

for (const [defaultRole, userRoles, value] of [
  ["member", ["admin", "member"], "member"],
  // The app never defined its default role.
  ["user", ["admin", "member"], ""],
]) {
  test(`a new user does not become an admin by default: ${value || "no role"}`, async ({ page, id, asAdmin }) => {
    await page.route("**/admin-dashboard/session", async (route) => {
      const response = await route.fetch();
      const json = response.ok() ? { ...(await response.json()), defaultRole, userRoles } : undefined;
      await route.fulfill({ response, json });
    });
    await asAdmin("/users/new");
    await expect(page.getByLabel("Role")).toHaveValue(value);
    await page.getByLabel("Name").fill(`New ${id}`);
    await page.getByLabel("Email address").fill(`new-${id}@example.com`);
    await page.getByLabel("Password", { exact: true }).fill("first-password");
    await page.getByLabel("Confirm password").fill("first-password");
    const request = page.waitForRequest("**/admin/create-user");
    await page.getByRole("button", { name: "Create user" }).click();
    expect((await request).postDataJSON().role).toBe(value || undefined);
  });
}
