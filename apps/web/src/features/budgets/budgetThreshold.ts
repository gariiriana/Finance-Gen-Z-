import {
  allocateBudgetAmounts,
  formatRupiah,
  getBudgetPeriodKey,
  getPeriodRange,
  type BudgetPosItem,
  type PeriodMode,
} from "@fgzm/shared";
import type { LocalBudgetRow, LocalTransactionRow } from "../../sync/db.js";

export function parseBudgetPositions(raw: string): BudgetPosItem[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as BudgetPosItem[]) : [];
  } catch {
    return [];
  }
}

export function evaluateBudgetThresholdToast(params: {
  budgets: readonly LocalBudgetRow[];
  transactions: readonly LocalTransactionRow[];
  savedTx: LocalTransactionRow;
  periodMode: PeriodMode;
  payday: number | null;
}): string | null {
  const { budgets, transactions, savedTx, periodMode, payday } = params;
  const catId = savedTx.categoryId;
  if (savedTx.deleted !== 0 || savedTx.type !== "expense" || !catId) {
    return null;
  }

  const effectiveMode: PeriodMode = periodMode === "payday" && payday ? "payday" : "calendar";
  const range = getPeriodRange(savedTx.localDate, "monthly", effectiveMode, payday);
  const periodKey = getBudgetPeriodKey(effectiveMode, range.startDate);
  const budget = budgets.find((b) => b.period === periodKey && b.deleted === 0);
  if (!budget || budget.totalAmount <= 0) {
    return null;
  }

  const positions = parseBudgetPositions(budget.pos);
  const allocated = allocateBudgetAmounts(budget.totalAmount, positions);
  const targetPos = allocated.find((pos) => pos.categoryIds.includes(catId));
  if (!targetPos || targetPos.allocatedAmount <= 0) {
    return null;
  }

  let prevSpent = 0;
  let nextSpent = 0;
  for (const tx of transactions) {
    if (tx.deleted !== 0 || tx.type !== "expense") continue;
    if (tx.localDate < range.startDate || tx.localDate > range.endDate) continue;
    if (!tx.categoryId || !targetPos.categoryIds.includes(tx.categoryId)) continue;
    nextSpent += tx.amount;
    if (tx.id !== savedTx.id) {
      prevSpent += tx.amount;
    }
  }
  if (!transactions.some((tx) => tx.id === savedTx.id)) {
    nextSpent += savedTx.amount;
  }

  const prevPct = Math.round((prevSpent * 100) / targetPos.allocatedAmount);
  const nextPct = Math.round((nextSpent * 100) / targetPos.allocatedAmount);

  if ((nextPct >= 80 && prevPct < 80) || (nextPct > 100 && prevPct <= 100)) {
    const remaining = targetPos.allocatedAmount - nextSpent;
    if (remaining >= 0) {
      return `Jatah ${targetPos.name} sudah ${String(nextPct)}% (sisa ${formatRupiah(remaining)})`;
    }
    return `Jatah ${targetPos.name} sudah ${String(nextPct)}% (lebih ${formatRupiah(Math.abs(remaining))})`;
  }

  return null;
}
