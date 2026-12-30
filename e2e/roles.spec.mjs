import { DASHBOARD, expect, PASSWORD, test } from "./fixtures.mjs";

test("a support role only sees what it can do", async ({ page, id, createUser, signIn }) => {
  const support = await createUser("Support", "support");
  const user = await createUser("Marco");
  await signIn(support.email, PASSWORD, "/users");
  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("2 users")).toBeVisible();
  await expect(page.getByRole("link", { name: "Create user" })).toHaveCount(0);

  await page.getByRole("link", { name: user.name }).click();
  await expect(page.getByRole("button", { name: "Ban user" })).toBeEnabled();
  for (const name of ["Set password", "Impersonate", "Delete user", "Sign out everywhere"]) {
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  }
  await page.getByRole("button", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit user" });
  await expect(dialog.getByLabel("Email address")).toHaveCount(0);
  await expect(dialog.getByLabel("Role")).toHaveCount(0);
  await dialog.getByLabel("Name").fill(`Renamed ${id}`);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: `Renamed ${id}` })).toBeVisible();

  await page.getByRole("link", { name: "Sessions" }).click();
  await expect(page.getByText("Unknown device").or(page.getByText(/Expires/)).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign out" })).toHaveCount(0);

  await page.goto(`${DASHBOARD}/users/new`);
  await expect(page.getByText("Your role cannot create users.")).toBeVisible();
});

test("a support role cannot act on a full admin", async ({ page, createUser, signIn }) => {
  const support = await createUser("Support", "support");
  const admin = await createUser("Boss", "admin");
  await signIn(support.email, PASSWORD, `/users/${admin.id}`);
  await expect(page.getByText("You can only view this user")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Ban user" })).toBeDisabled();
  await expect(page.getByRole("link", { name: "Sessions" })).toHaveCount(0);
});

test("admins can manage each other but not ban themselves", async ({ page, asAdmin, createUser }) => {
  const other = await createUser("Boss", "admin");
  const admin = await asAdmin(`/users/${other.id}`);
  await expect(page.getByRole("button", { name: "Ban user" })).toBeEnabled();
  await page.goto(`${DASHBOARD}/users/${admin.id}`);
  await expect(page.getByText("You cannot ban or delete your own account.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete user" })).toBeDisabled();
});
