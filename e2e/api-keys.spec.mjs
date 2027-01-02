import { expect, PASSWORD, test } from "./fixtures.mjs";

test("stop the API keys of a user", async ({ page, asAdmin, createUser, browser }) => {
  const user = await createUser("Keys");
  const context = await browser.newContext();
  const { request } = context;
  const headers = { origin: new URL(test.info().project.use.baseURL).origin };
  const post = async (path, data) => {
    const response = await request.post(`/api/auth${path}`, { headers, data });
    expect(response.ok(), await response.text()).toBe(true);
    return response.json();
  };
  await post("/sign-in/email", { email: user.email, password: PASSWORD });
  const leaked = await post("/api-key/create", { name: "Leaked" });
  await post("/api-key/create", { name: "Backup", expiresIn: 172_800 });
  await context.close();

  const script = await browser.newContext();
  const works = async () => {
    const response = await script.request.get("/api/auth/get-session", {
      headers: { "x-api-key": leaked.key },
    });
    return response.ok() && Boolean((await response.json())?.user);
  };
  expect(await works()).toBe(true);

  await asAdmin(`/users/${user.id}`);
  const keys = page.getByRole("region", { name: "API keys" });
  const row = keys.getByRole("listitem").filter({ hasText: "Leaked" });
  await expect(row).toContainText("Active");
  await expect(row).toContainText(`${leaked.start}…`);
  await expect(keys).not.toContainText(leaked.key);
  await row.getByRole("button", { name: "Disable Leaked" }).click();
  await expect(row).toContainText("Disabled");
  expect(await works()).toBe(false);
  await row.getByRole("button", { name: "Enable Leaked" }).click();
  await expect(row).toContainText("Active");

  await page.getByRole("button", { name: "Ban user" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Ban user" }).click();
  await expect(keys.getByRole("status")).toContainText("2 active API keys can still work");
  await row.getByRole("button", { name: "Delete Leaked" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete API key" }).click();
  await expect(row).toHaveCount(0);
  await expect(keys.getByRole("status")).toContainText("1 active API key can still work");
  expect(await works()).toBe(false);
  await script.close();

  await page.getByRole("navigation", { name: "User" }).getByRole("link", { name: "History" }).click();
  const history = page.getByRole("region", { name: "Admin history" });
  await expect(history.getByRole("row", { name: /Delete API key.*API key: Leaked/ })).toBeVisible();
});

test("a storage problem only affects the section", async ({ page, asAdmin, createUser }) => {
  const user = await createUser("Broken");
  let isBroken = true;
  await page.route("**/admin-dashboard/user/api-keys*", (route) =>
    isBroken ? route.fulfill({ status: 500, json: { message: "Storage is down" } }) : route.continue()
  );
  await asAdmin(`/users/${user.id}`);
  const keys = page.getByRole("region", { name: "API keys" });
  await expect(keys.getByRole("alert")).toContainText("Storage is down");
  await expect(page.getByRole("region", { name: "Account" })).toContainText(user.email);
  isBroken = false;
  await keys.getByRole("button", { name: "Try again" }).click();
  await expect(keys.getByText("None")).toBeVisible();
});
