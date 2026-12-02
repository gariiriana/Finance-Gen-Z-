import { describe, expect, it } from "vitest";
import {
  allocateBudgetAmounts,
  computeBudgetRealization,
  formatBpPercent,
  getBudgetPeriodKey,
  splitRemainingBpEvenly,
  validateBudgetPositions,
  type BudgetPosItem,
} from "../src/budgets.js";

function makePos(name: string, bp: number, categoryIds: string[] = []): BudgetPosItem {
  return {
    id: `pos-${name.toLowerCase()}`,
    name,
    bp,
    color: "#c83228",
    categoryIds,
    goalId: null,
  };
}

describe("Bagi Dana (PRD F6)", () => {
  it("matches PRD F6 acceptance criteria: Rp7.000.000 at 33.5 / 33.5 / 33", () => {
    const positions = [makePos("A", 3350), makePos("B", 3350), makePos("C", 3300)];
    const allocated = allocateBudgetAmounts(7_000_000, positions);

    expect(allocated.map((p) => p.allocatedAmount)).toEqual([2_345_000, 2_345_000, 2_310_000]);
    expect(allocated.reduce((s, p) => s + p.allocatedAmount, 0)).toBe(7_000_000);
  });

  it("distributes odd Rupiah remainders deterministically via largest remainder across 500 random trials", () => {
    // Concrete remainder tie test: Rp100 at 33.5% (33.5), 33.5% (33.5), 33% (33) -> 34 + 33 + 33 = 100
    const oddTie = allocateBudgetAmounts(100, [
      makePos("A", 3350),
      makePos("B", 3350),
      makePos("C", 3300),
    ]);
    expect(oddTie.map((p) => p.allocatedAmount)).toEqual([34, 33, 33]);

    // Property test: 500 deterministic trials covering totals from Rp1 to Rp500.000.000.000
    let seed = 42_069;
    const nextRand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed;
    };

    for (let trial = 0; trial < 500; trial += 1) {
      const count = 1 + (nextRand() % 12);
      const bps: number[] = [];
      let remSteps = 200; // 200 * 50 bp = 10000 bp
      for (let i = 0; i < count - 1; i += 1) {
        const take = nextRand() % (remSteps + 1);
        bps.push(take * 50);
        remSteps -= take;
      }
      bps.push(remSteps * 50);

      const positions = bps.map((bp, i) => makePos(`P${String(i)}`, bp));
      const total = trial < 10 ? 500_000_000_000 + trial : 1 + (nextRand() % 50_000_000);

      const allocated = allocateBudgetAmounts(total, positions);
      const sum = allocated.reduce((acc, item) => acc + item.allocatedAmount, 0);
      expect(sum).toBe(total);
      for (const item of allocated) {
        expect(Number.isInteger(item.allocatedAmount)).toBe(true);
        expect(item.allocatedAmount).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("enforces max 12 positions, 100% total, and non-overlapping categories", () => {
    expect(validateBudgetPositions([]).ok).toBe(false);

    const thirteen = Array.from({ length: 13 }, (_, i) =>
      makePos(`P${String(i)}`, i === 0 ? 4000 : 500),
    );
    expect(validateBudgetPositions(thirteen).ok).toBe(false);

    const notHundred = [makePos("A", 5000), makePos("B", 4500)];
    expect(validateBudgetPositions(notHundred).ok).toBe(false);

    const duplicateCat = [makePos("A", 5000, ["c1"]), makePos("B", 5000, ["c1"])];
    expect(validateBudgetPositions(duplicateCat).ok).toBe(false);

    const valid = [makePos("A", 5000, ["c1"]), makePos("B", 5000, ["c2"])];
    expect(validateBudgetPositions(valid).ok).toBe(true);
    expect(formatBpPercent(3350)).toBe("33,5%");
    expect(formatBpPercent(5000)).toBe("50%");
  });

  it("splits remaining percentage evenly on the 0.5% grid", () => {
    const partial = [makePos("A", 5000), makePos("B", 0), makePos("C", 0)];
    const split = splitRemainingBpEvenly(partial);
    expect(split.map((p) => p.bp)).toEqual([5000, 2500, 2500]);

    const allZero = [makePos("A", 0), makePos("B", 0), makePos("C", 0)];
    const split3 = splitRemainingBpEvenly(allZero);
    expect(split3.reduce((s, p) => s + p.bp, 0)).toBe(10_000);
    expect(split3.map((p) => p.bp)).toEqual([3350, 3350, 3300]);
  });

  it("computes realization, warn/danger status, and 'Tanpa pos' unallocated categories", () => {
    const realization = computeBudgetRealization({
      totalAmount: 1_000_000,
      positions: [makePos("Makan", 5000, ["makan"]), makePos("Belanja", 5000, ["belanja"])],
      transactions: [
        {
          type: "expense",
          deleted: 0,
          localDate: "2026-12-01",
          categoryId: "makan",
          amount: 420_000,
        }, // 84% -> warn
        {
          type: "expense",
          deleted: 0,
          localDate: "2026-12-02",
          categoryId: "belanja",
          amount: 550_000,
        }, // 110% -> danger
        {
          type: "expense",
          deleted: 0,
          localDate: "2026-12-02",
          categoryId: "hiburan",
          amount: 75_000,
        }, // Tanpa pos
        {
          type: "income",
          deleted: 0,
          localDate: "2026-12-02",
          categoryId: "gaji",
          amount: 5_000_000,
        }, // ignored
        {
          type: "expense",
          deleted: 1,
          localDate: "2026-12-02",
          categoryId: "makan",
          amount: 900_000,
        }, // deleted ignored
      ],
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      expenseCategories: [
        { id: "makan", name: "Makan", color: "#c83228" },
        { id: "belanja", name: "Belanja", color: "#d97706" },
        { id: "hiburan", name: "Hiburan", color: "#2563eb" },
      ],
    });

    expect(realization.positions[0]?.percent).toBe(84);
    expect(realization.positions[0]?.status).toBe("warn");
    expect(realization.positions[1]?.percent).toBe(110);
    expect(realization.positions[1]?.status).toBe("danger");
    expect(realization.unallocatedSpent).toBe(75_000);
    expect(realization.unallocatedCategories[0]?.categoryName).toBe("Hiburan");
    expect(getBudgetPeriodKey("payday", "2026-11-25")).toBe("pay:2026-11-25");
    expect(getBudgetPeriodKey("calendar", "2026-12-01")).toBe("2026-12");
  });
});
