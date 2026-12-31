import { DASHBOARD, expect, test } from "./fixtures.mjs";

test("pages do not mention custom fields when none are configured", async ({
  page,
  asAdmin,
  createUser,
  createOrganization,
}) => {
  const user = await createUser("Plain");
  const org = await createOrganization("PlainOrg", user);
  await asAdmin(`/users/${user.id}`);
  await expect(page.getByRole("region", { name: "Account" })).toBeVisible();
  await expect(page.getByText("Custom fields")).toHaveCount(0);

  await page.goto(`${DASHBOARD}/organizations/${org.id}`);
  await expect(page.getByRole("region", { name: "Members" })).toBeVisible();
  await expect(page.getByText("Custom fields")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit fields" })).toHaveCount(0);
});

test.describe("with additional fields", () => {
  test.use({ baseURL: "http://localhost:4302" });

  test("text that looks like a date stays as it is", async ({ page, id, asAdmin }) => {
    // SQLite apps get list items back in this format from Better Auth.
    const text = "2026-01-01T00:00:00.000Z";
    await asAdmin("/users/new");
    await page.getByLabel("Name", { exact: true }).fill(`Dates ${id}`);
    await page.getByLabel("Email address").fill(`dates-${id}@example.com`);
    await page.getByLabel("Password", { exact: true }).fill("first-password");
    await page.getByLabel("Confirm password").fill("first-password");
    await page.getByLabel("Company name").fill(text);
    await page.getByLabel("Tags").fill(`${text}\nbeta`);
    await page.getByRole("button", { name: "Create user" }).click();

    const panel = page.getByRole("region", { name: "Custom fields" });
    await expect(panel).toContainText(`${text}, beta`);
    await panel.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByLabel("Company name")).toHaveValue(text);
    await expect(page.getByLabel("Tags")).toHaveValue(`${text}\nbeta`);
  });

  test("create a user with custom fields, validate them and edit them", async ({
    page,
    id,
    asAdmin,
  }) => {
    const email = `custom-${id}@example.com`;
    await asAdmin("/users/new");
    await page.getByLabel("Name", { exact: true }).fill(`Custom ${id}`);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill("first-password");
    await page.getByLabel("Confirm password").fill("first-password");

    // Required field without a default blocks creation and names the field.
    await page.getByRole("button", { name: "Create user" }).click();
    await expect(page.getByRole("alert")).toContainText("Company name");
    await expect(page).toHaveURL(`${DASHBOARD}/users/new`);

    // Invalid JSON shows a clear message.
    await page.getByLabel("Company name").fill("https://example.com");
    await page.getByLabel("Plan").selectOption("pro");
    await page.getByLabel("Tags").fill("alpha\nbeta");
    await page.getByLabel("Meta").fill("{not-json");
    await page.getByRole("button", { name: "Create user" }).click();
    await expect(page.getByRole("alert")).toContainText("valid JSON");

    await page.getByLabel("Meta").fill('{"tier": 2}');
    await page.getByRole("button", { name: "Create user" }).click();
    await expect(page.getByRole("heading", { name: `Custom ${id}` })).toBeVisible();

    const panel = page.getByRole("region", { name: "Custom fields" });
    await expect(panel).toContainText("https://example.com");
    await expect(panel.getByRole("link")).toHaveCount(0);
    await expect(panel).toContainText("pro");
    await expect(panel).toContainText("alpha, beta");
    await expect(panel.locator("pre")).toContainText('"tier": 2');
    await expect(panel).toContainText("Internal id");
    await expect(page.locator("body")).not.toContainText("secretNote");
    await expect(page.locator("body")).not.toContainText("never-show-this");

    await panel.getByRole("button", { name: "Edit" }).click();
    const dialog = page.getByRole("dialog", { name: "Edit custom fields" });
    await expect(dialog.getByLabel("Internal id")).toHaveCount(0);
    await dialog.getByLabel("Plan").selectOption("enterprise");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expect(panel).toContainText("enterprise");

    await page
      .getByRole("navigation", { name: "User" })
      .getByRole("link", { name: "History" })
      .click();
    const history = page.getByRole("region", { name: "Admin history" });
    await expect(history.getByRole("row", { name: /Update user/ })).toContainText(
      "fields: plan"
    );
    await expect(history).not.toContainText("enterprise");
  });

  test("create an organization with custom fields and edit organization and member fields", async ({
    page,
    id,
    asAdmin,
  }) => {
    const admin = await asAdmin("/organizations/new");
    await page.getByLabel("Name").fill(`CustomOrg ${id}`);
    await page.getByLabel("Industry").fill("Health");
    await page.getByLabel("Seats").fill("20");
    await page.getByRole("button", { name: "Create organization" }).click();
    await expect(
      page.getByRole("heading", { name: `CustomOrg ${id}` })
    ).toBeVisible();

    const panel = page.getByRole("region", { name: "Custom fields" });
    await expect(panel).toContainText("Health");
    await expect(panel).toContainText("20");

    await panel.getByRole("button", { name: "Edit" }).click();
    const orgDialog = page.getByRole("dialog", { name: "Edit custom fields" });
    await orgDialog.getByLabel("Seats").fill("50");
    await orgDialog.getByRole("button", { name: "Save" }).click();
    await expect(orgDialog).toBeHidden();
    await expect(panel).toContainText("50");

    const members = page.getByRole("region", { name: "Members" });
    await members
      .getByRole("row", { name: admin.name })
      .getByRole("button", { name: "Edit fields" })
      .click();
    const memberDialog = page.getByRole("dialog", {
      name: `Fields for ${admin.name}`,
    });
    await memberDialog.getByLabel("Department").fill("Engineering");
    await memberDialog.getByRole("button", { name: "Save" }).click();
    await expect(memberDialog).toBeHidden();
    await expect(members).toContainText("Department: Engineering");

    const history = page.getByRole("region", { name: "Admin history" });
    await expect(
      history.getByRole("row", { name: /Update organization/ }).first()
    ).toContainText("fields: seats");
    await expect(
      history.getByRole("row", { name: /Update member/ })
    ).toContainText("fields: department");
    await expect(history).not.toContainText("Engineering");
  });

  test("an invalid custom field creates no organization and can be fixed and submitted again", async ({
    page,
    id,
    asAdmin,
  }) => {
    await asAdmin("/organizations/new");
    await page.getByLabel("Name").fill(`ValidatedOrg ${id}`);
    await page.getByLabel("Seats").fill("0");
    await page.getByRole("button", { name: "Create organization" }).click();

    await expect(page.getByRole("alert")).toContainText(
      "Seats must be at least 1"
    );
    await expect(page).toHaveURL(`${DASHBOARD}/organizations/new`);

    // Submitting again with the same slug succeeds because nothing was created.
    await page.getByLabel("Seats").fill("10");
    await page.getByRole("button", { name: "Create organization" }).click();
    await expect(
      page.getByRole("heading", { name: `ValidatedOrg ${id}` })
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Custom fields" })).toContainText(
      "10"
    );
  });

  test("a failing second request opens the new organization with a one-time warning", async ({
    page,
    id,
    asAdmin,
  }) => {
    const code = `CODE-${id}`;
    await asAdmin("/organizations/new");
    await page.getByLabel("Name").fill(`FirstOrg ${id}`);
    await page.getByLabel("Code").fill(code);
    await page.getByRole("button", { name: "Create organization" }).click();
    await expect(
      page.getByRole("heading", { name: `FirstOrg ${id}` })
    ).toBeVisible();
    await expect(page.getByRole("region", { name: "Custom fields" })).toContainText(
      code
    );

    await page.goto(`${DASHBOARD}/organizations/new`);
    await page.getByLabel("Name").fill(`SecondOrg ${id}`);
    await page.getByLabel("Code").fill(code);
    await page.getByRole("button", { name: "Create organization" }).click();

    await expect(
      page.getByRole("heading", { name: `SecondOrg ${id}` })
    ).toBeVisible();
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Organization created");
    await expect(alert).toContainText("Could not save fields");

    // Reloading clears the one-time navigation warning.
    await page.reload();
    await expect(
      page.getByRole("heading", { name: `SecondOrg ${id}` })
    ).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
});
