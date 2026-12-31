import { DASHBOARD, PASSWORD, expect, test } from "./fixtures.mjs";

test("makes no custom page requests and shows only built-in menu entries when pages is not configured", async ({
  page,
  asAdmin,
}) => {
  const pageRequests = [];
  page.on("request", (request) => {
    if (request.url().includes("/admin-dashboard/page")) {
      pageRequests.push(request.url());
    }
  });

  await asAdmin("");
  const nav = page.getByRole("navigation", { name: "Main" });
  const labels = await nav.getByRole("link").allTextContents();
  expect(labels).toEqual(["Overview", "Users", "Organizations", "Audit log"]);
  expect(pageRequests).toEqual([]);
});

test.describe("with custom pages", () => {
  test.use({ baseURL: "http://localhost:4304" });
  // pageState is shared on the in-memory test server, so run these sequentially.
  test.describe.configure({ mode: "serial" });

  test("shows menu entries in order, marks active tab, renders external and app links, and handles data", async ({
    page,
    request,
    asAdmin,
    createUser,
    createOrganization,
  }) => {
    const customer = await createUser("Customer");
    const org = await createOrganization("PayOrg", customer);
    await request.post("/test/pageState", {
      data: {
        failOnce: null,
        delayPaymentsMs: 0,
        linkedUser: { id: customer.id, email: customer.email },
        linkedOrg: { id: org.id, name: org.name },
      },
    });

    await asAdmin("");
    const nav = page.getByRole("navigation", { name: "Main" });
    const labels = await nav.getByRole("link").allTextContents();
    expect(labels).toEqual([
      "Overview",
      "Users",
      "Organizations",
      "Audit log",
      "Payments",
      "Stripe",
      "App home",
      "Notes",
      "Admin only",
    ]);

    // External menu link opens in a new tab with rel="noopener noreferrer".
    const stripeLink = nav.getByRole("link", { name: "Stripe" });
    await expect(stripeLink).toHaveAttribute(
      "href",
      "https://dashboard.stripe.com"
    );
    await expect(stripeLink).toHaveAttribute("target", "_blank");
    await expect(stripeLink).toHaveAttribute("rel", "noopener noreferrer");

    // Path starting with "/" leaves the panel as a normal link, not a router link.
    const appHomeLink = nav.getByRole("link", { name: "App home" });
    await expect(appHomeLink).toHaveAttribute("href", "/");
    await expect(appHomeLink).not.toHaveAttribute("target", "_blank");

    // Open Payments page and check active tab and browser title.
    const paymentsTab = nav.getByRole("link", { name: "Payments" });
    await paymentsTab.click();
    await expect(page).toHaveURL(`${DASHBOARD}/pages/payments`);
    await expect(paymentsTab).toHaveAttribute("aria-current", "page");
    await expect(page).toHaveTitle("Better Auth Panel");
    await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible();
    await expect(page.getByText("Recent payments and balances.")).toBeVisible();

    // Figures and table rows render cleanly; ISO date string and HTML stay plain text.
    await expect(page.getByText("$46,500")).toBeVisible();
    const table = page.getByRole("table");
    await expect(table).toContainText("2026-01-31T10:00:00.000Z");
    await expect(table).toContainText("<b>Hi</b>");
    expect(await table.locator("b").count()).toBe(0);

    // Numeric cells are right-aligned with tabular digits.
    const amountCell = table.getByRole("cell", { name: "100", exact: true });
    await expect(amountCell).toHaveClass(/text-right/);
    await expect(amountCell).toHaveClass(/tabular-nums/);

    // Link to user opens the user page.
    await table.getByRole("link", { name: customer.email }).click();
    await expect(page).toHaveURL(`${DASHBOARD}/users/${customer.id}`);
    await expect(
      page.getByRole("heading", { name: customer.name })
    ).toBeVisible();
  });

  test("keeps search and page in the address, handles empty results and out-of-range page numbers", async ({
    page,
    request,
    asAdmin,
  }) => {
    await request.post("/test/pageState", {
      data: {
        failOnce: null,
        delayPaymentsMs: 0,
        linkedUser: null,
        linkedOrg: null,
      },
    });
    await asAdmin("/pages/payments");
    await expect(page.getByRole("table")).toContainText(
      "customer-02@example.com"
    );

    // Go to page 2 -> URL includes page=2.
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page).toHaveURL(`${DASHBOARD}/pages/payments?page=2`);
    await expect(page.getByRole("table")).toContainText(
      "customer-26@example.com"
    );

    // Search resets to page 1 and updates the address.
    const searchBox = page.getByRole("searchbox", { name: "Search Payments" });
    await searchBox.fill("customer-");
    await expect(page).toHaveURL(
      `${DASHBOARD}/pages/payments?search=customer-`
    );
    await expect(page.getByRole("table")).toContainText(
      "customer-02@example.com"
    );

    // Go to page 2 with search active -> address contains both search and page.
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page).toHaveURL(
      `${DASHBOARD}/pages/payments?search=customer-&page=2`
    );
    await expect(page.getByRole("table")).toContainText(
      "customer-27@example.com"
    );

    // Reload keeps both search and page.
    await page.reload();
    await expect(searchBox).toHaveValue("customer-");
    await expect(page.getByRole("table")).toContainText(
      "customer-27@example.com"
    );

    // Page beyond the end redirects back to the last valid page.
    await page.goto(`${DASHBOARD}/pages/payments?page=99`);
    await expect(page).toHaveURL(`${DASHBOARD}/pages/payments?page=2`);
    await expect(page.getByRole("table")).toContainText(
      "customer-26@example.com"
    );

    // Empty search result shows "Nothing found".
    await searchBox.fill("no-such-customer-xyz");
    await expect(page.getByRole("table")).toContainText("Nothing found");
  });

  test("goes back to the same search and page after opening a clean page", async ({
    page,
    request,
    asAdmin,
  }) => {
    await request.post("/test/pageState", {
      data: { failOnce: null, delayPaymentsMs: 0 },
    });
    await asAdmin("/pages/payments?search=customer&page=2");
    const search = page.getByRole("searchbox", { name: "Search Payments" });
    await expect(search).toHaveValue("customer");

    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("link", { name: "Payments" }).click();
    await expect(search).toHaveValue("");
    // Longer than the delay of the search field.
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(/\/pages\/payments$/);

    await page.goBack();
    await expect(search).toHaveValue("customer");
    await page.waitForTimeout(600);
    await expect(page).toHaveURL(/search=customer&page=2$/);
  });

  test("scrolls the open tab into view on a phone", async ({
    page,
    asAdmin,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await asAdmin("/pages/admin-only");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Admin only" })).toBeInViewport({
      ratio: 1,
    });
  });

  test("shows expected and unexpected errors with retry", async ({
    page,
    request,
    asAdmin,
  }) => {
    await request.post("/test/pageState", {
      data: { failOnce: "expected", delayPaymentsMs: 0 },
    });
    await asAdmin("/pages/payments");
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Stripe is not connected");
    await alert.getByRole("button", { name: "Try again" }).click();
    await expect(alert).toHaveCount(0);
    await expect(page.getByRole("table")).toContainText(
      "customer-02@example.com"
    );

    await request.post("/test/pageState", {
      data: { failOnce: "throw", delayPaymentsMs: 0 },
    });
    await page.reload();
    await expect(page.getByRole("alert")).toContainText(
      "Could not load this page"
    );
    await expect(page.getByRole("alert")).not.toContainText("SECRET");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByRole("table")).toContainText(
      "customer-02@example.com"
    );
  });

  test("hides pages without permission, shows not found, and renders plain text for userId without user:list", async ({
    page,
    request,
    createUser,
    signIn,
  }) => {
    const customer = await createUser("PlainCustomer");
    await request.post("/test/pageState", {
      data: {
        failOnce: null,
        delayPaymentsMs: 0,
        linkedUser: { id: customer.id, email: customer.email },
        linkedOrg: null,
      },
    });
    const support = await createUser("Support", "support");
    await signIn(support.email, PASSWORD, "");
    const nav = page.getByRole("navigation", { name: "Main" });
    await expect(nav.getByRole("link", { name: "Payments" })).toBeVisible();
    await expect(nav.getByRole("link", { name: "Admin only" })).toHaveCount(0);

    // Direct navigation to unauthorized or unknown page shows normal not-found state.
    await page.goto(`${DASHBOARD}/pages/admin-only`);
    await expect(page.getByText("This page does not exist.")).toBeVisible();
    await page.goto(`${DASHBOARD}/pages/unknown-id`);
    await expect(page.getByText("This page does not exist.")).toBeVisible();

    // Auditor lacks user:list, so userId cell is rendered as plain text (no link).
    const auditor = await createUser("Auditor", "auditor");
    await page.context().clearCookies();
    await signIn(auditor.email, PASSWORD, "/pages/payments");
    const table = page.getByRole("table");
    await expect(table).toContainText(customer.email);
    await expect(table.getByRole("link", { name: customer.email })).toHaveCount(
      0
    );
  });

  test("switching pages clears previous data and search text, and ignores slow old answers", async ({
    page,
    request,
    asAdmin,
  }) => {
    await request.post("/test/pageState", {
      data: { failOnce: null, delayPaymentsMs: 0 },
    });
    await asAdmin("/pages/payments");
    const searchPayments = page.getByRole("searchbox", {
      name: "Search Payments",
    });
    await searchPayments.fill("customer-02");
    await expect(page).toHaveURL(
      `${DASHBOARD}/pages/payments?search=customer-02`
    );
    await expect(page.getByRole("table")).toContainText(
      "customer-02@example.com"
    );

    // Make Payments slow, start reloading it, then immediately switch to Notes.
    await request.post("/test/pageState", { data: { delayPaymentsMs: 600 } });
    await searchPayments.fill("customer-03");
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Notes" })
      .click();

    await expect(page).toHaveURL(`${DASHBOARD}/pages/notes`);
    await expect(page.getByRole("heading", { name: "Notes" })).toBeVisible();
    await expect(
      page.getByRole("searchbox", { name: "Search Notes" })
    ).toHaveValue("");
    await expect(page.getByRole("table")).toContainText("Quarterly review");
    await expect(page.getByRole("table")).not.toContainText("customer-02");

    // Wait past the delayed Payments response to confirm it never replaces Notes.
    await page.waitForTimeout(800);
    await expect(page.getByRole("heading", { name: "Notes" })).toBeVisible();
    await expect(page.getByRole("table")).toContainText("Quarterly review");
    await expect(page.getByRole("table")).not.toContainText("customer-03");
    await request.post("/test/pageState", { data: { delayPaymentsMs: 0 } });
  });

  test("scrolls menu and wide table inside their containers at 360px phone width", async ({
    page,
    request,
    asAdmin,
  }) => {
    await request.post("/test/pageState", {
      data: { failOnce: null, delayPaymentsMs: 0 },
    });
    await page.setViewportSize({ width: 360, height: 800 });
    await asAdmin("/pages/notes");
    await expect(page.getByRole("table")).toContainText("Quarterly review");

    const overflow = await page.evaluate(() => ({
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      tableWrapperScrollable:
        document.querySelector('[data-slot="table"]')?.parentElement
          ?.scrollWidth >
        document.querySelector('[data-slot="table"]')?.parentElement
          ?.clientWidth,
    }));
    expect(overflow.docScrollWidth).toBeLessThanOrEqual(overflow.innerWidth);
    expect(overflow.tableWrapperScrollable).toBe(true);
  });

  test("filters rows via URL, runs row actions with refresh and audit log, exports filtered CSV, and enforces roles", async ({
    page,
    request,
    asAdmin,
    createUser,
  }) => {
    await request.post("/test/pageState", {
      data: {
        failOnce: null,
        delayPaymentsMs: 0,
        linkedUser: null,
        linkedOrg: null,
        refundedIds: [],
      },
    });

    await asAdmin("/pages/payments?page=2");
    await expect(page.getByRole("table")).toContainText(
      "customer-26@example.com"
    );

    // Selecting a filter updates URL, resets page to 1, and filters rows.
    const statusFilter = page.getByLabel("Status");
    await statusFilter.selectOption("refunded");
    await expect(page).toHaveURL(`${DASHBOARD}/pages/payments?status=refunded`);
    await expect(page.getByRole("table")).toContainText(
      "customer-05@example.com"
    );
    await expect(page.getByRole("table")).not.toContainText(
      "customer-02@example.com"
    );

    // Export CSV uses active filter and downloads matching rows.
    const exportRequest = page.waitForRequest((req) =>
      req.url().includes("/admin-dashboard/page/export")
    );
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    const req = await exportRequest;
    expect(req.url()).toContain("refunded");
    expect(download.suggestedFilename()).toMatch(
      /^payments-\d{4}-\d{2}-\d{2}\.csv$/
    );

    // Clear filters restores full list, and browser Back restores the filter.
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(`${DASHBOARD}/pages/payments`);
    await expect(page.getByRole("table")).toContainText(
      "customer-02@example.com"
    );
    await page.goBack();
    await expect(page).toHaveURL(`${DASHBOARD}/pages/payments?status=refunded`);
    await expect(statusFilter).toHaveValue("refunded");
    await page.goForward();
    await expect(page).toHaveURL(`${DASHBOARD}/pages/payments`);
    await expect(statusFilter).toHaveValue("");

    // Phone width & dark mode keep toolbar and table free of page overflow.
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    const phoneOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth
    );
    expect(phoneOverflow).toBe(false);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.evaluate(() =>
      document.documentElement.classList.remove("dark")
    );

    // Run destructive row action "Refund" on row 2 and confirm row refreshes & audit log records it.
    const row2 = page.getByRole("row", { name: /customer-02@example\.com/ });
    await row2.getByRole("button", { name: "Refund" }).click();
    const dialog = page.getByRole("dialog", { name: "Refund" });
    await dialog.getByLabel("Reason").selectOption("requested");
    await dialog.getByRole("button", { name: "Refund" }).click();
    await expect(
      page.getByText("Refunded pay-2 (requested)")
    ).toBeVisible();
    // Row 2 is now refunded, so the Refund button is removed from that row.
    await expect(
      row2.getByRole("button", { name: "Refund" })
    ).toHaveCount(0);

    await page.getByRole("link", { name: "Audit log" }).click();
    await expect(
      page.getByRole("row", { name: /Run action.*page: payments/ })
    ).toContainText("rowId: pay-2");

    // Support admin sees Flag row action, but not Refund or Export CSV.
    const support = await createUser("PageSupport", "support");
    await page.goto(`${DASHBOARD}/login`);
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await page.waitForURL(`${DASHBOARD}/login`);
    await page.getByLabel("Email").fill(support.email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => !url.pathname.endsWith("/login"));

    await page.goto(`${DASHBOARD}/pages/payments`);
    await expect(
      page.getByRole("button", { name: "Export CSV" })
    ).toHaveCount(0);
    const row3 = page.getByRole("row", { name: /customer-03@example\.com/ });
    await expect(row3.getByRole("button", { name: "Flag" })).toBeVisible();
    await expect(row3.getByRole("button", { name: "Refund" })).toHaveCount(0);
  });
});
