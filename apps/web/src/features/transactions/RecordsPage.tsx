import { toLocalDateWib, toMonthKey } from "@fgzm/shared";
import { useState } from "react";
import { EmptyState, MoneyText, AppShell, StatusNotice } from "../../components/ui/index.js";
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
import { TransactionList } from "./TransactionList.js";

type TypeFilter = "all" | "expense" | "income" | "transfer";

export interface RecordsPageProps {
  theme?: "light" | "dark";
  onOpenAdd: () => void;
  onEditTx: (tx: LocalTransactionRow) => void;
}

export function RecordsPage({ theme = "light", onOpenAdd, onEditTx }: RecordsPageProps) {
  const { me } = useAuth();
  const userId = me?.id;
  const status = useSyncStore((s) => s.status);
  const pendingCount = useSyncStore((s) => s.pendingCount);
  const lastError = useSyncStore((s) => s.lastError);
  const rejectedItems = useSyncStore((s) => s.rejectedItems);
  const dismissRejected = useSyncStore((s) => s.dismissRejected);

  const [month, setMonth] = useState<string>(() => toMonthKey(toLocalDateWib(Date.now())));
  const [filter, setFilter] = useState<TypeFilter>("all");

  const { wallets } = useLocalWallets(userId, true);
  const { categories } = useLocalCategories(userId);
  const { transactions } = useLocalTransactions(userId, month);
  const { summary } = useLocalSummary(userId, month);

  const filtered = filter === "all" ? transactions : transactions.filter((t) => t.type === filter);

  const filters: { id: TypeFilter; label: string }[] = [
    { id: "all", label: ID_TEXT.tx.filterAll },
    { id: "expense", label: ID_TEXT.tx.types.expense },
    { id: "income", label: ID_TEXT.tx.types.income },
    { id: "transfer", label: ID_TEXT.tx.types.transfer },
  ];

  const incomeTotal = summary?.income ?? 0;
  const expenseTotal = summary?.expense ?? 0;

  return (
    <AppShell
      title={ID_TEXT.tx.listTitle}
      theme={theme}
      syncStatus={status}
      pendingCount={pendingCount}
      onAddClick={onOpenAdd}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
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

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
          }}
        >
          <input
            type="month"
            aria-label="Pilih bulan catatan"
            value={month}
            onChange={(e) => {
              if (e.target.value) setMonth(e.target.value);
            }}
            style={{
              minHeight: "var(--touch-min)",
              padding: "0 12px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              color: "var(--text)",
              fontSize: "var(--text-base)",
            }}
          />

          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
            {filters.map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setFilter(f.id);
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
          </div>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
            gap: "10px",
          }}
        >
          <div
            style={{
              padding: "12px 14px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
            }}
          >
            <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
              {ID_TEXT.home.incomeLabel}
            </span>
            <MoneyText amount={incomeTotal} kind="income" size="lg" align="left" />
          </div>
          <div
            style={{
              padding: "12px 14px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              display: "flex",
              flexDirection: "column",
              gap: "4px",
            }}
          >
            <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
              {ID_TEXT.home.expenseLabel}
            </span>
            <MoneyText amount={expenseTotal} kind="expense" size="lg" align="left" />
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            message={ID_TEXT.tx.listEmpty}
            actionLabel={ID_TEXT.common.exampleEmptyAction}
            onAction={onOpenAdd}
          />
        ) : (
          <TransactionList
            transactions={filtered}
            wallets={wallets}
            categories={categories}
            onSelect={onEditTx}
          />
        )}
      </div>
    </AppShell>
  );
}
