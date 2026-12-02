import {
  BudgetPayloadSchema,
  CategoryPayloadSchema,
  GoalPayloadSchema,
  RecurringPayloadSchema,
  TransactionPayloadSchema,
  WalletPayloadSchema,
  applyTxToSummary,
  computeTxGoalDelta,
  computeTxWalletDeltas,
  createEmptySummary,
  rebuildLedgerState,
  toLocalDateWib,
  toMonthKey,
  type LedgerGoal,
  type LedgerTransaction,
  type LedgerWallet,
  type SummaryState,
  type SyncMutation,
  type SyncPushRejected,
  type SyncPushResponse,
  type TxType,
} from "@fgzm/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { ApiEnv } from "../env.js";
import {
  appliedMutations,
  categories,
  goals,
  summaries,
  transactions,
  userState,
  wallets,
} from "../db/schema/data.js";
import { dataBinding, dataDb } from "../db/shard.js";

function parseJsonSummary<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function applySyncMutations(
  env: ApiEnv,
  uid: string,
  shard: number,
  mutations: SyncMutation[],
): Promise<SyncPushResponse> {
  const db = dataDb(env, shard);
  const binding = dataBinding(env, shard);
  const now = Date.now();

  const mutationIds = mutations.map((m) => m.mutationId);
  const existingAppliedRows = await db
    .select({ mutationId: appliedMutations.mutationId })
    .from(appliedMutations)
    .where(
      and(eq(appliedMutations.userId, uid), inArray(appliedMutations.mutationId, mutationIds)),
    );
  const alreadyAppliedSet = new Set(existingAppliedRows.map((r) => r.mutationId));

  const [stateRow] = await db.select().from(userState).where(eq(userState.userId, uid)).limit(1);
  let seq = stateRow?.seq ?? 1;

  const walletRows = await db.select().from(wallets).where(eq(wallets.userId, uid));
  const categoryRows = await db.select().from(categories).where(eq(categories.userId, uid));
  const goalRows = await db.select().from(goals).where(eq(goals.userId, uid));

  const txIds = mutations.filter((m) => m.entity === "transaction").map((m) => m.id);
  const existingTxRows =
    txIds.length > 0
      ? await db
          .select()
          .from(transactions)
          .where(and(eq(transactions.userId, uid), inArray(transactions.id, txIds)))
      : [];

  const walletMap = new Map(walletRows.map((w) => [w.id, { ...w }]));
  const categoryMap = new Map(categoryRows.map((c) => [c.id, { ...c }]));
  const goalMap = new Map(goalRows.map((g) => [g.id, { ...g }]));
  const txMap = new Map<string, LedgerTransaction>();

  for (const row of existingTxRows) {
    txMap.set(row.id, {
      id: row.id,
      type: row.type as TxType,
      amount: row.amount,
      walletId: row.walletId,
      toWalletId: row.toWalletId ?? null,
      categoryId: row.categoryId ?? null,
      goalId: row.goalId ?? null,
      localDate: row.localDate,
      month: row.month,
      deleted: row.deleted,
    });
  }

  // Preload summaries for months touched by existing transactions or incoming payloads
  const monthsNeeded = new Set<string>();
  for (const row of existingTxRows) {
    monthsNeeded.add(row.month);
  }
  for (const m of mutations) {
    if (
      m.entity === "transaction" &&
      m.op === "upsert" &&
      m.payload &&
      typeof m.payload === "object"
    ) {
      const occurredAt = (m.payload as { occurredAt?: unknown }).occurredAt;
      if (typeof occurredAt === "number" && Number.isFinite(occurredAt)) {
        monthsNeeded.add(toMonthKey(toLocalDateWib(occurredAt)));
      }
    }
  }

  const summaryMap = new Map<string, SummaryState>();
  if (monthsNeeded.size > 0) {
    const existingSummaries = await db
      .select()
      .from(summaries)
      .where(and(eq(summaries.userId, uid), inArray(summaries.month, Array.from(monthsNeeded))));
    for (const s of existingSummaries) {
      summaryMap.set(s.month, {
        month: s.month,
        income: s.income,
        expense: s.expense,
        txCount: s.txCount,
        byCategory: parseJsonSummary(s.byCategory, {}),
        byWallet: parseJsonSummary(s.byWallet, {}),
        byDay: parseJsonSummary(s.byDay, {}),
      });
    }
  }

  const statements: D1PreparedStatement[] = [];
  const applied: string[] = [];
  const rejected: SyncPushRejected[] = [];
  const dirtyWallets = new Set<string>();
  const dirtyGoals = new Set<string>();
  const dirtySummaries = new Set<string>();

  for (const mut of mutations) {
    if (alreadyAppliedSet.has(mut.mutationId)) {
      applied.push(mut.mutationId);
      continue;
    }

    if (mut.entity === "wallet") {
      if (mut.op === "delete") {
        const w = walletMap.get(mut.id);
        if (!w || w.deleted === 1) {
          seq += 1;
          statements.push(
            binding
              .prepare(
                "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
              )
              .bind(uid, mut.mutationId, now),
          );
          applied.push(mut.mutationId);
          alreadyAppliedSet.add(mut.mutationId);
          continue;
        }
        const txCheck = await binding
          .prepare(
            "SELECT id FROM transactions WHERE user_id = ? AND deleted = 0 AND (wallet_id = ? OR to_wallet_id = ?) LIMIT 1",
          )
          .bind(uid, mut.id, mut.id)
          .first();
        const inMemoryActiveTx = Array.from(txMap.values()).some(
          (t) => t.deleted === 0 && (t.walletId === mut.id || t.toWalletId === mut.id),
        );
        if (txCheck || inMemoryActiveTx) {
          rejected.push({
            mutationId: mut.mutationId,
            code: "WALLET_HAS_TRANSACTIONS",
            message: "Dompet masih memiliki transaksi. Arsipkan saja atau hapus transaksinya dulu.",
          });
          continue;
        }
        seq += 1;
        w.deleted = 1;
        w.updatedSeq = seq;
        w.updatedAt = now;
        statements.push(
          binding
            .prepare(
              "UPDATE wallets SET deleted = 1, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(seq, now, mut.id, uid),
          binding
            .prepare(
              "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
            )
            .bind(uid, mut.mutationId, now),
        );
        applied.push(mut.mutationId);
        alreadyAppliedSet.add(mut.mutationId);
        continue;
      }

      const parsed = WalletPayloadSchema.safeParse(mut.payload);
      if (!parsed.success || parsed.data.id !== mut.id) {
        rejected.push({
          mutationId: mut.mutationId,
          code: "VALIDATION_ERROR",
          message: "Data dompet tidak valid.",
        });
        continue;
      }

      const payload = parsed.data;
      const existingWallet = walletMap.get(mut.id);
      seq += 1;
      const nextBalance = existingWallet
        ? existingWallet.balance + (payload.openingBalance - existingWallet.openingBalance)
        : payload.openingBalance;

      walletMap.set(mut.id, {
        id: payload.id,
        userId: uid,
        name: payload.name,
        type: payload.type,
        openingBalance: payload.openingBalance,
        balance: nextBalance,
        color: payload.color,
        hiddenFromPartner: payload.hiddenFromPartner ? 1 : 0,
        archived: payload.archived ? 1 : 0,
        sort: payload.sort,
        updatedSeq: seq,
        deleted: 0,
        createdAt: existingWallet?.createdAt ?? now,
        updatedAt: now,
      });

      statements.push(
        binding
          .prepare(
            `INSERT INTO wallets (id, user_id, name, type, opening_balance, balance, color, hidden_from_partner, archived, sort, updated_seq, deleted, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               type = excluded.type,
               opening_balance = excluded.opening_balance,
               balance = excluded.balance,
               color = excluded.color,
               hidden_from_partner = excluded.hidden_from_partner,
               archived = excluded.archived,
               sort = excluded.sort,
               updated_seq = excluded.updated_seq,
               deleted = 0,
               updated_at = excluded.updated_at
             WHERE wallets.user_id = excluded.user_id`,
          )
          .bind(
            payload.id,
            uid,
            payload.name,
            payload.type,
            payload.openingBalance,
            nextBalance,
            payload.color,
            payload.hiddenFromPartner ? 1 : 0,
            payload.archived ? 1 : 0,
            payload.sort,
            seq,
            existingWallet?.createdAt ?? now,
            now,
          ),
        binding
          .prepare(
            "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
          )
          .bind(uid, mut.mutationId, now),
      );
      applied.push(mut.mutationId);
      alreadyAppliedSet.add(mut.mutationId);
      continue;
    }

    if (mut.entity === "category") {
      if (mut.op === "delete") {
        const cat = categoryMap.get(mut.id);
        seq += 1;
        if (cat) {
          cat.deleted = 1;
          cat.updatedSeq = seq;
        }
        statements.push(
          binding
            .prepare(
              "UPDATE categories SET deleted = 1, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(seq, now, mut.id, uid),
          binding
            .prepare(
              "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
            )
            .bind(uid, mut.mutationId, now),
        );
        applied.push(mut.mutationId);
        alreadyAppliedSet.add(mut.mutationId);
        continue;
      }

      const parsed = CategoryPayloadSchema.safeParse(mut.payload);
      if (!parsed.success || parsed.data.id !== mut.id) {
        rejected.push({
          mutationId: mut.mutationId,
          code: "VALIDATION_ERROR",
          message: "Data kategori tidak valid.",
        });
        continue;
      }
      const payload = parsed.data;
      seq += 1;
      categoryMap.set(mut.id, {
        id: payload.id,
        userId: uid,
        name: payload.name,
        kind: payload.kind,
        icon: payload.icon,
        color: payload.color,
        archived: payload.archived ? 1 : 0,
        sort: payload.sort,
        updatedSeq: seq,
        deleted: 0,
        updatedAt: now,
      });

      statements.push(
        binding
          .prepare(
            `INSERT INTO categories (id, user_id, name, kind, icon, color, archived, sort, updated_seq, deleted, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               kind = excluded.kind,
               icon = excluded.icon,
               color = excluded.color,
               archived = excluded.archived,
               sort = excluded.sort,
               updated_seq = excluded.updated_seq,
               deleted = 0,
               updated_at = excluded.updated_at
             WHERE categories.user_id = excluded.user_id`,
          )
          .bind(
            payload.id,
            uid,
            payload.name,
            payload.kind,
            payload.icon,
            payload.color,
            payload.archived ? 1 : 0,
            payload.sort,
            seq,
            now,
          ),
        binding
          .prepare(
            "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
          )
          .bind(uid, mut.mutationId, now),
      );
      applied.push(mut.mutationId);
      alreadyAppliedSet.add(mut.mutationId);
      continue;
    }

    if (mut.entity === "budget") {
      if (mut.op === "delete") {
        seq += 1;
        statements.push(
          binding
            .prepare(
              "UPDATE budgets SET deleted = 1, updated_seq = ?, updated_at = ? WHERE user_id = ? AND period = ?",
            )
            .bind(seq, now, uid, mut.id),
          binding
            .prepare(
              "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
            )
            .bind(uid, mut.mutationId, now),
        );
        applied.push(mut.mutationId);
        alreadyAppliedSet.add(mut.mutationId);
        continue;
      }

      const parsed = BudgetPayloadSchema.safeParse(mut.payload);
      if (!parsed.success || parsed.data.period !== mut.id) {
        rejected.push({
          mutationId: mut.mutationId,
          code: "VALIDATION_ERROR",
          message: parsed.success
            ? "Periode bagi dana tidak cocok."
            : (parsed.error.issues[0]?.message ?? "Data bagi dana tidak valid."),
        });
        continue;
      }

      const b = parsed.data;
      seq += 1;
      statements.push(
        binding
          .prepare(
            `INSERT INTO budgets (user_id, period, total_amount, basis, pos, copied_from, updated_seq, deleted, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
             ON CONFLICT(user_id, period) DO UPDATE SET
               total_amount = excluded.total_amount,
               basis = excluded.basis,
               pos = excluded.pos,
               copied_from = excluded.copied_from,
               updated_seq = excluded.updated_seq,
               deleted = 0,
               updated_at = excluded.updated_at`,
          )
          .bind(
            uid,
            b.period,
            b.totalAmount,
            b.basis,
            JSON.stringify(b.pos),
            b.copiedFrom ?? null,
            seq,
            now,
          ),
        binding
          .prepare(
            "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
          )
          .bind(uid, mut.mutationId, now),
      );
      applied.push(mut.mutationId);
      alreadyAppliedSet.add(mut.mutationId);
      continue;
    }

    if (mut.entity === "goal") {
      if (mut.op === "delete") {
        const g = goalMap.get(mut.id);
        seq += 1;
        if (g) {
          g.deleted = 1;
          g.updatedSeq = seq;
        }
        statements.push(
          binding
            .prepare(
              "UPDATE goals SET deleted = 1, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(seq, now, mut.id, uid),
          binding
            .prepare(
              "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
            )
            .bind(uid, mut.mutationId, now),
        );
        applied.push(mut.mutationId);
        alreadyAppliedSet.add(mut.mutationId);
        continue;
      }

      const parsedGoal = GoalPayloadSchema.safeParse(mut.payload);
      if (!parsedGoal.success || parsedGoal.data.id !== mut.id) {
        rejected.push({
          mutationId: mut.mutationId,
          code: "VALIDATION_ERROR",
          message: parsedGoal.success
            ? "ID target tidak cocok."
            : (parsedGoal.error.issues[0]?.message ?? "Data target tabungan tidak valid."),
        });
        continue;
      }

      const g = parsedGoal.data;
      const existingGoal = goalMap.get(g.id);
      const preservedSaved = existingGoal?.savedAmount ?? 0;
      seq += 1;

      goalMap.set(g.id, {
        id: g.id,
        userId: uid,
        name: g.name,
        targetAmount: g.targetAmount,
        savedAmount: preservedSaved,
        deadline: g.deadline ?? null,
        walletId: g.walletId ?? null,
        color: g.color,
        archived: g.archived ? 1 : 0,
        updatedSeq: seq,
        deleted: 0,
        updatedAt: now,
      });

      statements.push(
        binding
          .prepare(
            `INSERT INTO goals (id, user_id, name, target_amount, saved_amount, deadline, wallet_id, color, archived, updated_seq, deleted, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
             ON CONFLICT(id) DO UPDATE SET
               name = excluded.name,
               target_amount = excluded.target_amount,
               deadline = excluded.deadline,
               wallet_id = excluded.wallet_id,
               color = excluded.color,
               archived = excluded.archived,
               updated_seq = excluded.updated_seq,
               deleted = 0,
               updated_at = excluded.updated_at
             WHERE goals.user_id = excluded.user_id`,
          )
          .bind(
            g.id,
            uid,
            g.name,
            g.targetAmount,
            preservedSaved,
            g.deadline ?? null,
            g.walletId ?? null,
            g.color,
            g.archived ? 1 : 0,
            seq,
            now,
          ),
        binding
          .prepare(
            "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
          )
          .bind(uid, mut.mutationId, now),
      );
      applied.push(mut.mutationId);
      alreadyAppliedSet.add(mut.mutationId);
      continue;
    }

    if (mut.entity === "recurring") {
      if (mut.op === "delete") {
        seq += 1;
        statements.push(
          binding
            .prepare(
              "UPDATE recurring SET deleted = 1, active = 0, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(seq, now, mut.id, uid),
          binding
            .prepare(
              "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
            )
            .bind(uid, mut.mutationId, now),
        );
        applied.push(mut.mutationId);
        alreadyAppliedSet.add(mut.mutationId);
        continue;
      }

      const parsedRec = RecurringPayloadSchema.safeParse(mut.payload);
      if (!parsedRec.success || parsedRec.data.id !== mut.id) {
        rejected.push({
          mutationId: mut.mutationId,
          code: "VALIDATION_ERROR",
          message: parsedRec.success
            ? "ID berulang tidak cocok."
            : (parsedRec.error.issues[0]?.message ?? "Data transaksi berulang tidak valid."),
        });
        continue;
      }

      const r = parsedRec.data;
      const fromWallet = walletMap.get(r.template.walletId);
      if (!fromWallet || fromWallet.deleted === 1) {
        rejected.push({
          mutationId: mut.mutationId,
          code: "WALLET_NOT_FOUND",
          message: "Dompet untuk jadwal berulang tidak ditemukan.",
        });
        continue;
      }

      seq += 1;
      statements.push(
        binding
          .prepare(
            `INSERT INTO recurring (id, user_id, template, rule, start_date, end_date, next_run_date, active, last_run_date, updated_seq, deleted, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, ?)
             ON CONFLICT(id) DO UPDATE SET
               template = excluded.template,
               rule = excluded.rule,
               start_date = excluded.start_date,
               end_date = excluded.end_date,
               next_run_date = excluded.next_run_date,
               active = excluded.active,
               updated_seq = excluded.updated_seq,
               deleted = 0,
               updated_at = excluded.updated_at
             WHERE recurring.user_id = excluded.user_id`,
          )
          .bind(
            r.id,
            uid,
            JSON.stringify(r.template),
            JSON.stringify(r.rule),
            r.startDate,
            r.endDate ?? null,
            r.nextRunDate,
            r.active ? 1 : 0,
            seq,
            now,
          ),
        binding
          .prepare(
            "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
          )
          .bind(uid, mut.mutationId, now),
      );
      applied.push(mut.mutationId);
      alreadyAppliedSet.add(mut.mutationId);
      continue;
    }

    // Transaction entity
    if (mut.op === "delete") {
      const existing = txMap.get(mut.id);
      seq += 1;
      if (existing && existing.deleted === 0) {
        for (const { walletId, delta } of computeTxWalletDeltas(existing)) {
          const w = walletMap.get(walletId);
          if (w) {
            w.balance -= delta;
            w.updatedSeq = seq;
            dirtyWallets.add(walletId);
          }
        }
        if (existing.goalId) {
          const g = goalMap.get(existing.goalId);
          if (g) {
            g.savedAmount -= computeTxGoalDelta(existing);
            g.updatedSeq = seq;
            dirtyGoals.add(existing.goalId);
          }
        }
        const curSum = summaryMap.get(existing.month) ?? createEmptySummary(existing.month);
        summaryMap.set(existing.month, applyTxToSummary(curSum, existing, -1));
        dirtySummaries.add(existing.month);
        txMap.set(mut.id, { ...existing, deleted: 1 });
      }

      statements.push(
        binding
          .prepare(
            "UPDATE transactions SET deleted = 1, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
          )
          .bind(seq, now, mut.id, uid),
        binding
          .prepare(
            "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
          )
          .bind(uid, mut.mutationId, now),
      );
      applied.push(mut.mutationId);
      alreadyAppliedSet.add(mut.mutationId);
      continue;
    }

    const parsedTx = TransactionPayloadSchema.safeParse(mut.payload);
    if (!parsedTx.success || parsedTx.data.id !== mut.id) {
      rejected.push({
        mutationId: mut.mutationId,
        code: "VALIDATION_ERROR",
        message: parsedTx.success
          ? "ID transaksi tidak cocok."
          : (parsedTx.error.issues[0]?.message ?? "Data transaksi tidak valid."),
      });
      continue;
    }

    const payload = parsedTx.data;
    const fromWallet = walletMap.get(payload.walletId);
    if (!fromWallet || fromWallet.deleted === 1) {
      rejected.push({
        mutationId: mut.mutationId,
        code: "WALLET_NOT_FOUND",
        message: "Dompet tidak ditemukan atau sudah dihapus.",
      });
      continue;
    }

    if (payload.type === "transfer") {
      const toWallet = payload.toWalletId ? walletMap.get(payload.toWalletId) : undefined;
      if (!toWallet || toWallet.deleted === 1) {
        rejected.push({
          mutationId: mut.mutationId,
          code: "WALLET_NOT_FOUND",
          message: "Dompet tujuan tidak ditemukan atau sudah dihapus.",
        });
        continue;
      }
    } else {
      const cat = payload.categoryId ? categoryMap.get(payload.categoryId) : undefined;
      if (!cat || cat.deleted === 1) {
        rejected.push({
          mutationId: mut.mutationId,
          code: "CATEGORY_NOT_FOUND",
          message: "Kategori tidak ditemukan atau sudah dihapus.",
        });
        continue;
      }
    }

    if (payload.goalId) {
      const g = goalMap.get(payload.goalId);
      if (!g || g.deleted === 1) {
        rejected.push({
          mutationId: mut.mutationId,
          code: "GOAL_NOT_FOUND",
          message: "Target tabungan tidak ditemukan.",
        });
        continue;
      }
    }

    seq += 1;
    const existing = txMap.get(mut.id);
    if (existing && existing.deleted === 0) {
      for (const { walletId, delta } of computeTxWalletDeltas(existing)) {
        const w = walletMap.get(walletId);
        if (w) {
          w.balance -= delta;
          w.updatedSeq = seq;
          dirtyWallets.add(walletId);
        }
      }
      if (existing.goalId) {
        const g = goalMap.get(existing.goalId);
        if (g) {
          g.savedAmount -= computeTxGoalDelta(existing);
          g.updatedSeq = seq;
          dirtyGoals.add(existing.goalId);
        }
      }
      const oldSum = summaryMap.get(existing.month) ?? createEmptySummary(existing.month);
      summaryMap.set(existing.month, applyTxToSummary(oldSum, existing, -1));
      dirtySummaries.add(existing.month);
    }

    const localDate = toLocalDateWib(payload.occurredAt);
    const month = toMonthKey(localDate);
    const nextTx: LedgerTransaction = {
      id: payload.id,
      type: payload.type,
      amount: payload.amount,
      walletId: payload.walletId,
      toWalletId: payload.type === "transfer" ? (payload.toWalletId ?? null) : null,
      categoryId: payload.type === "transfer" ? null : (payload.categoryId ?? null),
      goalId: payload.goalId ?? null,
      localDate,
      month,
      deleted: 0,
    };

    for (const { walletId, delta } of computeTxWalletDeltas(nextTx)) {
      const w = walletMap.get(walletId);
      if (w) {
        w.balance += delta;
        w.updatedSeq = seq;
        dirtyWallets.add(walletId);
      }
    }
    if (nextTx.goalId) {
      const g = goalMap.get(nextTx.goalId);
      if (g) {
        g.savedAmount += computeTxGoalDelta(nextTx);
        g.updatedSeq = seq;
        dirtyGoals.add(nextTx.goalId);
      }
    }
    const nextSum = summaryMap.get(month) ?? createEmptySummary(month);
    summaryMap.set(month, applyTxToSummary(nextSum, nextTx, 1));
    dirtySummaries.add(month);
    txMap.set(mut.id, nextTx);

    statements.push(
      binding
        .prepare(
          `INSERT INTO transactions (id, user_id, type, amount, wallet_id, to_wallet_id, category_id, goal_id, note, merchant, items, occurred_at, local_date, month, receipt_ids, source, recurring_id, updated_seq, deleted, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
           ON CONFLICT(id) DO UPDATE SET
             type = excluded.type,
             amount = excluded.amount,
             wallet_id = excluded.wallet_id,
             to_wallet_id = excluded.to_wallet_id,
             category_id = excluded.category_id,
             goal_id = excluded.goal_id,
             note = excluded.note,
             merchant = excluded.merchant,
             items = excluded.items,
             occurred_at = excluded.occurred_at,
             local_date = excluded.local_date,
             month = excluded.month,
             receipt_ids = excluded.receipt_ids,
             source = excluded.source,
             recurring_id = excluded.recurring_id,
             updated_seq = excluded.updated_seq,
             deleted = 0,
             updated_at = excluded.updated_at
           WHERE transactions.user_id = excluded.user_id`,
        )
        .bind(
          payload.id,
          uid,
          payload.type,
          payload.amount,
          payload.walletId,
          nextTx.toWalletId,
          nextTx.categoryId,
          nextTx.goalId,
          payload.note,
          payload.merchant ?? null,
          JSON.stringify(payload.items),
          payload.occurredAt,
          localDate,
          month,
          JSON.stringify(payload.receiptIds),
          payload.source,
          payload.recurringId ?? null,
          seq,
          now,
          now,
        ),
      binding
        .prepare(
          "INSERT OR IGNORE INTO applied_mutations (user_id, mutation_id, applied_at) VALUES (?, ?, ?)",
        )
        .bind(uid, mut.mutationId, now),
    );
    for (const rid of payload.receiptIds) {
      statements.push(
        binding
          .prepare(
            "UPDATE receipts_index SET tx_id = ?, updated_seq = ? WHERE id = ? AND user_id = ? AND tx_id IS NULL",
          )
          .bind(payload.id, seq, rid, uid),
      );
    }
    applied.push(mut.mutationId);
    alreadyAppliedSet.add(mut.mutationId);
  }

  if (statements.length > 0) {
    for (const walletId of dirtyWallets) {
      const w = walletMap.get(walletId);
      if (w) {
        statements.push(
          binding
            .prepare(
              "UPDATE wallets SET balance = ?, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(w.balance, seq, now, walletId, uid),
        );
      }
    }

    for (const goalId of dirtyGoals) {
      const g = goalMap.get(goalId);
      if (g) {
        statements.push(
          binding
            .prepare(
              "UPDATE goals SET saved_amount = ?, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
            )
            .bind(g.savedAmount, seq, now, goalId, uid),
        );
      }
    }

    for (const month of dirtySummaries) {
      const s = summaryMap.get(month);
      if (s) {
        statements.push(
          binding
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
              seq,
            ),
        );
      }
    }

    statements.unshift(
      binding
        .prepare("UPDATE user_state SET seq = ?, updated_at = ? WHERE user_id = ?")
        .bind(seq, now, uid),
    );

    await binding.batch(statements);
  }

  return { applied, rejected, seq };
}

export async function rebuildUserLedger(
  env: ApiEnv,
  uid: string,
  shard: number,
): Promise<{ seq: number; walletBalances: Record<string, number> }> {
  const db = dataDb(env, shard);
  const binding = dataBinding(env, shard);
  const now = Date.now();

  const [stateRow] = await db.select().from(userState).where(eq(userState.userId, uid)).limit(1);
  const nextSeq = (stateRow?.seq ?? 1) + 1;

  const walletRows = await db.select().from(wallets).where(eq(wallets.userId, uid));
  const goalRows = await db.select().from(goals).where(eq(goals.userId, uid));
  const txRows = await db
    .select()
    .from(transactions)
    .where(and(eq(transactions.userId, uid), eq(transactions.deleted, 0)));

  const ledgerWallets: LedgerWallet[] = walletRows.map((w) => ({
    id: w.id,
    openingBalance: w.openingBalance,
    deleted: w.deleted,
  }));
  const ledgerGoals: LedgerGoal[] = goalRows.map((g) => ({
    id: g.id,
    deleted: g.deleted,
  }));
  const ledgerTxs: LedgerTransaction[] = txRows.map((t) => ({
    id: t.id,
    type: t.type as TxType,
    amount: t.amount,
    walletId: t.walletId,
    toWalletId: t.toWalletId ?? null,
    categoryId: t.categoryId ?? null,
    goalId: t.goalId ?? null,
    localDate: t.localDate,
    month: t.month,
    deleted: t.deleted,
  }));

  const rebuilt = rebuildLedgerState(ledgerWallets, ledgerGoals, ledgerTxs);

  const statements: D1PreparedStatement[] = [
    binding
      .prepare("UPDATE user_state SET seq = ?, updated_at = ? WHERE user_id = ?")
      .bind(nextSeq, now, uid),
    binding.prepare("DELETE FROM summaries WHERE user_id = ?").bind(uid),
  ];

  for (const w of walletRows) {
    if (w.deleted === 0) {
      const bal = rebuilt.walletBalances[w.id] ?? w.openingBalance;
      statements.push(
        binding
          .prepare(
            "UPDATE wallets SET balance = ?, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
          )
          .bind(bal, nextSeq, now, w.id, uid),
      );
    }
  }

  for (const g of goalRows) {
    if (g.deleted === 0) {
      const saved = rebuilt.goalSavedAmounts[g.id] ?? 0;
      statements.push(
        binding
          .prepare(
            "UPDATE goals SET saved_amount = ?, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
          )
          .bind(saved, nextSeq, now, g.id, uid),
      );
    }
  }

  for (const s of Object.values(rebuilt.summariesByMonth)) {
    statements.push(
      binding
        .prepare(
          "INSERT INTO summaries (user_id, month, income, expense, tx_count, by_category, by_wallet, by_day, updated_seq) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(
          uid,
          s.month,
          s.income,
          s.expense,
          s.txCount,
          JSON.stringify(s.byCategory),
          JSON.stringify(s.byWallet),
          JSON.stringify(s.byDay),
          nextSeq,
        ),
    );
  }

  await binding.batch(statements);
  return { seq: nextSeq, walletBalances: rebuilt.walletBalances };
}
