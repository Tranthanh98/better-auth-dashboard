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

test("editing the name keeps a slug in another format", async ({
  page,
  id,
  asAdmin,
  createUser,
  request,
}) => {
  const owner = await createUser("Olivia");
  const slug = `Acme_Inc_${id}`;
  const response = await request.post("/test/organization", {
    data: { name: `Acme ${id}`, slug, ownerId: owner.id },
  });
  const organization = await response.json();
  await asAdmin(`/organizations/${organization.id}/edit`);
  await page.getByLabel("Name").fill(`Renamed ${id}`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: `Renamed ${id}` })).toBeVisible();
  await expect(page.getByText(slug, { exact: true })).toBeVisible();
});

test("an organization with a relative logo can be edited", async ({ page, id, asAdmin, createUser, createOrganization }) => {
  const organization = await createOrganization("Logo", await createUser("Olivia"));
  await asAdmin(`/organizations/${organization.id}/edit`);

  let updateRequests = 0;
  await page.route("**/admin-dashboard/organization/update", (route) => {
    updateRequests++;
    return route.continue();
  });

  for (const invalid of ["https://", "uploads/acme.png"]) {
    await page.getByLabel("Logo URL").fill(invalid);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByRole("alert").getByText("Enter an http(s) URL or a path starting with /")
    ).toBeVisible();
  }
  expect(updateRequests).toBe(0);

  await page.getByLabel("Logo URL").fill("/uploads/acme.png");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: `Logo ${id}` })).toBeVisible();
  expect(updateRequests).toBe(1);

  await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByLabel("Logo URL")).toHaveValue("/uploads/acme.png");
  await page.getByLabel("Name").fill(`Renamed ${id}`);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: `Renamed ${id}` })).toBeVisible();
});

test("canceling the last invitation of a page goes back to the previous one", async ({
  page,
  id,
  asAdmin,
  createUser,
  createOrganization,
}) => {
  const organization = await createOrganization("Invites", await createUser("Olivia"));
  await asAdmin(`/organizations/${organization.id}`);
  const invitations = page.getByRole("region", { name: "Pending invitations" });
  await expect(invitations).toContainText("No pending invitations");
  const { origin } = new URL(page.url());
  for (let index = 0; index < 21; index++) {
    const response = await page.request.post("/api/auth/admin-dashboard/organization/invite", {
      headers: { origin },
      data: { organizationId: organization.id, email: `guest-${index}-${id}@example.com`, role: "member" },
    });
    expect(response.ok(), await response.text()).toBe(true);
  }
  await page.reload();
  const cancel = invitations.getByRole("button", { name: "Cancel invitation" });
  await expect(cancel).toHaveCount(20);
  await invitations.getByRole("button", { name: "Next" }).click();
  await expect(cancel).toHaveCount(1);
  await cancel.click();
  await expect(cancel).toHaveCount(20);
});

test("only a taken slug blocks the form", async ({ page, id, asAdmin, createUser, createOrganization }) => {
  await createOrganization("Taken", await createUser("Olivia"));
  await asAdmin("/organizations/new");
  const submit = page.getByRole("button", { name: "Create organization" });
  await page.getByLabel("Name").fill(`Taken ${id}`);
  await expect(page.getByText("This slug is already taken")).toBeVisible();
  await expect(submit).toBeDisabled();

  await page.route("**/organization/check-slug", (route) =>
    route.fulfill({ status: 429, json: { message: "Too many requests" } })
  );
  const checked = page.waitForResponse("**/organization/check-slug");
  await page.getByLabel("Name").fill(`Free ${id}`);
  await checked;
  await expect(page.getByText("This slug is already taken")).toBeHidden();
  await submit.click();
  await expect(page.getByRole("heading", { name: `Free ${id}` })).toBeVisible();
});

test("creating an organization keeps the active one", async ({ page, id, asAdmin }) => {
  await asAdmin("/organizations/new");
  await page.getByLabel("Name").fill(`Globex ${id}`);
  await page.getByRole("button", { name: "Create organization" }).click();
  await expect(page.getByRole("heading", { name: `Globex ${id}` })).toBeVisible();
  const { session } = await (await page.request.get("/api/auth/get-session")).json();
  expect(session.activeOrganizationId ?? null).toBeNull();
});
