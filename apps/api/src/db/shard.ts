import { SHARD_COUNT } from "@fgzm/shared";
import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import type { ApiEnv } from "../env.js";
import * as coreSchema from "./schema/core.js";
import * as dataSchema from "./schema/data.js";
import * as mediaSchema from "./schema/media.js";

export type CoreDb = DrizzleD1Database<typeof coreSchema>;
export type DataDb = DrizzleD1Database<typeof dataSchema>;
export type MediaDb = DrizzleD1Database<typeof mediaSchema>;

function assertValidShard(shard: number): void {
  if (!Number.isInteger(shard) || shard < 0 || shard >= SHARD_COUNT) {
    throw new RangeError(`Invalid shard index: ${String(shard)}`);
  }
}

export function coreBinding(env: ApiEnv): D1Database {
  return env.CORE;
}

export function coreDb(env: ApiEnv): CoreDb {
  return drizzle(env.CORE, { schema: coreSchema });
}

export function dataBinding(env: ApiEnv, shard: number): D1Database {
  assertValidShard(shard);
  switch (shard) {
    case 0:
      return env.DATA_0;
    case 1:
      return env.DATA_1;
    case 2:
      return env.DATA_2;
    case 3:
      return env.DATA_3;
    default:
      throw new RangeError(`Invalid DATA shard index: ${String(shard)}`);
  }
}

export function mediaBinding(env: ApiEnv, shard: number): D1Database {
  assertValidShard(shard);
  switch (shard) {
    case 0:
      return env.MEDIA_0;
    case 1:
      return env.MEDIA_1;
    case 2:
      return env.MEDIA_2;
    case 3:
      return env.MEDIA_3;
    default:
      throw new RangeError(`Invalid MEDIA shard index: ${String(shard)}`);
  }
}

export function dataDb(env: ApiEnv, shard: number): DataDb {
  return drizzle(dataBinding(env, shard), { schema: dataSchema });
}

export function mediaDb(env: ApiEnv, shard: number): MediaDb {
  return drizzle(mediaBinding(env, shard), { schema: mediaSchema });
}
