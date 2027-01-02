import { test as base, expect } from "@playwright/test";

const DEMO_ORIGIN = "http://localhost:4305";
const DEMO_URL = `${DEMO_ORIGIN}/demo/`;

/** Tracks every real network request and fails on script/console errors. */
const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    const externalRequests = [];
    const realAuthRequests = [];

    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push(message.text());
      }
    });
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin !== DEMO_ORIGIN) {
        externalRequests.push(request.url());
      }
      if (url.pathname.startsWith("/api/auth")) {
        realAuthRequests.push(request.url());
      }
    });

    await use(page);

    expect(externalRequests, "No request may leave the demo origin").toEqual(
      []
    );
    expect(
      realAuthRequests,
      "No real network request may go to /api/auth"
    ).toEqual([]);
    expect(errors, "No console or page errors").toEqual([]);
  },
});

test("opens signed in from /demo/ with overview, search, ban, audit log and custom actions", async ({
  page,
}) => {
  await page.goto(DEMO_URL);

  await expect(
    page.getByText("Demo with sample data. Changes reset when you reload.")
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Install" })).toHaveAttribute(
    "href",
    "https://better-auth-panel.bythanh.dev/install/"
  );
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Account menu" })
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: /World map of users by country/ })
  ).toBeVisible();

  // Search users and open the featured user.
  await page.getByRole("link", { name: "Users", exact: true }).click();
  await expect(page).toHaveURL(/\/demo\/#\/users$/);
  await page.getByLabel("Search users").fill("clara.almeida.1@example.com");
  await expect(page.getByRole("link", { name: /Clara Almeida/ })).toBeVisible();
  await page.getByRole("link", { name: /Clara Almeida/ }).click();
  await expect(page).toHaveURL(/\/demo\/#\/users\/demo-user-1$/);

  // Two-factor and passkeys are shown on the user page.
  await expect(page.getByText("Two-factor authentication")).toBeVisible();
  await expect(page.getByText("MacBook Pro")).toBeVisible();

  const apiKeys = page.getByRole("region", { name: "API keys" });
  await apiKeys.getByRole("button", { name: "Disable CI pipeline" }).click();
  await expect(apiKeys.getByRole("button", { name: "Enable CI pipeline" })).toBeVisible();

  // Run "Grant credits" custom action and see the new balance.
  await expect(page.locator("dd", { hasText: /^120$/ })).toBeVisible();
  await page.getByRole("button", { name: "Grant credits" }).click();
  const grantDialog = page.getByRole("dialog", { name: "Grant credits" });
  await grantDialog.getByLabel("Credits").fill("80");
  await grantDialog.getByLabel("Reason").selectOption("support");
  await grantDialog.getByRole("button", { name: "Grant credits" }).click();
  await expect(page.getByText("Added 80 credits (balance: 200)")).toBeVisible();
  await expect(page.locator("dd", { hasText: /^200$/ })).toBeVisible();

  // Run "Refund" destructive custom action and verify it updates Payments.
  await page.getByRole("button", { name: "Refund" }).click();
  const refundDialog = page.getByRole("dialog", { name: "Refund" });
  await refundDialog.getByLabel("Amount (USD)").fill("49");
  await refundDialog.getByLabel("Reason").selectOption("requested");
  await refundDialog.getByRole("button", { name: "Refund" }).click();
  await expect(page.getByText("Refunded $49.00 on INV-2080")).toBeVisible();

  // Ban the user and verify the entry appears in the audit log.
  await page.getByRole("button", { name: "Ban user" }).click();
  const banDialog = page.getByRole("dialog", { name: "Ban Clara Almeida?" });
  await banDialog.getByLabel("Reason").fill("Demo ban check");
  await banDialog.getByRole("button", { name: "Ban user" }).click();
  await expect(page.getByRole("button", { name: "Unban user" })).toBeVisible();

  await page.getByRole("link", { name: "Audit log" }).click();
  await expect(page).toHaveURL(/\/demo\/#\/audit-log$/);
  await expect(
    page.getByRole("row", { name: /Ban user.*clara\.almeida\.1@example\.com/ })
  ).toContainText("reason: Demo ban check");

  // Run organization custom action "Add seats" and see the updated seat limit.
  await page.goto(`${DEMO_URL}#/organizations/demo-org-0`);
  await expect(page.locator("dd", { hasText: /^25$/ })).toBeVisible();
  await page.getByRole("button", { name: "Add seats" }).click();
  const seatsDialog = page.getByRole("dialog", { name: "Add seats" });
  await seatsDialog.getByLabel("Additional seats").fill("10");
  await seatsDialog.getByRole("button", { name: "Add seats" }).click();
  await expect(page.getByText(/Added 10 seats.*limit: 35/)).toBeVisible();
  await expect(page.locator("dd", { hasText: /^35$/ })).toBeVisible();

  // Clicking Reset in the demo bar restores the initial sample data.
  await page.getByRole("button", { name: "Reset" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.goto(`${DEMO_URL}#/organizations/demo-org-0`);
  await expect(page.locator("dd", { hasText: /^25$/ })).toBeVisible();
});

test("Payments custom page supports search, pagination and links to users", async ({
  page,
}) => {
  await page.goto(DEMO_URL);
  await page.getByRole("link", { name: "Payments" }).click();
  await expect(page).toHaveURL(/\/demo\/#\/pages\/payments$/);
  await expect(page.getByRole("heading", { name: "Payments" })).toBeVisible();

  // Figures and first page rows.
  await expect(page.getByText("Collected")).toBeVisible();
  await expect(page.getByText("INV-2080")).toBeVisible();

  // Page 2.
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page).toHaveURL(/\/demo\/#\/pages\/payments\?page=2$/);
  await expect(page.getByText("INV-2055")).toBeVisible();
  await expect(page.getByText("INV-2080")).not.toBeVisible();

  // Search and follow the user link.
  await page.getByLabel("Search Payments").fill("INV-2080");
  await expect(page.getByText("INV-2080")).toBeVisible();
  await page.getByRole("link", { name: "Clara Almeida" }).click();
  await expect(page).toHaveURL(/\/demo\/#\/users\/demo-user-1$/);
});

test("impersonate returns to admin, sign out restarts as admin, and reload keeps route while resetting changes", async ({
  page,
}) => {
  await page.goto(`${DEMO_URL}#/users/demo-user-1`);
  await expect(
    page.getByRole("heading", { name: "Clara Almeida" })
  ).toBeVisible();

  // Impersonate and return.
  await page.getByRole("button", { name: "Impersonate" }).click();
  await expect(
    page.getByRole("heading", { name: "You are impersonating a user" })
  ).toBeVisible();
  await expect(page.getByText("clara.almeida.1@example.com")).toBeVisible();
  await page.getByRole("button", { name: "Stop impersonating" }).click();
  await expect(
    page.getByRole("heading", { name: "Clara Almeida" })
  ).toBeVisible();

  // Mutate credits, reload on the user page, and verify route stays while changes reset.
  await page.getByRole("button", { name: "Grant credits" }).click();
  const dialog = page.getByRole("dialog", { name: "Grant credits" });
  await dialog.getByLabel("Credits").fill("50");
  await dialog.getByLabel("Reason").selectOption("promotion");
  await dialog.getByRole("button", { name: "Grant credits" }).click();
  await expect(page.locator("dd", { hasText: /^170$/ })).toBeVisible();

  await page.reload();
  await expect(page).toHaveURL(/\/demo\/#\/users\/demo-user-1$/);
  await expect(
    page.getByRole("heading", { name: "Clara Almeida" })
  ).toBeVisible();
  await expect(page.locator("dd", { hasText: /^120$/ })).toBeVisible();

  // Sign out starts the demo again, signed in as admin.
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Account menu" })
  ).toBeVisible();
});

test("parallel requests answer correctly and aborted requests do not block the queue", async ({
  page,
}) => {
  await page.goto(DEMO_URL);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  const results = await page.evaluate(async () => {
    const controller = new AbortController();
    const first = fetch("/api/auth/admin-dashboard/session");
    const aborted = fetch("/api/auth/admin-dashboard/overview?days=30", {
      signal: controller.signal,
    });
    const third = fetch("/api/auth/admin-dashboard/users?limit=5&offset=0");
    const fourth = fetch(
      "/api/auth/admin-dashboard/organizations?limit=5&offset=0"
    );
    controller.abort();

    let abortErrorName = null;
    try {
      await aborted;
    } catch (error) {
      abortErrorName = error?.name ?? String(error);
    }

    const [r1, r3, r4] = await Promise.all([first, third, fourth]);
    const [d1, d3, d4] = await Promise.all([r1.json(), r3.json(), r4.json()]);
    return {
      abortErrorName,
      statuses: [r1.status, r3.status, r4.status],
      adminEmail: d1.user?.email,
      userCount: d3.users?.length,
      orgCount: d4.organizations?.length,
    };
  });

  expect(results.abortErrorName).toBe("AbortError");
  expect(results.statuses).toEqual([200, 200, 200]);
  expect(results.adminEmail).toBe("admin@example.com");
  expect(results.userCount).toBe(5);
  expect(results.orgCount).toBe(5);
});

test("no horizontal page scrolling at 360 px across main views", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  const routes = [
    { hash: "", heading: "Overview" },
    { hash: "#/users", heading: "Users" },
    { hash: "#/users/demo-user-1", heading: "Clara Almeida" },
    { hash: "#/organizations", heading: "Organizations" },
    { hash: "#/pages/payments", heading: "Payments" },
    { hash: "#/audit-log", heading: "Audit log" },
  ];

  for (const { hash, heading } of routes) {
    await page.goto(`${DEMO_URL}${hash}`);
    await expect(page.getByRole("heading", { name: heading })).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(
      overflow,
      `Horizontal overflow on ${hash || "#/"}`
    ).toBeLessThanOrEqual(0);
  }
});
