import {
  BudgetPayloadSchema,
  CategoryPayloadSchema,
  GoalPayloadSchema,
  RecurringPayloadSchema,
  TransactionPayloadSchema,
  WalletPayloadSchema,
  applyTxToSummary,
  assertIntegerRupiah,
  computeTxGoalDelta,
  computeTxWalletDeltas,
  createEmptySummary,
  createUlid,
  resolveInitialRecurringRunDate,
  toLocalDateWib,
  toMonthKey,
  type BudgetPayload,
  type CategoryPayload,
  type GoalPayload,
  type LedgerTransaction,
  type RecurringPayload,
  type SummaryState,
  type TransactionPayload,
  type WalletPayload,
} from "@fgzm/shared";
import {
  ensureLocalDbOpen,
  localDb,
  type LocalBudgetRow,
  type LocalGoalRow,
  type LocalRecurringRow,
  type LocalSummaryRow,
  type LocalTransactionRow,
  type LocalWalletRow,
} from "./db.js";
import { notifyLocalWrite } from "./engine.js";

const LAST_SELECTION_PREFIX = "fgzm-last-selection:";

export interface LastTxSelection {
  walletId?: string;
  toWalletId?: string;
  categoryId?: string;
}

export function getLastTxSelection(userId: string): LastTxSelection {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(`${LAST_SELECTION_PREFIX}${userId}`);
    if (!raw) return {};
    return JSON.parse(raw) as LastTxSelection;
  } catch {
    return {};
  }
}

function saveLastTxSelection(userId: string, sel: LastTxSelection): void {
  if (typeof window === "undefined") return;
  try {
    const prev = getLastTxSelection(userId);
    const merged: LastTxSelection = { ...prev, ...sel };
    window.localStorage.setItem(`${LAST_SELECTION_PREFIX}${userId}`, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToSummaryState(row: LocalSummaryRow | undefined, month: string): SummaryState {
  if (!row) return createEmptySummary(month);
  return {
    month: row.month,
    income: row.income,
    expense: row.expense,
    txCount: row.txCount,
    byCategory: safeJsonParse(row.byCategory, {}),
    byWallet: safeJsonParse(row.byWallet, {}),
    byDay: safeJsonParse(row.byDay, {}),
  };
}

function summaryStateToRow(
  userId: string,
  state: SummaryState,
  updatedSeq: number,
): LocalSummaryRow {
  return {
    userId,
    month: state.month,
    income: state.income,
    expense: state.expense,
    txCount: state.txCount,
    byCategory: JSON.stringify(state.byCategory),
    byWallet: JSON.stringify(state.byWallet),
    byDay: JSON.stringify(state.byDay),
    updatedSeq,
  };
}

function rowToLedgerTx(row: LocalTransactionRow): LedgerTransaction {
  return {
    id: row.id,
    type: row.type,
    amount: row.amount,
    walletId: row.walletId,
    toWalletId: row.toWalletId,
    categoryId: row.categoryId,
    goalId: row.goalId,
    localDate: row.localDate,
    month: row.month,
    deleted: row.deleted,
  };
}

export async function upsertWalletLocal(
  userId: string,
  input: Omit<WalletPayload, "id"> & { id?: string },
): Promise<LocalWalletRow> {
  await ensureLocalDbOpen();
  const payload: WalletPayload = WalletPayloadSchema.parse({
    ...input,
    id: input.id ?? createUlid(),
  });
  const now = Date.now();

  const saved = await localDb.transaction("rw", [localDb.wallets, localDb.outbox], async () => {
    const existing = await localDb.wallets.get(payload.id);
    const nextBalance = existing
      ? existing.balance + (payload.openingBalance - existing.openingBalance)
      : payload.openingBalance;

    const row: LocalWalletRow = {
      id: payload.id,
      userId,
      name: payload.name,
      type: payload.type,
      openingBalance: payload.openingBalance,
      balance: nextBalance,
      color: payload.color,
      hiddenFromPartner: payload.hiddenFromPartner ? 1 : 0,
      archived: payload.archived ? 1 : 0,
      sort: payload.sort,
      updatedSeq: existing?.updatedSeq ?? 0,
      deleted: 0,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await localDb.wallets.put(row);
    await localDb.outbox.put({
      mutationId: createUlid(),
      entity: "wallet",
      op: "upsert",
      id: payload.id,
      payload: JSON.stringify(payload),
      clientTs: now,
    });
    return row;
  });

  await notifyLocalWrite();
  return saved;
}

export async function deleteWalletLocal(userId: string, walletId: string): Promise<void> {
  await ensureLocalDbOpen();
  const now = Date.now();

  await localDb.transaction(
    "rw",
    [localDb.wallets, localDb.transactions, localDb.outbox],
    async () => {
      const existing = await localDb.wallets.get(walletId);
      if (!existing || existing.userId !== userId || existing.deleted === 1) {
        return;
      }

      const userTxs = await localDb.transactions.where("userId").equals(userId).toArray();
      const hasActiveTx = userTxs.some(
        (t) => t.deleted === 0 && (t.walletId === walletId || t.toWalletId === walletId),
      );
      if (hasActiveTx) {
        throw new Error(
          "Dompet masih memiliki transaksi. Arsipkan saja atau hapus transaksinya dulu.",
        );
      }

      await localDb.wallets.put({
        ...existing,
        deleted: 1,
        updatedAt: now,
      });
      await localDb.outbox.put({
        mutationId: createUlid(),
        entity: "wallet",
        op: "delete",
        id: walletId,
        payload: "{}",
        clientTs: now,
      });
    },
  );

  await notifyLocalWrite();
}

export async function upsertCategoryLocal(
  userId: string,
  input: Omit<CategoryPayload, "id"> & { id?: string },
): Promise<void> {
  await ensureLocalDbOpen();
  const payload = CategoryPayloadSchema.parse({
    ...input,
    id: input.id ?? createUlid(),
  });
  const now = Date.now();

  await localDb.transaction("rw", [localDb.categories, localDb.outbox], async () => {
    const existing = await localDb.categories.get(payload.id);
    await localDb.categories.put({
      id: payload.id,
      userId,
      name: payload.name,
      kind: payload.kind,
      icon: payload.icon,
      color: payload.color,
      archived: payload.archived ? 1 : 0,
      sort: payload.sort,
      updatedSeq: existing?.updatedSeq ?? 0,
      deleted: 0,
      updatedAt: now,
    });
    await localDb.outbox.put({
      mutationId: createUlid(),
      entity: "category",
      op: "upsert",
      id: payload.id,
      payload: JSON.stringify(payload),
      clientTs: now,
    });
  });

  await notifyLocalWrite();
}

export async function upsertTransactionLocal(
  userId: string,
  input: Omit<TransactionPayload, "id"> & { id?: string },
): Promise<LocalTransactionRow> {
  await ensureLocalDbOpen();
  assertIntegerRupiah(input.amount);

  const payload: TransactionPayload = TransactionPayloadSchema.parse({
    ...input,
    id: input.id ?? createUlid(),
  });
  const now = Date.now();
  const localDate = toLocalDateWib(payload.occurredAt);
  const month = toMonthKey(localDate);

  const saved = await localDb.transaction(
    "rw",
    [localDb.transactions, localDb.wallets, localDb.summaries, localDb.goals, localDb.outbox],
    async () => {
      const existing = await localDb.transactions.get(payload.id);

      const touchedWallets = new Map<string, LocalWalletRow>();
      const getWallet = async (walletId: string): Promise<LocalWalletRow | undefined> => {
        const cached = touchedWallets.get(walletId);
        if (cached) return cached;
        const row = await localDb.wallets.get(walletId);
        if (row && row.userId === userId) {
          touchedWallets.set(walletId, { ...row });
          return touchedWallets.get(walletId);
        }
        return undefined;
      };

      const sourceWallet = await getWallet(payload.walletId);
      if (!sourceWallet || sourceWallet.deleted === 1) {
        throw new Error("Dompet tidak ditemukan.");
      }
      if (payload.type === "transfer") {
        const destWallet = payload.toWalletId ? await getWallet(payload.toWalletId) : undefined;
        if (!destWallet || destWallet.deleted === 1) {
          throw new Error("Dompet tujuan tidak ditemukan.");
        }
      }

      const touchedSummaries = new Map<string, { state: SummaryState; seq: number }>();
      const getSummary = async (m: string): Promise<{ state: SummaryState; seq: number }> => {
        const cached = touchedSummaries.get(m);
        if (cached) return cached;
        const row = await localDb.summaries.get([userId, m]);
        const entry = {
          state: rowToSummaryState(row, m),
          seq: row?.updatedSeq ?? 0,
        };
        touchedSummaries.set(m, entry);
        return entry;
      };

      if (existing && existing.deleted === 0) {
        const oldLedger = rowToLedgerTx(existing);
        for (const { walletId, delta } of computeTxWalletDeltas(oldLedger)) {
          const w = await getWallet(walletId);
          if (w) {
            w.balance -= delta;
            w.updatedAt = now;
          }
        }
        if (existing.goalId) {
          const goal = await localDb.goals.get(existing.goalId);
          if (goal && goal.userId === userId) {
            await localDb.goals.put({
              ...goal,
              savedAmount: goal.savedAmount - computeTxGoalDelta(oldLedger),
              updatedAt: now,
            });
          }
        }
        const oldSum = await getSummary(existing.month);
        oldSum.state = applyTxToSummary(oldSum.state, oldLedger, -1);
      }

      const nextRow: LocalTransactionRow = {
        id: payload.id,
        userId,
        type: payload.type,
        amount: payload.amount,
        walletId: payload.walletId,
        toWalletId: payload.type === "transfer" ? (payload.toWalletId ?? null) : null,
        categoryId: payload.type === "transfer" ? null : (payload.categoryId ?? null),
        goalId: payload.goalId ?? null,
        note: payload.note,
        merchant: payload.merchant ?? null,
        items: JSON.stringify(payload.items),
        occurredAt: payload.occurredAt,
        localDate,
        month,
        receiptIds: JSON.stringify(payload.receiptIds),
        source: payload.source,
        recurringId: payload.recurringId ?? null,
        updatedSeq: existing?.updatedSeq ?? 0,
        deleted: 0,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };

      const nextLedger = rowToLedgerTx(nextRow);
      for (const { walletId, delta } of computeTxWalletDeltas(nextLedger)) {
        const w = await getWallet(walletId);
        if (w) {
          w.balance += delta;
          w.updatedAt = now;
        }
      }
      if (nextRow.goalId) {
        const goal = await localDb.goals.get(nextRow.goalId);
        if (goal && goal.userId === userId) {
          await localDb.goals.put({
            ...goal,
            savedAmount: goal.savedAmount + computeTxGoalDelta(nextLedger),
            updatedAt: now,
          });
        }
      }
      const nextSum = await getSummary(month);
      nextSum.state = applyTxToSummary(nextSum.state, nextLedger, 1);

      for (const w of touchedWallets.values()) {
        await localDb.wallets.put(w);
      }
      for (const s of touchedSummaries.values()) {
        await localDb.summaries.put(summaryStateToRow(userId, s.state, s.seq));
      }
      await localDb.transactions.put(nextRow);
      await localDb.outbox.put({
        mutationId: createUlid(),
        entity: "transaction",
        op: "upsert",
        id: payload.id,
        payload: JSON.stringify(payload),
        clientTs: now,
      });

      return nextRow;
    },
  );

  saveLastTxSelection(userId, {
    walletId: payload.walletId,
    ...(payload.toWalletId ? { toWalletId: payload.toWalletId } : {}),
    ...(payload.categoryId ? { categoryId: payload.categoryId } : {}),
  });

  await notifyLocalWrite();
  return saved;
}

export async function deleteTransactionLocal(
  userId: string,
  txId: string,
): Promise<LocalTransactionRow | null> {
  await ensureLocalDbOpen();
  const now = Date.now();

  const snapshot = await localDb.transaction(
    "rw",
    [localDb.transactions, localDb.wallets, localDb.summaries, localDb.goals, localDb.outbox],
    async () => {
      const existing = await localDb.transactions.get(txId);
      if (!existing || existing.userId !== userId || existing.deleted === 1) {
        return null;
      }

      const oldLedger = rowToLedgerTx(existing);
      for (const { walletId, delta } of computeTxWalletDeltas(oldLedger)) {
        const w = await localDb.wallets.get(walletId);
        if (w && w.userId === userId) {
          await localDb.wallets.put({
            ...w,
            balance: w.balance - delta,
            updatedAt: now,
          });
        }
      }

      if (existing.goalId) {
        const goal = await localDb.goals.get(existing.goalId);
        if (goal && goal.userId === userId) {
          await localDb.goals.put({
            ...goal,
            savedAmount: goal.savedAmount - computeTxGoalDelta(oldLedger),
            updatedAt: now,
          });
        }
      }

      const sumRow = await localDb.summaries.get([userId, existing.month]);
      if (sumRow) {
        const nextState = applyTxToSummary(
          rowToSummaryState(sumRow, existing.month),
          oldLedger,
          -1,
        );
        await localDb.summaries.put(summaryStateToRow(userId, nextState, sumRow.updatedSeq));
      }

      await localDb.transactions.put({
        ...existing,
        deleted: 1,
        updatedAt: now,
      });
      await localDb.outbox.put({
        mutationId: createUlid(),
        entity: "transaction",
        op: "delete",
        id: txId,
        payload: "{}",
        clientTs: now,
      });

      return existing;
    },
  );

  if (snapshot) {
    await notifyLocalWrite();
  }
  return snapshot;
}

export async function restoreTransactionLocal(
  userId: string,
  snapshot: LocalTransactionRow,
): Promise<LocalTransactionRow> {
  const items = safeJsonParse<TransactionPayload["items"]>(snapshot.items, []);
  const receiptIds = safeJsonParse<string[]>(snapshot.receiptIds, []);
  const source =
    snapshot.source === "ocr" || snapshot.source === "recurring" || snapshot.source === "voice"
      ? snapshot.source
      : "manual";

  return upsertTransactionLocal(userId, {
    id: snapshot.id,
    type: snapshot.type,
    amount: snapshot.amount,
    walletId: snapshot.walletId,
    toWalletId: snapshot.toWalletId,
    categoryId: snapshot.categoryId,
    goalId: snapshot.goalId,
    note: snapshot.note,
    merchant: snapshot.merchant,
    items,
    occurredAt: snapshot.occurredAt,
    receiptIds,
    source,
    recurringId: snapshot.recurringId,
  });
}

export async function upsertBudgetLocal(
  userId: string,
  input: BudgetPayload,
): Promise<LocalBudgetRow> {
  await ensureLocalDbOpen();
  const payload: BudgetPayload = BudgetPayloadSchema.parse(input);
  assertIntegerRupiah(payload.totalAmount, "Total dana bagi dana");
  const now = Date.now();
  const existing = await localDb.budgets.get([userId, payload.period]);

  const row: LocalBudgetRow = {
    userId,
    period: payload.period,
    totalAmount: payload.totalAmount,
    basis: payload.basis,
    pos: JSON.stringify(payload.pos),
    copiedFrom: payload.copiedFrom ?? null,
    updatedSeq: existing?.updatedSeq ?? 0,
    deleted: 0,
    updatedAt: now,
  };

  await localDb.transaction("rw", [localDb.budgets, localDb.outbox], async () => {
    await localDb.budgets.put(row);
    await localDb.outbox.put({
      mutationId: createUlid(),
      entity: "budget",
      op: "upsert",
      id: payload.period,
      payload: JSON.stringify(payload),
      clientTs: now,
    });
  });

  await notifyLocalWrite();
  return row;
}

export async function deleteBudgetLocal(userId: string, period: string): Promise<void> {
  await ensureLocalDbOpen();
  const existing = await localDb.budgets.get([userId, period]);
  if (!existing) return;
  const now = Date.now();
  await localDb.transaction("rw", [localDb.budgets, localDb.outbox], async () => {
    await localDb.budgets.put({
      ...existing,
      deleted: 1,
      updatedAt: now,
    });
    await localDb.outbox.put({
      mutationId: createUlid(),
      entity: "budget",
      op: "delete",
      id: period,
      payload: "{}",
      clientTs: now,
    });
  });
  await notifyLocalWrite();
}

export async function upsertGoalLocal(
  userId: string,
  input: Omit<GoalPayload, "id"> & { id?: string },
): Promise<LocalGoalRow> {
  await ensureLocalDbOpen();
  const payload: GoalPayload = GoalPayloadSchema.parse({
    ...input,
    id: input.id ?? createUlid(),
  });
  assertIntegerRupiah(payload.targetAmount, "Target tabungan");

  const existing = await localDb.goals.get(payload.id);
  const now = Date.now();

  const row: LocalGoalRow = {
    id: payload.id,
    userId,
    name: payload.name,
    targetAmount: payload.targetAmount,
    savedAmount: existing?.savedAmount ?? 0,
    deadline: payload.deadline ?? null,
    walletId: payload.walletId ?? null,
    color: payload.color,
    archived: payload.archived ? 1 : 0,
    updatedSeq: existing?.updatedSeq ?? 0,
    deleted: 0,
    updatedAt: now,
  };

  await localDb.transaction("rw", [localDb.goals, localDb.outbox], async () => {
    await localDb.goals.put(row);
    await localDb.outbox.put({
      mutationId: createUlid(),
      entity: "goal",
      op: "upsert",
      id: payload.id,
      payload: JSON.stringify(payload),
      clientTs: now,
    });
  });

  await notifyLocalWrite();
  return row;
}

export async function deleteGoalLocal(userId: string, goalId: string): Promise<void> {
  await ensureLocalDbOpen();
  const existing = await localDb.goals.get(goalId);
  if (!existing || existing.userId !== userId) return;
  const now = Date.now();
  await localDb.transaction("rw", [localDb.goals, localDb.outbox], async () => {
    await localDb.goals.put({ ...existing, deleted: 1, updatedAt: now });
    await localDb.outbox.put({
      mutationId: createUlid(),
      entity: "goal",
      op: "delete",
      id: goalId,
      payload: "{}",
      clientTs: now,
    });
  });
  await notifyLocalWrite();
}

export async function upsertRecurringLocal(
  userId: string,
  input: Omit<RecurringPayload, "id" | "nextRunDate"> & { id?: string; nextRunDate?: string },
): Promise<LocalRecurringRow> {
  await ensureLocalDbOpen();
  const nextRun = input.nextRunDate ?? resolveInitialRecurringRunDate(input.startDate, input.rule);
  const payload: RecurringPayload = RecurringPayloadSchema.parse({
    ...input,
    id: input.id ?? createUlid(),
    nextRunDate: nextRun,
  });

  const existing = await localDb.recurring.get(payload.id);
  const now = Date.now();

  const row: LocalRecurringRow = {
    id: payload.id,
    userId,
    template: JSON.stringify(payload.template),
    rule: JSON.stringify(payload.rule),
    startDate: payload.startDate,
    endDate: payload.endDate ?? null,
    nextRunDate: payload.nextRunDate,
    active: payload.active ? 1 : 0,
    lastRunDate: existing?.lastRunDate ?? null,
    updatedSeq: existing?.updatedSeq ?? 0,
    deleted: 0,
    updatedAt: now,
  };

  await localDb.transaction("rw", [localDb.recurring, localDb.outbox], async () => {
    await localDb.recurring.put(row);
    await localDb.outbox.put({
      mutationId: createUlid(),
      entity: "recurring",
      op: "upsert",
      id: payload.id,
      payload: JSON.stringify(payload),
      clientTs: now,
    });
  });

  await notifyLocalWrite();
  return row;
}

export async function deleteRecurringLocal(userId: string, recId: string): Promise<void> {
  await ensureLocalDbOpen();
  const existing = await localDb.recurring.get(recId);
  if (!existing || existing.userId !== userId) return;
  const now = Date.now();
  await localDb.transaction("rw", [localDb.recurring, localDb.outbox], async () => {
    await localDb.recurring.put({ ...existing, deleted: 1, active: 0, updatedAt: now });
    await localDb.outbox.put({
      mutationId: createUlid(),
      entity: "recurring",
      op: "delete",
      id: recId,
      payload: "{}",
      clientTs: now,
    });
  });
  await notifyLocalWrite();
}
