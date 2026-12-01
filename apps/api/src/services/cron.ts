import { SHARD_COUNT } from "@fgzm/shared";
import { and, eq, inArray, lte } from "drizzle-orm";
import { receiptsIndex, userState } from "../db/schema/data.js";
import { receiptBlobs } from "../db/schema/media.js";
import { dataBinding, dataDb, mediaDb } from "../db/shard.js";
import type { ApiEnv } from "../env.js";

export interface DailyCleanupSummary {
  expiredDeleted: number;
  orphanBlobsDeleted: number;
}

export async function runDailyMediaCleanup(
  env: ApiEnv,
  nowMs = Date.now(),
): Promise<DailyCleanupSummary> {
  let expiredDeleted = 0;
  let orphanBlobsDeleted = 0;

  for (let shard = 0; shard < SHARD_COUNT; shard += 1) {
    const dDb = dataDb(env, shard);
    const dBinding = dataBinding(env, shard);
    const mDb = mediaDb(env, shard);

    // 1. Mark expired receipts deleted in DATA (transactions remain intact, only photo expires)
    const expiredRows = await dDb
      .select()
      .from(receiptsIndex)
      .where(and(eq(receiptsIndex.deleted, 0), lte(receiptsIndex.expiresAt, nowMs)))
      .limit(100);

    if (expiredRows.length > 0) {
      const userIds = Array.from(new Set(expiredRows.map((r) => r.userId)));
      const stateRows = await dDb
        .select()
        .from(userState)
        .where(inArray(userState.userId, userIds));
      const seqMap = new Map(stateRows.map((s) => [s.userId, s.seq]));

      const perUserDelta = new Map<string, { count: number; bytes: number }>();
      const statements: D1PreparedStatement[] = [];

      for (const row of expiredRows) {
        const nextSeq = (seqMap.get(row.userId) ?? 0) + 1;
        seqMap.set(row.userId, nextSeq);
        statements.push(
          dBinding
            .prepare(
              "UPDATE receipts_index SET deleted = 1, updated_seq = ? WHERE id = ? AND user_id = ?",
            )
            .bind(nextSeq, row.id, row.userId),
        );
        const agg = perUserDelta.get(row.userId) ?? { count: 0, bytes: 0 };
        agg.count += 1;
        agg.bytes += row.bytes;
        perUserDelta.set(row.userId, agg);
      }

      for (const [uid, agg] of perUserDelta.entries()) {
        statements.push(
          dBinding
            .prepare(
              `UPDATE user_state
               SET seq = ?,
                   receipt_count = MAX(0, receipt_count - ?),
                   receipt_bytes = MAX(0, receipt_bytes - ?),
                   updated_at = ?
               WHERE user_id = ?`,
            )
            .bind(seqMap.get(uid) ?? 0, agg.count, agg.bytes, nowMs, uid),
        );
      }

      await dBinding.batch(statements);

      const expiredIds = expiredRows.map((r) => r.id);
      await mDb.delete(receiptBlobs).where(inArray(receiptBlobs.id, expiredIds));
      expiredDeleted += expiredRows.length;
    }

    // 2. Sweep any orphaned MEDIA blobs that are deleted or absent in DATA receipts_index
    const sampleBlobs = await mDb.select({ id: receiptBlobs.id }).from(receiptBlobs).limit(100);

    if (sampleBlobs.length > 0) {
      const ids = sampleBlobs.map((b) => b.id);
      const activeRows = await dDb
        .select({ id: receiptsIndex.id })
        .from(receiptsIndex)
        .where(and(inArray(receiptsIndex.id, ids), eq(receiptsIndex.deleted, 0)));
      const activeSet = new Set(activeRows.map((r) => r.id));
      const orphanIds = ids.filter((id) => !activeSet.has(id));
      if (orphanIds.length > 0) {
        await mDb.delete(receiptBlobs).where(inArray(receiptBlobs.id, orphanIds));
        orphanBlobsDeleted += orphanIds.length;
      }
    }
  }

  return { expiredDeleted, orphanBlobsDeleted };
}
