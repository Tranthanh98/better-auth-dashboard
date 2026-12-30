import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

export const databaseUrl =
  process.env.DATABASE_URL ||
  "postgres://postgres:postgres@localhost:5432/example";

export const pool = new pg.Pool({ connectionString: databaseUrl });
export const db = drizzle(pool, { schema });
export { schema };
