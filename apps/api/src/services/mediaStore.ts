import { MEDIA_SHARD_SOFT_LIMIT_BYTES } from "@fgzm/shared";
import { and, eq } from "drizzle-orm";
import type { ApiEnv } from "../env.js";
import { avatars, receiptBlobs } from "../db/schema/media.js";
import { mediaBinding, mediaDb } from "../db/shard.js";

export interface StoredReceiptRecord {
  id: string;
  userId: string;
  keyVersion: string;
  nonce: Uint8Array;
  data: Uint8Array;
  thumbNonce: Uint8Array;
  thumb: Uint8Array;
  sha256: string;
  createdAt: number;
}

export interface StoredAvatarRecord {
  userId: string;
  mime: string;
  data: Uint8Array;
  etag: string;
  updatedAt: number;
}

export interface MediaStore {
  isShardNearCapacity(shard: number): Promise<boolean>;
  putReceipt(shard: number, record: StoredReceiptRecord): Promise<{ sizeAfterBytes: number }>;
  getReceipt(shard: number, uid: string, receiptId: string): Promise<StoredReceiptRecord | null>;
  deleteReceipt(shard: number, uid: string, receiptId: string): Promise<void>;
  putAvatar(shard: number, record: StoredAvatarRecord): Promise<void>;
  getAvatar(shard: number, uid: string): Promise<StoredAvatarRecord | null>;
  deleteAvatar(shard: number, uid: string): Promise<void>;
}

const fullMediaShards = new Set<number>();

export function resetMediaShardCapacityCacheForTests(): void {
  fullMediaShards.clear();
}

export function markMediaShardNearCapacityForTests(shard: number, full: boolean): void {
  if (full) fullMediaShards.add(shard);
  else fullMediaShards.delete(shard);
}

export class D1MediaStore implements MediaStore {
  private readonly env: ApiEnv;

  constructor(env: ApiEnv) {
    this.env = env;
  }

  isShardNearCapacity(shard: number): Promise<boolean> {
    return Promise.resolve(fullMediaShards.has(shard));
  }

  async putReceipt(
    shard: number,
    record: StoredReceiptRecord,
  ): Promise<{ sizeAfterBytes: number }> {
    const binding = mediaBinding(this.env, shard);
    const res = await binding
      .prepare(
        `INSERT INTO receipt_blobs (id, user_id, key_version, nonce, data, thumb_nonce, thumb, sha256, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        record.id,
        record.userId,
        record.keyVersion,
        record.nonce,
        record.data,
        record.thumbNonce,
        record.thumb,
        record.sha256,
        record.createdAt,
      )
      .run();

    const sizeAfterBytes = res.meta.size_after;
    if (sizeAfterBytes >= MEDIA_SHARD_SOFT_LIMIT_BYTES) {
      fullMediaShards.add(shard);
      console.warn(
        JSON.stringify({
          level: "warn",
          event: "media_shard_near_capacity",
          shard,
          sizeAfterBytes,
          softLimitBytes: MEDIA_SHARD_SOFT_LIMIT_BYTES,
        }),
      );
    }
    return { sizeAfterBytes };
  }

  async getReceipt(
    shard: number,
    uid: string,
    receiptId: string,
  ): Promise<StoredReceiptRecord | null> {
    const db = mediaDb(this.env, shard);
    const [row] = await db
      .select()
      .from(receiptBlobs)
      .where(and(eq(receiptBlobs.id, receiptId), eq(receiptBlobs.userId, uid)))
      .limit(1);
    return row ?? null;
  }

  async deleteReceipt(shard: number, uid: string, receiptId: string): Promise<void> {
    const db = mediaDb(this.env, shard);
    await db
      .delete(receiptBlobs)
      .where(and(eq(receiptBlobs.id, receiptId), eq(receiptBlobs.userId, uid)));
  }

  async putAvatar(shard: number, record: StoredAvatarRecord): Promise<void> {
    const binding = mediaBinding(this.env, shard);
    const res = await binding
      .prepare(
        `INSERT INTO avatars (user_id, mime, data, etag, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET
           mime = excluded.mime,
           data = excluded.data,
           etag = excluded.etag,
           updated_at = excluded.updated_at`,
      )
      .bind(record.userId, record.mime, record.data, record.etag, record.updatedAt)
      .run();

    const sizeAfterBytes = res.meta.size_after;
    if (sizeAfterBytes >= MEDIA_SHARD_SOFT_LIMIT_BYTES) {
      fullMediaShards.add(shard);
    }
  }

  async getAvatar(shard: number, uid: string): Promise<StoredAvatarRecord | null> {
    const db = mediaDb(this.env, shard);
    const [row] = await db.select().from(avatars).where(eq(avatars.userId, uid)).limit(1);
    return row ?? null;
  }

  async deleteAvatar(shard: number, uid: string): Promise<void> {
    const db = mediaDb(this.env, shard);
    await db.delete(avatars).where(eq(avatars.userId, uid));
  }
}
