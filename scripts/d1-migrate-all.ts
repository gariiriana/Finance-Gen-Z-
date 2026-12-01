import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, "..");
const apiDir = resolve(rootDir, "apps/api");
const wranglerBin = resolve(apiDir, "node_modules/wrangler/bin/wrangler.js");

function main(): void {
  const mode = process.argv[2] ?? "--local";
  if (mode !== "--local" && mode !== "--remote") {
    console.error("Usage: tsx scripts/d1-migrate-all.ts [--local|--remote]");
    process.exit(1);
  }

  const bindings = [
    "CORE",
    "DATA_0",
    "DATA_1",
    "DATA_2",
    "DATA_3",
    "MEDIA_0",
    "MEDIA_1",
    "MEDIA_2",
    "MEDIA_3",
  ];

  for (const binding of bindings) {
    console.log(`Applying migrations for ${binding} (${mode})...`);
    execFileSync(
      process.execPath,
      [wranglerBin, "d1", "migrations", "apply", binding, mode, "--force"],
      {
        cwd: apiDir,
        stdio: "inherit",
      },
    );
  }

  console.log(`All D1 migrations applied (${mode}).`);
}

main();
