import {
  MAX_TRANSACTION_AMOUNT,
  RECEIPT_MAX_PER_USER,
  parseDateTimeLocalWib,
  toDateTimeLocalWib,
} from "@fgzm/shared";
import { Paperclip, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState, type ChangeEvent, type SyntheticEvent } from "react";
import { Link } from "react-router";
import {
  BottomSheet,
  Button,
  Input,
  MeterBar,
  MoneyText,
  NumericKeypad,
  StatusNotice,
} from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import { ApiError } from "../../lib/api.js";
import type {
  LocalCategoryRow,
  LocalReceiptIndexRow,
  LocalTransactionRow,
  LocalWalletRow,
} from "../../sync/db.js";
import {
  deleteTransactionLocal,
  getLastTxSelection,
  upsertTransactionLocal,
} from "../../sync/writer.js";
import {
  queueReceiptUploadOffline,
  saveUploadedReceiptToLocalIndex,
  uploadReceiptWithProgress,
} from "../receipts/api.js";
import { compressReceiptFile } from "../receipts/compress.js";
import { ReceiptThumbnail } from "../receipts/ReceiptThumbnail.js";
import { ReceiptViewer } from "../receipts/ReceiptViewer.js";

export interface QuickAddSheetProps {
  open: boolean;
  userId: string;
  wallets: LocalWalletRow[];
  categories: LocalCategoryRow[];
  receipts: LocalReceiptIndexRow[];
  getToken: () => Promise<string>;
  editingTx?: LocalTransactionRow | null;
  onClose: () => void;
  onDeleted: (snapshot: LocalTransactionRow) => void;
}

type TxType = "expense" | "income" | "transfer";

interface PendingOfflineAttachment {
  tempId: string;
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  previewUrl: string;
}

function parseReceiptIds(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function QuickAddSheetBody({
  userId,
  wallets,
  categories,
  receipts,
  getToken,
  editingTx,
  onClose,
  onDeleted,
}: Omit<QuickAddSheetProps, "open">) {
  const lastSel = getLastTxSelection(userId);
  const firstWalletId = wallets[0]?.id ?? "";
  const secondWalletId = wallets[1]?.id ?? firstWalletId;

  const initialType: TxType = editingTx?.type ?? "expense";
  const [txType, setTxType] = useState<TxType>(initialType);
  const [amount, setAmount] = useState<number>(editingTx?.amount ?? 0);
  const [walletId, setWalletId] = useState<string>(() => {
    if (editingTx) return editingTx.walletId;
    if (lastSel.walletId && wallets.some((w) => w.id === lastSel.walletId)) {
      return lastSel.walletId;
    }
    return firstWalletId;
  });
  const [toWalletId, setToWalletId] = useState<string>(() => {
    if (editingTx?.toWalletId) return editingTx.toWalletId;
    const diff = wallets.find((w) => w.id !== walletId);
    return diff?.id ?? secondWalletId;
  });
  const [categoryId, setCategoryId] = useState<string>(() => {
    if (editingTx?.categoryId) return editingTx.categoryId;
    if (lastSel.categoryId && categories.some((c) => c.id === lastSel.categoryId)) {
      return lastSel.categoryId;
    }
    return categories.find((c) => c.kind === initialType)?.id ?? "";
  });
  const [dateTimeLocal, setDateTimeLocal] = useState<string>(() =>
    toDateTimeLocalWib(editingTx?.occurredAt ?? Date.now()),
  );
  const [note, setNote] = useState<string>(editingTx?.note ?? "");
  const [merchant, setMerchant] = useState<string>(editingTx?.merchant ?? "");
  const [attachedReceiptIds, setAttachedReceiptIds] = useState<string[]>(() =>
    parseReceiptIds(editingTx?.receiptIds),
  );
  const [offlinePending, setOfflinePending] = useState<PendingOfflineAttachment[]>([]);
  const [isReceiptMode, setIsReceiptMode] = useState<boolean>(true);
  const [uploadStage, setUploadStage] = useState<"idle" | "compressing" | "uploading">("idle");
  const [uploadPct, setUploadPct] = useState<number>(0);
  const [quotaError, setQuotaError] = useState<boolean>(false);
  const [viewerReceipt, setViewerReceipt] = useState<LocalReceiptIndexRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const uploadAbortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  const activeWalletId = wallets.some((w) => w.id === walletId) ? walletId : (wallets[0]?.id ?? "");
  const activeToWalletId =
    wallets.some((w) => w.id === toWalletId) && toWalletId !== activeWalletId
      ? toWalletId
      : (wallets.find((w) => w.id !== activeWalletId)?.id ?? "");

  const visibleCategories = categories.filter((c) => c.kind === txType);
  const activeCategoryId = visibleCategories.some((c) => c.id === categoryId)
    ? categoryId
    : (visibleCategories[0]?.id ?? "");

  const totalAttachedCount = attachedReceiptIds.length + offlinePending.length;

  function handleTypeChange(nextType: TxType): void {
    setTxType(nextType);
    setError(null);
    if (nextType === "transfer") {
      if (!activeToWalletId || activeToWalletId === activeWalletId) {
        const alt = wallets.find((w) => w.id !== activeWalletId);
        if (alt) setToWalletId(alt.id);
      }
      return;
    }
    const matching = categories.filter((c) => c.kind === nextType);
    if (!matching.some((c) => c.id === categoryId)) {
      setCategoryId(matching[0]?.id ?? "");
    }
  }

  function handleDirectDigits(raw: string): void {
    const digits = raw.replace(/\D+/g, "");
    if (!digits) {
      setAmount(0);
      return;
    }
    const parsed = Number.parseInt(digits, 10);
    if (Number.isSafeInteger(parsed) && parsed <= MAX_TRANSACTION_AMOUNT) {
      setAmount(parsed);
    }
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>): Promise<void> {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setQuotaError(false);

    if (totalAttachedCount >= 3) {
      setError(ID_TEXT.receipts.maxPerTxError);
      return;
    }

    setUploadStage("compressing");
    setUploadPct(0);

    try {
      const compressed = await compressReceiptFile(file, isReceiptMode ? "receipt" : "photo");

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const previewUrl = URL.createObjectURL(compressed.thumbBlob);
        setOfflinePending((prev) => [
          ...prev,
          {
            tempId: `offline-${String(Date.now())}-${String(prev.length)}`,
            imageBlob: compressed.imageBlob,
            thumbBlob: compressed.thumbBlob,
            width: compressed.width,
            height: compressed.height,
            previewUrl,
          },
        ]);
        setUploadStage("idle");
        return;
      }

      const controller = new AbortController();
      uploadAbortRef.current = controller;
      setUploadStage("uploading");

      const uploaded = await uploadReceiptWithProgress({
        getToken,
        imageBlob: compressed.imageBlob,
        thumbBlob: compressed.thumbBlob,
        txId: editingTx?.id ?? null,
        onProgress: setUploadPct,
        signal: controller.signal,
      });

      await saveUploadedReceiptToLocalIndex(userId, uploaded);
      setAttachedReceiptIds((prev) => [...prev, uploaded.id]);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError(null);
      } else if (err instanceof ApiError && err.code === "QUOTA_EXCEEDED") {
        setQuotaError(true);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : "Gagal melampirkan foto struk.");
      }
    } finally {
      uploadAbortRef.current = null;
      setUploadStage("idle");
      setUploadPct(0);
    }
  }

  async function handleSubmit(e: SyntheticEvent<HTMLFormElement>): Promise<void> {
    e.preventDefault();
    setError(null);

    if (wallets.length === 0 || !activeWalletId) {
      setError(ID_TEXT.tx.noWalletsPrompt);
      return;
    }
    if (amount <= 0) {
      setError(ID_TEXT.tx.amountZeroError);
      return;
    }
    if (txType === "transfer") {
      if (!activeToWalletId || activeToWalletId === activeWalletId) {
        setError(ID_TEXT.tx.sameWalletError);
        return;
      }
    } else if (!activeCategoryId) {
      setError(ID_TEXT.tx.categoryRequired);
      return;
    }

    setSubmitting(true);
    try {
      const occurredAt = parseDateTimeLocalWib(dateTimeLocal);
      const trimmedMerchant = merchant.trim();
      const savedTx = await upsertTransactionLocal(userId, {
        ...(editingTx ? { id: editingTx.id } : {}),
        type: txType,
        amount,
        walletId: activeWalletId,
        toWalletId: txType === "transfer" ? activeToWalletId : null,
        categoryId: txType === "transfer" ? null : activeCategoryId,
        goalId: editingTx?.goalId ?? null,
        note: note.trim(),
        merchant: trimmedMerchant.length > 0 ? trimmedMerchant : null,
        items: [],
        occurredAt,
        receiptIds: attachedReceiptIds,
        source: "manual",
        recurringId: editingTx?.recurringId ?? null,
      });

      for (const pending of offlinePending) {
        await queueReceiptUploadOffline(userId, {
          txId: savedTx.id,
          imageBlob: pending.imageBlob,
          thumbBlob: pending.thumbBlob,
          width: pending.width,
          height: pending.height,
        });
        URL.revokeObjectURL(pending.previewUrl);
      }

      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menyimpan transaksi.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(): Promise<void> {
    if (!editingTx) return;
    setSubmitting(true);
    try {
      const snapshot = await deleteTransactionLocal(userId, editingTx.id);
      if (snapshot) {
        onDeleted(snapshot);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus transaksi.");
    } finally {
      setSubmitting(false);
    }
  }

  const tabs: { id: TxType; label: string }[] = [
    { id: "expense", label: ID_TEXT.tx.types.expense },
    { id: "income", label: ID_TEXT.tx.types.income },
    { id: "transfer", label: ID_TEXT.tx.types.transfer },
  ];

  const receiptMap = new Map(receipts.map((r) => [r.id, r]));

  return (
    <>
      <form
        onSubmit={(e) => {
          void handleSubmit(e);
        }}
        style={{ display: "flex", flexDirection: "column", gap: "14px" }}
      >
        <div
          role="tablist"
          aria-label="Jenis transaksi"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
            gap: "8px",
          }}
        >
          {tabs.map((tab) => {
            const active = txType === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  handleTypeChange(tab.id);
                }}
                style={{
                  minHeight: "var(--touch-min)",
                  borderRadius: "var(--radius)",
                  border: active ? "1px solid var(--brand)" : "1px solid var(--border)",
                  backgroundColor: active ? "var(--brand-soft)" : "var(--surface-2)",
                  color: active ? "var(--brand)" : "var(--text)",
                  fontWeight: 600,
                  fontSize: "var(--text-sm)",
                  cursor: "pointer",
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {error ? (
          <StatusNotice
            tone="danger"
            message={error}
            action={
              quotaError ? (
                <Link
                  to="/struk"
                  onClick={onClose}
                  style={{
                    fontSize: "var(--text-sm)",
                    fontWeight: 600,
                    color: "var(--brand)",
                    textDecoration: "none",
                  }}
                >
                  {ID_TEXT.receipts.manageOldReceipts}
                </Link>
              ) : undefined
            }
          />
        ) : null}

        <div
          style={{
            padding: "12px 14px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface-2)",
            display: "flex",
            flexDirection: "column",
            gap: "6px",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)", fontWeight: 500 }}>
              {ID_TEXT.tx.amountLabel}
            </span>
            <MoneyText amount={amount} kind={txType} size="hero" />
          </div>
          <input
            type="text"
            inputMode="numeric"
            aria-label={ID_TEXT.tx.amountLabel}
            value={amount === 0 ? "" : String(amount)}
            placeholder="0"
            onChange={(e) => {
              handleDirectDigits(e.target.value);
            }}
            className="tabular-nums"
            style={{
              minHeight: "var(--touch-min)",
              width: "100%",
              padding: "8px 10px",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              color: "var(--text)",
              fontSize: "var(--text-base)",
              textAlign: "right",
            }}
          />
        </div>

        <NumericKeypad value={amount} onChange={setAmount} />

        {txType !== "transfer" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
              {ID_TEXT.tx.categoryLabel}
            </span>
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {visibleCategories.map((cat) => {
                const selected = activeCategoryId === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      setCategoryId(cat.id);
                    }}
                    style={{
                      minHeight: "var(--touch-min)",
                      padding: "0 12px",
                      borderRadius: "var(--radius)",
                      border: selected ? "1px solid var(--brand)" : "1px solid var(--border)",
                      backgroundColor: selected ? "var(--brand-soft)" : "var(--surface)",
                      color: "var(--text)",
                      fontSize: "var(--text-sm)",
                      fontWeight: selected ? 600 : 500,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "8px",
                      cursor: "pointer",
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: "10px",
                        height: "10px",
                        borderRadius: "50%",
                        backgroundColor: cat.color,
                        flexShrink: 0,
                      }}
                    />
                    <span>{cat.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        <div
          style={{
            display: "grid",
            gridTemplateColumns: txType === "transfer" ? "repeat(2, minmax(0, 1fr))" : "1fr",
            gap: "10px",
          }}
        >
          <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
              {txType === "transfer" ? ID_TEXT.tx.fromWalletLabel : ID_TEXT.tx.walletLabel}
            </span>
            <select
              aria-label={
                txType === "transfer" ? ID_TEXT.tx.fromWalletLabel : ID_TEXT.tx.walletLabel
              }
              value={activeWalletId}
              onChange={(e) => {
                setWalletId(e.target.value);
              }}
              style={{
                minHeight: "var(--touch-min)",
                padding: "0 10px",
                borderRadius: "var(--radius)",
                border: "1px solid var(--border)",
                backgroundColor: "var(--surface)",
                color: "var(--text)",
                fontSize: "var(--text-base)",
              }}
            >
              {wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>

          {txType === "transfer" ? (
            <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
                {ID_TEXT.tx.toWalletLabel}
              </span>
              <select
                aria-label={ID_TEXT.tx.toWalletLabel}
                value={activeToWalletId}
                onChange={(e) => {
                  setToWalletId(e.target.value);
                }}
                style={{
                  minHeight: "var(--touch-min)",
                  padding: "0 10px",
                  borderRadius: "var(--radius)",
                  border: "1px solid var(--border)",
                  backgroundColor: "var(--surface)",
                  color: "var(--text)",
                  fontSize: "var(--text-base)",
                }}
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>

        <Input
          label={ID_TEXT.tx.dateTimeLabel}
          type="datetime-local"
          value={dateTimeLocal}
          onChange={(e) => {
            setDateTimeLocal(e.target.value);
          }}
        />

        <Input
          label={ID_TEXT.tx.noteLabel}
          placeholder={ID_TEXT.tx.notePlaceholder}
          value={note}
          maxLength={240}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />

        <Input
          label={ID_TEXT.tx.merchantLabel}
          placeholder={ID_TEXT.tx.merchantPlaceholder}
          value={merchant}
          maxLength={80}
          onChange={(e) => {
            setMerchant(e.target.value);
          }}
        />

        {/* Receipts Attachment Section (PRD §3.3, F3) */}
        <div
          style={{
            padding: "12px",
            borderRadius: "var(--radius)",
            border: "1px solid var(--border)",
            backgroundColor: "var(--surface-2)",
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
            }}
          >
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 600 }}>
              {ID_TEXT.receipts.sectionTitle}
            </span>
            <span
              className="tabular-nums"
              style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}
            >
              {ID_TEXT.receipts.quotaBadge(receipts.length, RECEIPT_MAX_PER_USER)}
            </span>
          </div>

          <label
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              fontSize: "var(--text-xs)",
              color: "var(--text-2)",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={isReceiptMode}
              onChange={(e) => {
                setIsReceiptMode(e.target.checked);
              }}
              style={{ width: "16px", height: "16px" }}
            />
            <span>{ID_TEXT.receipts.modeReceiptLabel}</span>
          </label>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label={ID_TEXT.receipts.attachLabel}
            onChange={(e) => {
              void handleFileSelected(e);
            }}
            style={{ display: "none" }}
          />

          {uploadStage !== "idle" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <MeterBar
                label={
                  uploadStage === "compressing"
                    ? ID_TEXT.receipts.compressing
                    : ID_TEXT.receipts.uploading(uploadPct)
                }
                value={uploadStage === "compressing" ? 30 : uploadPct}
                max={100}
              />
              {uploadStage === "uploading" ? (
                <Button
                  variant="secondary"
                  icon={<X size={16} strokeWidth={1.75} aria-hidden="true" />}
                  onClick={() => {
                    uploadAbortRef.current?.abort();
                  }}
                >
                  {ID_TEXT.receipts.cancelUpload}
                </Button>
              ) : null}
            </div>
          ) : (
            <Button
              variant="secondary"
              disabled={totalAttachedCount >= 3 || submitting}
              icon={<Paperclip size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                fileInputRef.current?.click();
              }}
            >
              {ID_TEXT.receipts.attachLabel}
            </Button>
          )}

          {offlinePending.length > 0 ? (
            <StatusNotice tone="warn" message={ID_TEXT.receipts.offlineQueuedNotice} />
          ) : null}

          {attachedReceiptIds.length > 0 || offlinePending.length > 0 ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {attachedReceiptIds.map((rid) => {
                const indexRow = receiptMap.get(rid);
                return (
                  <div key={rid} style={{ display: "flex", alignItems: "center", gap: "4px" }}>
                    <ReceiptThumbnail
                      receiptId={rid}
                      getToken={getToken}
                      onClick={() => {
                        if (indexRow) {
                          setViewerReceipt(indexRow);
                        } else {
                          setViewerReceipt({
                            id: rid,
                            userId,
                            txId: editingTx?.id ?? null,
                            width: null,
                            height: null,
                            bytes: 0,
                            ocr: null,
                            createdAt: Date.now(),
                            expiresAt: Date.now(),
                            updatedSeq: 0,
                            deleted: 0,
                          });
                        }
                      }}
                    />
                  </div>
                );
              })}

              {offlinePending.map((pending) => (
                <ReceiptThumbnail
                  key={pending.tempId}
                  receiptId={pending.tempId}
                  getToken={getToken}
                  localPreviewUrl={pending.previewUrl}
                />
              ))}
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "4px" }}>
          <Button
            type="submit"
            variant="primary"
            fullWidth
            disabled={submitting || uploadStage !== "idle"}
          >
            {ID_TEXT.common.save}
          </Button>

          {editingTx ? (
            <Button
              type="button"
              variant="danger"
              fullWidth
              disabled={submitting}
              icon={<Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                void handleDelete();
              }}
            >
              {ID_TEXT.tx.deleteButton}
            </Button>
          ) : null}
        </div>
      </form>

      <ReceiptViewer
        open={viewerReceipt !== null}
        userId={userId}
        receipt={viewerReceipt}
        totalUsed={receipts.length}
        getToken={getToken}
        onClose={() => {
          setViewerReceipt(null);
        }}
        onDeleted={(removedId) => {
          setAttachedReceiptIds((prev) => prev.filter((id) => id !== removedId));
        }}
      />
    </>
  );
}

export function QuickAddSheet(props: QuickAddSheetProps) {
  const { open, onClose, editingTx } = props;
  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={editingTx ? ID_TEXT.tx.sheetEditTitle : ID_TEXT.tx.sheetAddTitle}
    >
      {open ? (
        <QuickAddSheetBody
          key={editingTx?.id ?? "new"}
          userId={props.userId}
          wallets={props.wallets}
          categories={props.categories}
          receipts={props.receipts}
          getToken={props.getToken}
          editingTx={editingTx ?? null}
          onClose={onClose}
          onDeleted={props.onDeleted}
        />
      ) : null}
    </BottomSheet>
  );
}
