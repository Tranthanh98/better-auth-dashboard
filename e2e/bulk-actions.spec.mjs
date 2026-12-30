import { readFile } from "node:fs/promises";
import { DASHBOARD, expect, PASSWORD, test } from "./fixtures.mjs";

test("ban, unban and sign out several users in bulk", async ({
  page,
  id,
  asAdmin,
  createUser,
}) => {
  const alice = await createUser("Alice");
  const bob = await createUser("Bob");
  const admin = await asAdmin("/users");

  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("3 users")).toBeVisible();
  await expect(page.getByLabel(`Select ${admin.email}`)).toBeDisabled();

  await page.getByLabel(`Select ${alice.email}`).check();
  await page.getByLabel(`Select ${bob.email}`).check();
  const bar = page.getByRole("region", { name: "Selected users" });
  await expect(bar).toContainText("2 selected");

  await bar.getByRole("button", { name: "Ban", exact: true }).click();
  const banDialog = page.getByRole("dialog", { name: "Ban 2 users?" });
  await expect(banDialog).toContainText(alice.email);
  await expect(banDialog).toContainText(bob.email);
  await banDialog.getByLabel("Reason").fill("Bulk spam");
  await banDialog.getByLabel("Duration").selectOption("7 days");
  await banDialog.getByRole("button", { name: "Ban 2 users" }).click();
  await expect(page.getByRole("dialog", { name: "Done" })).toContainText(
    "2 users banned."
  );
  await page.getByRole("button", { name: "Close" }).click();
  await expect(bar).toBeHidden();
  await expect(
    page.getByRole("row", { name: new RegExp(alice.email) })
  ).toContainText("Banned");
  await expect(
    page.getByRole("row", { name: new RegExp(bob.email) })
  ).toContainText("Banned");

  // Re-banning warns that already-banned users will have their details replaced.
  await page.getByLabel(`Select ${alice.email}`).check();
  await bar.getByRole("button", { name: "Ban", exact: true }).click();
  const rebanDialog = page.getByRole("dialog", { name: "Ban 1 user?" });
  await expect(rebanDialog).toContainText("1 selected user is already banned.");
  await rebanDialog.getByRole("button", { name: "Cancel" }).click();

  await page.getByLabel(`Select ${bob.email}`).check();
  await bar.getByRole("button", { name: "Unban" }).click();
  await page
    .getByRole("dialog", { name: "Unban 2 users?" })
    .getByRole("button", { name: "Unban 2 users" })
    .click();
  await expect(page.getByRole("dialog", { name: "Done" })).toContainText(
    "2 users unbanned."
  );
  await page.getByRole("button", { name: "Close" }).click();
  await expect(
    page.getByRole("row", { name: new RegExp(alice.email) })
  ).not.toContainText("Banned");

  await page.getByLabel(`Select ${alice.email}`).check();
  await bar.getByRole("button", { name: "Sign out everywhere" }).click();
  await page
    .getByRole("dialog", { name: "Sign out 1 user everywhere?" })
    .getByRole("button", { name: "Sign out" })
    .click();
  await expect(page.getByRole("dialog", { name: "Done" })).toContainText(
    "1 user signed out."
  );
  await page.getByRole("button", { name: "Close" }).click();
});

test("protected users fail with a reason and stay selected", async ({
  page,
  id,
  createUser,
  signIn,
}) => {
  const fullAdmin = await createUser("Boss", "admin");
  const regular = await createUser("Regular", "user");
  const support = await createUser("Support", "support");

  await signIn(support.email, PASSWORD, "/users");
  await expect(page).toHaveURL(`${DASHBOARD}/users`);
  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("3 users")).toBeVisible();

  await page.getByLabel(`Select ${fullAdmin.email}`).check();
  await page.getByLabel(`Select ${regular.email}`).check();
  const bar = page.getByRole("region", { name: "Selected users" });
  await expect(bar.getByRole("button", { name: "Ban", exact: true })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Delete" })).toHaveCount(0);
  await expect(
    bar.getByRole("button", { name: "Sign out everywhere" })
  ).toHaveCount(0);

  await bar.getByRole("button", { name: "Ban", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Ban 2 users?" })
    .getByRole("button", { name: "Ban 2 users" })
    .click();

  const resultDialog = page.getByRole("dialog", { name: "Finished with errors" });
  await expect(resultDialog).toContainText("1 succeeded, 1 failed.");
  const failures = resultDialog.getByRole("list", { name: "Failed users" });
  await expect(failures).toContainText(fullAdmin.email);
  await expect(failures).toContainText(/permission|role|cannot/i);
  await resultDialog.getByRole("button", { name: "Close" }).click();

  // Only the failed user stays selected; the regular user is banned.
  await expect(bar).toContainText("1 selected");
  await expect(page.getByLabel(`Select ${fullAdmin.email}`)).toBeChecked();
  await expect(page.getByLabel(`Select ${regular.email}`)).not.toBeChecked();
  await expect(
    page.getByRole("row", { name: new RegExp(regular.email) })
  ).toContainText("Banned");
  await expect(
    page.getByRole("row", { name: new RegExp(fullAdmin.email) })
  ).not.toContainText("Banned");
});

test("delete requires typing the number of selected users", async ({
  page,
  id,
  asAdmin,
  createUser,
}) => {
  const first = await createUser("DelOne");
  const second = await createUser("DelTwo");
  await asAdmin("/users");

  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("3 users")).toBeVisible();

  await page.getByLabel(`Select ${first.email}`).check();
  await page.getByLabel(`Select ${second.email}`).check();
  await page
    .getByRole("region", { name: "Selected users" })
    .getByRole("button", { name: "Delete" })
    .click();

  const dialog = page.getByRole("dialog", { name: "Delete 2 users?" });
  const confirmButton = dialog.getByRole("button", { name: "Delete 2 users" });
  await expect(confirmButton).toBeDisabled();
  await dialog.getByLabel("Type 2 to confirm").fill("1");
  await expect(confirmButton).toBeDisabled();
  await dialog.getByLabel("Type 2 to confirm").fill("2");
  await expect(confirmButton).toBeEnabled();
  await confirmButton.click();

  await expect(page.getByRole("dialog", { name: "Done" })).toContainText(
    "2 users deleted."
  );
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("1 user")).toBeVisible();
});

test("deleting everyone on the last page shows the page before it", async ({
  page,
  id,
  asAdmin,
  createUser,
}) => {
  await Promise.all(
    Array.from({ length: 20 }, (_, index) => createUser(`LastPage${index}`))
  );
  await asAdmin("/users");
  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("21 users")).toBeVisible();
  await page.getByRole("button", { name: "User" }).click();
  // Emails in ascending order put the admin on the first page.
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.locator('tbody input[type="checkbox"]').check();
  await page
    .getByRole("region", { name: "Selected users" })
    .getByRole("button", { name: "Delete" })
    .click();
  await page.getByLabel("Type 1 to confirm").fill("1");
  await page.getByRole("button", { name: "Delete 1 user" }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await expect(page.getByText("20 users")).toBeVisible();
});

test("waits after a 429 rate limit and continues", async ({
  page,
  id,
  asAdmin,
  createUser,
}) => {
  const first = await createUser("RateOne");
  const second = await createUser("RateTwo");
  await asAdmin("/users");

  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("3 users")).toBeVisible();

  let calls = 0;
  await page.route("**/admin/ban-user", async (route) => {
    calls++;
    if (calls === 1) {
      await route.fulfill({
        status: 429,
        headers: { "X-Retry-After": "0.2" },
        contentType: "application/json",
        body: JSON.stringify({ message: "Too many requests" }),
      });
      return;
    }
    await route.continue();
  });

  await page.getByLabel(`Select ${first.email}`).check();
  await page.getByLabel(`Select ${second.email}`).check();
  await page
    .getByRole("region", { name: "Selected users" })
    .getByRole("button", { name: "Ban", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Ban 2 users?" })
    .getByRole("button", { name: "Ban 2 users" })
    .click();

  await expect(page.getByRole("dialog", { name: "Done" })).toContainText(
    "2 users banned."
  );
  expect(calls).toBe(3);
  await page.getByRole("button", { name: "Close" }).click();
});

test("stopping leaves unprocessed users selected and unchanged", async ({
  page,
  id,
  asAdmin,
  createUser,
}) => {
  const first = await createUser("StopOne");
  const second = await createUser("StopTwo");
  const third = await createUser("StopThree");
  await asAdmin("/users");

  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("4 users")).toBeVisible();

  let releaseFirst;
  let firstStarted;
  const firstHit = new Promise((resolve) => {
    firstStarted = resolve;
  });
  const holdFirst = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  let calls = 0;
  await page.route("**/admin/ban-user", async (route) => {
    calls++;
    if (calls === 1) {
      firstStarted();
      await holdFirst;
    }
    await route.continue();
  });

  await page.getByLabel(`Select ${first.email}`).check();
  await page.getByLabel(`Select ${second.email}`).check();
  await page.getByLabel(`Select ${third.email}`).check();
  await page
    .getByRole("region", { name: "Selected users" })
    .getByRole("button", { name: "Ban", exact: true })
    .click();
  await page
    .getByRole("dialog", { name: "Ban 3 users?" })
    .getByRole("button", { name: "Ban 3 users" })
    .click();

  await firstHit;
  await page.getByRole("button", { name: "Stop" }).click();
  releaseFirst();

  const stoppedDialog = page.getByRole("dialog", { name: "Action stopped" });
  await expect(stoppedDialog).toContainText("1 succeeded, 2 not processed.");
  await stoppedDialog.getByRole("button", { name: "Close" }).click();

  expect(calls).toBe(1);
  const bar = page.getByRole("region", { name: "Selected users" });
  await expect(bar).toContainText("2 selected");
  await expect(page.getByLabel(`Select ${first.email}`)).not.toBeChecked();
  await expect(page.getByLabel(`Select ${second.email}`)).toBeChecked();
  await expect(page.getByLabel(`Select ${third.email}`)).toBeChecked();
  await expect(
    page.getByRole("row", { name: new RegExp(second.email) })
  ).not.toContainText("Banned");
  await expect(
    page.getByRole("row", { name: new RegExp(third.email) })
  ).not.toContainText("Banned");
});

test("selection spans pages, survives sorting, clears on filter/search, and row link still opens user", async ({
  page,
  id,
  asAdmin,
  createUser,
}) => {
  const users = await Promise.all(
    Array.from({ length: 22 }, (_, index) =>
      createUser(`PageUser${String(index).padStart(2, "0")}`)
    )
  );
  await asAdmin("/users");

  await page.getByLabel("Search users").fill(id);
  await expect(page.getByText("23 users")).toBeVisible();

  // Select all on page 1 (20 rows; may include the admin so at least 19 selected).
  const selectAll = page.getByLabel("Select all on this page");
  await selectAll.check();
  const bar = page.getByRole("region", { name: "Selected users" });
  await expect(bar).toContainText(/(19|20) selected/);
  await selectAll.uncheck();
  await expect(bar).toBeHidden();

  // Sort by unique email so page 1 and page 2 never overlap.
  await page.getByRole("button", { name: "User" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(20);

  // Select one on page 1 and one on page 2.
  const firstOnPage1 = page.locator('tbody input[type="checkbox"]:not(:disabled)').first();
  await firstOnPage1.check();
  await expect(bar).toContainText("1 selected");

  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(3);
  const firstOnPage2 = page.locator('tbody input[type="checkbox"]:not(:disabled)').first();
  await firstOnPage2.check();
  await expect(bar).toContainText("2 selected");

  // Sorting keeps the selection.
  await page.getByRole("button", { name: "Joined" }).click();
  await expect(bar).toContainText("2 selected");

  // Changing filter clears the selection.
  await page.getByRole("button", { name: "Banned" }).click();
  await expect(bar).toBeHidden();

  // Changing search clears the selection.
  await page.getByRole("button", { name: "All" }).click();
  await page.locator('tbody input[type="checkbox"]:not(:disabled)').first().check();
  await expect(bar).toContainText("1 selected");
  await page.getByLabel("Search users").fill(users[0].email);
  await expect(bar).toBeHidden();

  // Clicking the row outside the checkbox still opens the user detail page.
  await page.getByRole("link", { name: users[0].name }).click();
  await expect(page).toHaveURL(`${DASHBOARD}/users/${users[0].id}`);
});

test("enforces the 100-user selection cap and stops on repeated 429 or network failure", async ({
  page,
  id,
  asAdmin,
  createUser,
}) => {
  const realUser = await createUser("NetFail");
  await asAdmin("/users");

  // Fake 101 selectable users across pages to verify the 100-user cap quickly.
  const now = new Date().toISOString();
  const fakeUsers = Array.from({ length: 101 }, (_, i) => ({
    id: `fake-${i}`,
    name: `Fake ${i}`,
    email: `fake-${String(i).padStart(3, "0")}@example.com`,
    image: null,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
    role: "user",
    banned: false,
    banReason: null,
    banExpires: null,
  }));
  await page.route("**/admin-dashboard/users?*", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("search") !== "cap-check") {
      return route.continue();
    }
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const limit = Number(url.searchParams.get("limit") ?? 20);
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        users: fakeUsers.slice(offset, offset + limit),
        total: fakeUsers.length,
        limit,
        offset,
      }),
    });
  });

  await page.getByLabel("Search users").fill("cap-check");
  await expect(page.getByText("101 users")).toBeVisible();
  const bar = page.getByRole("region", { name: "Selected users" });
  for (let p = 0; p < 5; p++) {
    await expect(
      page.getByLabel(`Select fake-${String(p * 20).padStart(3, "0")}@example.com`)
    ).toBeVisible();
    await page.getByLabel("Select all on this page").check();
    await expect(bar).toContainText(`${(p + 1) * 20} selected`);
    await page.getByRole("button", { name: "Next" }).click();
  }
  await expect(bar).toContainText("100 selected");
  await expect(bar).toContainText("At most 100 users can be selected");
  const lastCheckbox = page.getByLabel("Select fake-100@example.com");
  await expect(lastCheckbox).toBeDisabled();
  await expect(lastCheckbox).toHaveAttribute(
    "title",
    "At most 100 users can be selected"
  );
  await bar.getByRole("button", { name: "Clear" }).click();
  await expect(bar).toBeHidden();

  // Three 429 refusals in a row stop the action and keep the user selected.
  await page.getByLabel("Search users").fill(realUser.email);
  await expect(page.getByText("1 user")).toBeVisible();
  let refusals = 0;
  await page.route("**/admin/ban-user", async (route) => {
    refusals++;
    await route.fulfill({
      status: 429,
      headers: { "X-Retry-After": "0.05" },
      contentType: "application/json",
      body: JSON.stringify({ message: "Too many requests" }),
    });
  });
  await page.getByLabel(`Select ${realUser.email}`).check();
  await bar.getByRole("button", { name: "Ban", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Ban 1 user?" })
    .getByRole("button", { name: "Ban 1 user" })
    .click();
  const stopped429 = page.getByRole("dialog", { name: "Action stopped" });
  await expect(stopped429).toContainText("rate-limit");
  expect(refusals).toBe(3);
  await stopped429.getByRole("button", { name: "Close" }).click();
  await expect(bar).toContainText("1 selected");

  // A network error stops the action and keeps the user selected.
  await page.unroute("**/admin/ban-user");
  await page.route("**/admin/ban-user", (route) => route.abort("failed"));
  await bar.getByRole("button", { name: "Ban", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Ban 1 user?" })
    .getByRole("button", { name: "Ban 1 user" })
    .click();
  const stoppedNet = page.getByRole("dialog", { name: "Action stopped" });
  await expect(stoppedNet).toContainText("Connection lost");
  await stoppedNet.getByRole("button", { name: "Close" }).click();
  await expect(bar).toContainText("1 selected");
});

test.describe("export users as CSV", () => {
  test.use({ baseURL: "http://localhost:4302" });

  test("exports matching users with custom fields, escapes formulas, warns on truncation, and logs export", async ({
    page,
    id,
    asAdmin,
    request,
  }) => {
    const formulaEmail = `formula-${id}@example.com`;
    const response = await request.post("/test/user", {
      data: {
        name: `=SUM(1,2) ${id}`,
        email: formulaEmail,
        password: PASSWORD,
      },
    });
    expect(response.ok()).toBe(true);

    await asAdmin("/users");
    await page.getByLabel("Search users").fill(id);
    await expect(page.getByText("2 users")).toBeVisible();

    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export CSV" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/^users-.*\.csv$/);
    const csv = await readFile(await download.path(), "utf8");
    const [header] = csv.replace(/^\ufeff/, "").split("\r\n");
    expect(header).toContain("companyName");
    expect(header).toContain("plan");
    expect(header).not.toContain("secretNote");
    expect(csv).not.toContain("never-show-this");
    expect(csv).toContain(formulaEmail);
    expect(csv).toContain(`"'=SUM(1,2) ${id}"`);

    // Audit log records the export.
    await page.getByRole("link", { name: "Audit log" }).click();
    await expect(
      page.getByRole("row", { name: /Export users/ }).first()
    ).toContainText(`rows: 2`);

    // Truncated export shows a notice on the users page.
    await page.goto(`${DASHBOARD}/users`);
    await page.route("**/admin-dashboard/users/export**", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          csv: "id,email\r\n1,a@example.com",
          rows: 10000,
          isTruncated: true,
        }),
      })
    );
    const truncatedDownload = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export CSV" }).click();
    await truncatedDownload;
    await expect(
      page.getByText(/Only the first 10,000 users were exported/)
    ).toBeVisible();
  });
});
