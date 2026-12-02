import {
  computeRecapMetrics,
  cutoffLocalDateMonthsAgo,
  formatCompactRupiah,
  formatWeekdayShortDateId,
  getPeriodRange,
  getTodayWibDate,
  listMonthsCoveringRange,
  shiftPeriodAnchor,
  type PeriodGranularity,
  type PeriodMode,
  type RecapTxInput,
} from "@fgzm/shared";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppShell,
  Button,
  EmptyState,
  MoneyText,
  Skeleton,
  StatusNotice,
} from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalReceiptIndexRow, LocalTransactionRow } from "../../sync/db.js";
import { ensureMonthsLoaded, useSyncStore } from "../../sync/engine.js";
import {
  useLocalCategories,
  useLocalTransactions,
  useLocalWallets,
} from "../../sync/useSyncData.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePartner } from "../partner/PartnerContext.js";
import { PartnerSwitcher } from "../partner/PartnerSwitcher.js";
import {
  toMemoryCategoryRows,
  toMemoryTransactionRows,
  toMemoryWalletRows,
} from "../partner/partnerViewAdapters.js";
import { ReceiptViewer } from "../receipts/ReceiptViewer.js";
import { TransactionList } from "./TransactionList.js";

type TypeFilter = "all" | "expense" | "income" | "transfer";

export interface RecordsPageProps {
  theme?: "light" | "dark";
  onOpenAdd: () => void;
  onEditTx: (tx: LocalTransactionRow) => void;
}

interface ParsedRecapRow extends RecapTxInput {
  row: LocalTransactionRow;
}

function parseReceiptIds(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

export function RecordsPage({ theme = "light", onOpenAdd, onEditTx }: RecordsPageProps) {
  const { me, getIdToken } = useAuth();
  const { state: partnerState, mode: viewMode, fetchTransactions } = usePartner();
  const userId = me?.id;
  const isPartnerView = viewMode === "partner" && Boolean(partnerState?.partner);
  const periodMode: PeriodMode = me?.settings.periodMode === "payday" ? "payday" : "calendar";
  const payday = me?.payday ?? null;

  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const lastError = useSyncStore((s) => s.lastError);
  const rejectedItems = useSyncStore((s) => s.rejectedItems);
  const dismissRejected = useSyncStore((s) => s.dismissRejected);

  const [todayDate] = useState<string>(() => getTodayWibDate());
  const [granularity, setGranularity] = useState<PeriodGranularity>("monthly");
  const [anchorDate, setAnchorDate] = useState<string>(() => getTodayWibDate());
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [walletFilter, setWalletFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [receiptOnly, setReceiptOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const { wallets: localWallets } = useLocalWallets(userId, true);
  const { categories: localCategories } = useLocalCategories(userId);
  const { transactions: localTransactions } = useLocalTransactions(userId);

  const [partnerDataState, setPartnerDataState] = useState<{
    wallets: ReturnType<typeof toMemoryWalletRows>;
    categories: ReturnType<typeof toMemoryCategoryRows>;
    transactions: ReturnType<typeof toMemoryTransactionRows>;
    nextCursor: string | null;
    hiddenWalletsCount: number;
  } | null>(null);
  const [partnerError, setPartnerError] = useState<string | null>(null);
  const [partnerReceiptViewer, setPartnerReceiptViewer] = useState<LocalReceiptIndexRow | null>(
    null,
  );

  const range = useMemo(
    () => getPeriodRange(anchorDate, granularity, periodMode, payday),
    [anchorDate, granularity, periodMode, payday],
  );

  const prevAnchor = useMemo(
    () => shiftPeriodAnchor(range, granularity, periodMode, payday, -1),
    [range, granularity, periodMode, payday],
  );

  const prevRange = useMemo(
    () => getPeriodRange(prevAnchor, granularity, periodMode, payday),
    [prevAnchor, granularity, periodMode, payday],
  );

  // Hydrate older months from server on demand if navigated past initial 3-month sync window
  useEffect(() => {
    if (!userId || isPartnerView) return;
    const cutoff = cutoffLocalDateMonthsAgo(3);
    if (range.startDate >= cutoff && prevRange.startDate >= cutoff) return;
    const months = Array.from(
      new Set([
        ...listMonthsCoveringRange(range.startDate, range.endDate),
        ...listMonthsCoveringRange(prevRange.startDate, prevRange.endDate),
      ]),
    );
    void ensureMonthsLoaded(userId, months, getIdToken);
  }, [
    userId,
    isPartnerView,
    range.startDate,
    range.endDate,
    prevRange.startDate,
    prevRange.endDate,
    getIdToken,
  ]);

  useEffect(() => {
    if (!isPartnerView) return;
    let cancelled = false;
    void Promise.all([
      fetchTransactions({ from: range.startDate, to: range.endDate, limit: 100 }),
      fetchTransactions({ from: prevRange.startDate, to: prevRange.endDate, limit: 100 }),
    ])
      .then(([curRes, prevRes]) => {
        if (cancelled) return;
        const pId = curRes.partner.id;
        const seen = new Set<string>();
        const merged = [...curRes.transactions, ...prevRes.transactions].filter((t) => {
          if (seen.has(t.id)) return false;
          seen.add(t.id);
          return true;
        });
        setPartnerError(null);
        setPartnerDataState({
          wallets: toMemoryWalletRows(pId, curRes.wallets),
          categories: toMemoryCategoryRows(pId, curRes.categories),
          transactions: toMemoryTransactionRows(pId, merged),
          nextCursor: curRes.nextCursor,
          hiddenWalletsCount: curRes.hiddenWalletsCount,
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setPartnerError(
          err instanceof Error && err.message === "OFFLINE"
            ? ID_TEXT.partner.offlineNotice
            : err instanceof Error
              ? err.message
              : ID_TEXT.apiError,
        );
      });
    return () => {
      cancelled = true;
    };
  }, [
    isPartnerView,
    fetchTransactions,
    range.startDate,
    range.endDate,
    prevRange.startDate,
    prevRange.endDate,
  ]);

  const partnerData = isPartnerView ? partnerDataState : null;
  const partnerLoading = isPartnerView && partnerData === null && partnerError === null;
  const wallets = useMemo(
    () => (isPartnerView ? (partnerData?.wallets ?? []) : localWallets),
    [isPartnerView, partnerData, localWallets],
  );
  const categories = useMemo(
    () => (isPartnerView ? (partnerData?.categories ?? []) : localCategories),
    [isPartnerView, partnerData, localCategories],
  );
  const transactions = useMemo(
    () => (isPartnerView ? (partnerData?.transactions ?? []) : localTransactions),
    [isPartnerView, partnerData, localTransactions],
  );

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const parsedTxs = useMemo<ParsedRecapRow[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions
      .map((row) => ({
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
        row,
      }))
      .filter((tx) => {
        if (typeFilter !== "all" && tx.type !== typeFilter) return false;
        if (
          walletFilter !== "all" &&
          tx.walletId !== walletFilter &&
          tx.toWalletId !== walletFilter
        ) {
          return false;
        }
        if (categoryFilter !== "all" && tx.categoryId !== categoryFilter) return false;
        if (receiptOnly && tx.receiptIds.length === 0) return false;
        if (q.length > 0) {
          const haystack = `${tx.note} ${tx.merchant ?? ""}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      });
  }, [transactions, typeFilter, walletFilter, categoryFilter, receiptOnly, searchQuery]);

  const currentRangeTxs = useMemo(
    () => parsedTxs.filter((t) => t.localDate >= range.startDate && t.localDate <= range.endDate),
    [parsedTxs, range.startDate, range.endDate],
  );

  const prevRangeTxs = useMemo(
    () =>
      parsedTxs.filter(
        (t) => t.localDate >= prevRange.startDate && t.localDate <= prevRange.endDate,
      ),
    [parsedTxs, prevRange.startDate, prevRange.endDate],
  );

  const metrics = useMemo(
    () => computeRecapMetrics(currentRangeTxs, prevRangeTxs, range),
    [currentRangeTxs, prevRangeTxs, range],
  );

  const hasActiveFilter =
    typeFilter !== "all" ||
    walletFilter !== "all" ||
    categoryFilter !== "all" ||
    receiptOnly ||
    searchQuery.trim().length > 0;

  const granularities: { id: PeriodGranularity; label: string }[] = [
    { id: "daily", label: ID_TEXT.recap.granularity.daily },
    { id: "weekly", label: ID_TEXT.recap.granularity.weekly },
    { id: "monthly", label: ID_TEXT.recap.granularity.monthly },
  ];

  const typeFilters: { id: TypeFilter; label: string }[] = [
    { id: "all", label: ID_TEXT.tx.filterAll },
    { id: "expense", label: ID_TEXT.tx.types.expense },
    { id: "income", label: ID_TEXT.tx.types.income },
    { id: "transfer", label: ID_TEXT.tx.types.transfer },
  ];

  function handleStepPeriod(delta: -1 | 1): void {
    setAnchorDate(shiftPeriodAnchor(range, granularity, periodMode, payday, delta));
  }

  const maxWeeklyExpense = Math.max(1, ...metrics.dayBuckets.map((d) => d.expense));
  const maxCategoryExpense = Math.max(1, ...metrics.categoryBreakdown.map((c) => c.amount));

  return (
    <AppShell
      title={
        isPartnerView && partnerState?.partner
          ? `${ID_TEXT.tx.listTitle} · ${partnerState.partner.displayName}`
          : ID_TEXT.tx.listTitle
      }
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      {...(!isPartnerView ? { onAddClick: onOpenAdd } : {})}
    >
      <div
        onTouchStart={(e) => {
          const touch = e.changedTouches[0];
          if (touch) {
            touchStartRef.current = { x: touch.clientX, y: touch.clientY };
          }
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          const touch = e.changedTouches[0];
          if (!start || !touch) return;
          const dx = touch.clientX - start.x;
          const dy = touch.clientY - start.y;
          if (Math.abs(dx) > 56 && Math.abs(dy) < 40) {
            handleStepPeriod(dx > 0 ? -1 : 1);
          }
        }}
        style={{ display: "flex", flexDirection: "column", gap: "14px" }}
      >
        <PartnerSwitcher />

        {isPartnerView && partnerError ? (
          <StatusNotice tone="danger" message={partnerError} />
        ) : null}

        {partnerLoading ? <Skeleton rows={4} /> : null}

        {!isPartnerView && rejectedItems.length > 0 ? (
          <StatusNotice
            tone="danger"
            message={ID_TEXT.sync.rejectedBanner(rejectedItems[0]?.message ?? "")}
            action={
              <button
                type="button"
                onClick={dismissRejected}
                style={{
                  minHeight: "var(--touch-min)",
                  padding: "0 10px",
                  border: "1px solid var(--border)",
                  borderRadius: "var(--radius-sm)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                  cursor: "pointer",
                }}
              >
                {ID_TEXT.common.close}
              </button>
            }
          />
        ) : null}

        {lastError ? (
          <StatusNotice tone="warn" message={ID_TEXT.sync.syncErrorBanner(lastError)} />
        ) : null}

        {/* Segmented Harian | Mingguan | Bulanan */}
        <div
          role="tablist"
          aria-label="Rentang rekap"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            gap: "6px",
            padding: "4px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface-2)",
          }}
        >
          {granularities.map((g) => {
            const active = granularity === g.id;
            return (
              <button
                key={g.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setGranularity(g.id);
                }}
                style={{
                  minHeight: "var(--touch-min)",
                  borderRadius: "var(--radius-sm)",
                  border: active ? "1px solid var(--border)" : "1px solid transparent",
                  backgroundColor: active ? "var(--surface)" : "transparent",
                  color: active ? "var(--brand)" : "var(--text-2)",
                  fontSize: "var(--text-sm)",
                  fontWeight: active ? 600 : 500,
                  cursor: "pointer",
                }}
              >
                {g.label}
              </button>
            );
          })}
        </div>

        {/* Period Navigator (< label >) */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            padding: "6px 8px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface)",
          }}
        >
          <button
            type="button"
            aria-label={ID_TEXT.recap.prevPeriodAria}
            onClick={() => {
              handleStepPeriod(-1);
            }}
            style={{
              minWidth: "var(--touch-min)",
              minHeight: "var(--touch-min)",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface-2)",
              color: "var(--text)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <ChevronLeft size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setAnchorDate(todayDate);
            }}
            style={{
              minHeight: "var(--touch-min)",
              border: 0,
              background: "transparent",
              color: "var(--text)",
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
              padding: "0 8px",
            }}
          >
            <span style={{ fontSize: "var(--text-base)", fontWeight: 600 }}>{range.label}</span>
            {granularity === "monthly" ? (
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {periodMode === "payday" && payday
                  ? ID_TEXT.recap.periodModePayday(payday)
                  : ID_TEXT.recap.periodModeCalendar}
              </span>
            ) : null}
          </button>

          <button
            type="button"
            aria-label={ID_TEXT.recap.nextPeriodAria}
            onClick={() => {
              handleStepPeriod(1);
            }}
            style={{
              minWidth: "var(--touch-min)",
              minHeight: "var(--touch-min)",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface-2)",
              color: "var(--text)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        {/* Summary Totals Card */}
        <div
          style={{
            padding: "14px",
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
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: "10px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.home.incomeLabel}
              </span>
              <MoneyText amount={metrics.income} kind="income" size="md" align="left" />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.home.expenseLabel}
              </span>
              <MoneyText amount={metrics.expense} kind="expense" size="md" align="left" />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.recap.netLabel}
              </span>
              <MoneyText
                amount={Math.abs(metrics.net)}
                kind={metrics.net > 0 ? "income" : metrics.net < 0 ? "expense" : "neutral"}
                size="md"
                align="left"
              />
            </div>
          </div>

          {granularity === "monthly" && metrics.expenseChangePct !== null ? (
            <div
              style={{
                paddingTop: "8px",
                borderTop: "1px solid var(--border)",
                fontSize: "var(--text-xs)",
                color: "var(--text-2)",
              }}
            >
              {metrics.expenseChangePct >= 0
                ? ID_TEXT.recap.compareExpenseUp(metrics.expenseChangePct)
                : ID_TEXT.recap.compareExpenseDown(metrics.expenseChangePct)}
            </div>
          ) : null}
        </div>

        {/* Search & Filters */}
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
            <Search
              size={16}
              strokeWidth={1.75}
              aria-hidden="true"
              style={{
                position: "absolute",
                left: "12px",
                color: "var(--text-3)",
                pointerEvents: "none",
              }}
            />
            <input
              type="search"
              aria-label={ID_TEXT.recap.searchLabel}
              placeholder={ID_TEXT.recap.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
              }}
              style={{
                width: "100%",
                minHeight: "var(--touch-min)",
                padding: "0 12px 0 36px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                fontSize: "var(--text-base)",
              }}
            />
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {typeFilters.map((f) => {
              const active = typeFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setTypeFilter(f.id);
                  }}
                  style={{
                    minHeight: "var(--touch-min)",
                    padding: "0 12px",
                    borderRadius: "var(--radius)",
                    border: active ? "1px solid var(--brand)" : "1px solid var(--border)",
                    backgroundColor: active ? "var(--brand-soft)" : "var(--surface)",
                    color: active ? "var(--brand)" : "var(--text)",
                    fontSize: "var(--text-sm)",
                    fontWeight: active ? 600 : 500,
                    cursor: "pointer",
                  }}
                >
                  {f.label}
                </button>
              );
            })}

            <label
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 12px",
                borderRadius: "var(--radius)",
                border: receiptOnly ? "1px solid var(--brand)" : "1px solid var(--border)",
                backgroundColor: receiptOnly ? "var(--brand-soft)" : "var(--surface)",
                color: receiptOnly ? "var(--brand)" : "var(--text)",
                fontSize: "var(--text-sm)",
                fontWeight: receiptOnly ? 600 : 500,
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={receiptOnly}
                onChange={(e) => {
                  setReceiptOnly(e.target.checked);
                }}
                style={{ width: "16px", height: "16px" }}
              />
              <span>{ID_TEXT.recap.hasReceiptFilter}</span>
            </label>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: "8px",
            }}
          >
            <select
              aria-label={ID_TEXT.recap.allWallets}
              value={walletFilter}
              onChange={(e) => {
                setWalletFilter(e.target.value);
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                fontSize: "var(--text-sm)",
              }}
            >
              <option value="all">{ID_TEXT.recap.allWallets}</option>
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>

            <select
              aria-label={ID_TEXT.recap.allCategories}
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                fontSize: "var(--text-sm)",
              }}
            >
              <option value="all">{ID_TEXT.recap.allCategories}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Weekly 7-Day Bar Chart (Mon - Sun) */}
        {granularity === "weekly" ? (
          <section
            style={{
              padding: "14px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "var(--text-sm)", fontWeight: 600 }}>
              {ID_TEXT.recap.weeklyChartTitle}
            </h2>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
                gap: "8px",
                alignItems: "end",
                height: "120px",
              }}
            >
              {metrics.dayBuckets.map((bucket) => {
                const heightPct =
                  bucket.expense > 0
                    ? Math.max(8, Math.round((bucket.expense / maxWeeklyExpense) * 100))
                    : 4;
                return (
                  <div
                    key={bucket.localDate}
                    style={{
                      height: "100%",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "flex-end",
                      gap: "4px",
                    }}
                  >
                    <span
                      className="tabular-nums"
                      style={{ fontSize: "11px", color: "var(--text-2)" }}
                    >
                      {bucket.expense > 0
                        ? formatCompactRupiah(bucket.expense).replace(/^Rp/, "")
                        : ""}
                    </span>
                    <div
                      aria-label={`${bucket.shortLabel}: Rp${String(bucket.expense)}`}
                      style={{
                        width: "100%",
                        maxWidth: "28px",
                        height: `${String(heightPct)}%`,
                        borderRadius: "var(--radius-sm)",
                        backgroundColor: bucket.expense > 0 ? "var(--bar)" : "var(--surface-2)",
                        border: bucket.expense === 0 ? "1px solid var(--border)" : "none",
                      }}
                    />
                    <span
                      style={{
                        fontSize: "var(--text-xs)",
                        color: "var(--text-2)",
                        fontWeight: 500,
                      }}
                    >
                      {bucket.shortLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        ) : null}

        {/* Monthly Sorted Horizontal Category Breakdown (never pie) */}
        {granularity === "monthly" ? (
          <section
            style={{
              padding: "14px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "var(--text-sm)", fontWeight: 600 }}>
              {ID_TEXT.recap.categoryChartTitle}
            </h2>
            {metrics.categoryBreakdown.length === 0 ? (
              <p style={{ margin: 0, fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
                {ID_TEXT.recap.categoryEmpty}
              </p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                {metrics.categoryBreakdown.map((item) => {
                  const cat = categoryMap.get(item.categoryId);
                  const barWidth = Math.max(
                    4,
                    Math.round((item.amount / maxCategoryExpense) * 100),
                  );
                  return (
                    <div
                      key={item.categoryId}
                      style={{ display: "flex", flexDirection: "column", gap: "4px" }}
                    >
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: "8px",
                        }}
                      >
                        <div
                          style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}
                        >
                          <span
                            aria-hidden="true"
                            style={{
                              width: "10px",
                              height: "10px",
                              borderRadius: "50%",
                              backgroundColor: cat?.color ?? "var(--bar)",
                              flexShrink: 0,
                            }}
                          />
                          <span
                            style={{
                              fontSize: "var(--text-sm)",
                              fontWeight: 500,
                              color: "var(--text)",
                            }}
                          >
                            {cat?.name ?? ID_TEXT.tx.types.expense}
                          </span>
                          <span
                            className="tabular-nums"
                            style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}
                          >
                            {String(item.sharePct)}%
                          </span>
                        </div>
                        <MoneyText amount={item.amount} kind="expense" size="sm" />
                      </div>
                      <div
                        style={{
                          width: "100%",
                          height: "8px",
                          borderRadius: "999px",
                          backgroundColor: "var(--surface-2)",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${String(barWidth)}%`,
                            height: "100%",
                            borderRadius: "999px",
                            backgroundColor: cat?.color ?? "var(--bar)",
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : null}

        {/* Daily Transaction Groups with Daily Subtotals */}
        {metrics.dayGroups.length === 0 ? (
          isPartnerView ? (
            <StatusNotice tone="neutral" message={ID_TEXT.partner.emptyPartnerTxs} />
          ) : (
            <EmptyState
              message={hasActiveFilter ? ID_TEXT.recap.emptyFiltered : ID_TEXT.tx.listEmpty}
              actionLabel={ID_TEXT.common.exampleEmptyAction}
              onAction={onOpenAdd}
            />
          )
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {metrics.dayGroups.map((group) => (
              <div
                key={group.localDate}
                style={{ display: "flex", flexDirection: "column", gap: "6px" }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    padding: "0 2px",
                  }}
                >
                  <span
                    style={{ fontSize: "var(--text-xs)", fontWeight: 600, color: "var(--text-2)" }}
                  >
                    {formatWeekdayShortDateId(group.localDate)}
                  </span>
                  <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                    {group.income > 0 ? (
                      <MoneyText amount={group.income} kind="income" size="sm" />
                    ) : null}
                    {group.expense > 0 ? (
                      <MoneyText amount={group.expense} kind="expense" size="sm" />
                    ) : null}
                  </div>
                </div>
                <TransactionList
                  transactions={group.transactions.map((t) => t.row)}
                  wallets={wallets}
                  categories={categories}
                  onSelect={(tx) => {
                    if (!isPartnerView) {
                      onEditTx(tx);
                      return;
                    }
                    const firstReceipt = parseReceiptIds(tx.receiptIds)[0];
                    if (!firstReceipt || !partnerState?.partner) return;
                    setPartnerReceiptViewer({
                      id: firstReceipt,
                      userId: partnerState.partner.id,
                      txId: tx.id,
                      width: null,
                      height: null,
                      bytes: 0,
                      ocr: null,
                      createdAt: tx.occurredAt,
                      expiresAt: tx.occurredAt + 90 * 24 * 60 * 60 * 1000,
                      updatedSeq: 0,
                      deleted: 0,
                    });
                  }}
                />
              </div>
            ))}
            {isPartnerView && partnerData?.nextCursor ? (
              <Button
                variant="secondary"
                onClick={() => {
                  const cursor = partnerData.nextCursor;
                  if (!cursor) return;
                  void fetchTransactions({
                    from: range.startDate,
                    to: range.endDate,
                    cursor,
                    limit: 100,
                  }).then((more) => {
                    setPartnerDataState((prev) =>
                      prev
                        ? {
                            ...prev,
                            transactions: [
                              ...prev.transactions,
                              ...toMemoryTransactionRows(more.partner.id, more.transactions),
                            ],
                            nextCursor: more.nextCursor,
                          }
                        : prev,
                    );
                  });
                }}
              >
                Muat lebih banyak
              </Button>
            ) : null}
          </div>
        )}
      </div>

      {userId && partnerReceiptViewer ? (
        <ReceiptViewer
          open
          userId={userId}
          receipt={partnerReceiptViewer}
          totalUsed={0}
          getToken={getIdToken}
          readOnly
          onClose={() => {
            setPartnerReceiptViewer(null);
          }}
        />
      ) : null}
    </AppShell>
  );
}
