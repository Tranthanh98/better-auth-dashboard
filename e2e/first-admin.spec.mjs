import { DASHBOARD, expect, test } from "./fixtures.mjs";

test.use({ baseURL: "http://localhost:4301" });

test("become the first admin with a code from the server log", async ({ page, request, createUser, signIn, signOut }) => {
  const user = await createUser("Founder");
  const other = await createUser("Other");
  await signIn(user.email);
  await expect(page.getByRole("heading", { name: "No admin yet" })).toBeVisible();
  await page.getByRole("button", { name: "Write a code to the server log" }).click();

  await page.getByLabel("Code").fill("AAAA-AAAA-AAAA-AAAA");
  await page.getByRole("button", { name: "Become admin" }).click();
  await expect(page.getByText("This code is wrong")).toBeVisible();

  const log = await (await request.post("/test/log", { data: {} })).json();
  const message = log.find((line) => line.includes(user.email));
  await page.getByLabel("Code").fill(message.match(/(\w{4}-){3}\w{4}/)[0]);
  await page.getByRole("button", { name: "Become admin" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.goto(`${DASHBOARD}/audit-log`);
  await expect(page.getByRole("cell", { name: "Become first admin" })).toBeVisible();

  await signOut();
  await signIn(other.email);
  await expect(page.getByRole("heading", { name: "Access denied" })).toBeVisible();
});
