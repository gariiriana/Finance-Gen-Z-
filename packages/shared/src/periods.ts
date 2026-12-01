import { TZDate } from "@date-fns/tz";
import { APP_TIMEZONE, toLocalDateWib } from "./dates.js";

export type PeriodGranularity = "daily" | "weekly" | "monthly";
export type PeriodMode = "calendar" | "payday";

export interface PeriodRange {
  startDate: string;
  endDate: string;
  label: string;
  granularity: PeriodGranularity;
  mode: PeriodMode;
}

export interface RecapTxInput {
  id: string;
  type: "income" | "expense" | "transfer";
  amount: number;
  walletId: string;
  toWalletId: string | null;
  categoryId: string | null;
  note: string;
  merchant: string | null;
  occurredAt: number;
  localDate: string;
  receiptIds: string[];
  deleted: number;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  amount: number;
  sharePct: number;
}

export interface DayBucketSummary {
  localDate: string;
  shortLabel: string;
  income: number;
  expense: number;
}

export interface DayTransactionGroup<T extends RecapTxInput = RecapTxInput> {
  localDate: string;
  income: number;
  expense: number;
  transactions: T[];
}

export interface RecapMetrics<T extends RecapTxInput = RecapTxInput> {
  income: number;
  expense: number;
  net: number;
  txCount: number;
  prevIncome: number;
  prevExpense: number;
  expenseChangePct: number | null;
  incomeChangePct: number | null;
  categoryBreakdown: CategoryBreakdownItem[];
  dayBuckets: DayBucketSummary[];
  dayGroups: DayTransactionGroup<T>[];
}

const SHORT_MONTHS_ID = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

const FULL_MONTHS_ID = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const;

const SHORT_DAYS_MON_FIRST = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"] as const;
const FULL_DAYS_SUN_FIRST = [
  "Minggu",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
] as const;

function parseYmd(localDate: string): [number, number, number] {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!match) {
    throw new Error(`Invalid localDate: ${localDate}`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function formatYmd(year: number, month1To12: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month1To12).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function addDaysToLocalDate(localDate: string, days: number): string {
  const [y, m, d] = parseYmd(localDate);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function addMonthsYm(year: number, month1To12: number, deltaMonths: number): [number, number] {
  const totalMonths = year * 12 + (month1To12 - 1) + deltaMonths;
  const nextY = Math.floor(totalMonths / 12);
  const nextM = (totalMonths % 12) + 1;
  return [nextY, nextM];
}

export function resolvePaydayStartDate(year: number, month1To12: number, payday: number): string {
  const safeDay = Math.min(Math.max(1, Math.trunc(payday)), daysInMonth(year, month1To12));
  return formatYmd(year, month1To12, safeDay);
}

export function formatShortDateId(localDate: string): string {
  const [y, m, d] = parseYmd(localDate);
  const monthLabel = SHORT_MONTHS_ID[m - 1] ?? "";
  return `${String(d)} ${monthLabel} ${String(y)}`;
}

export function formatWeekdayShortDateId(localDate: string): string {
  const [y, m, d] = parseYmd(localDate);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const weekday = FULL_DAYS_SUN_FIRST[dow] ?? "";
  const monthLabel = SHORT_MONTHS_ID[m - 1] ?? "";
  return `${weekday}, ${String(d)} ${monthLabel}`;
}

export function formatCompactPeriodSpan(startDate: string, endDate: string): string {
  const [sy, sm, sd] = parseYmd(startDate);
  const [ey, em, ed] = parseYmd(endDate);
  const sMon = SHORT_MONTHS_ID[sm - 1] ?? "";
  const eMon = SHORT_MONTHS_ID[em - 1] ?? "";
  if (sy === ey && sm === em) {
    return `${String(sd)}–${String(ed)} ${eMon} ${String(ey)}`;
  }
  if (sy === ey) {
    return `${String(sd)} ${sMon} – ${String(ed)} ${eMon} ${String(ey)}`;
  }
  return `${String(sd)} ${sMon} ${String(sy)} – ${String(ed)} ${eMon} ${String(ey)}`;
}

export function getPeriodRange(
  anchorDate: string,
  granularity: PeriodGranularity,
  mode: PeriodMode = "calendar",
  payday: number | null = null,
): PeriodRange {
  const [y, m, d] = parseYmd(anchorDate);

  if (granularity === "daily") {
    return {
      startDate: anchorDate,
      endDate: anchorDate,
      label: formatWeekdayShortDateId(anchorDate),
      granularity: "daily",
      mode,
    };
  }

  if (granularity === "weekly") {
    const utcDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const diffToMonday = utcDow === 0 ? -6 : 1 - utcDow;
    const startDate = addDaysToLocalDate(anchorDate, diffToMonday);
    const endDate = addDaysToLocalDate(startDate, 6);
    return {
      startDate,
      endDate,
      label: formatCompactPeriodSpan(startDate, endDate),
      granularity: "weekly",
      mode,
    };
  }

  if (mode === "payday" && payday !== null && payday >= 1 && payday <= 31) {
    const currentMonthStart = resolvePaydayStartDate(y, m, payday);
    let startDate: string;
    let endDate: string;

    if (anchorDate >= currentMonthStart) {
      startDate = currentMonthStart;
      const [ny, nm] = addMonthsYm(y, m, 1);
      const nextMonthStart = resolvePaydayStartDate(ny, nm, payday);
      endDate = addDaysToLocalDate(nextMonthStart, -1);
    } else {
      const [py, pm] = addMonthsYm(y, m, -1);
      startDate = resolvePaydayStartDate(py, pm, payday);
      endDate = addDaysToLocalDate(currentMonthStart, -1);
    }

    return {
      startDate,
      endDate,
      label: formatCompactPeriodSpan(startDate, endDate),
      granularity: "monthly",
      mode: "payday",
    };
  }

  const startDate = formatYmd(y, m, 1);
  const endDate = formatYmd(y, m, daysInMonth(y, m));
  const fullMonth = FULL_MONTHS_ID[m - 1] ?? "";
  return {
    startDate,
    endDate,
    label: `${fullMonth} ${String(y)}`,
    granularity: "monthly",
    mode: "calendar",
  };
}

export function shiftPeriodAnchor(
  currentRange: PeriodRange,
  granularity: PeriodGranularity,
  mode: PeriodMode,
  payday: number | null,
  delta: -1 | 1,
): string {
  if (granularity === "daily") {
    return addDaysToLocalDate(currentRange.startDate, delta);
  }
  if (granularity === "weekly") {
    return addDaysToLocalDate(currentRange.startDate, delta * 7);
  }

  const [sy, sm] = parseYmd(currentRange.startDate);
  const [ny, nm] = addMonthsYm(sy, sm, delta);
  if (mode === "payday" && payday !== null && payday >= 1 && payday <= 31) {
    return resolvePaydayStartDate(ny, nm, payday);
  }
  return formatYmd(ny, nm, 1);
}

export function listMonthsCoveringRange(startDate: string, endDate: string): string[] {
  const [sy, sm] = parseYmd(startDate);
  const [ey, em] = parseYmd(endDate);
  const months: string[] = [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    months.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`);
    const next = addMonthsYm(y, m, 1);
    y = next[0];
    m = next[1];
  }
  return months;
}

function calcChangePct(current: number, previous: number): number | null {
  if (previous <= 0) {
    return current > 0 ? 100 : null;
  }
  return Math.round(((current - previous) / previous) * 100);
}

export function computeRecapMetrics<T extends RecapTxInput>(
  currentTransactions: readonly T[],
  previousTransactions: readonly RecapTxInput[],
  range: PeriodRange,
): RecapMetrics<T> {
  let income = 0;
  let expense = 0;
  const catTotals = new Map<string, number>();
  const dayMap = new Map<string, { income: number; expense: number; txs: T[] }>();

  for (const tx of currentTransactions) {
    if (tx.deleted !== 0) continue;
    if (tx.localDate < range.startDate || tx.localDate > range.endDate) continue;

    let bucket = dayMap.get(tx.localDate);
    if (!bucket) {
      bucket = { income: 0, expense: 0, txs: [] };
      dayMap.set(tx.localDate, bucket);
    }
    bucket.txs.push(tx);

    if (tx.type === "income") {
      income += tx.amount;
      bucket.income += tx.amount;
    } else if (tx.type === "expense") {
      expense += tx.amount;
      bucket.expense += tx.amount;
      if (tx.categoryId) {
        catTotals.set(tx.categoryId, (catTotals.get(tx.categoryId) ?? 0) + tx.amount);
      }
    }
  }

  let prevIncome = 0;
  let prevExpense = 0;
  for (const tx of previousTransactions) {
    if (tx.deleted !== 0) continue;
    if (tx.type === "income") prevIncome += tx.amount;
    else if (tx.type === "expense") prevExpense += tx.amount;
  }

  const categoryBreakdown: CategoryBreakdownItem[] = Array.from(catTotals.entries())
    .map(([categoryId, amount]) => ({
      categoryId,
      amount,
      sharePct: expense > 0 ? Math.round((amount / expense) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  const dayBuckets: DayBucketSummary[] = [];
  if (range.granularity === "weekly") {
    for (let i = 0; i < 7; i += 1) {
      const dateStr = addDaysToLocalDate(range.startDate, i);
      const bucket = dayMap.get(dateStr);
      dayBuckets.push({
        localDate: dateStr,
        shortLabel: SHORT_DAYS_MON_FIRST[i] ?? "",
        income: bucket?.income ?? 0,
        expense: bucket?.expense ?? 0,
      });
    }
  }

  const dayGroups: DayTransactionGroup<T>[] = Array.from(dayMap.entries())
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([localDate, bucket]) => ({
      localDate,
      income: bucket.income,
      expense: bucket.expense,
      transactions: [...bucket.txs].sort((a, b) => b.occurredAt - a.occurredAt),
    }));

  const activeCount = dayGroups.reduce((acc, g) => acc + g.transactions.length, 0);

  return {
    income,
    expense,
    net: income - expense,
    txCount: activeCount,
    prevIncome,
    prevExpense,
    expenseChangePct: calcChangePct(expense, prevExpense),
    incomeChangePct: calcChangePct(income, prevIncome),
    categoryBreakdown,
    dayBuckets,
    dayGroups,
  };
}

export function getTodayWibDate(nowMs: number = Date.now()): string {
  const z = new TZDate(nowMs, APP_TIMEZONE);
  return toLocalDateWib(z.getTime());
}
