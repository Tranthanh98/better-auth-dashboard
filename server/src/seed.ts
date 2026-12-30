// Fills a local database with demo data. Never run it against a real one.
import "dotenv/config";
import { eq } from "drizzle-orm";
import { auth } from "./auth.js";
import { databaseUrl, db, pool, schema } from "./db/index.js";

const PASSWORD = "demo-password";
const TEAMS = ["Acme", "Globex", "Initech", "Umbrella", "Hooli"];

if (!["localhost", "127.0.0.1"].includes(new URL(databaseUrl).hostname)) {
  throw new Error("The seed script only runs against a local database");
}

async function signUp(name: string) {
  const email = `${name.toLowerCase()}@example.com`;
  const { headers, response } = await auth.api.signUpEmail({
    body: { name, email, password: PASSWORD },
    returnHeaders: true,
  });
  const cookie = headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  return { id: response.user.id, headers: new Headers({ cookie }) };
}

/** Added on its own, so databases from before this role get it too. */
async function addSupport() {
  const email = "support@example.com";
  const [existing] = await db
    .select()
    .from(schema.user)
    .where(eq(schema.user.email, email));
  if (existing) return;
  const { id } = await signUp("Support");
  await db
    .update(schema.user)
    .set({ role: "support", emailVerified: true })
    .where(eq(schema.user.id, id));
}

const [existing] = await db.select().from(schema.user).limit(1);
if (existing) {
  console.log("The database already has users.");
} else {
  const admin = await signUp("Admin");
  await db
    .update(schema.user)
    .set({ role: "admin", emailVerified: true })
    .where(eq(schema.user.id, admin.id));

  const owner = await signUp("Olivia");
  const members = await Promise.all(["Marco", "Priya", "Chen"].map(signUp));
  for (const [index, name] of TEAMS.entries()) {
    const team = await auth.api.createOrganization({
      body: { name, slug: name.toLowerCase() },
      headers: owner.headers,
    });
    for (const member of members.slice(0, index % 4)) {
      await auth.api.addMember({
        body: { userId: member.id, organizationId: team.id, role: "member" },
      });
    }
  }
  console.log(`Sign in as admin@example.com with password "${PASSWORD}"`);
}
await addSupport();
console.log(
  `To see a limited role, sign in as support@example.com with password "${PASSWORD}"`
);
await pool.end();
