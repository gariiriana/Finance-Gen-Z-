import { describe, expect, it } from "vitest";
import { evaluateBudgetThresholdToast } from "../src/features/budgets/budgetThreshold.js";
import type { LocalBudgetRow, LocalTransactionRow } from "../src/sync/db.js";

function makeTx(id: string, amount: number, categoryId = "cat-makan"): LocalTransactionRow {
  return {
    id,
    userId: "u1",
    type: "expense",
    amount,
    walletId: "w1",
    toWalletId: null,
    categoryId,
    goalId: null,
    note: "",
    merchant: null,
    items: "[]",
    occurredAt: 1_796_100_000_000,
    localDate: "2026-12-01",
    month: "2026-12",
    receiptIds: "[]",
    source: "manual",
    recurringId: null,
    updatedSeq: 1,
    deleted: 0,
    createdAt: 1_796_100_000_000,
    updatedAt: 1_796_100_000_000,
  };
}

describe("evaluateBudgetThresholdToast (PRD F6)", () => {
  const budget: LocalBudgetRow = {
    userId: "u1",
    period: "2026-12",
    totalAmount: 2_100_000,
    basis: "manual",
    pos: JSON.stringify([
      {
        id: "pos-1",
        name: "Keinginan",
        bp: 10_000,
        color: "#d97706",
        categoryIds: ["cat-makan"],
        goalId: null,
      },
    ]),
    copiedFrom: null,
    updatedSeq: 1,
    deleted: 0,
    updatedAt: 1,
  };

  it("emits calm toast when a new transaction crosses 80% and again past 100%", () => {
    const existing = [makeTx("t1", 1_500_000)]; // 71%
    const t2 = makeTx("t2", 264_000); // total 1_764_000 = 84%, remaining 336_000
    const msg84 = evaluateBudgetThresholdToast({
      budgets: [budget],
      transactions: [...existing, t2],
      savedTx: t2,
      periodMode: "calendar",
      payday: null,
    });
    expect(msg84).toBe("Jatah Keinginan sudah 84% (sisa Rp336.000)");

    // Another small spend within 80..100% does NOT re-fire
    const t3 = makeTx("t3", 50_000); // 86%
    const msg86 = evaluateBudgetThresholdToast({
      budgets: [budget],
      transactions: [...existing, t2, t3],
      savedTx: t3,
      periodMode: "calendar",
      payday: null,
    });
    expect(msg86).toBeNull();

    // Crossing > 100% fires once
    const t4 = makeTx("t4", 400_000); // 2_214_000 = 105%
    const msg105 = evaluateBudgetThresholdToast({
      budgets: [budget],
      transactions: [...existing, t2, t3, t4],
      savedTx: t4,
      periodMode: "calendar",
      payday: null,
    });
    expect(msg105).toBe("Jatah Keinginan sudah 105% (lebih Rp114.000)");
  });
});
