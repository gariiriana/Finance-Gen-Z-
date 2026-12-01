import { toLocalDateWib, toMonthKey } from "@fgzm/shared";
import { LogOut, Wallet } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  AppShell,
  Button,
  EmptyState,
  MoneyText,
  StatusNotice,
} from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalTransactionRow } from "../../sync/db.js";
import { useSyncStore } from "../../sync/engine.js";
import {
  useLocalCategories,
  useLocalSummary,
  useLocalTransactions,
  useLocalWallets,
} from "../../sync/useSyncData.js";
import { useAuth } from "../auth/AuthProvider.js";
import { TransactionList } from "../transactions/TransactionList.js";

export interface HomePageProps {
  theme: "light" | "dark";
  onOpenAdd: () => void;
  onEditTx: (tx: LocalTransactionRow) => void;
}

export function HomePage({ theme, onOpenAdd, onEditTx }: HomePageProps) {
  const { me, signOut } = useAuth();
  const navigate = useNavigate();
  const userId = me?.id;
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const rejectedItems = useSyncStore((s) => s.rejectedItems);
  const dismissRejected = useSyncStore((s) => s.dismissRejected);

  const [month] = useState<string>(() => toMonthKey(toLocalDateWib(Date.now())));
  const { wallets } = useLocalWallets(userId, true);
  const { categories } = useLocalCategories(userId);
  const { transactions } = useLocalTransactions(userId, month);
  const { summary } = useLocalSummary(userId, month);

  const activeWallets = wallets.filter((w) => w.archived === 0);
  const totalBalance = activeWallets.reduce((sum, w) => sum + w.balance, 0);
  const recentTxs = transactions.slice(0, 5);

  return (
    <AppShell
      title={me ? ID_TEXT.home.greeting(me.displayName) : ID_TEXT.appName}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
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
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)", fontWeight: 500 }}>
                {ID_TEXT.home.netBalanceLabel}
                {me?.handle ? ` · @${me.handle}` : ""}
              </span>
              <MoneyText amount={totalBalance} size="hero" align="left" />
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
              display: "grid",
              gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
              gap: "12px",
              paddingTop: "12px",
              borderTop: "1px solid var(--border)",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.home.incomeLabel}
              </span>
              <MoneyText amount={summary?.income ?? 0} kind="income" size="md" align="left" />
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.home.expenseLabel}
              </span>
              <MoneyText amount={summary?.expense ?? 0} kind="expense" size="md" align="left" />
            </div>
          </div>
        </div>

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
              {ID_TEXT.home.recentTransactionsTitle}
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
      </div>
    </AppShell>
  );
}
