import { DASHBOARD, expect, PASSWORD, test } from "./fixtures.mjs";

test("pages do not mention teams when teams are disabled", async ({
  page,
  asAdmin,
  createUser,
  createOrganization,
}) => {
  const owner = await createUser("Olivia");
  const member = await createUser("Marco");
  const org = await createOrganization("PlainOrg", owner, [member]);

  await asAdmin(`/organizations/${org.id}`);
  await expect(page.getByRole("region", { name: "Members" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Teams" })).toHaveCount(0);
  await expect(page.getByText(/team/i)).toHaveCount(0);

  // Removing a member should not mention teams when teams are disabled.
  await page
    .getByRole("row", { name: member.name })
    .getByRole("button", { name: "Remove" })
    .click();
  const removeDialog = page.getByRole("dialog", { name: `Remove ${member.name}?` });
  await expect(removeDialog).toBeVisible();
  await expect(removeDialog).not.toContainText(/team/i);
  await removeDialog.getByRole("button", { name: "Cancel" }).click();

  await page.goto(`${DASHBOARD}/organizations/${org.id}/teams/any-team`);
  await expect(page.getByText("This page does not exist.")).toBeVisible();
  await expect(page.getByText(/team/i)).toHaveCount(0);
});

test.describe("with teams enabled", () => {
  test.use({ baseURL: "http://localhost:4302" });

  test("create, rename, edit custom fields, manage members and delete a team", async ({
    page,
    id,
    asAdmin,
    createUser,
    createOrganization,
  }) => {
    const owner = await createUser("Olivia");
    const member = await createUser("Marco");
    const outsider = await createUser("Outsider");
    const org = await createOrganization("TeamOrg", owner, [member]);

    await asAdmin(`/organizations/${org.id}`);
    const teamsPanel = page.getByRole("region", { name: "Teams" });
    await expect(teamsPanel).toBeVisible();
    // Default team created with the organization is listed.
    await expect(teamsPanel.getByRole("link", { name: org.name })).toBeVisible();

    // Remove member dialog mentions leaving teams.
    await page
      .getByRole("region", { name: "Members" })
      .getByRole("row", { name: member.name })
      .getByRole("button", { name: "Remove" })
      .click();
    const removeOrgMemberDialog = page.getByRole("dialog", {
      name: `Remove ${member.name}?`,
    });
    await expect(removeOrgMemberDialog).toContainText("removed from its teams");
    await removeOrgMemberDialog.getByRole("button", { name: "Cancel" }).click();

    // Create a team with custom fields.
    await teamsPanel.getByRole("button", { name: "Create team" }).click();
    const createDialog = page.getByRole("dialog", { name: "Create team" });
    await createDialog.getByLabel("Name").fill(`Platform ${id}`);
    await createDialog.getByLabel("Description").fill("Core infrastructure");
    await createDialog.getByLabel("Cost center").fill("CC-100");
    await createDialog.getByRole("button", { name: "Create team" }).click();
    await expect(createDialog).toBeHidden();

    await expect(
      teamsPanel.getByRole("row", { name: `Platform ${id}` })
    ).toContainText("0");

    // Open the team page.
    await teamsPanel.getByRole("link", { name: `Platform ${id}` }).click();
    await expect(page).toHaveURL(
      new RegExp(`${DASHBOARD}/organizations/${org.id}/teams/`)
    );
    await expect(
      page.getByRole("heading", { name: `Platform ${id}` })
    ).toBeVisible();
    const customPanel = page.getByRole("region", { name: "Custom fields" });
    await expect(customPanel).toContainText("Core infrastructure");
    await expect(customPanel).toContainText("CC-100");

    // Edit team custom fields.
    await customPanel.getByRole("button", { name: "Edit" }).click();
    const editFieldsDialog = page.getByRole("dialog", {
      name: "Edit custom fields",
    });
    await editFieldsDialog.getByLabel("Cost center").fill("CC-200");
    await editFieldsDialog.getByRole("button", { name: "Save" }).click();
    await expect(editFieldsDialog).toBeHidden();
    await expect(customPanel).toContainText("CC-200");

    // Rename the team.
    await page.getByRole("button", { name: "Rename" }).click();
    const renameDialog = page.getByRole("dialog", { name: "Rename team" });
    await renameDialog.getByLabel("Name").fill(`Infra ${id}`);
    await renameDialog.getByRole("button", { name: "Save" }).click();
    await expect(renameDialog).toBeHidden();
    await expect(
      page.getByRole("heading", { name: `Infra ${id}` })
    ).toBeVisible();

    // Add a member: rejects non-members, suggests org members, then adds member.
    await page.getByRole("button", { name: "Add member" }).click();
    const addDialog = page.getByRole("dialog", { name: "Add member" });
    await expect(
      addDialog.locator(`datalist option[value="${member.email}"]`)
    ).toHaveCount(1);
    await addDialog.getByLabel("Email address").fill(outsider.email);
    await addDialog.getByRole("button", { name: "Add member" }).click();
    await expect(addDialog.getByRole("alert")).toContainText("not belong to a member");

    await addDialog.getByLabel("Email address").fill(member.email);
    await addDialog.getByRole("button", { name: "Add member" }).click();
    await expect(addDialog).toBeHidden();

    const membersPanel = page.getByRole("region", { name: "Members" });
    await expect(membersPanel.getByRole("link", { name: member.name })).toBeVisible();

    // Remove the member from the team.
    await membersPanel
      .getByRole("row", { name: member.name })
      .getByRole("button", { name: "Remove" })
      .click();
    await page
      .getByRole("dialog", { name: `Remove ${member.name}?` })
      .getByRole("button", { name: "Remove member" })
      .click();
    await expect(membersPanel.getByText("No members")).toBeVisible();

    // Delete the team and return to the organization.
    await page.getByRole("button", { name: "Delete team" }).click();
    await page
      .getByRole("dialog", { name: `Delete Infra ${id}?` })
      .getByRole("button", { name: "Delete team" })
      .click();
    await expect(page).toHaveURL(`${DASHBOARD}/organizations/${org.id}`);
    await expect(
      teamsPanel.getByRole("link", { name: `Infra ${id}` })
    ).toHaveCount(0);

    // Check organization audit history shows team actions.
    const history = page.getByRole("region", { name: "Admin history" });
    await expect(history).toContainText("Create team");
    await expect(history).toContainText("Update team");
    await expect(history).toContainText("Add team member");
    await expect(history).toContainText("Remove team member");
    await expect(history).toContainText("Delete team");

    // Trying to delete the last team is refused with a clear reason.
    await teamsPanel.getByRole("link", { name: org.name }).click();
    await page.getByRole("button", { name: "Delete team" }).click();
    const lastDialog = page.getByRole("dialog", { name: `Delete ${org.name}?` });
    await lastDialog.getByRole("button", { name: "Delete team" }).click();
    await expect(lastDialog.getByRole("alert")).toContainText("last team");
    await lastDialog.getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("link", { name: org.name }).click();
    await expect(page).toHaveURL(`${DASHBOARD}/organizations/${org.id}`);
  });

  test("read-only admin sees teams and members without management buttons", async ({
    page,
    createUser,
    createOrganization,
    signIn,
  }) => {
    const owner = await createUser("Olivia");
    const org = await createOrganization("ReadOnlyOrg", owner);
    const support = await createUser("Support", "support");

    await signIn(support.email, PASSWORD, `/organizations/${org.id}`);
    const teamsPanel = page.getByRole("region", { name: "Teams" });
    await expect(teamsPanel).toBeVisible();
    await expect(
      teamsPanel.getByRole("button", { name: "Create team" })
    ).toHaveCount(0);

    await teamsPanel.getByRole("link", { name: org.name }).click();
    await expect(page.getByRole("heading", { name: org.name })).toBeVisible();
    await expect(page.getByRole("region", { name: "Members" })).toBeVisible();
    for (const label of ["Rename", "Add member", "Delete team", "Remove", "Edit"]) {
      await expect(page.getByRole("button", { name: label })).toHaveCount(0);
    }
  });
});
