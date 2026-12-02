import {
  addDaysToLocalDate,
  AiProposedItemInputSchema,
  allocateBudgetAmounts,
  createUlid,
  formatCompactPeriodSpan,
  getBudgetPeriodKey,
  getPeriodRange,
  getTodayWibDate,
  listMonthsCoveringRange,
  matchCategoryForDraft,
  matchWalletForDraft,
  parseVoiceTranscriptToDrafts,
  resolveRelativeWibTimestamp,
  toLocalDateWib,
  toMonthKey,
  UserSettingsSchema,
  type AiProposedItemInput,
  type AiSourceMeta,
  type BudgetPosItem,
  type CategorySummaryBucket,
  type DataCard,
  type DataCardDraftItem,
  type DataCardDraftNeedsReview,
  type DaySummaryBucket,
  type DraftCategoryRef,
  type DraftWalletRef,
} from "@fgzm/shared";
import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { z } from "zod";
import { users } from "../db/schema/core.js";
import {
  budgets,
  categories,
  goals,
  recurring,
  summaries,
  transactions,
  wallets,
} from "../db/schema/data.js";
import { coreDb, dataDb } from "../db/shard.js";
import type { ApiEnv } from "../env.js";
import { sanitizeUntrustedText } from "./aiGuard.js";

const MAX_TOOL_CALLS_PER_TURN = 6;
const MAX_ROWS_SCANNED_PER_TURN = 3_000;
const MAX_RANGE_MONTHS = 24;

export interface AiToolContextState {
  env: ApiEnv;
  uid: string;
  shard: number;
  nowMs: number;
  userMessage: string;
  callsCount: number;
  rowsScanned: number;
  cards: DataCard[];
  sources: AiSourceMeta[];
  allowedNumbers: number[];
}

export function createAiToolContext(params: {
  env: ApiEnv;
  uid: string;
  shard: number;
  nowMs: number;
  userMessage: string;
}): AiToolContextState {
  return {
    ...params,
    callsCount: 0,
    rowsScanned: 0,
    cards: [],
    sources: [],
    allowedNumbers: [],
  };
}

function clampDateRange(
  fromRaw: string,
  toRaw: string,
  todayWib: string,
): {
  from: string;
  to: string;
} {
  const fromValid = /^\d{4}-\d{2}-\d{2}$/.test(fromRaw) ? fromRaw : `${todayWib.slice(0, 7)}-01`;
  let toValid = /^\d{4}-\d{2}-\d{2}$/.test(toRaw) ? toRaw : todayWib;
  if (fromValid > toValid) {
    toValid = fromValid;
  }

  const minAllowedFrom = addDaysToLocalDate(toValid, -MAX_RANGE_MONTHS * 31);
  const clampedFrom = fromValid < minAllowedFrom ? minAllowedFrom : fromValid;
  return { from: clampedFrom, to: toValid };
}

function parseJsonObject<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function loadUserMeta(ctx: AiToolContextState): Promise<{
  today: string;
  periodMode: "calendar" | "payday";
  payday: number | null;
  walletRows: Array<{
    id: string;
    name: string;
    type: "cash" | "bank" | "ewallet" | "other";
    balance: number;
    archived: number;
  }>;
  categoryRows: Array<{
    id: string;
    name: string;
    kind: "expense" | "income";
    archived: number;
  }>;
}> {
  const core = coreDb(ctx.env);
  const db = dataDb(ctx.env, ctx.shard);

  const [[userRow], walletRows, categoryRows] = await Promise.all([
    core
      .select({ payday: users.payday, settings: users.settings })
      .from(users)
      .where(eq(users.id, ctx.uid))
      .limit(1),
    db
      .select({
        id: wallets.id,
        name: wallets.name,
        type: wallets.type,
        balance: wallets.balance,
        archived: wallets.archived,
      })
      .from(wallets)
      .where(and(eq(wallets.userId, ctx.uid), eq(wallets.deleted, 0))),
    db
      .select({
        id: categories.id,
        name: categories.name,
        kind: categories.kind,
        archived: categories.archived,
      })
      .from(categories)
      .where(and(eq(categories.userId, ctx.uid), eq(categories.deleted, 0))),
  ]);

  const parsedSettings = UserSettingsSchema.parse(parseJsonObject(userRow?.settings, {}));
  ctx.rowsScanned += walletRows.length + categoryRows.length;

  return {
    today: getTodayWibDate(ctx.nowMs),
    periodMode: parsedSettings.periodMode,
    payday: userRow?.payday ?? null,
    walletRows: walletRows.map((w) => ({
      ...w,
      type: w.type as "cash" | "bank" | "ewallet" | "other",
    })),
    categoryRows: categoryRows.map((c) => ({
      ...c,
      kind: c.kind as "expense" | "income",
    })),
  };
}

function getIsoWeekLabel(localDate: string): string {
  const [yStr, mStr, dStr] = localDate.split("-");
  const date = new Date(
    Date.UTC(
      Number.parseInt(yStr ?? "2026", 10),
      Number.parseInt(mStr ?? "1", 10) - 1,
      Number.parseInt(dStr ?? "1", 10),
    ),
  );
  const startOfWeek = new Date(date.getTime());
  const day = startOfWeek.getUTCDay() || 7;
  startOfWeek.setUTCDate(startOfWeek.getUTCDate() - day + 1);
  return startOfWeek.toISOString().slice(0, 10);
}

const GetSummaryParams = z.object({
  from: z.string(),
  to: z.string(),
  groupBy: z.enum(["day", "week", "month"]).default("month"),
  walletIds: z.array(z.string()).optional(),
  categoryIds: z.array(z.string()).optional(),
});

const BreakdownParams = z.object({
  from: z.string(),
  to: z.string(),
  type: z.enum(["expense", "income"]).default("expense"),
});

const ComparePeriodsParams = z.object({
  a: z.object({ from: z.string(), to: z.string() }),
  b: z.object({ from: z.string(), to: z.string() }),
  by: z.enum(["total", "category"]).default("total"),
});

const ListTransactionsParams = z.object({
  from: z.string(),
  to: z.string(),
  type: z.enum(["expense", "income", "transfer"]).optional(),
  categoryIds: z.array(z.string()).optional(),
  walletIds: z.array(z.string()).optional(),
  minAmount: z.number().int().min(0).optional(),
  sort: z.enum(["date_desc", "amount_desc"]).default("date_desc"),
  limit: z.number().int().min(1).max(50).default(20),
});

const SearchTransactionsParams = z.object({
  query: z.string().trim().min(1).max(80),
  from: z.string().optional(),
  to: z.string().optional(),
});

const GetBudgetParams = z.object({
  period: z.string().optional(),
});

const ProposeTransactionsParams = z.object({
  items: z.array(AiProposedItemInputSchema).min(1).max(10),
});

async function runGetSummary(
  ctx: AiToolContextState,
  rawArgs: unknown,
  meta: Awaited<ReturnType<typeof loadUserMeta>>,
): Promise<unknown> {
  const parsed = GetSummaryParams.parse(rawArgs ?? {});
  const { from, to } = clampDateRange(parsed.from, parsed.to, meta.today);
  const db = dataDb(ctx.env, ctx.shard);

  const hasFilters = Boolean(
    (parsed.walletIds && parsed.walletIds.length > 0) ||
    (parsed.categoryIds && parsed.categoryIds.length > 0),
  );

  const bucketMap = new Map<string, { income: number; expense: number }>();
  let totalIncome = 0;
  let totalExpense = 0;
  let txCount = 0;

  if (!hasFilters) {
    const months = listMonthsCoveringRange(from, to);
    const sumRows =
      months.length > 0
        ? await db
            .select()
            .from(summaries)
            .where(and(eq(summaries.userId, ctx.uid), inArray(summaries.month, months)))
        : [];
    ctx.rowsScanned += sumRows.length;

    const fromMonth = toMonthKey(from);
    const toMonth = toMonthKey(to);

    for (const row of sumRows) {
      const isFullMonth =
        (row.month > fromMonth || from.endsWith("-01")) &&
        (row.month < toMonth || to.slice(8, 10) >= "28");

      if (isFullMonth && parsed.groupBy === "month") {
        totalIncome += row.income;
        totalExpense += row.expense;
        txCount += row.txCount;
        const prev = bucketMap.get(row.month) ?? { income: 0, expense: 0 };
        prev.income += row.income;
        prev.expense += row.expense;
        bucketMap.set(row.month, prev);
        continue;
      }

      const byDay = parseJsonObject<Record<string, DaySummaryBucket>>(row.byDay, {});
      let monthSliceHasDays = false;
      for (const [dayKey, dayBucket] of Object.entries(byDay)) {
        const localDate = `${row.month}-${dayKey.padStart(2, "0")}`;
        if (localDate < from || localDate > to) continue;
        monthSliceHasDays = true;
        totalIncome += dayBucket.i;
        totalExpense += dayBucket.e;
        const bKey =
          parsed.groupBy === "day"
            ? localDate
            : parsed.groupBy === "week"
              ? getIsoWeekLabel(localDate)
              : row.month;
        const prev = bucketMap.get(bKey) ?? { income: 0, expense: 0 };
        prev.income += dayBucket.i;
        prev.expense += dayBucket.e;
        bucketMap.set(bKey, prev);
      }
      if (monthSliceHasDays) {
        txCount += row.txCount;
      }
    }
  } else {
    const remainingBudget = Math.max(100, MAX_ROWS_SCANNED_PER_TURN - ctx.rowsScanned);
    const txRows = await db
      .select({
        type: transactions.type,
        amount: transactions.amount,
        walletId: transactions.walletId,
        categoryId: transactions.categoryId,
        localDate: transactions.localDate,
        month: transactions.month,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, ctx.uid),
          eq(transactions.deleted, 0),
          gte(transactions.localDate, from),
          lte(transactions.localDate, to),
        ),
      )
      .limit(remainingBudget);

    ctx.rowsScanned += txRows.length;

    const wSet = parsed.walletIds ? new Set(parsed.walletIds) : null;
    const cSet = parsed.categoryIds ? new Set(parsed.categoryIds) : null;

    for (const tx of txRows) {
      if (wSet && !wSet.has(tx.walletId)) continue;
      if (cSet && (!tx.categoryId || !cSet.has(tx.categoryId))) continue;
      if (tx.type === "income") totalIncome += tx.amount;
      if (tx.type === "expense") totalExpense += tx.amount;
      txCount += 1;

      const bKey =
        parsed.groupBy === "day"
          ? tx.localDate
          : parsed.groupBy === "week"
            ? getIsoWeekLabel(tx.localDate)
            : tx.month;
      const prev = bucketMap.get(bKey) ?? { income: 0, expense: 0 };
      if (tx.type === "income") prev.income += tx.amount;
      if (tx.type === "expense") prev.expense += tx.amount;
      bucketMap.set(bKey, prev);
    }
  }

  const net = totalIncome - totalExpense;
  const points = Array.from(bucketMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([label, val]) => ({ label, income: val.income, expense: val.expense }));

  const summaryCard: DataCard = {
    kind: "summary",
    from,
    to,
    income: totalIncome,
    expense: totalExpense,
    net,
    txCount,
  };
  ctx.cards.push(summaryCard);

  if (points.length > 1) {
    ctx.cards.push({
      kind: "series",
      groupBy: parsed.groupBy,
      points,
    });
  }

  ctx.sources.push({ txCount, from, to });
  ctx.allowedNumbers.push(totalIncome, totalExpense, Math.abs(net), txCount);

  return {
    from,
    to,
    income: totalIncome,
    expense: totalExpense,
    net,
    txCount,
    points,
  };
}

async function runCategoryBreakdown(
  ctx: AiToolContextState,
  rawArgs: unknown,
  meta: Awaited<ReturnType<typeof loadUserMeta>>,
): Promise<unknown> {
  const parsed = BreakdownParams.parse(rawArgs ?? {});
  const { from, to } = clampDateRange(parsed.from, parsed.to, meta.today);
  const db = dataDb(ctx.env, ctx.shard);

  const catMetaMap = new Map(meta.categoryRows.map((c) => [c.id, c]));
  const catTotals = new Map<string, { total: number; count: number }>();

  const isWholeMonthsOnly = from.endsWith("-01") && (to.slice(8, 10) >= "28" || to === meta.today);

  if (isWholeMonthsOnly) {
    const months = listMonthsCoveringRange(from, to);
    const sumRows =
      months.length > 0
        ? await db
            .select()
            .from(summaries)
            .where(and(eq(summaries.userId, ctx.uid), inArray(summaries.month, months)))
        : [];
    ctx.rowsScanned += sumRows.length;

    for (const row of sumRows) {
      const byCat = parseJsonObject<Record<string, CategorySummaryBucket>>(row.byCategory, {});
      for (const [catId, bucket] of Object.entries(byCat)) {
        const val = parsed.type === "income" ? bucket.i : bucket.e;
        if (val <= 0) continue;
        const prev = catTotals.get(catId) ?? { total: 0, count: 0 };
        prev.total += val;
        prev.count += bucket.n;
        catTotals.set(catId, prev);
      }
    }
  } else {
    const remainingBudget = Math.max(100, MAX_ROWS_SCANNED_PER_TURN - ctx.rowsScanned);
    const txRows = await db
      .select({
        type: transactions.type,
        amount: transactions.amount,
        categoryId: transactions.categoryId,
      })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, ctx.uid),
          eq(transactions.deleted, 0),
          gte(transactions.localDate, from),
          lte(transactions.localDate, to),
        ),
      )
      .limit(remainingBudget);
    ctx.rowsScanned += txRows.length;

    for (const tx of txRows) {
      if (tx.type !== parsed.type) continue;
      const cid = tx.categoryId ?? "lainnya";
      const prev = catTotals.get(cid) ?? { total: 0, count: 0 };
      prev.total += tx.amount;
      prev.count += 1;
      catTotals.set(cid, prev);
    }
  }

  const grandTotal = Array.from(catTotals.values()).reduce((sum, item) => sum + item.total, 0);
  const grandCount = Array.from(catTotals.values()).reduce((sum, item) => sum + item.count, 0);

  const rows = Array.from(catTotals.entries())
    .map(([categoryId, data]) => {
      const shareBp = grandTotal > 0 ? Math.round((data.total * 10_000) / grandTotal) : 0;
      const avg = data.count > 0 ? Math.round(data.total / data.count) : 0;
      ctx.allowedNumbers.push(data.total, data.count, avg);
      return {
        categoryId,
        name: catMetaMap.get(categoryId)?.name ?? "Lainnya",
        total: data.total,
        shareBp,
        count: data.count,
        average: avg,
      };
    })
    .sort((a, b) => b.total - a.total);

  ctx.cards.push({
    kind: "breakdown",
    from,
    to,
    rows: rows.map((r) => ({
      categoryId: r.categoryId,
      name: r.name,
      total: r.total,
      shareBp: r.shareBp,
      count: r.count,
    })),
  });
  ctx.sources.push({ txCount: grandCount, from, to });
  ctx.allowedNumbers.push(grandTotal, grandCount);

  return { from, to, type: parsed.type, total: grandTotal, rows };
}

async function runComparePeriods(
  ctx: AiToolContextState,
  rawArgs: unknown,
  meta: Awaited<ReturnType<typeof loadUserMeta>>,
): Promise<unknown> {
  const parsed = ComparePeriodsParams.parse(rawArgs ?? {});
  const rangeA = clampDateRange(parsed.a.from, parsed.a.to, meta.today);
  const rangeB = clampDateRange(parsed.b.from, parsed.b.to, meta.today);
  const db = dataDb(ctx.env, ctx.shard);

  const calcExpenseForRange = async (r: { from: string; to: string }) => {
    const months = listMonthsCoveringRange(r.from, r.to);
    const sumRows =
      months.length > 0
        ? await db
            .select()
            .from(summaries)
            .where(and(eq(summaries.userId, ctx.uid), inArray(summaries.month, months)))
        : [];
    ctx.rowsScanned += sumRows.length;

    let expense = 0;
    let txCount = 0;
    const fromMonth = toMonthKey(r.from);
    const toMonth = toMonthKey(r.to);
    for (const row of sumRows) {
      const fullMonth =
        (row.month > fromMonth || r.from.endsWith("-01")) &&
        (row.month < toMonth || r.to.slice(8, 10) >= "28");
      if (fullMonth) {
        expense += row.expense;
        txCount += row.txCount;
      } else {
        const byDay = parseJsonObject<Record<string, DaySummaryBucket>>(row.byDay, {});
        for (const [dKey, b] of Object.entries(byDay)) {
          const ld = `${row.month}-${dKey.padStart(2, "0")}`;
          if (ld >= r.from && ld <= r.to) {
            expense += b.e;
          }
        }
        txCount += row.txCount;
      }
    }
    return { expense, txCount };
  };

  const [resA, resB] = await Promise.all([
    calcExpenseForRange(rangeA),
    calcExpenseForRange(rangeB),
  ]);
  const diff = resA.expense - resB.expense;
  const diffBp = resB.expense > 0 ? Math.round((diff * 10_000) / resB.expense) : 0;

  ctx.cards.push({
    kind: "comparison",
    a: { label: formatCompactPeriodSpan(rangeA.from, rangeA.to), value: resA.expense },
    b: { label: formatCompactPeriodSpan(rangeB.from, rangeB.to), value: resB.expense },
    diff,
    diffBp,
  });
  ctx.sources.push({ txCount: resA.txCount + resB.txCount, from: rangeB.from, to: rangeA.to });
  ctx.allowedNumbers.push(resA.expense, resB.expense, Math.abs(diff));

  return {
    a: { ...rangeA, expense: resA.expense },
    b: { ...rangeB, expense: resB.expense },
    diff,
    diffPercent: Math.round(diffBp / 100),
  };
}

async function runListTransactions(
  ctx: AiToolContextState,
  rawArgs: unknown,
  meta: Awaited<ReturnType<typeof loadUserMeta>>,
): Promise<unknown> {
  const parsed = ListTransactionsParams.parse(rawArgs ?? {});
  const { from, to } = clampDateRange(parsed.from, parsed.to, meta.today);
  const db = dataDb(ctx.env, ctx.shard);

  const scanLimit = Math.min(300, Math.max(50, MAX_ROWS_SCANNED_PER_TURN - ctx.rowsScanned));
  const rawRows = await db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, ctx.uid),
        eq(transactions.deleted, 0),
        gte(transactions.localDate, from),
        lte(transactions.localDate, to),
      ),
    )
    .orderBy(
      parsed.sort === "amount_desc" ? desc(transactions.amount) : desc(transactions.occurredAt),
    )
    .limit(scanLimit);

  ctx.rowsScanned += rawRows.length;

  const wSet = parsed.walletIds?.length ? new Set(parsed.walletIds) : null;
  const cSet = parsed.categoryIds?.length ? new Set(parsed.categoryIds) : null;
  const catMap = new Map(meta.categoryRows.map((c) => [c.id, c.name]));

  const filtered = rawRows.filter((tx) => {
    if (parsed.type && tx.type !== parsed.type) return false;
    if (wSet && !wSet.has(tx.walletId)) return false;
    if (cSet && (!tx.categoryId || !cSet.has(tx.categoryId))) return false;
    if (parsed.minAmount !== undefined && tx.amount < parsed.minAmount) return false;
    return true;
  });

  const sliced = filtered.slice(0, parsed.limit);
  const rows = sliced.map((tx) => {
    const cleanMerchant = tx.merchant ? sanitizeUntrustedText(tx.merchant) : "";
    const cleanNote = sanitizeUntrustedText(tx.note);
    ctx.allowedNumbers.push(tx.amount);
    return {
      id: tx.id,
      date: tx.localDate,
      name: cleanMerchant || cleanNote || "Transaksi",
      categoryName: tx.categoryId ? (catMap.get(tx.categoryId) ?? "Lainnya") : "Transfer",
      amount: tx.amount,
      type: tx.type,
    };
  });

  ctx.cards.push({
    kind: "transactions",
    rows,
    truncated: filtered.length > parsed.limit,
  });
  ctx.sources.push({ txCount: rows.length, from, to });

  return { from, to, rows, truncated: filtered.length > parsed.limit };
}

async function runSearchTransactions(
  ctx: AiToolContextState,
  rawArgs: unknown,
  meta: Awaited<ReturnType<typeof loadUserMeta>>,
): Promise<unknown> {
  const parsed = SearchTransactionsParams.parse(rawArgs ?? {});
  const defaultFrom = addDaysToLocalDate(meta.today, -365);
  const { from, to } = clampDateRange(
    parsed.from ?? defaultFrom,
    parsed.to ?? meta.today,
    meta.today,
  );
  const db = dataDb(ctx.env, ctx.shard);

  const scanCap = Math.min(1000, Math.max(50, MAX_ROWS_SCANNED_PER_TURN - ctx.rowsScanned));
  const rawRows = await db
    .select()
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, ctx.uid),
        eq(transactions.deleted, 0),
        gte(transactions.localDate, from),
        lte(transactions.localDate, to),
      ),
    )
    .orderBy(desc(transactions.occurredAt))
    .limit(scanCap);

  ctx.rowsScanned += rawRows.length;
  const qLower = parsed.query.toLowerCase();
  const catMap = new Map(meta.categoryRows.map((c) => [c.id, c.name]));

  const matched = rawRows.filter((tx) => {
    const hay = `${tx.merchant ?? ""} ${tx.note} ${tx.items}`.toLowerCase();
    return hay.includes(qLower);
  });

  const sliced = matched.slice(0, 50);
  const rows = sliced.map((tx) => {
    ctx.allowedNumbers.push(tx.amount);
    return {
      id: tx.id,
      date: tx.localDate,
      name: sanitizeUntrustedText(tx.merchant || tx.note || "Transaksi") || "Transaksi",
      categoryName: tx.categoryId ? (catMap.get(tx.categoryId) ?? "Lainnya") : "Transfer",
      amount: tx.amount,
      type: tx.type,
    };
  });

  ctx.cards.push({
    kind: "transactions",
    rows,
    truncated: matched.length > 50,
  });
  ctx.sources.push({ txCount: rows.length, from, to });

  return { query: parsed.query, from, to, rows, truncated: matched.length > 50 };
}

async function runGetBudget(
  ctx: AiToolContextState,
  rawArgs: unknown,
  meta: Awaited<ReturnType<typeof loadUserMeta>>,
): Promise<unknown> {
  const parsed = GetBudgetParams.parse(rawArgs ?? {});
  const activeRange = getPeriodRange(meta.today, "monthly", meta.periodMode, meta.payday);
  const targetPeriod =
    parsed.period?.trim() || getBudgetPeriodKey(meta.periodMode, activeRange.startDate);
  const db = dataDb(ctx.env, ctx.shard);

  const [budgetRow] = await db
    .select()
    .from(budgets)
    .where(
      and(eq(budgets.userId, ctx.uid), eq(budgets.period, targetPeriod), eq(budgets.deleted, 0)),
    )
    .limit(1);

  if (!budgetRow) {
    return { period: targetPeriod, hasBudget: false, pos: [] };
  }

  const posItems = parseJsonObject<BudgetPosItem[]>(budgetRow.pos, []);
  const txRows = await db
    .select({
      type: transactions.type,
      deleted: transactions.deleted,
      localDate: transactions.localDate,
      categoryId: transactions.categoryId,
      amount: transactions.amount,
    })
    .from(transactions)
    .where(
      and(
        eq(transactions.userId, ctx.uid),
        eq(transactions.deleted, 0),
        gte(transactions.localDate, activeRange.startDate),
        lte(transactions.localDate, activeRange.endDate),
      ),
    )
    .limit(500);
  ctx.rowsScanned += 1 + txRows.length;

  const realization = computeRealizationSafe(
    budgetRow.totalAmount,
    posItems,
    txRows,
    activeRange.startDate,
    activeRange.endDate,
  );

  const posCards = realization.positions.map((p) => {
    ctx.allowedNumbers.push(p.allocatedAmount, p.spentAmount, Math.abs(p.remainingAmount));
    const status: "ok" | "warn" | "over" =
      p.status === "danger" ? "over" : p.status === "warn" ? "warn" : "ok";
    return {
      name: p.name,
      amount: p.allocatedAmount,
      spent: p.spentAmount,
      status,
    };
  });

  ctx.allowedNumbers.push(budgetRow.totalAmount, realization.totalSpent);
  ctx.cards.push({ kind: "budget", period: targetPeriod, pos: posCards });
  ctx.sources.push({
    txCount: txRows.length,
    from: activeRange.startDate,
    to: activeRange.endDate,
  });

  return {
    period: targetPeriod,
    totalAmount: budgetRow.totalAmount,
    totalSpent: realization.totalSpent,
    pos: posCards,
  };
}

function computeRealizationSafe(
  totalAmount: number,
  positions: BudgetPosItem[],
  txRows: Array<{
    type: string;
    deleted: number;
    localDate: string;
    categoryId: string | null;
    amount: number;
  }>,
  startDate: string,
  endDate: string,
) {
  const allocated = allocateBudgetAmounts(totalAmount, positions);
  const catToPos = new Map<string, number>();
  allocated.forEach((p, idx) => {
    for (const cid of p.categoryIds) catToPos.set(cid, idx);
  });

  const posSpent = allocated.map(() => 0);
  let totalSpent = 0;

  for (const tx of txRows) {
    if (tx.deleted !== 0 || tx.type !== "expense") continue;
    if (tx.localDate < startDate || tx.localDate > endDate) continue;
    totalSpent += tx.amount;
    const idx = tx.categoryId ? catToPos.get(tx.categoryId) : undefined;
    if (idx !== undefined) {
      posSpent[idx] = (posSpent[idx] ?? 0) + tx.amount;
    }
  }

  const outPositions = allocated.map((p, idx) => {
    const spentAmount = posSpent[idx] ?? 0;
    const remainingAmount = p.allocatedAmount - spentAmount;
    const pct =
      p.allocatedAmount > 0
        ? Math.round((spentAmount * 100) / p.allocatedAmount)
        : spentAmount > 0
          ? 101
          : 0;
    const status = pct > 100 ? "danger" : pct >= 80 ? "warn" : "normal";
    return {
      ...p,
      spentAmount,
      remainingAmount,
      status,
    };
  });

  return { totalSpent, positions: outPositions };
}

async function runGetGoals(ctx: AiToolContextState): Promise<unknown> {
  const db = dataDb(ctx.env, ctx.shard);
  const rows = await db
    .select()
    .from(goals)
    .where(and(eq(goals.userId, ctx.uid), eq(goals.deleted, 0), eq(goals.archived, 0)));
  ctx.rowsScanned += rows.length;

  const out = rows.map((g) => {
    const remaining = Math.max(0, g.targetAmount - g.savedAmount);
    ctx.allowedNumbers.push(g.targetAmount, g.savedAmount, remaining);
    return {
      id: g.id,
      name: sanitizeUntrustedText(g.name),
      targetAmount: g.targetAmount,
      savedAmount: g.savedAmount,
      remainingAmount: remaining,
      deadline: g.deadline,
    };
  });

  return { goals: out };
}

async function runGetRecurring(ctx: AiToolContextState): Promise<unknown> {
  const db = dataDb(ctx.env, ctx.shard);
  const rows = await db
    .select()
    .from(recurring)
    .where(and(eq(recurring.userId, ctx.uid), eq(recurring.deleted, 0)));
  ctx.rowsScanned += rows.length;

  let monthlyCommitment = 0;
  const items = rows
    .filter((r) => r.active === 1)
    .map((r) => {
      const tpl = parseJsonObject<{ amount?: number; note?: string; type?: string }>(
        r.template,
        {},
      );
      const rule = parseJsonObject<{ freq?: string; frequency?: string }>(r.rule, {});
      const freq = rule.frequency ?? rule.freq ?? "monthly";
      const amount = typeof tpl.amount === "number" ? tpl.amount : 0;
      const monthlyEq =
        freq === "weekly" ? amount * 4 : freq === "yearly" ? Math.round(amount / 12) : amount;
      if (tpl.type !== "income") {
        monthlyCommitment += monthlyEq;
      }
      ctx.allowedNumbers.push(amount, monthlyEq);
      return {
        id: r.id,
        note: sanitizeUntrustedText(tpl.note ?? "Tagihan berulang"),
        amount,
        freq,
        nextRunDate: r.nextRunDate,
      };
    });

  ctx.allowedNumbers.push(monthlyCommitment);
  return { count: items.length, monthlyCommitment, items };
}

export function resolveProposedDraftItems(
  items: AiProposedItemInput[],
  meta: {
    nowMs: number;
    categoryRows: DraftCategoryRef[];
    walletRows: DraftWalletRef[];
  },
): DataCardDraftItem[] {
  return items.slice(0, 10).map((item) => {
    const type = item.type;
    const amount = Math.max(0, Math.round(item.amount));

    const catHint = `${item.categoryName ?? ""} ${item.note} ${item.merchant ?? ""}`;
    const catMatch =
      type === "transfer"
        ? { categoryId: null, confident: true }
        : matchCategoryForDraft(catHint, type, meta.categoryRows);

    const walHint = item.walletName ?? "";
    const walMatch = matchWalletForDraft(walHint, meta.walletRows);

    let toWalletId: string | null = null;
    if (type === "transfer") {
      const toMatch = matchWalletForDraft(item.toWalletName ?? "", meta.walletRows);
      toWalletId =
        toMatch.walletId && toMatch.walletId !== walMatch.walletId
          ? toMatch.walletId
          : (meta.walletRows.find((w) => !w.archived && w.id !== walMatch.walletId)?.id ?? null);
    }

    const dateRes = resolveRelativeWibTimestamp(item.occurredAt ?? "", meta.nowMs);
    const needsReview: DataCardDraftNeedsReview[] = [];
    if (amount <= 0) needsReview.push("amount");
    if (type !== "transfer" && (!catMatch.categoryId || !catMatch.confident)) {
      needsReview.push("category");
    }
    if (!walHint.trim() || !walMatch.walletId || !walMatch.confident) {
      needsReview.push("wallet");
    }
    if (item.occurredAt && !dateRes.confident) {
      needsReview.push("date");
    }

    return {
      tempId: createUlid(),
      type,
      amount,
      categoryId: catMatch.categoryId,
      walletId: walMatch.walletId,
      toWalletId,
      note: item.note.trim() || item.merchant?.trim() || "Transaksi draf",
      merchant: item.merchant?.trim() || null,
      occurredAt: dateRes.occurredAt,
      needsReview,
    };
  });
}

function runProposeTransactions(
  ctx: AiToolContextState,
  rawArgs: unknown,
  meta: Awaited<ReturnType<typeof loadUserMeta>>,
): unknown {
  const parsed = ProposeTransactionsParams.parse(rawArgs ?? {});
  const catRefs: DraftCategoryRef[] = meta.categoryRows.map((c) => ({
    id: c.id,
    name: c.name,
    kind: c.kind,
    archived: c.archived === 1,
  }));
  const walRefs: DraftWalletRef[] = meta.walletRows.map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    archived: w.archived === 1,
  }));

  const resolved = resolveProposedDraftItems(parsed.items, {
    nowMs: ctx.nowMs,
    categoryRows: catRefs,
    walletRows: walRefs,
  });

  // Fallback check: if LLM returned 0 on an item, try deterministic parser on original message
  const fallback = parseVoiceTranscriptToDrafts(ctx.userMessage, catRefs, walRefs, ctx.nowMs);
  const finalItems = resolved.map((item, idx) => {
    if (item.amount > 0) return item;
    const fb = fallback[idx];
    return fb && fb.amount > 0 ? { ...item, amount: fb.amount } : item;
  });

  const draftCard: Extract<DataCard, { kind: "draft" }> = {
    kind: "draft",
    items: finalItems,
  };
  ctx.cards.push(draftCard);
  return { status: "draft_ready", itemCount: finalItems.length, items: finalItems };
}

export async function executeAiTool(
  ctx: AiToolContextState,
  toolName: string,
  rawArgs: unknown,
): Promise<unknown> {
  if (ctx.callsCount >= MAX_TOOL_CALLS_PER_TURN) {
    throw new Error("TOOL_CALL_LIMIT_EXCEEDED");
  }
  ctx.callsCount += 1;

  const meta = await loadUserMeta(ctx);

  switch (toolName) {
    case "get_context": {
      const activeRange = getPeriodRange(meta.today, "monthly", meta.periodMode, meta.payday);
      for (const w of meta.walletRows) {
        ctx.allowedNumbers.push(w.balance);
      }
      const totalBalance = meta.walletRows
        .filter((w) => w.archived === 0)
        .reduce((s, w) => s + w.balance, 0);
      ctx.allowedNumbers.push(totalBalance);

      return {
        today: meta.today,
        periodMode: meta.periodMode,
        payday: meta.payday,
        activePeriod: {
          from: activeRange.startDate,
          to: activeRange.endDate,
          periodKey: getBudgetPeriodKey(meta.periodMode, activeRange.startDate),
        },
        totalBalance,
        wallets: meta.walletRows
          .filter((w) => w.archived === 0)
          .map((w) => ({ id: w.id, name: w.name, type: w.type, balance: w.balance })),
        categories: meta.categoryRows
          .filter((c) => c.archived === 0)
          .map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
      };
    }
    case "get_summary":
      return runGetSummary(ctx, rawArgs, meta);
    case "get_category_breakdown":
      return runCategoryBreakdown(ctx, rawArgs, meta);
    case "compare_periods":
      return runComparePeriods(ctx, rawArgs, meta);
    case "list_transactions":
      return runListTransactions(ctx, rawArgs, meta);
    case "search_transactions":
      return runSearchTransactions(ctx, rawArgs, meta);
    case "get_budget":
      return runGetBudget(ctx, rawArgs, meta);
    case "get_goals":
      return runGetGoals(ctx);
    case "get_recurring":
      return runGetRecurring(ctx);
    case "propose_transactions":
      return runProposeTransactions(ctx, rawArgs, meta);
    default:
      throw new Error(`UNKNOWN_TOOL:${toolName}`);
  }
}

export async function generateDeterministicDraftCard(params: {
  env: ApiEnv;
  uid: string;
  shard: number;
  text: string;
  nowMs: number;
}): Promise<Extract<DataCard, { kind: "draft" }>> {
  const ctx = createAiToolContext({
    env: params.env,
    uid: params.uid,
    shard: params.shard,
    nowMs: params.nowMs,
    userMessage: params.text,
  });
  const meta = await loadUserMeta(ctx);
  const items = parseVoiceTranscriptToDrafts(
    params.text,
    meta.categoryRows.map((c) => ({
      id: c.id,
      name: c.name,
      kind: c.kind,
      archived: c.archived === 1,
    })),
    meta.walletRows.map((w) => ({
      id: w.id,
      name: w.name,
      type: w.type,
      archived: w.archived === 1,
    })),
    params.nowMs,
  );
  return { kind: "draft", items };
}

export { toLocalDateWib };
