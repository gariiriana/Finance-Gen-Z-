import { useEffect, useState } from "react";
import { ID_TEXT } from "../../i18n/id.js";
import { fetchReceiptBlob } from "./api.js";

export interface ReceiptThumbnailProps {
  receiptId: string;
  getToken: () => Promise<string>;
  localPreviewUrl?: string;
  onClick?: () => void;
  size?: number;
}

export function ReceiptThumbnail({
  receiptId,
  getToken,
  localPreviewUrl,
  onClick,
  size = 64,
}: ReceiptThumbnailProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [expired, setExpired] = useState<boolean>(false);

  useEffect(() => {
    if (localPreviewUrl) return;
    const controller = new AbortController();
    let createdUrl: string | null = null;

    void fetchReceiptBlob(receiptId, "thumb", getToken, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        createdUrl = URL.createObjectURL(blob);
        setObjectUrl(createdUrl);
        setExpired(false);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (!controller.signal.aborted) setExpired(true);
      });

    return () => {
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [receiptId, getToken, localPreviewUrl]);

  const src = localPreviewUrl ?? objectUrl;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ID_TEXT.receipts.viewerTitle}
      style={{
        width: `${String(size)}px`,
        height: `${String(size)}px`,
        minWidth: "var(--touch-min)",
        minHeight: "var(--touch-min)",
        padding: 0,
        borderRadius: "var(--radius-sm)",
        border: "1px solid var(--border)",
        backgroundColor: "var(--surface-2)",
        color: "var(--text-2)",
        overflow: "hidden",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "pointer",
        flexShrink: 0,
      }}
    >
      {src ? (
        <img
          src={src}
          alt={ID_TEXT.receipts.viewerTitle}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      ) : (
        <span style={{ fontSize: "10px", textAlign: "center", padding: "4px" }}>
          {expired ? ID_TEXT.receipts.expiredBadge : "…"}
        </span>
      )}
    </button>
  );
}
