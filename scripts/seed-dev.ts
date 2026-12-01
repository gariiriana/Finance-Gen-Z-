import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const apiDir = resolve(rootDir, "apps/api");
const wranglerBin = resolve(apiDir, "node_modules/wrangler/bin/wrangler.js");

/**
 * Seeds local D1 databases for development after applying migrations.
 * Safe and idempotent: checks CORE readiness via wrangler d1 execute --local.
 */
function main(): void {
  execFileSync(
    process.execPath,
    [
      wranglerBin,
      "d1",
      "execute",
      "CORE",
      "--local",
      "--command",
      "INSERT OR IGNORE INTO cron_state (name, cursor, updated_at) VALUES ('dev_seed', 'ok', strftime('%s','now') * 1000);",
    ],
    {
      cwd: apiDir,
      stdio: "inherit",
    },
  );

  console.log("Local dev seed verified on CORE.");
}

main();
