import {
  formatCompactPeriodSpan,
  formatRupiah,
  formatSignedRupiah,
  parseDateTimeLocalWib,
  toDateTimeLocalWib,
  type AiSourceMeta,
  type DataCard,
  type DataCardDraftItem,
} from "@fgzm/shared";
import { AlertTriangle, Check, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { Button, MoneyText, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalCategoryRow, LocalWalletRow } from "../../sync/db.js";
import { upsertTransactionLocal } from "../../sync/writer.js";

export interface AiDataCardProps {
  card: DataCard;
  sourceMeta?: AiSourceMeta;
  userId?: string;
  wallets?: LocalWalletRow[];
  categories?: LocalCategoryRow[];
  onDraftSaved?: (count: number) => void;
}

export function AiDataCard({
  card,
  sourceMeta,
  userId,
  wallets = [],
  categories = [],
  onDraftSaved,
}: AiDataCardProps) {
  if (card.kind === "draft") {
    return (
      <DraftTransactionCard
        items={card.items}
        userId={userId ?? ""}
        wallets={wallets}
        categories={categories}
        {...(onDraftSaved ? { onDraftSaved } : {})}
      />
    );
  }

  const exportUrl = sourceMeta
    ? `/ekspor?from=${encodeURIComponent(sourceMeta.from)}&to=${encodeURIComponent(sourceMeta.to)}`
    : card.kind === "summary" || card.kind === "breakdown"
      ? `/ekspor?from=${encodeURIComponent(card.from)}&to=${encodeURIComponent(card.to)}`
      : null;

  return (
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
      {card.kind === "summary" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
            {formatCompactPeriodSpan(card.from, card.to)}
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))",
              gap: "8px",
            }}
          >
            <div>
              <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.ai.summaryInLabel}
              </div>
              <MoneyText amount={card.income} kind="income" align="left" size="md" />
            </div>
            <div>
              <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.ai.summaryOutLabel}
              </div>
              <MoneyText amount={card.expense} kind="expense" align="left" size="md" />
            </div>
            <div>
              <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                {ID_TEXT.ai.summaryNetLabel}
              </div>
              <span
                className="tabular-nums"
                style={{ fontWeight: 700, fontSize: "var(--text-md)" }}
              >
                {formatSignedRupiah(card.net, card.net >= 0 ? "income" : "expense")}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      {card.kind === "breakdown" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
            {formatCompactPeriodSpan(card.from, card.to)}
          </div>
          {card.rows.slice(0, 6).map((row) => {
            const pct = (row.shareBp / 100).toFixed(1).replace(".0", "");
            return (
              <div
                key={row.categoryId}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "var(--text-sm)",
                }}
              >
                <span>
                  {row.name} ({pct}%)
                </span>
                <span className="tabular-nums" style={{ fontWeight: 600 }}>
                  {formatRupiah(row.total)}
                </span>
              </div>
            );
          })}
        </div>
      ) : null}

      {card.kind === "series" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          {card.points.slice(0, 8).map((pt) => (
            <div
              key={pt.label}
              style={{
                display: "flex",
                justifyContent: "space-between",
                gap: "8px",
                fontSize: "var(--text-sm)",
              }}
            >
              <span style={{ color: "var(--text-2)" }}>{pt.label}</span>
              <span className="tabular-nums">
                {`+${formatRupiah(pt.income)} / −${formatRupiah(pt.expense)}`}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {card.kind === "transactions" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          {card.rows.slice(0, 8).map((r) => (
            <div
              key={r.id}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px",
                fontSize: "var(--text-sm)",
                paddingBottom: "4px",
                borderBottom: "1px solid var(--border)",
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis" }}>
                  {r.name}
                </div>
                <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                  {`${r.date} · ${r.categoryName}`}
                </div>
              </div>
              <span className="tabular-nums" style={{ fontWeight: 600, flexShrink: 0 }}>
                {r.type === "income"
                  ? `+${formatRupiah(r.amount)}`
                  : r.type === "expense"
                    ? `−${formatRupiah(r.amount)}`
                    : formatRupiah(r.amount)}
              </span>
            </div>
          ))}
          {card.truncated ? (
            <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
              Sebagian transaksi ditampilkan.
            </span>
          ) : null}
        </div>
      ) : null}

      {card.kind === "budget" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
            Periode {card.period}
          </div>
          {card.pos.map((p) => (
            <div
              key={p.name}
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px",
                fontSize: "var(--text-sm)",
              }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                {p.status !== "ok" ? (
                  <AlertTriangle size={14} strokeWidth={2} color="var(--warn)" aria-hidden="true" />
                ) : null}
                {p.name}
              </span>
              <span className="tabular-nums">
                {`${formatRupiah(p.spent)} / ${formatRupiah(p.amount)}`}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {card.kind === "comparison" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <div
            style={{ display: "flex", justifyContent: "space-between", fontSize: "var(--text-sm)" }}
          >
            <span>{card.a.label}</span>
            <span className="tabular-nums" style={{ fontWeight: 600 }}>
              {formatRupiah(card.a.value)}
            </span>
          </div>
          <div
            style={{ display: "flex", justifyContent: "space-between", fontSize: "var(--text-sm)" }}
          >
            <span>{card.b.label}</span>
            <span className="tabular-nums" style={{ fontWeight: 600 }}>
              {formatRupiah(card.b.value)}
            </span>
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              paddingTop: "6px",
              borderTop: "1px solid var(--border)",
              fontSize: "var(--text-sm)",
              fontWeight: 600,
            }}
          >
            <span>Selisih</span>
            <span className="tabular-nums">
              {`${formatSignedRupiah(card.diff, card.diff >= 0 ? "income" : "expense")} (${String(Math.round(card.diffBp / 100))}%)`}
            </span>
          </div>
        </div>
      ) : null}

      {sourceMeta || exportUrl ? (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            paddingTop: "8px",
            borderTop: "1px solid var(--border)",
          }}
        >
          {sourceMeta ? (
            <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
              {ID_TEXT.ai.sourceLabel(
                sourceMeta.txCount,
                formatCompactPeriodSpan(sourceMeta.from, sourceMeta.to),
              )}
            </span>
          ) : (
            <span />
          )}
          {exportUrl ? (
            <Link
              to={exportUrl}
              style={{
                display: "inline-flex",
                alignItems: "center",
                minHeight: "var(--touch-min)",
                padding: "0 12px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface-2)",
                color: "var(--text)",
                fontSize: "var(--text-xs)",
                fontWeight: 600,
                textDecoration: "none",
              }}
            >
              {ID_TEXT.ai.exportRecapButton}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function DraftTransactionCard({
  items: initialItems,
  userId,
  wallets,
  categories,
  onDraftSaved,
}: {
  items: DataCardDraftItem[];
  userId: string;
  wallets: LocalWalletRow[];
  categories: LocalCategoryRow[];
  onDraftSaved?: (count: number) => void;
}) {
  const [rows, setRows] = useState<DataCardDraftItem[]>(initialItems);
  const [saving, setSaving] = useState(false);
  const [savedCount, setSavedCount] = useState<number | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const activeWallets = wallets.filter((w) => !w.archived && w.deleted === 0);
  const activeCategories = categories.filter((c) => !c.archived && c.deleted === 0);

  const hasAnyNeedsReview = rows.some((r) => r.needsReview.length > 0);

  async function handleSaveAll() {
    if (!userId || rows.length === 0 || saving || savedCount !== null) return;
    setSaveError(null);

    for (const r of rows) {
      if (!r.amount || r.amount <= 0) {
        setSaveError(ID_TEXT.tx.amountZeroError);
        return;
      }
      if (!r.walletId) {
        setSaveError("Pilih dompet untuk semua baris terlebih dahulu.");
        return;
      }
      if (r.type !== "transfer" && !r.categoryId) {
        setSaveError("Pilih kategori untuk semua baris terlebih dahulu.");
        return;
      }
    }

    setSaving(true);
    try {
      for (const r of rows) {
        await upsertTransactionLocal(userId, {
          type: r.type,
          amount: r.amount,
          walletId: r.walletId ?? activeWallets[0]?.id ?? "",
          toWalletId: r.type === "transfer" ? r.toWalletId : null,
          categoryId: r.type === "transfer" ? null : r.categoryId,
          note: r.note.trim(),
          merchant: r.merchant,
          items: [],
          occurredAt: r.occurredAt,
          receiptIds: [],
          source: "voice",
        });
      }
      setSavedCount(rows.length);
      onDraftSaved?.(rows.length);
    } catch (err: unknown) {
      setSaveError(err instanceof Error ? err.message : ID_TEXT.apiError);
    } finally {
      setSaving(false);
    }
  }

  if (rows.length === 0) {
    return null;
  }

  return (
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
      {hasAnyNeedsReview && savedCount === null ? (
        <span style={{ fontSize: "var(--text-xs)", color: "var(--warn)", fontWeight: 600 }}>
          {ID_TEXT.ai.draftNeedsCheckHint}
        </span>
      ) : null}

      {saveError ? <StatusNotice tone="danger" message={saveError} /> : null}

      {rows.map((row, idx) => {
        const filteredCats = activeCategories.filter(
          (c) => row.type === "transfer" || c.kind === row.type,
        );
        const amountNeedsReview = row.needsReview.includes("amount");
        const catNeedsReview = row.needsReview.includes("category");
        const walNeedsReview = row.needsReview.includes("wallet");

        return (
          <div
            key={row.tempId}
            style={{
              padding: "10px",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface-2)",
              display: "flex",
              flexDirection: "column",
              gap: "8px",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)", fontWeight: 600 }}>
                {`Draf #${String(idx + 1)} · ${row.type === "income" ? ID_TEXT.tx.types.income : row.type === "transfer" ? ID_TEXT.tx.types.transfer : ID_TEXT.tx.types.expense}`}
              </span>
              {savedCount === null ? (
                <button
                  type="button"
                  aria-label={`${ID_TEXT.ai.draftDeleteRow} ${String(idx + 1)}`}
                  onClick={() => {
                    setRows((prev) => prev.filter((item) => item.tempId !== row.tempId));
                  }}
                  style={{
                    minWidth: "var(--touch-min)",
                    minHeight: "var(--touch-min)",
                    borderRadius: "var(--radius)",
                    border: "none",
                    background: "transparent",
                    color: "var(--text-2)",
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
                gap: "8px",
              }}
            >
              <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                  {ID_TEXT.tx.amountLabel}
                </span>
                <input
                  type="number"
                  min={1}
                  disabled={savedCount !== null}
                  aria-label={`Nominal draf ${String(idx + 1)}`}
                  value={row.amount > 0 ? String(row.amount) : ""}
                  onChange={(e) => {
                    const num = Number.parseInt(e.target.value, 10);
                    setRows((prev) =>
                      prev.map((it) =>
                        it.tempId === row.tempId
                          ? {
                              ...it,
                              amount: Number.isFinite(num) && num > 0 ? num : 0,
                              needsReview: it.needsReview.filter((f) => f !== "amount"),
                            }
                          : it,
                      ),
                    );
                  }}
                  style={{
                    minHeight: "var(--touch-min)",
                    padding: "0 10px",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--border)",
                    borderBottom: amountNeedsReview
                      ? "2px solid var(--warn)"
                      : "1px solid var(--border)",
                    backgroundColor: "var(--bg)",
                    color: "var(--text)",
                    fontVariantNumeric: "tabular-nums",
                  }}
                />
              </label>

              {row.type !== "transfer" ? (
                <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                  <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                    {ID_TEXT.tx.categoryLabel}
                  </span>
                  <select
                    disabled={savedCount !== null}
                    aria-label={`Kategori draf ${String(idx + 1)}`}
                    value={row.categoryId ?? ""}
                    onChange={(e) => {
                      const val = e.target.value || null;
                      setRows((prev) =>
                        prev.map((it) =>
                          it.tempId === row.tempId
                            ? {
                                ...it,
                                categoryId: val,
                                needsReview: it.needsReview.filter((f) => f !== "category"),
                              }
                            : it,
                        ),
                      );
                    }}
                    style={{
                      minHeight: "var(--touch-min)",
                      padding: "0 10px",
                      borderRadius: "var(--radius)",
                      border: "1px solid var(--border)",
                      borderBottom: catNeedsReview
                        ? "2px solid var(--warn)"
                        : "1px solid var(--border)",
                      backgroundColor: "var(--bg)",
                      color: "var(--text)",
                    }}
                  >
                    <option value="">Pilih kategori</option>
                    {filteredCats.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                  {ID_TEXT.tx.walletLabel}
                </span>
                <select
                  disabled={savedCount !== null}
                  aria-label={`Dompet draf ${String(idx + 1)}`}
                  value={row.walletId ?? ""}
                  onChange={(e) => {
                    const val = e.target.value || null;
                    setRows((prev) =>
                      prev.map((it) =>
                        it.tempId === row.tempId
                          ? {
                              ...it,
                              walletId: val,
                              needsReview: it.needsReview.filter((f) => f !== "wallet"),
                            }
                          : it,
                      ),
                    );
                  }}
                  style={{
                    minHeight: "var(--touch-min)",
                    padding: "0 10px",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--border)",
                    borderBottom: walNeedsReview
                      ? "2px solid var(--warn)"
                      : "1px solid var(--border)",
                    backgroundColor: "var(--bg)",
                    color: "var(--text)",
                  }}
                >
                  <option value="">Pilih dompet</option>
                  {activeWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                  {ID_TEXT.tx.dateTimeLabel}
                </span>
                <input
                  type="datetime-local"
                  disabled={savedCount !== null}
                  aria-label={`Waktu draf ${String(idx + 1)}`}
                  value={toDateTimeLocalWib(row.occurredAt)}
                  onChange={(e) => {
                    try {
                      const nextTs = parseDateTimeLocalWib(e.target.value);
                      setRows((prev) =>
                        prev.map((it) =>
                          it.tempId === row.tempId
                            ? {
                                ...it,
                                occurredAt: nextTs,
                                needsReview: it.needsReview.filter((f) => f !== "date"),
                              }
                            : it,
                        ),
                      );
                    } catch {
                      // ignore incomplete partial edit
                    }
                  }}
                  style={{
                    minHeight: "var(--touch-min)",
                    padding: "0 10px",
                    borderRadius: "var(--radius)",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--bg)",
                    color: "var(--text)",
                  }}
                />
              </label>
            </div>

            <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>Catatan</span>
              <input
                type="text"
                disabled={savedCount !== null}
                aria-label={`Catatan draf ${String(idx + 1)}`}
                value={row.note}
                onChange={(e) => {
                  const val = e.target.value;
                  setRows((prev) =>
                    prev.map((it) => (it.tempId === row.tempId ? { ...it, note: val } : it)),
                  );
                }}
                style={{
                  minHeight: "var(--touch-min)",
                  padding: "0 10px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--bg)",
                  color: "var(--text)",
                }}
              />
            </label>
          </div>
        );
      })}

      {savedCount !== null ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "var(--text-sm)",
            fontWeight: 600,
            color: "var(--income)",
          }}
        >
          <Check size={16} strokeWidth={2} aria-hidden="true" />
          <span>{ID_TEXT.ai.draftSavedToast(savedCount)}</span>
        </div>
      ) : (
        <Button
          type="button"
          variant="primary"
          fullWidth
          disabled={saving}
          onClick={() => {
            void handleSaveAll();
          }}
        >
          {ID_TEXT.ai.draftSaveAll(rows.length)}
        </Button>
      )}
    </div>
  );
}
