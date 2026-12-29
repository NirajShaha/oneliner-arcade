import { cpSync, existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const standaloneDir = path.join(webDir, ".next", "standalone");

if (!existsSync(path.join(standaloneDir, "server.js"))) {
  console.error("Build the web app first (bun run build) before starting the E2E server.");
  process.exit(1);
}

const staticSource = path.join(webDir, ".next", "static");
const staticTarget = path.join(standaloneDir, ".next", "static");
if (existsSync(staticSource)) {
  cpSync(staticSource, staticTarget, { recursive: true, force: true });
}

const child = spawn(process.execPath, [path.join(standaloneDir, "server.js")], {
  cwd: webDir,
  env: process.env,
  stdio: "inherit",
});

const stop = (signal) => {
  if (!child.killed) child.kill(signal);
};
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
