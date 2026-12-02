import { RECEIPT_MAX_PER_USER, formatShortDateId, toLocalDateWib } from "@fgzm/shared";
import { Download, Trash2, X, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, StatusNotice } from "../../components/ui/index.js";
import { ID_TEXT } from "../../i18n/id.js";
import type { LocalReceiptIndexRow } from "../../sync/db.js";
import { deleteReceiptRemote, fetchReceiptBlob } from "./api.js";

export interface ReceiptViewerProps {
  open: boolean;
  userId: string;
  receipt: LocalReceiptIndexRow | null;
  totalUsed: number;
  getToken: () => Promise<string>;
  onClose: () => void;
  onDeleted?: (receiptId: string) => void;
  readOnly?: boolean;
}

export function ReceiptViewer({
  open,
  userId,
  receipt,
  totalUsed,
  getToken,
  onClose,
  onDeleted,
  readOnly = false,
}: ReceiptViewerProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [blobData, setBlobData] = useState<Blob | null>(null);
  const [zoom, setZoom] = useState<number>(1);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const receiptId = receipt?.id;

  useEffect(() => {
    if (!open || !receiptId) return;
    const controller = new AbortController();
    let createdUrl: string | null = null;

    void fetchReceiptBlob(receiptId, "full", getToken, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        createdUrl = URL.createObjectURL(blob);
        setBlobData(blob);
        setObjectUrl(createdUrl);
        setError(null);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : ID_TEXT.receipts.expiredBadge);
        }
      });

    return () => {
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
      setObjectUrl(null);
      setBlobData(null);
      setZoom(1);
    };
  }, [open, receiptId, getToken]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open || !receipt) return null;

  const expiresDateLabel = formatShortDateId(toLocalDateWib(receipt.expiresAt));

  function handleDownload(): void {
    if (!blobData || !receipt) return;
    const dlUrl = URL.createObjectURL(blobData);
    const a = document.createElement("a");
    a.href = dlUrl;
    a.download = `struk-${receipt.id}.jpg`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => {
      URL.revokeObjectURL(dlUrl);
    }, 1000);
  }

  async function handleDelete(): Promise<void> {
    if (!receipt) return;
    setDeleting(true);
    try {
      await deleteReceiptRemote(userId, receipt.id, getToken);
      onDeleted?.(receipt.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal menghapus struk.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ID_TEXT.receipts.viewerTitle}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 60,
        backgroundColor: "var(--bg)",
        display: "flex",
        flexDirection: "column",
      }}
    >
      <header
        style={{
          padding: "10px 14px",
          borderBottom: "1px solid var(--border)",
          backgroundColor: "var(--surface)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "2px", minWidth: 0 }}>
          <strong style={{ fontSize: "var(--text-base)" }}>{ID_TEXT.receipts.viewerTitle}</strong>
          <span style={{ fontSize: "var(--text-xs)", color: "var(--text-2)" }}>
            {ID_TEXT.receipts.quotaBadge(totalUsed, RECEIPT_MAX_PER_USER)} ·{" "}
            {ID_TEXT.receipts.expiresAtLabel(expiresDateLabel)}
          </span>
        </div>

        <Button
          variant="secondary"
          aria-label={ID_TEXT.common.close}
          icon={<X size={18} strokeWidth={1.75} aria-hidden="true" />}
          onClick={onClose}
        >
          {ID_TEXT.common.close}
        </Button>
      </header>

      <div
        style={{
          flex: "1 1 auto",
          overflow: "auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "16px",
          backgroundColor: "var(--surface-2)",
        }}
      >
        {error ? (
          <StatusNotice tone="warn" message={error} />
        ) : objectUrl ? (
          <img
            src={objectUrl}
            alt={ID_TEXT.receipts.viewerTitle}
            style={{
              maxWidth: zoom === 1 ? "100%" : "none",
              maxHeight: zoom === 1 ? "100%" : "none",
              width: zoom === 1 ? "auto" : `${String(zoom * 100)}%`,
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--border)",
            }}
          />
        ) : (
          <span style={{ color: "var(--text-2)", fontSize: "var(--text-sm)" }}>
            {ID_TEXT.common.loading}
          </span>
        )}
      </div>

      <footer
        style={{
          padding: "10px 14px",
          borderTop: "1px solid var(--border)",
          backgroundColor: "var(--surface)",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
        }}
      >
        <div style={{ display: "flex", gap: "8px" }}>
          <Button
            variant="secondary"
            disabled={zoom <= 1}
            icon={<ZoomOut size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              setZoom((z) => Math.max(1, z - 0.5));
            }}
          >
            {ID_TEXT.receipts.zoomOut}
          </Button>
          <Button
            variant="secondary"
            disabled={zoom >= 3}
            icon={<ZoomIn size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={() => {
              setZoom((z) => Math.min(3, z + 0.5));
            }}
          >
            {ID_TEXT.receipts.zoomIn}
          </Button>
        </div>

        <div style={{ display: "flex", gap: "8px" }}>
          <Button
            variant="secondary"
            disabled={!blobData}
            icon={<Download size={16} strokeWidth={1.75} aria-hidden="true" />}
            onClick={handleDownload}
          >
            {ID_TEXT.receipts.downloadJpeg}
          </Button>
          {!readOnly ? (
            <Button
              variant="danger"
              disabled={deleting}
              icon={<Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => {
                void handleDelete();
              }}
            >
              {ID_TEXT.receipts.deleteReceipt}
            </Button>
          ) : null}
        </div>
      </footer>
    </div>
  );
}
