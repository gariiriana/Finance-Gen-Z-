import { computeBudgetRealization, type BudgetPosItem } from "./budgets.js";
import { formatRupiah } from "./money.js";
import { computeRecapMetrics, type RecapTxInput } from "./periods.js";

function parseYmdUtc(ymd: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return null;
  }
  return dt;
}

export interface ExportWalletInput {
  id: string;
  name: string;
  type: string;
  openingBalance: number;
  balance: number;
  archived: number;
}

export interface ExportCategoryInput {
  id: string;
  name: string;
  kind: "expense" | "income";
  color: string;
}

export interface ExportTransactionInput extends RecapTxInput {
  receiptIds: string[];
}

export interface ExportBudgetInput {
  period: string;
  totalAmount: number;
  basis: "manual" | "income";
  positions: readonly BudgetPosItem[];
}

export interface ExportReportInput {
  userName: string;
  handle: string | null;
  createdAtLabel: string;
  periodLabel: string;
  filePeriodSlug: string;
  startDate: string;
  endDate: string;
  wallets: readonly ExportWalletInput[];
  categories: readonly ExportCategoryInput[];
  allTransactions: readonly ExportTransactionInput[];
  budget?: ExportBudgetInput | null;
  walletIdFilter?: string;
  categoryIdFilter?: string;
}

export interface ExportTransactionRow {
  id: string;
  localDate: string;
  occurredAt: number;
  type: "expense" | "income" | "transfer";
  amount: number;
  categoryName: string;
  walletName: string;
  toWalletName: string;
  merchant: string;
  note: string;
  receiptCodes: string[];
}

export interface ExportReceiptAttachment {
  code: string;
  receiptId: string;
  localDate: string;
  merchantOrNote: string;
  amount: number;
  type: "expense" | "income" | "transfer";
}

export interface ExportCategoryBreakdownRow {
  categoryId: string;
  name: string;
  amount: number;
  shareBp: number;
  color: string;
}

export interface ExportWalletBalanceRow {
  id: string;
  name: string;
  type: string;
  endBalance: number;
}

export interface ExportBudgetRow {
  name: string;
  percentBp: number;
  allocatedAmount: number;
  spentAmount: number;
  remainingAmount: number;
  percent: number;
  status: "normal" | "warn" | "danger";
}

export interface ExportReportData {
  userName: string;
  handle: string | null;
  createdAtLabel: string;
  periodLabel: string;
  filePeriodSlug: string;
  startDate: string;
  endDate: string;
  summary: {
    income: number;
    expense: number;
    net: number;
    txCount: number;
  };
  walletBalances: ExportWalletBalanceRow[];
  categoryBreakdown: ExportCategoryBreakdownRow[];
  budgetRows: ExportBudgetRow[];
  transactions: ExportTransactionRow[];
  receiptAttachments: ExportReceiptAttachment[];
}

const MAX_EXPORT_SPAN_DAYS = 366;

export function validateExportCustomRange(
  startDate: string,
  endDate: string,
): { ok: true } | { ok: false; message: string } {
  const start = parseYmdUtc(startDate);
  const end = parseYmdUtc(endDate);
  if (!start || !end) {
    return { ok: false, message: "Format tanggal rentang ekspor tidak valid." };
  }
  if (startDate > endDate) {
    return { ok: false, message: "Tanggal mulai harus sebelum atau sama dengan tanggal akhir." };
  }
  const spanDays = Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;
  if (spanDays > MAX_EXPORT_SPAN_DAYS) {
    return { ok: false, message: "Rentang ekspor custom maksimal 12 bulan (366 hari)." };
  }
  return { ok: true };
}

export function buildExportFileName(
  filePeriodSlug: string,
  ext: "pdf" | "docx" | "csv" | "xlsx",
): string {
  const safeSlug = filePeriodSlug.replace(/[^a-zA-Z0-9_-]/g, "_");
  return `Rekap-Keuangan_${safeSlug}.${ext}`;
}

export function formatReceiptCode(indexOneBased: number): string {
  return `S-${String(indexOneBased).padStart(3, "0")}`;
}

export function computeEndOfPeriodWalletBalances(
  wallets: readonly ExportWalletInput[],
  allTransactions: readonly ExportTransactionInput[],
  endDate: string,
  walletIdFilter?: string,
): ExportWalletBalanceRow[] {
  const balanceMap = new Map<string, number>();
  for (const w of wallets) {
    balanceMap.set(w.id, w.openingBalance);
  }

  for (const tx of allTransactions) {
    if (tx.deleted !== 0 || tx.localDate > endDate) continue;
    if (tx.type === "income") {
      if (balanceMap.has(tx.walletId)) {
        balanceMap.set(tx.walletId, (balanceMap.get(tx.walletId) ?? 0) + tx.amount);
      }
    } else if (tx.type === "expense") {
      if (balanceMap.has(tx.walletId)) {
        balanceMap.set(tx.walletId, (balanceMap.get(tx.walletId) ?? 0) - tx.amount);
      }
    } else {
      if (balanceMap.has(tx.walletId)) {
        balanceMap.set(tx.walletId, (balanceMap.get(tx.walletId) ?? 0) - tx.amount);
      }
      if (tx.toWalletId && balanceMap.has(tx.toWalletId)) {
        balanceMap.set(tx.toWalletId, (balanceMap.get(tx.toWalletId) ?? 0) + tx.amount);
      }
    }
  }

  return wallets
    .filter((w) => {
      if (walletIdFilter && walletIdFilter !== "all") {
        return w.id === walletIdFilter;
      }
      return w.archived === 0;
    })
    .map((w) => ({
      id: w.id,
      name: w.name,
      type: w.type,
      endBalance: balanceMap.get(w.id) ?? w.balance,
    }));
}

export function buildExportReportData(input: ExportReportInput): ExportReportData {
  const walletMap = new Map(input.wallets.map((w) => [w.id, w]));
  const categoryMap = new Map(input.categories.map((c) => [c.id, c]));
  const walletFilter =
    input.walletIdFilter && input.walletIdFilter !== "all" ? input.walletIdFilter : null;
  const catFilter =
    input.categoryIdFilter && input.categoryIdFilter !== "all" ? input.categoryIdFilter : null;

  const filtered = input.allTransactions
    .filter((tx) => {
      if (tx.deleted !== 0) return false;
      if (tx.localDate < input.startDate || tx.localDate > input.endDate) return false;
      if (walletFilter && tx.walletId !== walletFilter && tx.toWalletId !== walletFilter) {
        return false;
      }
      if (catFilter && tx.categoryId !== catFilter) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.localDate !== b.localDate) return a.localDate.localeCompare(b.localDate);
      return a.occurredAt - b.occurredAt;
    });

  const metrics = computeRecapMetrics(filtered, [], {
    startDate: input.startDate,
    endDate: input.endDate,
    label: input.periodLabel,
    granularity: "monthly",
    mode: "calendar",
  });

  const receiptAttachments: ExportReceiptAttachment[] = [];
  const seenReceiptCode = new Map<string, string>();
  const rows: ExportTransactionRow[] = [];

  for (const tx of filtered) {
    const codes: string[] = [];
    for (const rid of tx.receiptIds) {
      let code = seenReceiptCode.get(rid);
      if (!code) {
        code = formatReceiptCode(receiptAttachments.length + 1);
        seenReceiptCode.set(rid, code);
        receiptAttachments.push({
          code,
          receiptId: rid,
          localDate: tx.localDate,
          merchantOrNote:
            tx.merchant ||
            tx.note ||
            (tx.categoryId ? (categoryMap.get(tx.categoryId)?.name ?? "Transaksi") : "Transaksi"),
          amount: tx.amount,
          type: tx.type,
        });
      }
      codes.push(code);
    }

    const catName =
      tx.type === "transfer"
        ? "Transfer"
        : ((tx.categoryId ? categoryMap.get(tx.categoryId)?.name : undefined) ?? "Tanpa kategori");

    rows.push({
      id: tx.id,
      localDate: tx.localDate,
      occurredAt: tx.occurredAt,
      type: tx.type,
      amount: tx.amount,
      categoryName: catName,
      walletName: walletMap.get(tx.walletId)?.name ?? "Dompet",
      toWalletName: tx.toWalletId ? (walletMap.get(tx.toWalletId)?.name ?? "Dompet") : "",
      merchant: tx.merchant ?? "",
      note: tx.note,
      receiptCodes: codes,
    });
  }

  const totalExpense = metrics.expense;
  const categoryBreakdown: ExportCategoryBreakdownRow[] = metrics.categoryBreakdown.map((item) => {
    const cat = item.categoryId ? categoryMap.get(item.categoryId) : undefined;
    return {
      categoryId: item.categoryId,
      name: cat?.name ?? "Lainnya",
      amount: item.amount,
      shareBp: totalExpense > 0 ? Math.round((item.amount * 10_000) / totalExpense) : 0,
      color: cat?.color ?? "#3F3532",
    };
  });

  const expenseCategories = input.categories
    .filter((c) => c.kind === "expense")
    .map((c) => ({ id: c.id, name: c.name, color: c.color }));

  const budgetRows: ExportBudgetRow[] = input.budget
    ? computeBudgetRealization({
        totalAmount: input.budget.basis === "income" ? metrics.income : input.budget.totalAmount,
        positions: [...input.budget.positions],
        transactions: filtered,
        startDate: input.startDate,
        endDate: input.endDate,
        expenseCategories,
      }).positions.map((pos) => ({
        name: pos.name,
        percentBp: pos.bp,
        allocatedAmount: pos.allocatedAmount,
        spentAmount: pos.spentAmount,
        remainingAmount: pos.remainingAmount,
        percent: pos.percent,
        status: pos.status,
      }))
    : [];

  return {
    userName: input.userName,
    handle: input.handle,
    createdAtLabel: input.createdAtLabel,
    periodLabel: input.periodLabel,
    filePeriodSlug: input.filePeriodSlug,
    startDate: input.startDate,
    endDate: input.endDate,
    summary: {
      income: metrics.income,
      expense: metrics.expense,
      net: metrics.net,
      txCount: metrics.txCount,
    },
    walletBalances: computeEndOfPeriodWalletBalances(
      input.wallets,
      input.allTransactions,
      input.endDate,
      input.walletIdFilter,
    ),
    categoryBreakdown,
    budgetRows,
    transactions: rows,
    receiptAttachments,
  };
}

function escapeCsvCell(raw: string): string {
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (safe.includes(";") || safe.includes('"') || safe.includes("\n") || safe.includes("\r")) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function formatWibTimeOnly(ts: number): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(ts));
}

export function buildExportCsvString(report: ExportReportData): string {
  const header = [
    "Tanggal",
    "Waktu (WIB)",
    "Tipe",
    "Nominal (Rp)",
    "Kategori",
    "Dompet",
    "Dompet Tujuan",
    "Toko",
    "Catatan",
    "Kode Struk",
  ].join(";");

  const typeLabel: Record<ExportTransactionRow["type"], string> = {
    expense: "Keluar",
    income: "Masuk",
    transfer: "Transfer",
  };

  const lines = report.transactions.map((row) =>
    [
      escapeCsvCell(row.localDate),
      escapeCsvCell(formatWibTimeOnly(row.occurredAt)),
      escapeCsvCell(typeLabel[row.type]),
      String(row.amount),
      escapeCsvCell(row.categoryName),
      escapeCsvCell(row.walletName),
      escapeCsvCell(row.toWalletName),
      escapeCsvCell(row.merchant),
      escapeCsvCell(row.note),
      escapeCsvCell(row.receiptCodes.join(", ")),
    ].join(";"),
  );

  return `\uFEFF${[header, ...lines].join("\r\n")}\r\n`;
}

export function formatSignedExportAmount(
  type: "expense" | "income" | "transfer",
  amount: number,
): string {
  const formatted = formatRupiah(amount);
  if (type === "expense") return `−${formatted}`;
  if (type === "income") return `+${formatted}`;
  return formatted;
}
