import { createHash, createHmac, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { ORIGIN, setup, type TestUser } from "./helpers.js";

export function createTotp(secret: string, time = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(time / 30_000)));
  const digest = createHmac("sha1", secret).update(counter).digest();
  const offset = digest[19] & 15;
  return String((digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

export function readSecret(uri: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...new URL(uri).searchParams.get("secret")!]
    .map((letter) => alphabet.indexOf(letter).toString(2).padStart(5, "0"))
    .join("");
  return Buffer.from(bits.match(/.{8}/g)!.map((byte) => parseInt(byte, 2))).toString();
}

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest();

/** A passkey in software. It signs like a phone or security key does. */
export function createPasskey(origin: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const id = randomBytes(16);
  const { x, y } = publicKey.export({ format: "jwk" });
  const text = (value: string) => Buffer.concat([Buffer.from([0x60 + value.length]), Buffer.from(value)]);

  function createClientData(type: string, challenge: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }
  function createAuthenticatorData(rpId: string, flags: number, counter: number) {
    const rest = Buffer.alloc(5);
    rest[0] = flags;
    rest.writeUInt32BE(counter, 1);
    return Buffer.concat([sha256(rpId), rest]);
  }
  const toResponse = (response: Record<string, Buffer>) => ({
    id: id.toString("base64url"),
    rawId: id.toString("base64url"),
    type: "public-key",
    clientExtensionResults: {},
    response: Object.fromEntries(
      Object.entries(response).map(([name, value]) => [name, value.toString("base64url")])
    ),
  });

  return {
    id: id.toString("base64url"),
    register(options: { challenge: string; rp: { id: string } }) {
      const key = Buffer.concat([
        // A map in CBOR: an ES256 key on the P-256 curve.
        Buffer.from([0xa5, 1, 2, 3, 0x26, 0x20, 1, 0x21, 0x58, 32]),
        Buffer.from(x!, "base64url"),
        Buffer.from([0x22, 0x58, 32]),
        Buffer.from(y!, "base64url"),
      ]);
      const authData = Buffer.concat([
        // Present, verified, can be synced, is synced, has a key.
        createAuthenticatorData(options.rp.id, 0x5d, 0),
        Buffer.alloc(16),
        Buffer.from([0, id.length]),
        id,
        key,
      ]);
      const attestationObject = Buffer.concat([
        Buffer.from([0xa3]),
        text("fmt"),
        text("none"),
        text("attStmt"),
        Buffer.from([0xa0]),
        text("authData"),
        Buffer.from([0x58, authData.length]),
        authData,
      ]);
      const clientDataJSON = createClientData("webauthn.create", options.challenge);
      return toResponse({ clientDataJSON, attestationObject });
    },
    signIn(options: { challenge: string; rpId: string }) {
      const clientDataJSON = createClientData("webauthn.get", options.challenge);
      const authenticatorData = createAuthenticatorData(options.rpId, 0x1d, 1);
      const signed = Buffer.concat([authenticatorData, sha256(clientDataJSON)]);
      return toResponse({ clientDataJSON, authenticatorData, signature: sign("sha256", signed, privateKey) });
    },
  };
}

type App = Pick<Awaited<ReturnType<typeof setup>>, "request">;

/** Adds a passkey to the account of a signed-in user. */
export async function addPasskey(app: App, user: TestUser, name?: string) {
  const passkey = createPasskey(ORIGIN);
  const options = await app.request("GET", "/passkey/generate-register-options", { user });
  const response = await app.request("POST", "/passkey/verify-registration", {
    user: { ...user, cookie: `${user.cookie}; ${options.cookie}` },
    data: { response: passkey.register(options.body), name },
  });
  if (response.status !== 200) throw new Error(JSON.stringify(response.body));
  return { ...passkey, rowId: response.body.id as string, publicKey: response.body.publicKey as string };
}

export async function signInWithPasskey(app: App, passkey: ReturnType<typeof createPasskey>) {
  const options = await app.request("GET", "/passkey/generate-authenticate-options");
  return app.request("POST", "/passkey/verify-authentication", {
    headers: { cookie: options.cookie },
    data: { response: passkey.signIn(options.body) },
  });
}

/** Turns on two-factor authentication, which replaces the session. */
export async function enableTwoFactor(app: App, user: TestUser) {
  const enabled = await app.request("POST", "/two-factor/enable", { user, data: { password: "password-123" } });
  const secret = readSecret(enabled.body.totpURI);
  const verified = await app.request("POST", "/two-factor/verify-totp", { user, data: { code: createTotp(secret) } });
  if (verified.status !== 200) throw new Error(JSON.stringify(verified.body));
  return { secret, backupCodes: enabled.body.backupCodes as string[], user: { ...user, cookie: verified.cookie } };
}
