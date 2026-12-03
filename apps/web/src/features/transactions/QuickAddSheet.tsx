import {
  MAX_TRANSACTION_AMOUNT,
  RECEIPT_MAX_PER_USER,
  parseDateTimeLocalWib,
  toDateTimeLocalWib,
  type AiDraftResponse,
  type DataCard,
  type OcrItem,
  type OcrResult,
  type PeriodMode,
} from "@fgzm/shared";
import { Mic, Paperclip, ScanLine, Trash2, X } from "lucide-react";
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
import { ApiError, apiFetch } from "../../lib/api.js";
import {
  localDb,
  type LocalCategoryRow,
  type LocalGoalRow,
  type LocalReceiptIndexRow,
  type LocalTransactionRow,
  type LocalWalletRow,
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
import { OcrConsentDialog } from "../receipts/OcrConsentDialog.js";
import { ReceiptThumbnail } from "../receipts/ReceiptThumbnail.js";
import { ReceiptViewer } from "../receipts/ReceiptViewer.js";
import { runLocalTesseractOcr } from "../receipts/tesseractOcr.js";
import { evaluateBudgetThresholdToast } from "../budgets/budgetThreshold.js";
import { AiDataCard } from "../ai/AiDataCard.js";
import { VoiceInputControl } from "../ai/VoiceInputControl.js";

export interface QuickAddSheetProps {
  open: boolean;
  userId: string;
  wallets: LocalWalletRow[];
  categories: LocalCategoryRow[];
  goals?: LocalGoalRow[];
  receipts: LocalReceiptIndexRow[];
  ocrConsent: "unset" | "granted" | "local-only";
  aiConsent?: "unset" | "granted" | "declined";
  periodMode?: PeriodMode;
  payday?: number | null;
  autoScanTrigger?: boolean;
  prefillGoal?: { goalId: string; walletId: string | null } | null;
  onRefreshMe: () => Promise<unknown>;
  getToken: () => Promise<string>;
  editingTx?: LocalTransactionRow | null;
  onClose: () => void;
  onDeleted: (snapshot: LocalTransactionRow) => void;
  onBudgetAlert?: (message: string) => void;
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

function OcrFieldBadge({ visible }: { visible: boolean }) {
  if (!visible) return null;
  return (
    <span
      title={ID_TEXT.ocr.fromOcrTooltip}
      aria-label={ID_TEXT.ocr.fromOcrTooltip}
      style={{
        display: "inline-block",
        width: "7px",
        height: "7px",
        borderRadius: "50%",
        backgroundColor: "var(--brand)",
        marginLeft: "6px",
        verticalAlign: "middle",
      }}
    />
  );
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

function parseExistingItems(raw: string | undefined): OcrItem[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OcrItem[]) : [];
  } catch {
    return [];
  }
}

function QuickAddSheetBody({
  userId,
  wallets,
  categories,
  goals = [],
  receipts,
  ocrConsent,
  aiConsent = "unset",
  periodMode = "calendar",
  payday = null,
  autoScanTrigger,
  prefillGoal = null,
  onRefreshMe,
  getToken,
  editingTx,
  onClose,
  onDeleted,
  onBudgetAlert,
}: Omit<QuickAddSheetProps, "open">) {
  const lastSel = getLastTxSelection(userId);
  const firstWalletId = wallets[0]?.id ?? "";
  const secondWalletId = wallets[1]?.id ?? firstWalletId;

  const initialType: TxType =
    editingTx?.type ??
    (prefillGoal
      ? wallets.length >= 2 && prefillGoal.walletId
        ? "transfer"
        : "income"
      : "expense");
  const [txType, setTxType] = useState<TxType>(initialType);
  const [amount, setAmount] = useState<number>(editingTx?.amount ?? 0);
  const [walletId, setWalletId] = useState<string>(() => {
    if (editingTx) return editingTx.walletId;
    if (prefillGoal && initialType === "transfer") {
      const other = wallets.find((w) => w.id !== prefillGoal.walletId);
      if (other) return other.id;
    }
    if (prefillGoal?.walletId && initialType === "income") {
      return prefillGoal.walletId;
    }
    if (lastSel.walletId && wallets.some((w) => w.id === lastSel.walletId)) {
      return lastSel.walletId;
    }
    return firstWalletId;
  });
  const [toWalletId, setToWalletId] = useState<string>(() => {
    if (editingTx?.toWalletId) return editingTx.toWalletId;
    if (prefillGoal?.walletId) return prefillGoal.walletId;
    const diff = wallets.find((w) => w.id !== walletId);
    return diff?.id ?? secondWalletId;
  });
  const [goalId, setGoalId] = useState<string>(editingTx?.goalId ?? prefillGoal?.goalId ?? "");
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
  const [items, setItems] = useState<OcrItem[]>(() => parseExistingItems(editingTx?.items));
  const [attachedReceiptIds, setAttachedReceiptIds] = useState<string[]>(() =>
    parseReceiptIds(editingTx?.receiptIds),
  );
  const [offlinePending, setOfflinePending] = useState<PendingOfflineAttachment[]>([]);
  const [isReceiptMode, setIsReceiptMode] = useState<boolean>(true);
  const [uploadStage, setUploadStage] = useState<"idle" | "compressing" | "uploading" | "scanning">(
    "idle",
  );
  const [uploadPct, setUploadPct] = useState<number>(0);
  const [quotaError, setQuotaError] = useState<boolean>(false);
  const [viewerReceipt, setViewerReceipt] = useState<LocalReceiptIndexRow | null>(null);
  const [consentOpen, setConsentOpen] = useState<boolean>(() =>
    Boolean(autoScanTrigger && ocrConsent === "unset"),
  );
  const [localConsentOverride, setLocalConsentOverride] = useState<
    "unset" | "granted" | "local-only"
  >(ocrConsent);
  const [ocrDraft, setOcrDraft] = useState<OcrResult | null>(null);
  const [ocrFields, setOcrFields] = useState<{
    amount: boolean;
    category: boolean;
    date: boolean;
    merchant: boolean;
  }>({ amount: false, category: false, date: false, merchant: false });
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const [voiceOpen, setVoiceOpen] = useState<boolean>(false);
  const [localAiConsent, setLocalAiConsent] = useState<"unset" | "granted" | "declined">(aiConsent);
  const [voiceTranscript, setVoiceTranscript] = useState<string>("");
  const [voiceDraftLoading, setVoiceDraftLoading] = useState<boolean>(false);
  const [voiceDraftCard, setVoiceDraftCard] = useState<Extract<DataCard, { kind: "draft" }> | null>(
    null,
  );
  const effectiveAiConsent = localAiConsent !== "unset" ? localAiConsent : aiConsent;

  const uploadAbortRef = useRef<AbortController | null>(null);
  const attachFileRef = useRef<HTMLInputElement | null>(null);
  const ocrFileRef = useRef<HTMLInputElement | null>(null);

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
  const effectiveConsent = localConsentOverride !== "unset" ? localConsentOverride : ocrConsent;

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

  function applyOcrDraft(result: OcrResult): void {
    setOcrDraft(result);
    const nextFlags = { amount: false, category: false, date: false, merchant: false };

    if (result.total !== null && result.total > 0) {
      setTxType("expense");
      setAmount(result.total);
      nextFlags.amount = true;
    }
    if (result.merchant) {
      setMerchant(result.merchant);
      nextFlags.merchant = true;
    }
    if (result.date) {
      const timeStr = (result.time ?? dateTimeLocal.slice(11, 16)) || "12:00";
      setDateTimeLocal(`${result.date}T${timeStr}`);
      nextFlags.date = true;
    }
    if (result.suggestedCategory) {
      const targetName = result.suggestedCategory.trim().toLowerCase();
      const matchedCat = categories.find(
        (c) => c.kind === "expense" && c.name.toLowerCase() === targetName,
      );
      if (matchedCat) {
        setCategoryId(matchedCat.id);
        nextFlags.category = true;
      }
    }
    if (result.items.length > 0) {
      setItems(result.items);
    }

    setOcrFields(nextFlags);
  }

  function handleScanButtonClick(): void {
    if (effectiveConsent === "unset") {
      setConsentOpen(true);
      return;
    }
    ocrFileRef.current?.click();
  }

  async function processFileSelection(file: Blob, runOcr: boolean): Promise<void> {
    setError(null);
    setQuotaError(false);

    if (totalAttachedCount >= 3) {
      setError(ID_TEXT.receipts.maxPerTxError);
      return;
    }

    setUploadStage("compressing");
    setUploadPct(0);

    try {
      const mode = runOcr || isReceiptMode ? "receipt" : "photo";
      const compressed = await compressReceiptFile(file, mode);

      const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
      if (isOffline) {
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
        if (runOcr) {
          setUploadStage("scanning");
          const localRes = await runLocalTesseractOcr(compressed.imageBlob);
          applyOcrDraft(localRes);
        }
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

      if (runOcr) {
        setUploadStage("scanning");
        let ocrResult: OcrResult | null = null;
        if (effectiveConsent === "granted") {
          const ocrResp = await apiFetch<{
            provider: "gemini" | "workers-ai" | "none";
            result: OcrResult | null;
          }>("/api/ocr", getToken, {
            method: "POST",
            body: JSON.stringify({ receiptId: uploaded.id }),
          }).catch(() => ({ provider: "none" as const, result: null }));
          ocrResult = ocrResp.result;
        }

        if (!ocrResult) {
          ocrResult = await runLocalTesseractOcr(compressed.imageBlob);
        }
        applyOcrDraft(ocrResult);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError(null);
      } else if (err instanceof ApiError && err.code === "QUOTA_EXCEEDED") {
        setQuotaError(true);
        setError(err.message);
      } else {
        setError(err instanceof Error ? err.message : "Gagal memproses foto struk.");
      }
    } finally {
      uploadAbortRef.current = null;
      setUploadStage("idle");
      setUploadPct(0);
    }
  }

  async function handleFileInputChange(
    e: ChangeEvent<HTMLInputElement>,
    runOcr: boolean,
  ): Promise<void> {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await processFileSelection(file, runOcr);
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
        goalId: goalId ? goalId : null,
        note: note.trim(),
        merchant: trimmedMerchant.length > 0 ? trimmedMerchant : null,
        items,
        occurredAt,
        receiptIds: attachedReceiptIds,
        source: ocrDraft ? "ocr" : "manual",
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

      if (!editingTx && savedTx.type === "expense" && onBudgetAlert) {
        const [allBudgets, allTxs] = await Promise.all([
          localDb.budgets.where("userId").equals(userId).toArray(),
          localDb.transactions.where("userId").equals(userId).toArray(),
        ]);
        const alertMsg = evaluateBudgetThresholdToast({
          budgets: allBudgets,
          transactions: allTxs,
          savedTx,
          periodMode,
          payday,
        });
        if (alertMsg) {
          onBudgetAlert(alertMsg);
        }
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
  const lowConfidenceAmount = ocrDraft !== null && ocrFields.amount && ocrDraft.confidence < 0.6;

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

        {ocrDraft && ocrDraft.provider !== "gemini" ? (
          <StatusNotice tone="neutral" message={ID_TEXT.ocr.fallbackNotice} />
        ) : null}
        {ocrDraft && ocrDraft.total === null ? (
          <StatusNotice tone="warn" message={ID_TEXT.ocr.scanEmptyFallback} />
        ) : null}
        {lowConfidenceAmount ? (
          <StatusNotice tone="warn" message={ID_TEXT.ocr.lowConfidenceHint} />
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
              <OcrFieldBadge visible={ocrFields.amount} />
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
            className="tabular-nums fgzm-amount-desktop-input"
            style={{
              minHeight: "var(--touch-min)",
              width: "100%",
              padding: "8px 10px",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--border)",
              borderBottom: lowConfidenceAmount
                ? "2px solid var(--warn)"
                : "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              color: "var(--text)",
              fontSize: "var(--text-base)",
              textAlign: "right",
            }}
          />
        </div>

        <NumericKeypad value={amount} onChange={setAmount} />

        {/* Quick Actions: Scan struk & Lampirkan foto */}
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

          <input
            ref={ocrFileRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label={ID_TEXT.ocr.scanButton}
            onChange={(e) => {
              void handleFileInputChange(e, true);
            }}
            style={{ display: "none" }}
          />
          <input
            ref={attachFileRef}
            type="file"
            accept="image/*"
            capture="environment"
            aria-label={ID_TEXT.receipts.attachLabel}
            onChange={(e) => {
              void handleFileInputChange(e, false);
            }}
            style={{ display: "none" }}
          />

          {uploadStage !== "idle" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <MeterBar
                label={
                  uploadStage === "compressing"
                    ? ID_TEXT.receipts.compressing
                    : uploadStage === "scanning"
                      ? ID_TEXT.ocr.scanning
                      : ID_TEXT.receipts.uploading(uploadPct)
                }
                value={
                  uploadStage === "compressing" ? 25 : uploadStage === "scanning" ? 85 : uploadPct
                }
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
            <div
              data-tour="voice-and-keypad-area"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: "8px",
              }}
            >
              <div data-tour="scan-receipt-btn" style={{ display: "flex", minWidth: 0 }}>
                <Button
                  variant="secondary"
                  fullWidth
                  disabled={totalAttachedCount >= 3 || submitting}
                  icon={<ScanLine size={16} strokeWidth={1.75} aria-hidden="true" />}
                  style={{ padding: "0 10px", fontSize: "var(--text-sm)" }}
                  onClick={handleScanButtonClick}
                >
                  {ID_TEXT.ocr.scanButton}
                </Button>
              </div>
              <div style={{ display: "flex", minWidth: 0 }}>
                <Button
                  variant="secondary"
                  fullWidth
                  disabled={totalAttachedCount >= 3 || submitting}
                  icon={<Paperclip size={16} strokeWidth={1.75} aria-hidden="true" />}
                  style={{ padding: "0 10px", fontSize: "var(--text-sm)" }}
                  onClick={() => {
                    attachFileRef.current?.click();
                  }}
                >
                  {ID_TEXT.receipts.attachLabel}
                </Button>
              </div>
            </div>
          )}

          {!editingTx ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                icon={<Mic size={16} strokeWidth={1.75} aria-hidden="true" />}
                onClick={() => {
                  setVoiceOpen((prev) => !prev);
                }}
              >
                {ID_TEXT.voice.buttonLabel}
              </Button>

              {voiceOpen ? (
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
                  {effectiveAiConsent !== "granted" ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <p style={{ margin: 0, fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                        {ID_TEXT.ai.consentBody}
                      </p>
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => {
                          void (async () => {
                            await apiFetch("/api/me", getToken, {
                              method: "PATCH",
                              body: JSON.stringify({ settings: { aiConsent: "granted" } }),
                            });
                            setLocalAiConsent("granted");
                            await onRefreshMe();
                          })();
                        }}
                      >
                        {ID_TEXT.ai.consentAccept}
                      </Button>
                    </div>
                  ) : (
                    <>
                      <VoiceInputControl
                        getToken={getToken}
                        disabled={voiceDraftLoading}
                        onTranscript={(text) => {
                          setVoiceTranscript(text);
                        }}
                      />

                      <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                        <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
                          {ID_TEXT.voice.transcriptLabel}
                        </span>
                        <textarea
                          aria-label={ID_TEXT.voice.transcriptLabel}
                          placeholder={ID_TEXT.voice.transcriptPlaceholder}
                          rows={2}
                          value={voiceTranscript}
                          onChange={(e) => {
                            setVoiceTranscript(e.target.value);
                          }}
                          style={{
                            padding: "8px 10px",
                            borderRadius: "var(--radius)",
                            border: "1px solid var(--border)",
                            backgroundColor: "var(--bg)",
                            color: "var(--text)",
                            fontFamily: "inherit",
                            fontSize: "var(--text-sm)",
                          }}
                        />
                      </label>

                      <Button
                        type="button"
                        variant="primary"
                        disabled={voiceDraftLoading || voiceTranscript.trim().length === 0}
                        onClick={() => {
                          void (async () => {
                            setError(null);
                            setVoiceDraftLoading(true);
                            try {
                              const resp = await apiFetch<AiDraftResponse>(
                                "/api/ai/draft",
                                getToken,
                                {
                                  method: "POST",
                                  body: JSON.stringify({ text: voiceTranscript.trim() }),
                                },
                              );
                              setVoiceDraftCard(resp.card);
                            } catch (err: unknown) {
                              setError(err instanceof Error ? err.message : ID_TEXT.apiError);
                            } finally {
                              setVoiceDraftLoading(false);
                            }
                          })();
                        }}
                      >
                        {voiceDraftLoading
                          ? ID_TEXT.voice.generatingDraft
                          : ID_TEXT.voice.buildDraftButton}
                      </Button>

                      {voiceDraftCard ? (
                        <AiDataCard
                          card={voiceDraftCard}
                          userId={userId}
                          wallets={wallets}
                          categories={categories}
                          onDraftSaved={() => {
                            onClose();
                          }}
                        />
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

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

          {offlinePending.length > 0 ? (
            <StatusNotice tone="warn" message={ID_TEXT.receipts.offlineQueuedNotice} />
          ) : null}

          {attachedReceiptIds.length > 0 || offlinePending.length > 0 ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
              {attachedReceiptIds.map((rid) => {
                const indexRow = receiptMap.get(rid);
                return (
                  <ReceiptThumbnail
                    key={rid}
                    receiptId={rid}
                    getToken={getToken}
                    onClick={() => {
                      setViewerReceipt(
                        indexRow ?? {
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
                        },
                      );
                    }}
                  />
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

        {txType !== "transfer" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
              {ID_TEXT.tx.categoryLabel}
              <OcrFieldBadge visible={ocrFields.category} />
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

        {goals.length > 0 ? (
          <label style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <span style={{ fontSize: "var(--text-sm)", fontWeight: 500, color: "var(--text)" }}>
              {ID_TEXT.tx.goalLabel}
            </span>
            <select
              aria-label={ID_TEXT.tx.goalLabel}
              value={goalId}
              onChange={(e) => {
                setGoalId(e.target.value);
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
              <option value="">{ID_TEXT.tx.noGoalOption}</option>
              {goals.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
            <OcrFieldBadge visible={ocrFields.date} />
          </span>
          <Input
            label={ID_TEXT.tx.dateTimeLabel}
            type="datetime-local"
            value={dateTimeLocal}
            onChange={(e) => {
              setDateTimeLocal(e.target.value);
            }}
          />
        </div>

        <Input
          label={ID_TEXT.tx.noteLabel}
          placeholder={ID_TEXT.tx.notePlaceholder}
          value={note}
          maxLength={240}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />

        <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
          <Input
            label={
              ocrFields.merchant
                ? `${ID_TEXT.tx.merchantLabel} (${ID_TEXT.ocr.fromOcrTooltip})`
                : ID_TEXT.tx.merchantLabel
            }
            placeholder={ID_TEXT.tx.merchantPlaceholder}
            value={merchant}
            maxLength={80}
            onChange={(e) => {
              setMerchant(e.target.value);
            }}
          />
          {items.length > 0 ? (
            <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
              {ID_TEXT.ocr.itemsCountNote(items.length)}
            </span>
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

      <OcrConsentDialog
        open={consentOpen}
        getToken={getToken}
        onResolved={(choice) => {
          setLocalConsentOverride(choice);
          setConsentOpen(false);
          void onRefreshMe();
          ocrFileRef.current?.click();
        }}
        onClose={() => {
          setConsentOpen(false);
        }}
      />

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
          key={`${editingTx?.id ?? "new"}:${String(Boolean(props.autoScanTrigger))}:${props.prefillGoal?.goalId ?? ""}`}
          userId={props.userId}
          wallets={props.wallets}
          categories={props.categories}
          goals={props.goals ?? []}
          receipts={props.receipts}
          ocrConsent={props.ocrConsent}
          aiConsent={props.aiConsent ?? "unset"}
          periodMode={props.periodMode ?? "calendar"}
          payday={props.payday ?? null}
          autoScanTrigger={props.autoScanTrigger ?? false}
          prefillGoal={props.prefillGoal ?? null}
          onRefreshMe={props.onRefreshMe}
          getToken={props.getToken}
          editingTx={editingTx ?? null}
          onClose={onClose}
          onDeleted={props.onDeleted}
          {...(props.onBudgetAlert ? { onBudgetAlert: props.onBudgetAlert } : {})}
        />
      ) : null}
    </BottomSheet>
  );
}
