import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  applyTxToSummary,
  computeTxGoalDelta,
  computeTxWalletDeltas,
  createEmptySummary,
  rebuildLedgerState,
  toMonthKey,
  type LedgerGoal,
  type LedgerTransaction,
  type LedgerWallet,
  type SummaryState,
} from "../src/index.js";

describe("Ledger incremental vs rebuild parity (PRD §7.6)", () => {
  it("matches rebuildLedgerState across 1,000 random create/update/delete operations", () => {
    const wallets: LedgerWallet[] = [
      { id: "w1", openingBalance: 1_000_000, deleted: 0 },
      { id: "w2", openingBalance: 2_500_000, deleted: 0 },
      { id: "w3", openingBalance: 0, deleted: 0 },
    ];
    const goals: LedgerGoal[] = [
      { id: "g1", deleted: 0 },
      { id: "g2", deleted: 0 },
    ];
    const categories = ["c1", "c2", "c3"];
    const dates = ["2026-10-05", "2026-11-15", "2026-12-01", "2026-12-31"];

    const opArb = fc.record({
      kind: fc.constantFrom<"create" | "update" | "delete">("create", "update", "delete"),
      txIdx: fc.integer({ min: 0, max: 199 }),
      type: fc.constantFrom<"expense" | "income" | "transfer">("expense", "income", "transfer"),
      amount: fc.integer({ min: 100, max: 2_000_000 }),
      walletIdx: fc.integer({ min: 0, max: 2 }),
      toWalletOffset: fc.integer({ min: 1, max: 2 }),
      catIdx: fc.integer({ min: 0, max: 2 }),
      goalIdx: fc.option(fc.integer({ min: 0, max: 1 }), { nil: null }),
      dateIdx: fc.integer({ min: 0, max: 3 }),
    });

    fc.assert(
      fc.property(fc.array(opArb, { minLength: 1000, maxLength: 1000 }), (ops) => {
        const txMap = new Map<string, LedgerTransaction>();
        const walletBalances: Record<string, number> = {
          w1: 1_000_000,
          w2: 2_500_000,
          w3: 0,
        };
        const goalSavedAmounts: Record<string, number> = { g1: 0, g2: 0 };
        const summaries: Record<string, SummaryState> = {};

        for (let step = 0; step < ops.length; step += 1) {
          const op = ops[step];
          if (!op) continue;
          const id = `tx-${String(op.txIdx)}`;
          const existing = txMap.get(id);

          if (op.kind === "delete") {
            if (!existing || existing.deleted === 1) continue;
            for (const { walletId, delta } of computeTxWalletDeltas(existing)) {
              walletBalances[walletId] = (walletBalances[walletId] ?? 0) - delta;
            }
            if (existing.goalId) {
              goalSavedAmounts[existing.goalId] =
                (goalSavedAmounts[existing.goalId] ?? 0) - computeTxGoalDelta(existing);
            }
            const curSum = summaries[existing.month] ?? createEmptySummary(existing.month);
            summaries[existing.month] = applyTxToSummary(curSum, existing, -1);
            txMap.set(id, { ...existing, deleted: 1 });
            continue;
          }

          if (existing && existing.deleted === 0) {
            for (const { walletId, delta } of computeTxWalletDeltas(existing)) {
              walletBalances[walletId] = (walletBalances[walletId] ?? 0) - delta;
            }
            if (existing.goalId) {
              goalSavedAmounts[existing.goalId] =
                (goalSavedAmounts[existing.goalId] ?? 0) - computeTxGoalDelta(existing);
            }
            const oldSum = summaries[existing.month] ?? createEmptySummary(existing.month);
            summaries[existing.month] = applyTxToSummary(oldSum, existing, -1);
          }

          const walletId = wallets[op.walletIdx]?.id ?? "w1";
          const toWalletId =
            op.type === "transfer"
              ? (wallets[(op.walletIdx + op.toWalletOffset) % wallets.length]?.id ?? "w2")
              : null;
          const categoryId = op.type === "transfer" ? null : (categories[op.catIdx] ?? "c1");
          const goalId = op.goalIdx !== null ? (goals[op.goalIdx]?.id ?? null) : null;
          const localDate = dates[op.dateIdx] ?? "2026-12-01";
          const month = toMonthKey(localDate);

          const nextTx: LedgerTransaction = {
            id,
            type: op.type,
            amount: op.amount,
            walletId,
            toWalletId,
            categoryId,
            goalId,
            localDate,
            month,
            deleted: 0,
          };

          for (const { walletId: wid, delta } of computeTxWalletDeltas(nextTx)) {
            walletBalances[wid] = (walletBalances[wid] ?? 0) + delta;
          }
          if (nextTx.goalId) {
            goalSavedAmounts[nextTx.goalId] =
              (goalSavedAmounts[nextTx.goalId] ?? 0) + computeTxGoalDelta(nextTx);
          }
          const nextSum = summaries[month] ?? createEmptySummary(month);
          summaries[month] = applyTxToSummary(nextSum, nextTx, 1);
          txMap.set(id, nextTx);
        }

        const rebuilt = rebuildLedgerState(wallets, goals, Array.from(txMap.values()));
        expect(walletBalances).toEqual(rebuilt.walletBalances);
        expect(goalSavedAmounts).toEqual(rebuilt.goalSavedAmounts);

        // Compare every month's non-empty summary
        for (const m of new Set([
          ...Object.keys(summaries),
          ...Object.keys(rebuilt.summariesByMonth),
        ])) {
          const inc = summaries[m] ?? createEmptySummary(m);
          const reb = rebuilt.summariesByMonth[m] ?? createEmptySummary(m);
          expect(inc).toEqual(reb);
        }
      }),
      { numRuns: 5 },
    );
  });
});
