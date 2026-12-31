import { readFile } from "node:fs/promises";
import { DASHBOARD, expect, test } from "./fixtures.mjs";

test("admin actions appear in the history and the audit log", async ({
  page,
  asAdmin,
  createUser,
}) => {
  const user = await createUser("Marco");
  const admin = await asAdmin(`/users/${user.id}?tab=history`);
  const history = page.getByRole("region", { name: "Admin history" });
  await expect(history.getByText("No entries found")).toBeVisible();

  const tabs = page.getByRole("navigation", { name: "User" });
  await tabs.getByRole("link", { name: "Overview" }).click();
  await page.getByRole("button", { name: "Ban user" }).click();
  const dialog = page.getByRole("dialog", { name: `Ban ${user.name}?` });
  await dialog.getByLabel("Reason").fill("Spam");
  await dialog.getByRole("button", { name: "Ban user" }).click();
  await page.getByRole("button", { name: "Unban user" }).click();
  await expect(page.getByRole("button", { name: "Ban user", exact: true })).toBeVisible();
  await tabs.getByRole("link", { name: "History" }).click();
  await expect(history.getByRole("row", { name: /Ban user/ })).toContainText("reason: Spam");
  await expect(history.getByRole("row", { name: /Unban user/ })).toBeVisible();

  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/audit-log`);
  await page.getByLabel("Admin or target").fill(admin.email);
  await expect(page.getByText("2 entries")).toBeVisible();
  await page.getByLabel("Action").selectOption("Ban user");
  await expect(page.getByText("1 entry")).toBeVisible();
  await page.getByLabel("To", { exact: true }).fill("2020-01-01");
  await expect(page.getByText("0 entries")).toBeVisible();
  await page.getByLabel("To", { exact: true }).fill("");
  await expect(page.getByRole("link", { name: user.email })).toBeVisible();

  const exporting = page.waitForRequest((request) =>
    request.url().includes("/admin-dashboard/audit-log/export")
  );
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const [exportRequest, download] = await Promise.all([exporting, downloading]);
  expect(new URL(exportRequest.url()).searchParams.get("search")).toBe(admin.email);
  expect(download.suggestedFilename()).toMatch(/^audit-log-.*\.csv$/);
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toContain(user.email);
  expect(csv.trim().split("\r\n")).toHaveLength(2);
});

test("account events show an attack on an account", async ({ page, asAdmin, createUser, request }) => {
  const user = await createUser("Attacked");
  for (let attempt = 0; attempt < 11; attempt++) {
    const response = await request.post("/api/auth/sign-in/email", {
      data: { email: user.email, password: "wrong-password" },
    });
    expect(response.status()).toBe(401);
  }
  await asAdmin("");
  await page.getByRole("link", { name: /Accounts with many failed sign-ins/ }).click();
  const entries = page.getByRole("group", { name: "Entries" });
  await expect(entries.getByRole("button", { name: "Account events" })).toHaveAttribute("aria-pressed", "true");
  await page.getByLabel("User", { exact: true }).fill(user.email);
  // Attempts are split when the hour changes during the test.
  await expect(page.getByRole("row", { name: /Failed sign-in/ }).first()).toContainText("attempts, latest");
  await page.getByRole("link", { name: user.email }).first().click();

  await page.getByRole("navigation", { name: "User" }).getByRole("link", { name: "History" }).click();
  await expect(page.getByRole("region", { name: "Admin history" })).toBeVisible();
  await page.getByRole("button", { name: "Account events" }).click();
  const history = page.getByRole("region", { name: "Account events" });
  await expect(history.getByRole("row", { name: /Failed sign-in/ }).first()).toBeVisible();
  await expect(history.getByRole("row", { name: /Sign up/ })).toBeVisible();
});
