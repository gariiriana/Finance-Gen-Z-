import { toDayKey, toMonthKey } from "./dates.js";
import { assertIntegerRupiah } from "./money.js";

export type TxType = "expense" | "income" | "transfer";

export interface LedgerTransaction {
  id: string;
  type: TxType;
  amount: number;
  walletId: string;
  toWalletId: string | null;
  categoryId: string | null;
  goalId: string | null;
  localDate: string;
  month: string;
  deleted: number;
}

export interface LedgerWallet {
  id: string;
  openingBalance: number;
  deleted: number;
}

export interface LedgerGoal {
  id: string;
  deleted: number;
}

export interface CategorySummaryBucket {
  i: number;
  e: number;
  n: number;
}

export interface WalletSummaryBucket {
  i: number;
  e: number;
  ti: number;
  to: number;
}

export interface DaySummaryBucket {
  i: number;
  e: number;
  n: number;
}

export interface SummaryState {
  month: string;
  income: number;
  expense: number;
  txCount: number;
  byCategory: Record<string, CategorySummaryBucket>;
  byWallet: Record<string, WalletSummaryBucket>;
  byDay: Record<string, DaySummaryBucket>;
}

export function computeTxWalletDeltas(
  tx: Pick<LedgerTransaction, "type" | "amount" | "walletId" | "toWalletId">,
): Array<{ walletId: string; delta: number }> {
  assertIntegerRupiah(tx.amount);
  if (tx.type === "expense") {
    return [{ walletId: tx.walletId, delta: -tx.amount }];
  }
  if (tx.type === "income") {
    return [{ walletId: tx.walletId, delta: tx.amount }];
  }
  const deltas = [{ walletId: tx.walletId, delta: -tx.amount }];
  if (tx.toWalletId) {
    deltas.push({ walletId: tx.toWalletId, delta: tx.amount });
  }
  return deltas;
}

export function computeTxGoalDelta(
  tx: Pick<LedgerTransaction, "type" | "amount" | "goalId">,
): number {
  if (!tx.goalId) return 0;
  assertIntegerRupiah(tx.amount);
  return tx.type === "expense" ? -tx.amount : tx.amount;
}

export function createEmptySummary(month: string): SummaryState {
  return {
    month,
    income: 0,
    expense: 0,
    txCount: 0,
    byCategory: {},
    byWallet: {},
    byDay: {},
  };
}

function pruneBucket<T>(map: Record<string, T>, key: string, isEmpty: (val: T) => boolean): void {
  const b = map[key];
  if (b && isEmpty(b)) {
    Reflect.deleteProperty(map, key);
  }
}

function pruneZeroCategory(map: Record<string, CategorySummaryBucket>, key: string): void {
  pruneBucket(map, key, (b) => b.i === 0 && b.e === 0 && b.n === 0);
}

function pruneZeroWallet(map: Record<string, WalletSummaryBucket>, key: string): void {
  pruneBucket(map, key, (b) => b.i === 0 && b.e === 0 && b.ti === 0 && b.to === 0);
}

function pruneZeroDay(map: Record<string, DaySummaryBucket>, key: string): void {
  pruneBucket(map, key, (b) => b.i === 0 && b.e === 0 && b.n === 0);
}

export function applyTxToSummary(
  target: SummaryState,
  tx: Pick<
    LedgerTransaction,
    "type" | "amount" | "walletId" | "toWalletId" | "categoryId" | "localDate"
  >,
  sign: 1 | -1,
): SummaryState {
  assertIntegerRupiah(tx.amount);
  const delta = sign * tx.amount;
  const day = toDayKey(tx.localDate);

  const next: SummaryState = {
    month: target.month,
    income: target.income,
    expense: target.expense,
    txCount: target.txCount + sign,
    byCategory: { ...target.byCategory },
    byWallet: { ...target.byWallet },
    byDay: { ...target.byDay },
  };

  const dayBucket = { ...(next.byDay[day] ?? { i: 0, e: 0, n: 0 }) };
  dayBucket.n += sign;

  if (tx.type === "income") {
    next.income += delta;
    dayBucket.i += delta;

    if (tx.categoryId) {
      const cat = { ...(next.byCategory[tx.categoryId] ?? { i: 0, e: 0, n: 0 }) };
      cat.i += delta;
      cat.n += sign;
      next.byCategory[tx.categoryId] = cat;
      pruneZeroCategory(next.byCategory, tx.categoryId);
    }

    const w = { ...(next.byWallet[tx.walletId] ?? { i: 0, e: 0, ti: 0, to: 0 }) };
    w.i += delta;
    next.byWallet[tx.walletId] = w;
    pruneZeroWallet(next.byWallet, tx.walletId);
  } else if (tx.type === "expense") {
    next.expense += delta;
    dayBucket.e += delta;

    if (tx.categoryId) {
      const cat = { ...(next.byCategory[tx.categoryId] ?? { i: 0, e: 0, n: 0 }) };
      cat.e += delta;
      cat.n += sign;
      next.byCategory[tx.categoryId] = cat;
      pruneZeroCategory(next.byCategory, tx.categoryId);
    }

    const w = { ...(next.byWallet[tx.walletId] ?? { i: 0, e: 0, ti: 0, to: 0 }) };
    w.e += delta;
    next.byWallet[tx.walletId] = w;
    pruneZeroWallet(next.byWallet, tx.walletId);
  } else {
    // Transfer does not affect income/expense totals
    const fromW = { ...(next.byWallet[tx.walletId] ?? { i: 0, e: 0, ti: 0, to: 0 }) };
    fromW.to += delta;
    next.byWallet[tx.walletId] = fromW;
    pruneZeroWallet(next.byWallet, tx.walletId);

    if (tx.toWalletId) {
      const toW = { ...(next.byWallet[tx.toWalletId] ?? { i: 0, e: 0, ti: 0, to: 0 }) };
      toW.ti += delta;
      next.byWallet[tx.toWalletId] = toW;
      pruneZeroWallet(next.byWallet, tx.toWalletId);
    }
  }

  next.byDay[day] = dayBucket;
  pruneZeroDay(next.byDay, day);

  return next;
}

export function rebuildLedgerState(
  wallets: readonly LedgerWallet[],
  goals: readonly LedgerGoal[],
  transactions: readonly LedgerTransaction[],
): {
  walletBalances: Record<string, number>;
  goalSavedAmounts: Record<string, number>;
  summariesByMonth: Record<string, SummaryState>;
} {
  const walletBalances: Record<string, number> = {};
  for (const w of wallets) {
    if (w.deleted === 0) {
      walletBalances[w.id] = assertIntegerRupiah(w.openingBalance, "openingBalance");
    }
  }

  const goalSavedAmounts: Record<string, number> = {};
  for (const g of goals) {
    if (g.deleted === 0) {
      goalSavedAmounts[g.id] = 0;
    }
  }

  const summariesByMonth: Record<string, SummaryState> = {};

  for (const tx of transactions) {
    if (tx.deleted !== 0) continue;

    for (const { walletId, delta } of computeTxWalletDeltas(tx)) {
      if (walletId in walletBalances) {
        walletBalances[walletId] = (walletBalances[walletId] ?? 0) + delta;
      }
    }

    if (tx.goalId && tx.goalId in goalSavedAmounts) {
      goalSavedAmounts[tx.goalId] = (goalSavedAmounts[tx.goalId] ?? 0) + computeTxGoalDelta(tx);
    }

    const month = tx.month || toMonthKey(tx.localDate);
    const current = summariesByMonth[month] ?? createEmptySummary(month);
    summariesByMonth[month] = applyTxToSummary(current, tx, 1);
  }

  return { walletBalances, goalSavedAmounts, summariesByMonth };
}
