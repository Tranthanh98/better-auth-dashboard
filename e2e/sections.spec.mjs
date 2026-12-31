import { DASHBOARD, PASSWORD, expect, test } from "./fixtures.mjs";

test("makes no section requests when sections is not configured", async ({
  page,
  asAdmin,
  createUser,
  createOrganization,
}) => {
  const user = await createUser("PlainUser");
  const org = await createOrganization("PlainOrg", user);
  const sectionRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/sections")) {
      sectionRequests.push(request.url());
    }
  });

  await asAdmin(`/users/${user.id}`);
  await expect(page.getByRole("heading", { name: user.name })).toBeVisible();
  await page.goto(`${DASHBOARD}/organizations/${org.id}`);
  await expect(page.getByRole("heading", { name: org.name })).toBeVisible();
  expect(sectionRequests).toEqual([]);
});

test.describe("with custom sections", () => {
  test.use({ baseURL: "http://localhost:4306" });
  test.describe.configure({ mode: "serial" });

  test("renders fields and tables in order, hides null sections, refreshes after actions, and isolates errors with targeted retry", async ({
    page,
    request,
    asAdmin,
    createUser,
    createOrganization,
  }) => {
    const customer = await createUser("SectionCustomer");
    const org = await createOrganization("SectionOrg", customer);
    await request.post("/test/sectionState", {
      data: {
        failFlaky: "throw",
        hideConditional: true,
        linkedOrg: { id: org.id, name: org.name },
      },
    });

    await asAdmin(`/users/${customer.id}`);

    // Billing summary renders fields + table; date-like text & HTML stay plain text.
    const billingPanel = page.locator("section", {
      has: page.getByRole("heading", { name: "Billing summary" }),
    });
    await expect(billingPanel).toBeVisible();
    await expect(billingPanel).toContainText("0 cr");
    await expect(billingPanel).toContainText("2026-01-31T10:00:00.000Z");
    await expect(billingPanel).toContainText("<b>Plain</b>");
    expect(await billingPanel.locator("b").count()).toBe(0);

    // External link opens in a new tab with rel="noopener noreferrer".
    const stripeLink = billingPanel.getByRole("link", { name: "Open Stripe" });
    await expect(stripeLink).toHaveAttribute(
      "href",
      "https://dashboard.stripe.com"
    );
    await expect(stripeLink).toHaveAttribute("target", "_blank");
    await expect(stripeLink).toHaveAttribute("rel", "noopener noreferrer");

    // Conditional section returning null is omitted.
    await expect(
      page.getByRole("heading", { name: "Conditional" })
    ).toHaveCount(0);

    // Empty table shows custom empty message.
    const ticketsPanel = page.locator("section", {
      has: page.getByRole("heading", { name: "Support tickets" }),
    });
    await expect(ticketsPanel).toContainText("No open tickets.");

    // Flaky section shows generic error (no secret leaked) while sibling sections stay visible.
    const flakyPanel = page.locator("section", {
      has: page.getByRole("heading", { name: "Flaky service" }),
    });
    await expect(flakyPanel).toContainText("Could not load this section");
    await expect(flakyPanel).not.toContainText("SECRET_SECTION_DB_KEY");

    // Clicking Try again on Flaky service sends a targeted ?id=flaky request and recovers.
    const retryPromise = page.waitForRequest(
      (req) =>
        req.url().includes("/admin-dashboard/user/sections") &&
        req.url().includes("id=flaky")
    );
    await flakyPanel.getByRole("button", { name: "Try again" }).click();
    await retryPromise;
    await expect(flakyPanel).toContainText("Healthy");

    // Switching user tabs and returning to Overview preserves the retried section state.
    const userNav = page.getByRole("navigation", { name: "User" });
    await userNav.getByRole("link", { name: "History" }).click();
    await expect(page.getByRole("heading", { name: "Admin history" })).toBeVisible();
    await userNav.getByRole("link", { name: "Overview" }).click();
    await expect(flakyPanel).toContainText("Healthy");

    // Running "Grant credits" reloads custom sections immediately.
    await page.getByRole("button", { name: "Grant credits" }).click();
    const dialog = page.getByRole("dialog", { name: "Grant credits" });
    await dialog.getByLabel("Credits").fill("50");
    await dialog.getByRole("button", { name: "Grant credits" }).click();
    await expect(page.getByText("Added 50 credits")).toBeVisible();
    await expect(billingPanel).toContainText("50 cr");

    // Follow organization link inside table to the organization page.
    await billingPanel.getByRole("link", { name: org.name }).click();
    await expect(page).toHaveURL(`${DASHBOARD}/organizations/${org.id}`);

    const usagePanel = page.locator("section", {
      has: page.getByRole("heading", { name: "Seat usage" }),
    });
    await expect(usagePanel).toContainText("5 seats");

    // Running "Add seats" reloads the organization section immediately.
    await page.getByRole("button", { name: "Add seats" }).click();
    const seatsDialog = page.getByRole("dialog", { name: "Add seats" });
    await seatsDialog.getByLabel("Extra seats").fill("10");
    await seatsDialog.getByRole("button", { name: "Add seats" }).click();
    await expect(page.getByText("Seat limit is now 15")).toBeVisible();
    await expect(usagePanel).toContainText("15 seats");
  });

  test("enforces section roles in the UI and renders cleanly on phone and in dark mode", async ({
    page,
    request,
    createUser,
  }) => {
    const support = await createUser("SectionSupport", "support");
    const customer = await createUser("MobileCustomer");
    await request.post("/test/sectionState", {
      data: { failFlaky: "expected", hideConditional: true, linkedOrg: null },
    });

    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`${DASHBOARD}/login`);
    await page.getByLabel("Email").fill(support.email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/login"));

    await page.goto(`${DASHBOARD}/users/${customer.id}`);
    await expect(
      page.getByRole("heading", { name: "Billing summary" })
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Admin internal" })
    ).toHaveCount(0);
    await expect(page.getByText("Billing is unavailable")).toBeVisible();

    // Switch to dark mode and verify no horizontal page overflow on phone width.
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(overflow).toBe(false);
  });
});
