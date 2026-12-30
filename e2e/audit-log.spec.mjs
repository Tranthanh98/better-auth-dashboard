import { readFile } from "node:fs/promises";
import { DASHBOARD, expect, test } from "./fixtures.mjs";

test("admin actions appear in the history and the audit log", async ({
  page,
  asAdmin,
  createUser,
}) => {
  const user = await createUser("Marco");
  const admin = await asAdmin(`/users/${user.id}`);
  const history = page.getByRole("region", { name: "Admin History" });
  await expect(history.getByText("No entries found")).toBeVisible();

  await page.getByRole("button", { name: "Ban User" }).click();
  const dialog = page.getByRole("dialog", { name: "Ban user" });
  await dialog.getByLabel(/Ban Reason/).fill("Spam");
  await dialog.getByRole("button", { name: "Ban User" }).click();
  await expect(history.getByRole("row", { name: /Ban user/ })).toContainText("reason: Spam");
  await page.getByRole("button", { name: "Unban User" }).click();
  await expect(history.getByRole("row", { name: /Unban user/ })).toBeVisible();

  await page.getByRole("link", { name: "Audit Log" }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/audit-log`);
  await page.getByLabel("Admin or target").fill(admin.email);
  await expect(page.getByText("2 entries found")).toBeVisible();
  await page.getByLabel("Action").selectOption("Ban user");
  await expect(page.getByText("1 entry found")).toBeVisible();
  await page.getByLabel("To", { exact: true }).fill("2020-01-01");
  await expect(page.getByText("0 entries found")).toBeVisible();
  await page.getByLabel("To", { exact: true }).fill("");
  await expect(page.getByRole("link", { name: user.email })).toBeVisible();

  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export CSV" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^audit-log-.*\.csv$/);
  const csv = await readFile(await download.path(), "utf8");
  expect(csv).toContain(user.email);
  expect(csv.trim().split("\r\n")).toHaveLength(2);
});
