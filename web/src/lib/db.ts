import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import * as authSchema from "./auth-schema";

const rawDatabaseUrl =
  process.env.DATABASE_URL ?? "postgresql://arcade:arcade@localhost:5432/arcade";
const connectionString = rawDatabaseUrl.replace(/^postgresql\+asyncpg:/, "postgresql:");

const globalForDb = globalThis as unknown as { pool?: Pool };
const pool = globalForDb.pool ?? new Pool({ connectionString });
if (process.env.NODE_ENV !== "production") {
  globalForDb.pool = pool;
}

export const db = drizzle(pool, { schema: authSchema });
