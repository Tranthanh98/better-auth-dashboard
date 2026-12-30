import { DASHBOARD, expect, test } from "./fixtures.mjs";

test("create, edit and delete an organization", async ({ page, id, asAdmin }) => {
  await asAdmin("/organizations/new");
  await page.getByLabel("Name").fill(`Acme ${id}`);
  await expect(page.getByLabel("Slug")).toHaveValue(`acme-${id}`);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name: `Acme ${id}` })).toBeVisible();

  await page.getByRole("link", { name: "Edit" }).click();
  await page.getByLabel("Name").fill(`Renamed ${id}`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: `Renamed ${id}` })).toBeVisible();

  await page.getByRole("button", { name: "Delete organization" }).click();
  await page
    .getByRole("dialog", { name: `Delete Renamed ${id}?` })
    .getByRole("button", { name: "Delete organization" })
    .click();
  await expect(page).toHaveURL(`${DASHBOARD}/organizations`);
  await expect(page.getByText(`Renamed ${id}`)).toBeHidden();
});

test("manage an organization the admin does not belong to", async ({
  page,
  id,
  asAdmin,
  createUser,
  createOrganization,
}) => {
  const owner = await createUser("Olivia");
  const member = await createUser("Marco");
  const organization = await createOrganization("Globex", owner, [member]);
  await asAdmin("/organizations");
  await page.getByLabel("Search organizations").fill(id);
  await page.getByRole("link", { name: organization.name }).click();

  // The last owner is protected until there is another one.
  await page.getByLabel(`Role of ${owner.name}`).selectOption("member");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByLabel(`Role of ${owner.name}`)).toHaveValue("owner");
  await page.getByLabel(`Role of ${member.name}`).selectOption("owner");
  await expect(page.getByLabel(`Role of ${member.name}`)).toHaveValue("owner");
  await expect(page.getByLabel(`Role of ${owner.name}`)).toBeEnabled();
  await page.getByLabel(`Role of ${owner.name}`).selectOption("member");
  await expect(page.getByLabel(`Role of ${owner.name}`)).toHaveValue("member");

  await page
    .getByRole("row", { name: owner.name })
    .getByRole("button", { name: "Remove" })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByLabel(`Role of ${owner.name}`)).toBeHidden();

  const email = `invited-${id}@example.com`;
  await page.getByRole("button", { name: "Invite member" }).click();
  await page.getByRole("dialog").getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send invitation" }).click();
  await expect(page.getByText(email, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel invitation" }).click();
  await expect(page.getByText("No pending invitations")).toBeVisible();
});
