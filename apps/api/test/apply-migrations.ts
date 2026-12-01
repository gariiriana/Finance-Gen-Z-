import { applyD1Migrations, type D1Migration } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type { ApiEnv } from "../src/env.js";

interface TestEnv extends ApiEnv {
  CORE_MIGRATIONS: D1Migration[];
  DATA_MIGRATIONS: D1Migration[];
  MEDIA_MIGRATIONS: D1Migration[];
}

const testEnv = env as unknown as TestEnv;

await applyD1Migrations(testEnv.CORE, testEnv.CORE_MIGRATIONS);
await applyD1Migrations(testEnv.DATA_0, testEnv.DATA_MIGRATIONS);
await applyD1Migrations(testEnv.DATA_1, testEnv.DATA_MIGRATIONS);
await applyD1Migrations(testEnv.DATA_2, testEnv.DATA_MIGRATIONS);
await applyD1Migrations(testEnv.DATA_3, testEnv.DATA_MIGRATIONS);
await applyD1Migrations(testEnv.MEDIA_0, testEnv.MEDIA_MIGRATIONS);
await applyD1Migrations(testEnv.MEDIA_1, testEnv.MEDIA_MIGRATIONS);
await applyD1Migrations(testEnv.MEDIA_2, testEnv.MEDIA_MIGRATIONS);
await applyD1Migrations(testEnv.MEDIA_3, testEnv.MEDIA_MIGRATIONS);
