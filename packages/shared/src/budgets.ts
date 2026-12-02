import { assertIntegerRupiah } from "./money.js";

export const MAX_BUDGET_POS = 12;
export const BUDGET_TOTAL_BP = 10_000;
export const BUDGET_STEP_BP = 50; // 0.5%
export const BUDGET_POS_COLORS = [
  "#7B1F24",
  "#B4533F",
  "#B7791F",
  "#2F7A72",
  "#4A5F8C",
  "#7A4A7E",
] as const;

export type BudgetBasis = "manual" | "income";

export interface BudgetPosItem {
  id: string;
  name: string;
  /** Percentage in basis points: 10000 = 100.0%, 50 = 0.5% */
  bp: number;
  color: string;
  categoryIds: string[];
  goalId?: string | null;
}

export interface AllocatedBudgetPos extends BudgetPosItem {
  allocatedAmount: number;
}

export interface BudgetRealizationPos extends AllocatedBudgetPos {
  spentAmount: number;
  remainingAmount: number;
  percent: number;
  status: "normal" | "warn" | "danger";
}

export interface UnallocatedCategorySpend {
  categoryId: string | null;
  categoryName: string;
  color: string;
  spentAmount: number;
}

export interface BudgetRealizationSummary {
  totalAllocated: number;
  totalSpent: number;
  positions: BudgetRealizationPos[];
  unallocatedSpent: number;
  unallocatedCategories: UnallocatedCategorySpend[];
}

export function getBudgetPeriodKey(mode: "calendar" | "payday", rangeStartDate: string): string {
  return mode === "payday" ? `pay:${rangeStartDate}` : rangeStartDate.slice(0, 7);
}

export function formatBpPercent(bp: number): string {
  const tenths = Math.round(bp / 10);
  const whole = Math.floor(tenths / 10);
  const frac = Math.abs(tenths % 10);
  return frac === 0 ? `${String(whole)}%` : `${String(whole)},${String(frac)}%`;
}

export function validateBudgetPositions(positions: readonly BudgetPosItem[]): {
  ok: boolean;
  totalBp: number;
  reason?: string;
} {
  if (positions.length === 0) {
    return { ok: false, totalBp: 0, reason: "Minimal harus ada 1 pos." };
  }
  if (positions.length > MAX_BUDGET_POS) {
    return {
      ok: false,
      totalBp: 0,
      reason: `Maksimal ${String(MAX_BUDGET_POS)} pos per periode.`,
    };
  }

  let totalBp = 0;
  const seenCategories = new Set<string>();

  for (const pos of positions) {
    if (!pos.name.trim()) {
      return { ok: false, totalBp, reason: "Setiap pos harus memiliki nama." };
    }
    if (!Number.isInteger(pos.bp) || pos.bp < 0 || pos.bp > BUDGET_TOTAL_BP) {
      return { ok: false, totalBp, reason: "Persentase pos tidak valid." };
    }
    totalBp += pos.bp;

    for (const catId of pos.categoryIds) {
      if (seenCategories.has(catId)) {
        return {
          ok: false,
          totalBp,
          reason: "Satu kategori hanya boleh masuk ke satu pos.",
        };
      }
      seenCategories.add(catId);
    }
  }

  if (totalBp !== BUDGET_TOTAL_BP) {
    return {
      ok: false,
      totalBp,
      reason: `Total persentase harus tepat 100% (saat ini ${formatBpPercent(totalBp)}).`,
    };
  }

  return { ok: true, totalBp };
}

/**
 * Allocates integer Rupiah across budget positions using exact floor(total * bp / 10000)
 * plus Largest Remainder method so sum(allocated) === totalAmount strictly.
 */
export function allocateBudgetAmounts(
  totalAmount: number,
  positions: readonly BudgetPosItem[],
): AllocatedBudgetPos[] {
  assertIntegerRupiah(totalAmount, "Total dana bagi dana");
  if (totalAmount < 0) {
    throw new Error("Total dana tidak boleh negatif.");
  }
  if (positions.length === 0) {
    return [];
  }

  const totalBig = BigInt(totalAmount);
  const scaleBig = BigInt(BUDGET_TOTAL_BP);

  const floors: number[] = [];
  const remainders: { index: number; rem: bigint }[] = [];
  let allocatedSum = 0;

  for (let i = 0; i < positions.length; i += 1) {
    const pos = positions[i];
    if (!pos) continue;
    const bpBig = BigInt(Math.max(0, Math.round(pos.bp)));
    const numerator = totalBig * bpBig;
    const base = Number(numerator / scaleBig);
    const rem = numerator % scaleBig;
    floors.push(base);
    remainders.push({ index: i, rem });
    allocatedSum += base;
  }

  const totalByBp = Number(
    (totalBig * BigInt(positions.reduce((acc, p) => acc + Math.max(0, Math.round(p.bp)), 0))) /
      scaleBig,
  );
  const leftover =
    positions.reduce((acc, p) => acc + p.bp, 0) === BUDGET_TOTAL_BP
      ? totalAmount - allocatedSum
      : Math.max(0, totalByBp - allocatedSum);

  remainders.sort((a, b) => {
    if (a.rem > b.rem) return -1;
    if (a.rem < b.rem) return 1;
    return a.index - b.index;
  });

  const finalAmounts = [...floors];
  for (let i = 0; i < leftover && i < remainders.length; i += 1) {
    const target = remainders[i];
    if (!target) continue;
    finalAmounts[target.index] = (finalAmounts[target.index] ?? 0) + 1;
  }

  return positions.map((pos, idx) => ({
    ...pos,
    categoryIds: [...pos.categoryIds],
    allocatedAmount: finalAmounts[idx] ?? 0,
  }));
}

/**
 * Adjusts positions on the 0.5% (50 bp) grid so total equals 100% (10000 bp).
 */
export function splitRemainingBpEvenly(positions: readonly BudgetPosItem[]): BudgetPosItem[] {
  if (positions.length === 0) return [];
  const next = positions.map((p) => ({
    ...p,
    categoryIds: [...p.categoryIds],
  }));

  const currentTotal = next.reduce((acc, p) => acc + p.bp, 0);
  const deltaSteps = Math.round((BUDGET_TOTAL_BP - currentTotal) / BUDGET_STEP_BP);
  if (deltaSteps === 0) return next;

  if (deltaSteps > 0) {
    const zeroIndices = next.map((p, idx) => (p.bp === 0 ? idx : -1)).filter((i) => i >= 0);
    const targets = zeroIndices.length > 0 ? zeroIndices : next.map((_, idx) => idx);
    const baseSteps = Math.floor(deltaSteps / targets.length);
    const extra = deltaSteps % targets.length;
    targets.forEach((idx, posInTarget) => {
      const targetPos = next[idx];
      if (!targetPos) return;
      const add = (baseSteps + (posInTarget < extra ? 1 : 0)) * BUDGET_STEP_BP;
      targetPos.bp += add;
    });
    return next;
  }

  // deltaSteps < 0: subtract evenly from positive positions in 50 bp steps
  let stepsToRemove = -deltaSteps;
  while (stepsToRemove > 0) {
    let changed = false;
    for (let i = next.length - 1; i >= 0 && stepsToRemove > 0; i -= 1) {
      const candidate = next[i];
      if (candidate && candidate.bp >= BUDGET_STEP_BP) {
        candidate.bp -= BUDGET_STEP_BP;
        stepsToRemove -= 1;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return next;
}

export function buildTemplate503020(
  expenseCategories: readonly { id: string; name: string }[],
): BudgetPosItem[] {
  const needsNames = new Set([
    "makan & minum",
    "transportasi",
    "transport",
    "tagihan & pulsa",
    "tagihan",
    "kesehatan",
    "pendidikan",
  ]);
  const wantsNames = new Set(["belanja", "hiburan", "lainnya"]);

  const needsIds: string[] = [];
  const wantsIds: string[] = [];

  for (const cat of expenseCategories) {
    const lower = cat.name.trim().toLowerCase();
    if (needsNames.has(lower)) {
      needsIds.push(cat.id);
    } else if (wantsNames.has(lower)) {
      wantsIds.push(cat.id);
    }
  }

  return [
    {
      id: "pos-kebutuhan",
      name: "Kebutuhan",
      bp: 5000,
      color: "#c83228",
      categoryIds: needsIds,
      goalId: null,
    },
    {
      id: "pos-keinginan",
      name: "Keinginan",
      bp: 3000,
      color: "#d97706",
      categoryIds: wantsIds,
      goalId: null,
    },
    {
      id: "pos-tabungan",
      name: "Tabungan",
      bp: 2000,
      color: "#15803d",
      categoryIds: [],
      goalId: null,
    },
  ];
}

export function computeBudgetRealization(params: {
  totalAmount: number;
  positions: readonly BudgetPosItem[];
  transactions: readonly {
    type: string;
    deleted: number;
    localDate: string;
    categoryId: string | null;
    amount: number;
  }[];
  startDate: string;
  endDate: string;
  expenseCategories: readonly { id: string; name: string; color: string }[];
}): BudgetRealizationSummary {
  const allocated = allocateBudgetAmounts(params.totalAmount, params.positions);
  const catToPosIndex = new Map<string, number>();
  allocated.forEach((pos, idx) => {
    for (const catId of pos.categoryIds) {
      catToPosIndex.set(catId, idx);
    }
  });

  const posSpent = allocated.map(() => 0);
  const unallocatedByCat = new Map<string, number>();
  const catMeta = new Map(params.expenseCategories.map((c) => [c.id, c]));

  let totalSpent = 0;
  let unallocatedSpent = 0;

  for (const tx of params.transactions) {
    if (tx.deleted !== 0 || tx.type !== "expense") continue;
    if (tx.localDate < params.startDate || tx.localDate > params.endDate) continue;
    totalSpent += tx.amount;
    const posIndex = tx.categoryId ? catToPosIndex.get(tx.categoryId) : undefined;
    if (posIndex !== undefined) {
      posSpent[posIndex] = (posSpent[posIndex] ?? 0) + tx.amount;
    } else {
      unallocatedSpent += tx.amount;
      const key = tx.categoryId ?? "__none__";
      unallocatedByCat.set(key, (unallocatedByCat.get(key) ?? 0) + tx.amount);
    }
  }

  const positions: BudgetRealizationPos[] = allocated.map((pos, idx) => {
    const spent = posSpent[idx] ?? 0;
    const remaining = pos.allocatedAmount - spent;
    const percent =
      pos.allocatedAmount > 0
        ? Math.round((spent * 100) / pos.allocatedAmount)
        : spent > 0
          ? 101
          : 0;
    const status: "normal" | "warn" | "danger" =
      percent > 100 ? "danger" : percent >= 80 ? "warn" : "normal";
    return {
      ...pos,
      spentAmount: spent,
      remainingAmount: remaining,
      percent,
      status,
    };
  });

  const unallocatedCategories: UnallocatedCategorySpend[] = Array.from(unallocatedByCat.entries())
    .map(([key, spentAmount]) => {
      const cat = key === "__none__" ? undefined : catMeta.get(key);
      return {
        categoryId: key === "__none__" ? null : key,
        categoryName: cat?.name ?? "Tanpa kategori",
        color: cat?.color ?? "#6b6762",
        spentAmount,
      };
    })
    .sort((a, b) => b.spentAmount - a.spentAmount);

  return {
    totalAllocated: params.totalAmount,
    totalSpent,
    positions,
    unallocatedSpent,
    unallocatedCategories,
  };
}
