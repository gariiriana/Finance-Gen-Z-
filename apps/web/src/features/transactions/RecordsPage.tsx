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
import { AppShell, EmptyState, MoneyText, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalTransactionRow } from "../../sync/db.js";
import { ensureMonthsLoaded, useSyncStore } from "../../sync/engine.js";
import {
  useLocalCategories,
  useLocalTransactions,
  useLocalWallets,
} from "../../sync/useSyncData.js";
import { useAuth } from "../auth/AuthProvider.js";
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
  const userId = me?.id;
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

  const { wallets } = useLocalWallets(userId, true);
  const { categories } = useLocalCategories(userId);
  const { transactions } = useLocalTransactions(userId);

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
    if (!userId) return;
    const cutoff = cutoffLocalDateMonthsAgo(3);
    if (range.startDate >= cutoff && prevRange.startDate >= cutoff) return;
    const months = Array.from(
      new Set([
        ...listMonthsCoveringRange(range.startDate, range.endDate),
        ...listMonthsCoveringRange(prevRange.startDate, prevRange.endDate),
      ]),
    );
    void ensureMonthsLoaded(userId, months, getIdToken);
  }, [userId, range.startDate, range.endDate, prevRange.startDate, prevRange.endDate, getIdToken]);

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
      title={ID_TEXT.tx.listTitle}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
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
        {rejectedItems.length > 0 ? (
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
          <EmptyState
            message={hasActiveFilter ? ID_TEXT.recap.emptyFiltered : ID_TEXT.tx.listEmpty}
            actionLabel={ID_TEXT.common.exampleEmptyAction}
            onAction={onOpenAdd}
          />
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
                  onSelect={onEditTx}
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
