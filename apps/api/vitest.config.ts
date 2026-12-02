import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig(async () => {
  const coreMigrations = await readD1Migrations(path.join(import.meta.dirname, "migrations/core"));
  const dataMigrations = await readD1Migrations(path.join(import.meta.dirname, "migrations/data"));
  const mediaMigrations = await readD1Migrations(
    path.join(import.meta.dirname, "migrations/media"),
  );

  return {
    plugins: [
      cloudflareTest({
        remoteBindings: false,
        wrangler: {
          configPath: "./wrangler.jsonc",
        },
        miniflare: {
          bindings: {
            CORE_MIGRATIONS: coreMigrations,
            DATA_MIGRATIONS: dataMigrations,
            MEDIA_MIGRATIONS: mediaMigrations,
          },
        },
      }),
    ],
    test: {
      fileParallelism: false,
      setupFiles: ["./test/apply-migrations.ts"],
    },
  };
});
