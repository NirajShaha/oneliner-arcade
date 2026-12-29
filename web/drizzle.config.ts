import { config } from "dotenv";
import { defineConfig } from "drizzle-kit";

config({ path: ".env.local" });
config({ path: ".env" });

const rawDatabaseUrl =
  process.env.DATABASE_URL ?? "postgresql://arcade:arcade@localhost:5432/arcade";
const databaseUrl = rawDatabaseUrl.replace(/^postgresql\+asyncpg:/, "postgresql:");

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/lib/auth-schema.ts",
  out: "./drizzle",
  dbCredentials: { url: databaseUrl },
  schemaFilter: ["auth"],
  migrations: { table: "__drizzle_migrations", schema: "auth" },
  strict: true,
  verbose: true,
});
