import { DASHBOARD, PASSWORD, expect, test } from "./fixtures.mjs";

test("pages make no action requests and show no panel when no actions are configured", async ({
  page,
  asAdmin,
  createUser,
  createOrganization,
}) => {
  const actionRequests = [];
  page.on("request", (request) => {
    if (
      request.url().includes("/admin-dashboard/") &&
      request.url().includes("/actions")
    ) {
      actionRequests.push(request.url());
    }
  });

  const user = await createUser("PlainUser");
  const org = await createOrganization("PlainOrg", user);

  await asAdmin(`/users/${user.id}`);
  await expect(page.getByRole("region", { name: "Account" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Actions" })).toHaveCount(0);

  await page.goto(`${DASHBOARD}/organizations/${org.id}`);
  await expect(page.getByRole("region", { name: "Members" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Actions" })).toHaveCount(0);
  expect(actionRequests).toEqual([]);
});

test.describe("with custom actions", () => {
  test.use({ baseURL: "http://localhost:4303" });

  test("runs user and organization actions, refreshes data, and records audit entries", async ({
    page,
    asAdmin,
    createUser,
    createOrganization,
  }) => {
    const user = await createUser("Customer");
    const org = await createOrganization("ActionOrg", user);
    await asAdmin(`/users/${user.id}`);

    const actionsPanel = page.getByRole("region", { name: "Actions" });
    await expect(actionsPanel).toBeVisible();
    await expect(actionsPanel).toContainText("Grant credits");
    await expect(actionsPanel).toContainText("Reset credits");

    await actionsPanel.getByRole("button", { name: "Grant credits" }).click();
    const dialog = page.getByRole("dialog", { name: "Grant credits" });
    await expect(dialog).toContainText("Adds credits to this user's balance.");
    await dialog.getByLabel("Credits").fill("50");
    await dialog.getByLabel("Reason").selectOption("support");
    await dialog.getByLabel("Note").fill("Private support note");
    await dialog.getByLabel("Send receipt").check();
    await dialog.getByLabel("Expires at").fill("2026-06-15T12:30");
    await dialog.getByRole("button", { name: "Grant credits" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.getByRole("status")).toContainText("Added 50 credits");
    await expect(
      page.getByRole("region", { name: "Custom fields" })
    ).toContainText("50");

    // Action returning nothing shows "<label>: done".
    await actionsPanel.getByRole("button", { name: "Reset credits" }).click();
    const resetDialog = page.getByRole("dialog", { name: "Reset credits" });
    await resetDialog.getByRole("button", { name: "Reset credits" }).click();
    await expect(resetDialog).toBeHidden();
    await expect(page.getByRole("status")).toContainText("Reset credits: done");
    await expect(
      page.getByRole("region", { name: "Custom fields" })
    ).toContainText("0");

    // History shows "Run action" with audited value and non-audited field names only.
    await page
      .getByRole("navigation", { name: "User" })
      .getByRole("link", { name: "History" })
      .click();
    const history = page.getByRole("region", { name: "Admin history" });
    const grantRow = history.getByRole("row", {
      name: /Run action.*grant-credits/,
    });
    await expect(grantRow).toContainText("amount: 50");
    await expect(grantRow).toContainText("note");
    await expect(history).not.toContainText("Private support note");

    // Organization action refreshes organization data.
    await page.goto(`${DASHBOARD}/organizations/${org.id}`);
    const orgActions = page.getByRole("region", { name: "Actions" });
    await expect(orgActions).toBeVisible();
    await orgActions.getByRole("button", { name: "Add seats" }).click();
    const seatsDialog = page.getByRole("dialog", { name: "Add seats" });
    await seatsDialog.getByLabel("Extra seats").fill("10");
    await seatsDialog.getByRole("button", { name: "Add seats" }).click();
    await expect(seatsDialog).toBeHidden();
    await expect(page.getByRole("status")).toContainText(
      "Seat limit is now 15"
    );
    await expect(
      page.getByRole("region", { name: "Custom fields" })
    ).toContainText("15");

    // Audit log filter works for user and organization run-action.
    await page.goto(`${DASHBOARD}/audit-log`);
    await page.getByLabel("Action").selectOption("user.run-action");
    await expect(page.getByRole("table")).toContainText("Run action");
    await expect(page.getByRole("table")).toContainText("grant-credits");
    await page.getByLabel("Action").selectOption("organization.run-action");
    await expect(page.getByRole("table")).toContainText("add-seats");
  });

  test("keeps dialog open with typed values after { error } and reuses the same runId on retry", async ({
    page,
    request,
    asAdmin,
    createUser,
  }) => {
    const user = await createUser("RetryUser");
    await asAdmin(`/users/${user.id}`);

    const actionsPanel = page.getByRole("region", { name: "Actions" });
    await actionsPanel.getByRole("button", { name: "Grant credits" }).click();
    const dialog = page.getByRole("dialog", { name: "Grant credits" });

    await dialog.getByLabel("Credits").fill("-5");
    await dialog.getByLabel("Reason").selectOption("promotion");
    await dialog.getByLabel("Note").fill("Keep this typed note");
    await dialog.getByRole("button", { name: "Grant credits" }).click();

    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("alert")).toContainText(
      "Credits must be greater than zero"
    );
    await expect(dialog.getByLabel("Credits")).toHaveValue("-5");
    await expect(dialog.getByLabel("Reason")).toHaveValue("promotion");
    await expect(dialog.getByLabel("Note")).toHaveValue("Keep this typed note");

    // Fix the amount and submit again from the same dialog -> same runId.
    await dialog.getByLabel("Credits").fill("25");
    await dialog.getByRole("button", { name: "Grant credits" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("status")).toContainText("Added 25 credits");
    await expect(
      page.getByRole("region", { name: "Custom fields" })
    ).toContainText("25");

    const runsResponse = await request.post("/test/actionRuns", {
      data: { targetId: user.id },
    });
    const runs = await runsResponse.json();
    expect(runs).toHaveLength(2);
    expect(runs[0].runId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    expect(runs[1].runId).toBe(runs[0].runId);
  });

  test("hides admin-only actions from a support admin and hides actions on protected users", async ({
    page,
    createUser,
    createOrganization,
    signIn,
  }) => {
    const admin = await createUser("FullAdmin", "admin");
    const support = await createUser("SupportAdmin", "support");
    const customer = await createUser("RegularUser");
    const org = await createOrganization("SupportOrg", customer);

    await signIn(support.email, PASSWORD, `/users/${customer.id}`);
    const userPanel = page.getByRole("region", { name: "Actions" });
    await expect(userPanel).toBeVisible();
    await expect(
      userPanel.getByRole("button", { name: "Grant credits" })
    ).toBeVisible();
    await expect(
      userPanel.getByRole("button", { name: "Reset credits" })
    ).toHaveCount(0);

    // Protected user (full admin) shows no Actions panel for support.
    await page.goto(`${DASHBOARD}/users/${admin.id}`);
    await expect(page.getByText("You can only view this user")).toBeVisible();
    await expect(page.getByRole("region", { name: "Actions" })).toHaveCount(0);

    // Organization page hides admin-only action from support.
    await page.goto(`${DASHBOARD}/organizations/${org.id}`);
    const orgPanel = page.getByRole("region", { name: "Actions" });
    await expect(orgPanel).toBeVisible();
    await expect(
      orgPanel.getByRole("button", { name: "Add seats" })
    ).toBeVisible();
    await expect(
      orgPanel.getByRole("button", { name: "Purge cache" })
    ).toHaveCount(0);
  });

  test("reloads page data once after closing a dialog with a failed run, not while open or after plain cancel", async ({
    page,
    asAdmin,
    createUser,
    createOrganization,
  }) => {
    const user = await createUser("PartialFailUser");
    const org = await createOrganization("PartialFailOrg", user);
    await asAdmin(`/users/${user.id}`);

    const userFields = page.getByRole("region", { name: "Custom fields" });
    const userPanel = page.getByRole("region", { name: "Actions" });
    await expect(userFields).toContainText("0");
    await expect(
      userPanel.getByRole("button", { name: "Partial fail" })
    ).toBeVisible();

    const reloads = [];
    page.on("request", (request) => {
      const url = request.url();
      if (
        url.includes("/admin-dashboard/user/summary") ||
        url.includes("/admin-dashboard/user/actions") ||
        url.includes("/admin-dashboard/organization?") ||
        url.includes("/admin-dashboard/organization/actions")
      ) {
        reloads.push(url);
      }
    });

    // Canceling a dialog without running makes no reload requests.
    await userPanel.getByRole("button", { name: "Partial fail" }).click();
    const cancelDialog = page.getByRole("dialog", { name: "Partial fail" });
    await cancelDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(cancelDialog).toBeHidden();
    expect(reloads).toEqual([]);

    // Running an action that changes data and throws keeps the dialog open without reloading.
    await userPanel.getByRole("button", { name: "Partial fail" }).click();
    const failDialog = page.getByRole("dialog", { name: "Partial fail" });
    await failDialog.getByLabel("Note").fill("Keep while open");
    await failDialog.getByRole("button", { name: "Partial fail" }).click();

    await expect(failDialog).toBeVisible();
    await expect(failDialog.getByRole("alert")).toContainText(
      "The action failed"
    );
    await expect(failDialog.getByLabel("Note")).toHaveValue("Keep while open");
    expect(reloads).toEqual([]);

    // Closing the dialog reloads user data, custom fields, actions list, and history once.
    await failDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(failDialog).toBeHidden();
    await expect(userFields).toContainText("77");
    await expect(
      userPanel.getByRole("button", { name: "Partial fail" })
    ).toHaveCount(0);
    expect(reloads.filter((url) => url.includes("/user/actions"))).toHaveLength(
      1
    );
    expect(reloads.filter((url) => url.includes("/user/summary"))).toHaveLength(
      1
    );

    await page
      .getByRole("navigation", { name: "User" })
      .getByRole("link", { name: "History" })
      .click();
    await expect(
      page.getByRole("region", { name: "Admin history" })
    ).toContainText("partial-fail");

    // Same behavior on the organization page.
    await page.goto(`${DASHBOARD}/organizations/${org.id}`);
    const orgFields = page.getByRole("region", { name: "Custom fields" });
    const orgPanel = page.getByRole("region", { name: "Actions" });
    await expect(orgFields).toContainText("5");
    await expect(
      orgPanel.getByRole("button", { name: "Partial org fail" })
    ).toBeVisible();

    reloads.length = 0;
    await orgPanel.getByRole("button", { name: "Partial org fail" }).click();
    const orgDialog = page.getByRole("dialog", { name: "Partial org fail" });
    await orgDialog.getByRole("button", { name: "Partial org fail" }).click();

    await expect(orgDialog).toBeVisible();
    await expect(orgDialog.getByRole("alert")).toContainText(
      "The action failed"
    );
    expect(reloads).toEqual([]);

    await orgDialog.getByRole("button", { name: "Cancel" }).click();
    await expect(orgDialog).toBeHidden();
    await expect(orgFields).toContainText("42");
    await expect(
      orgPanel.getByRole("button", { name: "Partial org fail" })
    ).toHaveCount(0);
    await expect(
      page.getByRole("region", { name: "Admin history" })
    ).toContainText("org-partial-fail");
    expect(
      reloads.filter((url) => url.includes("/organization/actions"))
    ).toHaveLength(1);
  });

  test("renders ISO date-time strings in options, messages, and errors, and handles non-JSON 502 errors", async ({
    page,
    asAdmin,
    createUser,
  }) => {
    const user = await createUser("DateTextUser");
    await asAdmin(`/users/${user.id}`);

    const actionsPanel = page.getByRole("region", { name: "Actions" });
    await expect(actionsPanel).toContainText("2026-01-31T10:00:00.000Z");

    await actionsPanel.getByRole("button", { name: "Schedule window" }).click();
    const dialog = page.getByRole("dialog", { name: "Schedule window" });
    await expect(dialog).toContainText("2026-01-31T10:00:00.000Z");

    // ISO date-time in error response stays exact text.
    await dialog.getByLabel("Window").selectOption("2026-02-01T12:00:00.000Z");
    await dialog.getByRole("button", { name: "Schedule window" }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("alert")).toHaveText(
      "2026-02-01T12:00:00.000Z"
    );

    // Non-JSON 502 proxy HTML error body is handled cleanly.
    await page.route(
      "**/api/auth/admin-dashboard/user/run-action",
      (route) =>
        route.fulfill({
          status: 502,
          contentType: "text/html",
          body: "<html><body><h1>502 Bad Gateway</h1></body></html>",
        }),
      { times: 1 }
    );
    await dialog.getByLabel("Window").selectOption("2026-01-31T10:00:00.000Z");
    await dialog.getByRole("button", { name: "Schedule window" }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("alert")).toContainText(
      "Request failed (502)"
    );

    // ISO date-time in success message stays exact text.
    await dialog.getByRole("button", { name: "Schedule window" }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole("status")).toContainText(
      "2026-01-31T10:00:00.000Z"
    );
  });
});
