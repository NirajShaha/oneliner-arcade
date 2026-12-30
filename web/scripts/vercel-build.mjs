import { spawnSync } from "node:child_process";

function run(command, args) {
  const result = spawnSync(command, args, { stdio: "inherit", env: process.env });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

// Production deploys apply auth-schema migrations before building. Preview builds
// have no production database env and only run the Next.js build.
if (process.env.VERCEL_ENV === "production" && process.env.DATABASE_URL) {
  console.log("Applying Drizzle migrations for production...");
  run("bun", ["run", "db:migrate"]);
}

run("bun", ["run", "build"]);
