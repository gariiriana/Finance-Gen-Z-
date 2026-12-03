import {
  buildExportFileName,
  buildExportReportData,
  cutoffLocalDateMonthsAgo,
  formatShortDateId,
  getBudgetPeriodKey,
  getPeriodRange,
  getTodayWibDate,
  listMonthsCoveringRange,
  shiftPeriodAnchor,
  validateExportCustomRange,
  type ExportTransactionInput,
} from "@fgzm/shared";
import { Download, FileSpreadsheet, FileText, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import {
  AppShell,
  Button,
  Input,
  MoneyText,
  ProgressBar,
  StatusNotice,
} from "../../components/ui/index.js";
import { ContextualTipBanner } from "../tutorial/ContextualTipBanner.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalTransactionRow } from "../../sync/db.js";
import { ensureMonthsLoaded, useSyncStore } from "../../sync/engine.js";
import {
  useLocalBudgets,
  useLocalCategories,
  useLocalTransactions,
  useLocalWallets,
} from "../../sync/useSyncData.js";
import { useAuth } from "../auth/AuthProvider.js";
import { parseBudgetPositions } from "../budgets/budgetThreshold.js";
import {
  generateCsvBlob,
  generateDocxBlob,
  generatePdfBlob,
  generateXlsxBlob,
  triggerBrowserDownload,
} from "./exportGenerators.js";
import { fetchExportReceipts, type FetchedReceiptBinary } from "./fetchExportReceipts.js";

type PeriodPreset = "thisMonth" | "lastMonth" | "payday" | "custom";
type ExportFormat = "pdf" | "docx" | "csv" | "xlsx";

export interface ExportPageProps {
  theme: "light" | "dark";
  onOpenAdd: () => void;
  onLongPressAdd?: () => void;
}

function parseReceiptIds(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function toExportTx(row: LocalTransactionRow): ExportTransactionInput {
  return {
    id: row.id,
    type: row.type,
    amount: row.amount,
    walletId: row.walletId,
    toWalletId: row.toWalletId,
    categoryId: row.categoryId,
    note: row.note,
    merchant: row.merchant,
    occurredAt: row.occurredAt,
    localDate: row.localDate,
    receiptIds: parseReceiptIds(row.receiptIds),
    deleted: row.deleted,
  };
}

export function ExportPage({ theme, onOpenAdd, onLongPressAdd }: ExportPageProps) {
  const { me, getIdToken } = useAuth();
  const userId = me?.id;
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const [searchParams] = useSearchParams();

  const initialFrom = searchParams.get("from");
  const initialTo = searchParams.get("to");
  const hasValidQueryRange = Boolean(
    initialFrom && initialTo && validateExportCustomRange(initialFrom, initialTo).ok,
  );

  const [todayDate] = useState<string>(() => getTodayWibDate());
  const [preset, setPreset] = useState<PeriodPreset>(() =>
    hasValidQueryRange ? "custom" : "thisMonth",
  );
  const [customFrom, setCustomFrom] = useState<string>(() =>
    hasValidQueryRange && initialFrom ? initialFrom : `${todayDate.slice(0, 7)}-01`,
  );
  const [customTo, setCustomTo] = useState<string>(() =>
    hasValidQueryRange && initialTo ? initialTo : todayDate,
  );
  const [walletFilter, setWalletFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [includeReceipts, setIncludeReceipts] = useState<boolean>(true);

  const [runningFormat, setRunningFormat] = useState<ExportFormat | null>(null);
  const [photoProgress, setPhotoProgress] = useState<{ done: number; total: number } | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: "neutral" | "warn" | "danger";
    message: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const { wallets } = useLocalWallets(userId, true);
  const { categories } = useLocalCategories(userId);
  const { transactions } = useLocalTransactions(userId);
  const { budgets } = useLocalBudgets(userId);

  const resolvedPeriod = useMemo(() => {
    const payday = me?.payday ?? null;
    if (preset === "lastMonth") {
      const thisRange = getPeriodRange(todayDate, "monthly", "calendar", null);
      const prevAnchor = shiftPeriodAnchor(thisRange, "monthly", "calendar", null, -1);
      const range = getPeriodRange(prevAnchor, "monthly", "calendar", null);
      return {
        startDate: range.startDate,
        endDate: range.endDate,
        label: range.label,
        slug: range.startDate.slice(0, 7),
        budgetKey: getBudgetPeriodKey("calendar", range.startDate),
      };
    }
    if (preset === "payday" && payday) {
      const range = getPeriodRange(todayDate, "monthly", "payday", payday);
      return {
        startDate: range.startDate,
        endDate: range.endDate,
        label: range.label,
        slug: range.startDate.slice(0, 7),
        budgetKey: getBudgetPeriodKey("payday", range.startDate),
      };
    }
    if (preset === "custom") {
      return {
        startDate: customFrom,
        endDate: customTo,
        label:
          customFrom && customTo
            ? `${formatShortDateId(customFrom)} – ${formatShortDateId(customTo)}`
            : "Rentang custom",
        slug: `${customFrom}_${customTo}`,
        budgetKey: customFrom.slice(0, 7),
      };
    }
    const range = getPeriodRange(todayDate, "monthly", "calendar", null);
    return {
      startDate: range.startDate,
      endDate: range.endDate,
      label: range.label,
      slug: range.startDate.slice(0, 7),
      budgetKey: getBudgetPeriodKey("calendar", range.startDate),
    };
  }, [preset, todayDate, me?.payday, customFrom, customTo]);

  const customValidation = useMemo(() => {
    if (preset !== "custom") return { ok: true as const };
    return validateExportCustomRange(customFrom, customTo);
  }, [preset, customFrom, customTo]);

  useEffect(() => {
    if (!userId || !customValidation.ok) return;
    const cutoff = cutoffLocalDateMonthsAgo(3);
    if (resolvedPeriod.startDate >= cutoff) return;
    const months = listMonthsCoveringRange(resolvedPeriod.startDate, resolvedPeriod.endDate);
    if (months.length > 0 && months.length <= 13) {
      void ensureMonthsLoaded(userId, months, getIdToken);
    }
  }, [userId, customValidation.ok, resolvedPeriod.startDate, resolvedPeriod.endDate, getIdToken]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const reportData = useMemo(() => {
    if (!customValidation.ok) return null;
    const matchedBudget = budgets.find(
      (b) => b.period === resolvedPeriod.budgetKey && b.deleted === 0,
    );
    return buildExportReportData({
      userName: me?.displayName ?? "Pengguna",
      handle: me?.handle ?? null,
      createdAtLabel: formatShortDateId(todayDate),
      periodLabel: resolvedPeriod.label,
      filePeriodSlug: resolvedPeriod.slug,
      startDate: resolvedPeriod.startDate,
      endDate: resolvedPeriod.endDate,
      wallets,
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind === "income" ? "income" : "expense",
        color: c.color,
      })),
      allTransactions: transactions.map(toExportTx),
      budget: matchedBudget
        ? {
            period: matchedBudget.period,
            totalAmount: matchedBudget.totalAmount,
            basis: matchedBudget.basis === "income" ? "income" : "manual",
            positions: parseBudgetPositions(matchedBudget.pos),
          }
        : null,
      walletIdFilter: walletFilter,
      categoryIdFilter: categoryFilter,
    });
  }, [
    customValidation.ok,
    budgets,
    resolvedPeriod,
    me?.displayName,
    me?.handle,
    todayDate,
    wallets,
    categories,
    transactions,
    walletFilter,
    categoryFilter,
  ]);

  async function handleExport(fmt: ExportFormat): Promise<void> {
    if (!reportData || runningFormat !== null) return;
    setFeedback(null);

    const controller = new AbortController();
    abortRef.current = controller;
    setRunningFormat(fmt);
    setPhotoProgress(null);

    try {
      let receiptsMap: Map<string, FetchedReceiptBinary> = new Map();
      const needsReceipts =
        includeReceipts &&
        (fmt === "pdf" || fmt === "docx") &&
        reportData.receiptAttachments.length > 0;

      if (needsReceipts) {
        receiptsMap = await fetchExportReceipts({
          attachments: reportData.receiptAttachments,
          getToken: getIdToken,
          signal: controller.signal,
          onProgress: (done, total) => {
            setPhotoProgress({ done, total });
          },
        });
      }

      if (controller.signal.aborted) {
        throw new DOMException("Ekspor dibatalkan.", "AbortError");
      }

      setPhotoProgress(null);
      const fileName = buildExportFileName(reportData.filePeriodSlug, fmt);
      const blob =
        fmt === "pdf"
          ? await generatePdfBlob(reportData, receiptsMap)
          : fmt === "docx"
            ? await generateDocxBlob(reportData, receiptsMap)
            : fmt === "xlsx"
              ? await generateXlsxBlob(reportData)
              : generateCsvBlob(reportData);

      triggerBrowserDownload(blob, fileName);
      setFeedback({ tone: "neutral", message: ID_TEXT.export.downloadSuccess(fileName) });
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setFeedback({ tone: "warn", message: ID_TEXT.export.cancelledNotice });
      } else {
        setFeedback({
          tone: "danger",
          message: err instanceof Error ? err.message : ID_TEXT.apiError,
        });
      }
    } finally {
      abortRef.current = null;
      setRunningFormat(null);
      setPhotoProgress(null);
    }
  }

  return (
    <AppShell
      title={ID_TEXT.export.pageTitle}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
      {...(onLongPressAdd ? { onAddLongPress: onLongPressAdd } : {})}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        {userId ? <ContextualTipBanner userId={userId} section="export" /> : null}
        <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
          {ID_TEXT.export.pageSubtitle}
        </p>

        {feedback ? <StatusNotice tone={feedback.tone} message={feedback.message} /> : null}

        <section
          style={{
            padding: "16px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
            display: "flex",
            flexDirection: "column",
            gap: "12px",
          }}
        >
          <span style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
            {ID_TEXT.export.periodPresetLabel}
          </span>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {(
              [
                { id: "thisMonth", label: ID_TEXT.export.presetThisMonth, show: true },
                { id: "lastMonth", label: ID_TEXT.export.presetLastMonth, show: true },
                { id: "payday", label: ID_TEXT.export.presetPayday, show: Boolean(me?.payday) },
                { id: "custom", label: ID_TEXT.export.presetCustom, show: true },
              ] as const
            )
              .filter((item) => item.show)
              .map((item) => {
                const selected = preset === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={selected}
                    disabled={runningFormat !== null}
                    onClick={() => {
                      setPreset(item.id);
                      setFeedback(null);
                    }}
                    style={{
                      minHeight: "var(--touch-min)",
                      padding: "0 12px",
                      borderRadius: "var(--radius)",
                      border: selected ? "1.5px solid var(--brand)" : "1px solid var(--border)",
                      backgroundColor: selected ? "var(--brand-soft)" : "var(--bg)",
                      color: selected ? "var(--brand)" : "var(--text)",
                      fontSize: "var(--text-sm)",
                      fontWeight: selected ? 600 : 500,
                      cursor: "pointer",
                    }}
                  >
                    {item.label}
                  </button>
                );
              })}
          </div>

          {preset === "custom" ? (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
                gap: "10px",
              }}
            >
              <Input
                type="date"
                label={ID_TEXT.export.fromDateLabel}
                value={customFrom}
                onChange={(e) => {
                  setCustomFrom(e.target.value);
                }}
              />
              <Input
                type="date"
                label={ID_TEXT.export.toDateLabel}
                value={customTo}
                onChange={(e) => {
                  setCustomTo(e.target.value);
                }}
              />
            </div>
          ) : null}

          {!customValidation.ok ? (
            <StatusNotice tone="danger" message={customValidation.message} />
          ) : null}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "10px",
            }}
          >
            <label style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
              <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
                {ID_TEXT.export.walletFilterLabel}
              </span>
              <select
                aria-label={ID_TEXT.export.walletFilterLabel}
                value={walletFilter}
                onChange={(e) => {
                  setWalletFilter(e.target.value);
                }}
                style={{
                  width: "100%",
                  minWidth: 0,
                  minHeight: "var(--touch-min)",
                  padding: "0 10px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--bg)",
                  color: "var(--text)",
                }}
              >
                <option value="all">{ID_TEXT.export.allWallets}</option>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>

            <label style={{ display: "flex", flexDirection: "column", gap: "6px", minWidth: 0 }}>
              <span style={{ fontSize: "var(--text-sm)", fontWeight: 500 }}>
                {ID_TEXT.export.categoryFilterLabel}
              </span>
              <select
                aria-label={ID_TEXT.export.categoryFilterLabel}
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                }}
                style={{
                  width: "100%",
                  minWidth: 0,
                  minHeight: "var(--touch-min)",
                  padding: "0 10px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--bg)",
                  color: "var(--text)",
                }}
              >
                <option value="all">{ID_TEXT.export.allCategories}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label
            style={{
              display: "flex",
              alignItems: "flex-start",
              gap: "10px",
              padding: "10px 12px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface-2)",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={includeReceipts}
              onChange={(e) => {
                setIncludeReceipts(e.target.checked);
              }}
              style={{
                marginTop: "3px",
                width: "18px",
                height: "18px",
                accentColor: "var(--brand)",
              }}
            />
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <span style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
                {ID_TEXT.export.includeReceiptsLabel}
              </span>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.export.includeReceiptsHint}
              </span>
            </div>
          </label>
        </section>

        {reportData ? (
          <section
            style={{
              padding: "16px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px",
                flexWrap: "wrap",
              }}
            >
              <strong style={{ fontSize: "var(--text-base)" }}>{reportData.periodLabel}</strong>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.export.previewCount(
                  reportData.summary.txCount,
                  reportData.receiptAttachments.length,
                )}
              </span>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                gap: "8px",
                paddingTop: "8px",
                borderTop: "1px solid var(--border)",
              }}
            >
              <div>
                <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>Masuk</div>
                <MoneyText
                  amount={reportData.summary.income}
                  kind="income"
                  size="sm"
                  align="left"
                />
              </div>
              <div>
                <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>Keluar</div>
                <MoneyText
                  amount={reportData.summary.expense}
                  kind="expense"
                  size="sm"
                  align="left"
                />
              </div>
              <div>
                <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>Selisih</div>
                <MoneyText
                  amount={Math.abs(reportData.summary.net)}
                  kind={reportData.summary.net >= 0 ? "income" : "expense"}
                  size="sm"
                  align="left"
                />
              </div>
            </div>
          </section>
        ) : null}

        {runningFormat !== null ? (
          <section
            style={{
              padding: "14px 16px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            {photoProgress ? (
              <ProgressBar
                label={ID_TEXT.export.fetchingPhotosProgress(
                  photoProgress.done,
                  photoProgress.total,
                )}
                allocated={Math.max(1, photoProgress.total)}
                spent={photoProgress.done}
              />
            ) : (
              <span style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
                {ID_TEXT.export.buildingFile(runningFormat.toUpperCase())}
              </span>
            )}
            <Button
              variant="secondary"
              icon={<X size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                abortRef.current?.abort();
              }}
            >
              {ID_TEXT.export.cancelExport}
            </Button>
          </section>
        ) : null}

        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
            gap: "10px",
          }}
        >
          <Button
            variant="primary"
            disabled={!reportData || runningFormat !== null}
            icon={<FileText size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              void handleExport("pdf");
            }}
          >
            {ID_TEXT.export.pdfButton}
          </Button>
          <Button
            variant="secondary"
            disabled={!reportData || runningFormat !== null}
            icon={<FileText size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              void handleExport("docx");
            }}
          >
            {ID_TEXT.export.docxButton}
          </Button>
          <Button
            variant="secondary"
            disabled={!reportData || runningFormat !== null}
            icon={<FileSpreadsheet size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              void handleExport("xlsx");
            }}
          >
            {ID_TEXT.export.xlsxButton}
          </Button>
          <Button
            variant="secondary"
            disabled={!reportData || runningFormat !== null}
            icon={<Download size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              void handleExport("csv");
            }}
          >
            {ID_TEXT.export.csvButton}
          </Button>
        </section>
      </div>
    </AppShell>
  );
}
