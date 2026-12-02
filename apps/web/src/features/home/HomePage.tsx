import {
  computeBudgetRealization,
  computeRecapMetrics,
  formatCompactRupiah,
  formatRupiah,
  formatShortDateId,
  formatWeekdayShortDateId,
  getBudgetPeriodKey,
  getPeriodRange,
  getTodayWibDate,
  toLocalDateWib,
  type PeriodMode,
  type RecapTxInput,
} from "@fgzm/shared";
import { ChevronRight, LogOut, Wallet } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  AppShell,
  Button,
  EmptyState,
  MoneyText,
  ProgressBar,
  StatusNotice,
} from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalTransactionRow } from "../../sync/db.js";
import { useSyncStore } from "../../sync/engine.js";
import {
  useLocalBudgets,
  useLocalCategories,
  useLocalReceipts,
  useLocalTransactions,
  useLocalWallets,
} from "../../sync/useSyncData.js";
import { useAuth } from "../auth/AuthProvider.js";
import { parseBudgetPositions } from "../budgets/budgetThreshold.js";
import { TransactionList } from "../transactions/TransactionList.js";

export interface HomePageProps {
  theme: "light" | "dark";
  onOpenAdd: () => void;
  onLongPressAdd?: () => void;
  onEditTx: (tx: LocalTransactionRow) => void;
}

function toRecapInput(row: LocalTransactionRow): RecapTxInput {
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
    receiptIds: [],
    deleted: row.deleted,
  };
}

export function HomePage({ theme, onOpenAdd, onLongPressAdd, onEditTx }: HomePageProps) {
  const { me, signOut } = useAuth();
  const navigate = useNavigate();
  const userId = me?.id;
  const payday = me?.payday ?? null;
  const periodMode: PeriodMode =
    me?.settings.periodMode === "payday" && payday ? "payday" : "calendar";

  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const rejectedItems = useSyncStore((s) => s.rejectedItems);
  const dismissRejected = useSyncStore((s) => s.dismissRejected);

  const [todayDate] = useState<string>(() => getTodayWibDate());
  const [expiryCutoff] = useState<number>(() => Date.now() + 7 * 24 * 60 * 60 * 1000);
  const { wallets } = useLocalWallets(userId, true);
  const { categories } = useLocalCategories(userId);
  const { transactions } = useLocalTransactions(userId);
  const { receipts } = useLocalReceipts(userId);
  const { budgets } = useLocalBudgets(userId);

  const expiringReceipts = useMemo(
    () => receipts.filter((r) => r.expiresAt <= expiryCutoff),
    [receipts, expiryCutoff],
  );
  const earliestExpiry =
    expiringReceipts.length > 0 ? Math.min(...expiringReceipts.map((r) => r.expiresAt)) : null;

  const activeWallets = useMemo(() => wallets.filter((w) => w.archived === 0), [wallets]);
  const totalBalance = useMemo(
    () => activeWallets.reduce((sum, w) => sum + w.balance, 0),
    [activeWallets],
  );

  const compactWalletLine = useMemo(() => {
    if (activeWallets.length === 0) return "";
    const parts = activeWallets
      .slice(0, 3)
      .map((w) => `${w.name} ${formatCompactRupiah(w.balance).replace(/^Rp/, "")}`);
    if (activeWallets.length > 3) {
      parts.push(`+${String(activeWallets.length - 3)}`);
    }
    return parts.join(" · ");
  }, [activeWallets]);

  const recapInputs = useMemo(() => transactions.map(toRecapInput), [transactions]);

  const todayRange = useMemo(
    () => getPeriodRange(todayDate, "daily", periodMode, payday),
    [todayDate, periodMode, payday],
  );
  const periodRange = useMemo(
    () => getPeriodRange(todayDate, "monthly", periodMode, payday),
    [todayDate, periodMode, payday],
  );

  const todayMetrics = useMemo(
    () => computeRecapMetrics(recapInputs, [], todayRange),
    [recapInputs, todayRange],
  );
  const periodMetrics = useMemo(
    () => computeRecapMetrics(recapInputs, [], periodRange),
    [recapInputs, periodRange],
  );

  const activeBudgetKey = getBudgetPeriodKey(periodMode, periodRange.startDate);
  const activeBudget = budgets.find((b) => b.period === activeBudgetKey && b.deleted === 0);
  const activeBudgetRealization = useMemo(() => {
    if (!activeBudget) return null;
    const pos = parseBudgetPositions(activeBudget.pos);
    if (pos.length === 0) return null;
    const effectiveTotal =
      activeBudget.basis === "income" ? periodMetrics.income : activeBudget.totalAmount;
    return computeBudgetRealization({
      totalAmount: effectiveTotal,
      positions: pos,
      transactions,
      startDate: periodRange.startDate,
      endDate: periodRange.endDate,
      expenseCategories: categories.filter((c) => c.kind === "expense"),
    });
  }, [activeBudget, periodMetrics.income, transactions, periodRange, categories]);

  const recentTxs = transactions.slice(0, 5);
  const todayAmount =
    todayMetrics.expense > 0 && todayMetrics.income === 0
      ? todayMetrics.expense
      : Math.abs(todayMetrics.net);
  const todayKind = todayMetrics.net > 0 ? "income" : todayMetrics.net < 0 ? "expense" : "neutral";

  return (
    <AppShell
      title={me ? ID_TEXT.home.greeting(me.displayName) : ID_TEXT.appName}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
      {...(onLongPressAdd ? { onAddLongPress: onLongPressAdd } : {})}
      headerRight={
        <Button
          variant="secondary"
          icon={<LogOut size={16} strokeWidth={1.75} aria-hidden="true" />}
          onClick={() => {
            void signOut().then(() => navigate("/masuk", { replace: true }));
          }}
        >
          {ID_TEXT.common.logout}
        </Button>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        {rejectedItems.length > 0 ? (
          <StatusNotice
            tone="danger"
            message={ID_TEXT.sync.rejectedBanner(rejectedItems[0]?.message ?? "")}
            action={
              <Button variant="secondary" onClick={dismissRejected}>
                {ID_TEXT.common.close}
              </Button>
            }
          />
        ) : null}

        {/* Saldo & Periode Card (PRD §10.5 Beranda) */}
        <div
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
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: "8px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)", fontWeight: 500 }}>
                {formatWeekdayShortDateId(todayDate)}
                {me?.handle ? ` · @${me.handle}` : ""}
              </span>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.home.netBalanceLabel}
              </span>
              <MoneyText amount={totalBalance} size="hero" align="left" />
              {compactWalletLine ? (
                <span
                  className="tabular-nums"
                  style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}
                >
                  {compactWalletLine}
                </span>
              ) : null}
            </div>

            <Link
              to="/dompet"
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 12px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface-2)",
                color: "var(--text)",
                fontSize: "var(--text-sm)",
                fontWeight: 600,
                textDecoration: "none",
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <Wallet size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>{ID_TEXT.home.manageWalletsLink}</span>
            </Link>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "8px",
              paddingTop: "12px",
              borderTop: "1px solid var(--border)",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
              }}
            >
              <span style={{ fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
                {ID_TEXT.home.todayLabel}
              </span>
              <MoneyText amount={todayAmount} kind={todayKind} size="md" />
            </div>

            <Link
              to="/catatan"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                textDecoration: "none",
                color: "var(--text)",
                paddingTop: "8px",
                borderTop: "1px solid var(--border)",
                minHeight: "var(--touch-min)",
              }}
            >
              <span
                style={{
                  fontSize: "var(--text-sm)",
                  color: "var(--text-2)",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                }}
              >
                <span>
                  {ID_TEXT.home.thisPeriodLabel} ({periodRange.label})
                </span>
                <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </span>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                {periodMetrics.income > 0 ? (
                  <MoneyText amount={periodMetrics.income} kind="income" size="sm" />
                ) : null}
                <MoneyText amount={periodMetrics.expense} kind="expense" size="md" />
              </div>
            </Link>
          </div>
        </div>

        {/* Jatah periode ini (PRD §10.5) */}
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
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 600 }}>
              {ID_TEXT.budgets.homeCardTitle(periodRange.label)}
            </h2>
            <Link
              to="/anggaran"
              style={{
                fontSize: "var(--text-sm)",
                fontWeight: 600,
                color: "var(--brand)",
                textDecoration: "none",
                minHeight: "var(--touch-min)",
                display: "inline-flex",
                alignItems: "center",
              }}
            >
              {activeBudgetRealization
                ? ID_TEXT.budgets.homeOpenAction
                : ID_TEXT.budgets.homeSetupAction}
            </Link>
          </div>

          {activeBudgetRealization ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {activeBudgetRealization.positions.slice(0, 3).map((pos) => (
                <div key={pos.id} style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                  <ProgressBar
                    label={pos.name}
                    allocated={pos.allocatedAmount}
                    spent={pos.spentAmount}
                  />
                  <div
                    className="tabular-nums"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "var(--text-xs)",
                      color:
                        pos.status === "danger"
                          ? "var(--danger)"
                          : pos.status === "warn"
                            ? "var(--warn)"
                            : "var(--text-2)",
                    }}
                  >
                    <span>
                      {formatRupiah(pos.spentAmount)} / {formatRupiah(pos.allocatedAmount)} (
                      {String(pos.percent)}%)
                    </span>
                    <span>
                      {pos.remainingAmount >= 0
                        ? ID_TEXT.budgets.remainingLabel(formatRupiah(pos.remainingAmount))
                        : ID_TEXT.budgets.overByLabel(formatRupiah(Math.abs(pos.remainingAmount)))}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <span style={{ fontSize: "var(--text-sm)", color: "var(--text-2)" }}>
              Bagi uangmu ke beberapa pos agar jatah belanja lebih terkendali.
            </span>
          )}
        </section>

        <section style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
            }}
          >
            <h2 style={{ margin: 0, fontSize: "var(--text-base)", fontWeight: 600 }}>
              {ID_TEXT.home.latestTitle}
            </h2>
            <Link
              to="/catatan"
              style={{
                fontSize: "var(--text-sm)",
                fontWeight: 600,
                color: "var(--brand)",
                textDecoration: "none",
                minHeight: "var(--touch-min)",
                display: "inline-flex",
                alignItems: "center",
              }}
            >
              {ID_TEXT.home.viewAllRecords}
            </Link>
          </div>

          {recentTxs.length === 0 ? (
            <EmptyState
              message={ID_TEXT.common.exampleEmptyTitle}
              actionLabel={ID_TEXT.common.exampleEmptyAction}
              onAction={onOpenAdd}
            />
          ) : (
            <TransactionList
              transactions={recentTxs}
              wallets={wallets}
              categories={categories}
              onSelect={onEditTx}
            />
          )}
        </section>

        {me && !me.emailVerified ? (
          <StatusNotice tone="warn" message={ID_TEXT.home.emailUnverifiedBadge} />
        ) : null}

        {earliestExpiry !== null ? (
          <StatusNotice
            tone="warn"
            message={ID_TEXT.receipts.expiringBanner(
              expiringReceipts.length,
              formatShortDateId(toLocalDateWib(earliestExpiry)),
            )}
            action={
              <Link
                to="/struk"
                style={{
                  fontSize: "var(--text-sm)",
                  fontWeight: 600,
                  color: "var(--brand)",
                  textDecoration: "none",
                }}
              >
                {ID_TEXT.receipts.manageOldReceipts}
              </Link>
            }
          />
        ) : null}
      </div>
    </AppShell>
  );
}
