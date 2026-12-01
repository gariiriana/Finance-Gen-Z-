import { SyncPushRequestSchema, cutoffLocalDateMonthsAgo } from "@fgzm/shared";
import { and, asc, eq, gte, gt } from "drizzle-orm";
import { Hono } from "hono";
import {
  budgets,
  categories,
  goals,
  receiptsIndex,
  recurring,
  summaries,
  transactions,
  wallets,
} from "../db/schema/data.js";
import { dataDb } from "../db/shard.js";
import { jsonError, type AppContext } from "../lib/errors.js";
import { applySyncMutations } from "../services/ledger.js";

export const syncRoutes = new Hono<AppContext>();

syncRoutes.post("/push", async (c) => {
  const uid = c.get("uid");
  const shard = c.get("userShard");
  if (!uid || shard === undefined) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const rawBody: unknown = await c.req.json().catch(() => null);
  const parsed = SyncPushRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(c, 400, "VALIDATION_ERROR", "Format mutasi sinkronisasi tidak valid.");
  }

  const result = await applySyncMutations(c.env, uid, shard, parsed.data.mutations);
  return c.json(result);
});

syncRoutes.get("/pull", async (c) => {
  const uid = c.get("uid");
  const shard = c.get("userShard");
  if (!uid || shard === undefined) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const cursorRaw = Number.parseInt(c.req.query("cursor") ?? "0", 10);
  const cursor = Number.isFinite(cursorRaw) && cursorRaw >= 0 ? cursorRaw : 0;

  const limitRaw = Number.parseInt(c.req.query("limit") ?? "500", 10);
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(500, limitRaw)) : 500;

  const isInitialDevice = cursor === 0 && c.req.query("initial") === "1";
  const txCutoff = cutoffLocalDateMonthsAgo(3);

  const db = dataDb(c.env, shard);

  const [
    walletRows,
    categoryRows,
    txRows,
    summaryRows,
    budgetRows,
    goalRows,
    recurringRows,
    receiptRows,
  ] = await Promise.all([
    db
      .select()
      .from(wallets)
      .where(and(eq(wallets.userId, uid), gt(wallets.updatedSeq, cursor)))
      .orderBy(asc(wallets.updatedSeq))
      .limit(limit + 1),
    db
      .select()
      .from(categories)
      .where(and(eq(categories.userId, uid), gt(categories.updatedSeq, cursor)))
      .orderBy(asc(categories.updatedSeq))
      .limit(limit + 1),
    db
      .select()
      .from(transactions)
      .where(
        isInitialDevice
          ? and(
              eq(transactions.userId, uid),
              gt(transactions.updatedSeq, cursor),
              gte(transactions.localDate, txCutoff),
            )
          : and(eq(transactions.userId, uid), gt(transactions.updatedSeq, cursor)),
      )
      .orderBy(asc(transactions.updatedSeq))
      .limit(limit + 1),
    db
      .select()
      .from(summaries)
      .where(and(eq(summaries.userId, uid), gt(summaries.updatedSeq, cursor)))
      .orderBy(asc(summaries.updatedSeq))
      .limit(limit + 1),
    db
      .select()
      .from(budgets)
      .where(and(eq(budgets.userId, uid), gt(budgets.updatedSeq, cursor)))
      .orderBy(asc(budgets.updatedSeq))
      .limit(limit + 1),
    db
      .select()
      .from(goals)
      .where(and(eq(goals.userId, uid), gt(goals.updatedSeq, cursor)))
      .orderBy(asc(goals.updatedSeq))
      .limit(limit + 1),
    db
      .select()
      .from(recurring)
      .where(and(eq(recurring.userId, uid), gt(recurring.updatedSeq, cursor)))
      .orderBy(asc(recurring.updatedSeq))
      .limit(limit + 1),
    db
      .select()
      .from(receiptsIndex)
      .where(and(eq(receiptsIndex.userId, uid), gt(receiptsIndex.updatedSeq, cursor)))
      .orderBy(asc(receiptsIndex.updatedSeq))
      .limit(limit + 1),
  ]);

  const trim = <T extends { updatedSeq: number }>(rows: T[]) => {
    const hasMore = rows.length > limit;
    const sliced = hasMore ? rows.slice(0, limit) : rows;
    return { sliced, hasMore };
  };

  const wTrim = trim(walletRows);
  const cTrim = trim(categoryRows);
  const tTrim = trim(txRows);
  const sTrim = trim(summaryRows);
  const bTrim = trim(budgetRows);
  const gTrim = trim(goalRows);
  const rTrim = trim(recurringRows);
  const riTrim = trim(receiptRows);

  const hasMore =
    wTrim.hasMore ||
    cTrim.hasMore ||
    tTrim.hasMore ||
    sTrim.hasMore ||
    bTrim.hasMore ||
    gTrim.hasMore ||
    rTrim.hasMore ||
    riTrim.hasMore;

  const allSeqs = [
    ...wTrim.sliced.map((r) => r.updatedSeq),
    ...cTrim.sliced.map((r) => r.updatedSeq),
    ...tTrim.sliced.map((r) => r.updatedSeq),
    ...sTrim.sliced.map((r) => r.updatedSeq),
    ...bTrim.sliced.map((r) => r.updatedSeq),
    ...gTrim.sliced.map((r) => r.updatedSeq),
    ...rTrim.sliced.map((r) => r.updatedSeq),
    ...riTrim.sliced.map((r) => r.updatedSeq),
  ];
  const nextCursor = allSeqs.length > 0 ? Math.max(cursor, ...allSeqs) : cursor;

  return c.json({
    nextCursor,
    hasMore,
    changes: {
      wallets: wTrim.sliced,
      categories: cTrim.sliced,
      transactions: tTrim.sliced,
      summaries: sTrim.sliced,
      budgets: bTrim.sliced,
      goals: gTrim.sliced,
      recurring: rTrim.sliced,
      receiptsIndex: riTrim.sliced,
    },
  });
});
