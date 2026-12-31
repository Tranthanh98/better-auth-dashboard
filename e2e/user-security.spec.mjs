import { createHmac } from "node:crypto";
import { expect, PASSWORD, test } from "./fixtures.mjs";

function createTotp(uri) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...new URL(uri).searchParams.get("secret")]
    .map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, "0"))
    .join("");
  const secret = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", secret).update(counter).digest();
  const offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Runs in the user's own browser, like the app that uses Better Auth. */
const post = (page, path, data) =>
  page.evaluate(
    async ([url, body]) => {
      const headers = { "content-type": "application/json" };
      const response = await fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
      return response.json();
    },
    [`/api/auth${path}`, data]
  );

test("help a user who lost their phone", async ({ page, asAdmin, createUser, browser }) => {
  const user = await createUser("Lost");
  const context = await browser.newContext();
  const app = await context.newPage();
  await app.goto("/");
  const devtools = await context.newCDPSession(app);
  await devtools.send("WebAuthn.enable");
  await devtools.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  const signIn = () => post(app, "/sign-in/email", { email: user.email, password: PASSWORD });
  await signIn();
  const passkey = await app.evaluate(async () => {
    const options = await (await fetch("/api/auth/passkey/generate-register-options")).json();
    const publicKey = PublicKeyCredential.parseCreationOptionsFromJSON(options);
    return (await navigator.credentials.create({ publicKey })).toJSON();
  });
  await post(app, "/passkey/verify-registration", { response: passkey, name: "Old phone" });
  const { totpURI } = await post(app, "/two-factor/enable", { password: PASSWORD });
  await post(app, "/two-factor/verify-totp", { code: createTotp(totpURI) });
  // Each sign-in allows a few codes, and ten wrong ones lock the account.
  let result;
  for (let attempt = 0; attempt < 11 && result?.code !== "ACCOUNT_TEMPORARILY_LOCKED"; attempt++) {
    if (attempt % 4 === 0) await signIn();
    result = await post(app, "/two-factor/verify-totp", { code: "000000" });
  }
  expect(result.code).toBe("ACCOUNT_TEMPORARILY_LOCKED");

  await asAdmin(`/users/${user.id}`);
  const security = page.getByRole("region", { name: "Sign-in security" });
  await expect(security).toContainText("Locked until");
  await security.getByRole("button", { name: "Unlock" }).click();
  await expect(security).not.toContainText("Locked until");
  await security.getByRole("button", { name: "Turn off" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn off" }).click();
  await expect(security.getByText("Off", { exact: true })).toBeVisible();
  expect((await signIn()).token).toBeTruthy();

  await security.getByRole("button", { name: "Delete Old phone" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete passkey" }).click();
  await expect(security.getByText("None")).toBeVisible();

  await page.getByRole("navigation", { name: "User" }).getByRole("link", { name: "History" }).click();
  const history = page.getByRole("region", { name: "Admin history" });
  await expect(history.getByRole("row", { name: /Unlock two-factor/ })).toBeVisible();
  await expect(history.getByRole("row", { name: /Turn off two-factor/ })).toBeVisible();
  await expect(history.getByRole("row", { name: /passkey: Old phone/ })).toBeVisible();
  await context.close();
});

test("admins cannot change their own sign-in security here", async ({ page, asAdmin }) => {
  const admin = await asAdmin("/users");
  await page.goto(`/api/auth/dashboard/users/${admin.id}`);
  const security = page.getByRole("region", { name: "Sign-in security" });
  await expect(security).toContainText("Passkeys");
  await expect(security.getByRole("button")).toHaveCount(0);
});

test("the admin is told when trusted devices cannot be removed", async ({ page, asAdmin, createUser }) => {
  const user = await createUser("Lost");
  // As in an app that keeps verification values only in secondary storage.
  await page.route("**/admin-dashboard/user/summary*", async (route) => {
    const response = await route.fetch();
    const summary = await response.json();
    summary.security.twoFactor.isEnabled = true;
    await route.fulfill({ response, json: summary });
  });
  await page.route("**/admin-dashboard/user/disable-two-factor", (route) =>
    route.fulfill({ json: { success: true, hasForgottenDevices: false } })
  );
  await asAdmin(`/users/${user.id}`);
  const security = page.getByRole("region", { name: "Sign-in security" });
  await security.getByRole("button", { name: "Turn off" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn off" }).click();
  const warning = security.getByRole("status");
  await expect(warning).toContainText("trusted devices");
  await warning.getByRole("button", { name: "Dismiss" }).click();
  await expect(warning).toBeHidden();
});
