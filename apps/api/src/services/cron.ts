import {
  RecurringRuleSchema,
  RecurringTemplateSchema,
  SHARD_COUNT,
  applyTxToSummary,
  computeNextRecurringRunDate,
  computeTxGoalDelta,
  computeTxWalletDeltas,
  createEmptySummary,
  deterministicRecurringTxId,
  recurringRunDateToWibEpochMs,
  toLocalDateWib,
  toMonthKey,
  type LedgerTransaction,
  type SummaryState,
} from "@fgzm/shared";
import { and, asc, eq, inArray, lte } from "drizzle-orm";
import { cronState } from "../db/schema/core.js";
import {
  goals,
  receiptsIndex,
  recurring,
  summaries,
  transactions,
  userState,
  wallets,
} from "../db/schema/data.js";
import { receiptBlobs } from "../db/schema/media.js";
import { coreBinding, coreDb, dataBinding, dataDb, mediaDb } from "../db/shard.js";
import type { ApiEnv } from "../env.js";

export interface DailyCleanupSummary {
  expiredDeleted: number;
  orphanBlobsDeleted: number;
}

export interface HourlyRecurringSummary {
  processed: number;
  createdTx: number;
  deactivated: number;
}

const MAX_RECURRING_PER_RUN = 20;
const RECURRING_CRON_NAME = "recurring_hourly";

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

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function runHourlyRecurringJob(
  env: ApiEnv,
  nowMs = Date.now(),
): Promise<HourlyRecurringSummary> {
  const cDb = coreDb(env);
  const cBinding = coreBinding(env);
  const todayWib = toLocalDateWib(nowMs);

  const [cursorRow] = await cDb
    .select()
    .from(cronState)
    .where(eq(cronState.name, RECURRING_CRON_NAME))
    .limit(1);
  const parsedStart = Number.parseInt(cursorRow?.cursor ?? "0", 10);
  const startShard =
    Number.isFinite(parsedStart) && parsedStart >= 0 ? parsedStart % SHARD_COUNT : 0;

  let processed = 0;
  let createdTx = 0;
  let deactivated = 0;
  let nextCursorShard = (startShard + 1) % SHARD_COUNT;

  for (let offset = 0; offset < SHARD_COUNT && processed < MAX_RECURRING_PER_RUN; offset += 1) {
    const shard = (startShard + offset) % SHARD_COUNT;
    nextCursorShard = (shard + 1) % SHARD_COUNT;

    const dDb = dataDb(env, shard);
    const dBinding = dataBinding(env, shard);
    const remainingBudget = MAX_RECURRING_PER_RUN - processed;

    const dueRows = await dDb
      .select()
      .from(recurring)
      .where(
        and(
          eq(recurring.active, 1),
          eq(recurring.deleted, 0),
          lte(recurring.nextRunDate, todayWib),
        ),
      )
      .orderBy(asc(recurring.nextRunDate))
      .limit(remainingBudget);

    if (dueRows.length === 0) continue;

    const userIds = Array.from(new Set(dueRows.map((r) => r.userId)));
    const [stateRows, walletRows, goalRows] = await Promise.all([
      dDb.select().from(userState).where(inArray(userState.userId, userIds)),
      dDb.select().from(wallets).where(inArray(wallets.userId, userIds)),
      dDb.select().from(goals).where(inArray(goals.userId, userIds)),
    ]);

    const seqMap = new Map(stateRows.map((s) => [s.userId, s.seq]));
    const walletMap = new Map(walletRows.map((w) => [w.id, { ...w }]));
    const goalMap = new Map(goalRows.map((g) => [g.id, { ...g }]));

    const candidateTxIds = dueRows.map((r) => deterministicRecurringTxId(r.id, r.nextRunDate));
    const existingTxRows =
      candidateTxIds.length > 0
        ? await dDb
            .select({ id: transactions.id })
            .from(transactions)
            .where(inArray(transactions.id, candidateTxIds))
        : [];
    const existingTxSet = new Set(existingTxRows.map((t) => t.id));

    const summaryCache = new Map<string, SummaryState>();
    const dirtyWallets = new Set<string>();
    const dirtyGoals = new Set<string>();
    const dirtySummaries = new Set<string>();
    const dirtyUsers = new Set<string>();
    const statements: D1PreparedStatement[] = [];

    for (const row of dueRows) {
      processed += 1;
      const runDate = row.nextRunDate;
      const curSeq = (seqMap.get(row.userId) ?? 0) + 1;
      seqMap.set(row.userId, curSeq);
      dirtyUsers.add(row.userId);

      const parsedTemplate = RecurringTemplateSchema.safeParse(safeJsonParse(row.template, null));
      const parsedRule = RecurringRuleSchema.safeParse(safeJsonParse(row.rule, null));

      if (
        !parsedTemplate.success ||
        !parsedRule.success ||
        (row.endDate !== null && runDate > row.endDate)
      ) {
        statements.push(
          dBinding
            .prepare(
              "UPDATE recurring SET active = 0, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(curSeq, nowMs, row.id, row.userId),
        );
        deactivated += 1;
        continue;
      }

      const tpl = parsedTemplate.data;
      const rule = parsedRule.data;
      const txId = deterministicRecurringTxId(row.id, runDate);
      const nextRunDate = computeNextRecurringRunDate(runDate, rule);
      const stillActive = row.endDate === null || nextRunDate <= row.endDate ? 1 : 0;

      const wallet = walletMap.get(tpl.walletId);
      const toWallet = tpl.toWalletId ? walletMap.get(tpl.toWalletId) : undefined;
      if (
        !wallet ||
        wallet.userId !== row.userId ||
        wallet.deleted === 1 ||
        (tpl.type === "transfer" &&
          (!toWallet || toWallet.userId !== row.userId || toWallet.deleted === 1))
      ) {
        statements.push(
          dBinding
            .prepare(
              "UPDATE recurring SET active = 0, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(curSeq, nowMs, row.id, row.userId),
        );
        deactivated += 1;
        continue;
      }

      if (!existingTxSet.has(txId)) {
        existingTxSet.add(txId);
        const month = toMonthKey(runDate);
        const occurredAt = recurringRunDateToWibEpochMs(runDate);
        const ledgerTx: LedgerTransaction = {
          id: txId,
          type: tpl.type,
          amount: tpl.amount,
          walletId: tpl.walletId,
          toWalletId: tpl.type === "transfer" ? (tpl.toWalletId ?? null) : null,
          categoryId: tpl.type === "transfer" ? null : (tpl.categoryId ?? null),
          goalId: tpl.goalId ?? null,
          localDate: runDate,
          month,
          deleted: 0,
        };

        for (const { walletId, delta } of computeTxWalletDeltas(ledgerTx)) {
          const w = walletMap.get(walletId);
          if (w && w.userId === row.userId) {
            w.balance += delta;
            dirtyWallets.add(walletId);
          }
        }
        if (ledgerTx.goalId) {
          const g = goalMap.get(ledgerTx.goalId);
          if (g && g.userId === row.userId && g.deleted === 0) {
            g.savedAmount += computeTxGoalDelta(ledgerTx);
            dirtyGoals.add(ledgerTx.goalId);
          }
        }

        const sumKey = `${row.userId}|${month}`;
        let sumState = summaryCache.get(sumKey);
        if (!sumState) {
          const [existingSum] = await dDb
            .select()
            .from(summaries)
            .where(and(eq(summaries.userId, row.userId), eq(summaries.month, month)))
            .limit(1);
          sumState = existingSum
            ? {
                month,
                income: existingSum.income,
                expense: existingSum.expense,
                txCount: existingSum.txCount,
                byCategory: safeJsonParse(existingSum.byCategory, {}),
                byWallet: safeJsonParse(existingSum.byWallet, {}),
                byDay: safeJsonParse(existingSum.byDay, {}),
              }
            : createEmptySummary(month);
        }
        summaryCache.set(sumKey, applyTxToSummary(sumState, ledgerTx, 1));
        dirtySummaries.add(sumKey);

        statements.push(
          dBinding
            .prepare(
              `INSERT OR IGNORE INTO transactions (id, user_id, type, amount, wallet_id, to_wallet_id, category_id, goal_id, note, merchant, items, occurred_at, local_date, month, receipt_ids, source, recurring_id, updated_seq, deleted, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, '[]', 'recurring', ?, ?, 0, ?, ?)`,
            )
            .bind(
              txId,
              row.userId,
              ledgerTx.type,
              ledgerTx.amount,
              ledgerTx.walletId,
              ledgerTx.toWalletId,
              ledgerTx.categoryId,
              ledgerTx.goalId,
              tpl.note,
              tpl.merchant ?? null,
              occurredAt,
              runDate,
              month,
              row.id,
              curSeq,
              nowMs,
              nowMs,
            ),
        );
        createdTx += 1;
      }

      statements.push(
        dBinding
          .prepare(
            "UPDATE recurring SET last_run_date = ?, next_run_date = ?, active = ?, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
          )
          .bind(runDate, nextRunDate, stillActive, curSeq, nowMs, row.id, row.userId),
      );
      if (stillActive === 0) deactivated += 1;
    }

    for (const walletId of dirtyWallets) {
      const w = walletMap.get(walletId);
      if (w) {
        const wSeq = seqMap.get(w.userId) ?? w.updatedSeq;
        statements.push(
          dBinding
            .prepare(
              "UPDATE wallets SET balance = ?, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(w.balance, wSeq, nowMs, w.id, w.userId),
        );
      }
    }

    for (const goalId of dirtyGoals) {
      const g = goalMap.get(goalId);
      if (g) {
        const gSeq = seqMap.get(g.userId) ?? g.updatedSeq;
        statements.push(
          dBinding
            .prepare(
              "UPDATE goals SET saved_amount = ?, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(g.savedAmount, gSeq, nowMs, g.id, g.userId),
        );
      }
    }

    for (const sumKey of dirtySummaries) {
      const [uid, month] = sumKey.split("|");
      const s = summaryCache.get(sumKey);
      if (uid && month && s) {
        const sSeq = seqMap.get(uid) ?? 1;
        statements.push(
          dBinding
            .prepare(
              `INSERT INTO summaries (user_id, month, income, expense, tx_count, by_category, by_wallet, by_day, updated_seq)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
               ON CONFLICT(user_id, month) DO UPDATE SET
                 income = excluded.income,
                 expense = excluded.expense,
                 tx_count = excluded.tx_count,
                 by_category = excluded.by_category,
                 by_wallet = excluded.by_wallet,
                 by_day = excluded.by_day,
                 updated_seq = excluded.updated_seq`,
            )
            .bind(
              uid,
              month,
              s.income,
              s.expense,
              s.txCount,
              JSON.stringify(s.byCategory),
              JSON.stringify(s.byWallet),
              JSON.stringify(s.byDay),
              sSeq,
            ),
        );
      }
    }

    for (const uid of dirtyUsers) {
      const uSeq = seqMap.get(uid);
      if (uSeq !== undefined) {
        statements.push(
          dBinding
            .prepare("UPDATE user_state SET seq = ?, updated_at = ? WHERE user_id = ?")
            .bind(uSeq, nowMs, uid),
        );
      }
    }

    if (statements.length > 0) {
      await dBinding.batch(statements);
    }
  }

  await cBinding
    .prepare(
      `INSERT INTO cron_state (name, cursor, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(name) DO UPDATE SET
         cursor = excluded.cursor,
         updated_at = excluded.updated_at`,
    )
    .bind(RECURRING_CRON_NAME, String(nextCursorShard), nowMs)
    .run();

  return { processed, createdTx, deactivated };
}
