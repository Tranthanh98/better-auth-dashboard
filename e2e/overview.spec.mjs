import { DASHBOARD, expect, test } from "./fixtures.mjs";

test("the overview shows figures and charts", async ({ page, asAdmin, createUser }) => {
  const user = await createUser("Marco");
  await asAdmin("");
  await expect(page.getByText("Total users").first()).toBeVisible();
  await expect(page.getByRole("img", { name: /^New users, / })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Sign-ups by weekday/ })).toBeVisible();

  await page.getByRole("button", { name: "7 days" }).click();
  await page.getByRole("button", { name: "Show table" }).click();
  await expect(
    page.getByRole("region", { name: "Growth" }).getByRole("row")
  ).toHaveCount(8);

  await page
    .getByRole("region", { name: "New users" })
    .getByRole("link", { name: "View all" })
    .click();
  await page.getByLabel("Search users").fill(user.email);
  await expect(page.getByRole("link", { name: user.name })).toBeVisible();
});

test("failed actions need attention", async ({ page, asAdmin }) => {
  const admin = await asAdmin("/users");
  const failed = await page.request.post("/api/auth/admin/ban-user", {
    data: { userId: admin.id },
    headers: { origin: new URL(page.url()).origin },
  });
  expect(failed.ok()).toBe(false);
  await page.goto(DASHBOARD);
  await page.getByRole("link", { name: /Failed admin actions/ }).click();
  await expect(page.getByLabel("Result")).toHaveValue("failed");
  await expect(page.getByRole("row", { name: new RegExp(admin.email) }).first()).toBeVisible();
});

test("quick search opens users and pages with the keyboard", async ({
  page,
  asAdmin,
  createUser,
}) => {
  const user = await createUser("Marco");
  await asAdmin("");
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "Search" });
  await page.keyboard.type(user.email);
  await expect(dialog.getByRole("option", { name: user.name })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${DASHBOARD}/users/${user.id}`);

  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("audit");
  await expect(dialog.getByRole("option", { name: "Audit log" })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${DASHBOARD}/audit-log`);
});

test("the color mode is remembered", async ({ page, asAdmin }) => {
  await asAdmin("");
  const getBackground = () =>
    page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await getBackground()).toBe("rgb(255, 255, 255)");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitemradio", { name: "Dark" }).click();
  expect(await getBackground()).toBe("rgb(10, 10, 10)");
  await page.reload();
  expect(await getBackground()).toBe("rgb(10, 10, 10)");
});
