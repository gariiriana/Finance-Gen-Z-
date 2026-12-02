import { MoneyText } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalCategoryRow, LocalTransactionRow, LocalWalletRow } from "../../sync/db.js";

export interface TransactionListProps {
  transactions: LocalTransactionRow[];
  wallets: LocalWalletRow[];
  categories: LocalCategoryRow[];
  onSelect?: (tx: LocalTransactionRow) => void;
}

function formatWibTime(ts: number): string {
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

export function TransactionList({
  transactions,
  wallets,
  categories,
  onSelect,
}: TransactionListProps) {
  const walletMap = new Map(wallets.map((w) => [w.id, w]));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        border: "1px solid var(--border)",
        borderRadius: "var(--radius)",
        backgroundColor: "var(--surface)",
        overflow: "hidden",
      }}
    >
      {transactions.map((tx, idx) => {
        const walletName = walletMap.get(tx.walletId)?.name ?? "Dompet";
        const toWalletName = tx.toWalletId ? (walletMap.get(tx.toWalletId)?.name ?? "Dompet") : "";
        const category = tx.categoryId ? categoryMap.get(tx.categoryId) : undefined;

        const title =
          tx.type === "transfer"
            ? ID_TEXT.tx.transferLabel(walletName, toWalletName)
            : (category?.name ?? ID_TEXT.tx.types[tx.type]);

        const dotColor =
          tx.type === "transfer" ? "var(--text-3)" : (category?.color ?? "var(--brand)");

        const subParts: string[] = [formatWibTime(tx.occurredAt)];
        if (tx.type !== "transfer") subParts.push(walletName);
        if (tx.merchant) subParts.push(tx.merchant);
        if (tx.note) subParts.push(tx.note);

        const inner = (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
              <span
                aria-hidden="true"
                style={{
                  width: "10px",
                  height: "10px",
                  borderRadius: "50%",
                  backgroundColor: dotColor,
                  flexShrink: 0,
                }}
              />
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "var(--text-base)",
                    fontWeight: 500,
                    color: "var(--text)",
                    minWidth: 0,
                  }}
                >
                  <span
                    style={{
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                    }}
                  >
                    {title}
                  </span>
                  {tx.source === "recurring" ? (
                    <span
                      style={{
                        fontSize: "11px",
                        fontWeight: 600,
                        padding: "1px 6px",
                        borderRadius: "var(--radius-sm)",
                        backgroundColor: "var(--surface-2)",
                        color: "var(--text-2)",
                        flexShrink: 0,
                      }}
                    >
                      {ID_TEXT.tx.autoBadge}
                    </span>
                  ) : null}
                </div>
                <div
                  style={{
                    fontSize: "var(--text-xs)",
                    color: "var(--text-2)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {subParts.join(" · ")}
                </div>
              </div>
            </div>

            <MoneyText amount={tx.amount} kind={tx.type} size="md" />
          </>
        );

        const rowStyle = {
          width: "100%",
          minHeight: "56px",
          padding: "10px 14px",
          border: 0,
          borderTop: idx > 0 ? "1px solid var(--border)" : "none",
          backgroundColor: "transparent",
          color: "var(--text)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          textAlign: "left" as const,
          cursor: onSelect ? ("pointer" as const) : ("default" as const),
        };

        return onSelect ? (
          <button
            key={tx.id}
            type="button"
            onClick={() => {
              onSelect(tx);
            }}
            style={rowStyle}
          >
            {inner}
          </button>
        ) : (
          <div key={tx.id} style={rowStyle}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}
