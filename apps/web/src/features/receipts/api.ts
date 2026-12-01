import { createUlid } from "@fgzm/shared";
import { ApiError, apiFetch } from "../../lib/api.js";
import { ensureLocalDbOpen, localDb, type LocalReceiptIndexRow } from "../../sync/db.js";
import { notifyLocalWrite } from "../../sync/engine.js";

export interface UploadedReceiptDto {
  id: string;
  txId: string | null;
  width: number;
  height: number;
  bytes: number;
  createdAt: number;
  expiresAt: number;
  updatedSeq: number;
  sha256: string;
}

export async function uploadReceiptWithProgress(params: {
  getToken: () => Promise<string>;
  imageBlob: Blob;
  thumbBlob: Blob;
  txId?: string | null;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<UploadedReceiptDto> {
  const token = await params.getToken();
  const formData = new FormData();
  formData.append("image", params.imageBlob, "receipt.jpg");
  formData.append("thumb", params.thumbBlob, "thumb.jpg");
  if (params.txId) {
    formData.append("txId", params.txId);
  }

  return new Promise<UploadedReceiptDto>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/receipts");
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    const handleAbort = () => {
      xhr.abort();
    };
    if (params.signal) {
      if (params.signal.aborted) {
        reject(new DOMException("Dibatalkan", "AbortError"));
        return;
      }
      params.signal.addEventListener("abort", handleAbort, { once: true });
    }

    xhr.upload.addEventListener("progress", (evt) => {
      if (evt.lengthComputable && evt.total > 0) {
        const pct = Math.max(0, Math.min(100, Math.round((evt.loaded / evt.total) * 100)));
        params.onProgress?.(pct);
      }
    });

    xhr.addEventListener("load", () => {
      params.signal?.removeEventListener("abort", handleAbort);
      let parsed: {
        receipt?: UploadedReceiptDto;
        error?: { code?: string; message?: string };
      } | null;
      try {
        parsed = JSON.parse(xhr.responseText) as {
          receipt?: UploadedReceiptDto;
          error?: { code?: string; message?: string };
        };
      } catch {
        parsed = null;
      }

      if (xhr.status >= 200 && xhr.status < 300 && parsed?.receipt) {
        params.onProgress?.(100);
        resolve(parsed.receipt);
        return;
      }

      reject(
        new ApiError(
          xhr.status || 500,
          parsed?.error?.code ?? "UPLOAD_FAILED",
          parsed?.error?.message ?? "Gagal mengunggah foto struk.",
        ),
      );
    });

    xhr.addEventListener("error", () => {
      params.signal?.removeEventListener("abort", handleAbort);
      reject(new ApiError(0, "NETWORK_ERROR", "Koneksi terputus saat mengunggah struk."));
    });

    xhr.addEventListener("abort", () => {
      params.signal?.removeEventListener("abort", handleAbort);
      reject(new DOMException("Dibatalkan", "AbortError"));
    });

    xhr.send(formData);
  });
}

export async function saveUploadedReceiptToLocalIndex(
  userId: string,
  dto: UploadedReceiptDto,
): Promise<void> {
  await ensureLocalDbOpen();
  const row: LocalReceiptIndexRow = {
    id: dto.id,
    userId,
    txId: dto.txId,
    width: dto.width,
    height: dto.height,
    bytes: dto.bytes,
    ocr: null,
    createdAt: dto.createdAt,
    expiresAt: dto.expiresAt,
    updatedSeq: dto.updatedSeq,
    deleted: 0,
  };
  await localDb.receipts_index.put(row);
  await notifyLocalWrite();
}

export async function queueReceiptUploadOffline(
  userId: string,
  input: {
    txId: string | null;
    imageBlob: Blob;
    thumbBlob: Blob;
    width: number;
    height: number;
  },
): Promise<string> {
  await ensureLocalDbOpen();
  const id = createUlid();
  await localDb.receipt_upload_queue.put({
    id,
    userId,
    txId: input.txId,
    imageBlob: input.imageBlob,
    thumbBlob: input.thumbBlob,
    width: input.width,
    height: input.height,
    createdAt: Date.now(),
  });
  await notifyLocalWrite();
  return id;
}

export async function fetchReceiptBlob(
  receiptId: string,
  variant: "full" | "thumb",
  getToken: () => Promise<string>,
  signal?: AbortSignal,
): Promise<Blob> {
  const token = await getToken();
  const url =
    variant === "thumb" ? `/api/receipts/${receiptId}/thumb` : `/api/receipts/${receiptId}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    ...(signal ? { signal } : {}),
  });

  if (!res.ok) {
    throw new ApiError(res.status, "RECEIPT_LOAD_FAILED", "Foto struk tidak tersedia.");
  }

  return res.blob();
}

export async function deleteReceiptRemote(
  userId: string,
  receiptId: string,
  getToken: () => Promise<string>,
): Promise<void> {
  await apiFetch<{ ok: true }>(`/api/receipts/${receiptId}`, getToken, { method: "DELETE" });
  await ensureLocalDbOpen();
  await localDb.transaction("rw", [localDb.receipts_index, localDb.transactions], async () => {
    const existing = await localDb.receipts_index.get(receiptId);
    if (existing && existing.userId === userId) {
      await localDb.receipts_index.put({ ...existing, deleted: 1 });
      if (existing.txId) {
        const tx = await localDb.transactions.get(existing.txId);
        if (tx && tx.userId === userId) {
          let ids: string[] = [];
          try {
            const parsed: unknown = JSON.parse(tx.receiptIds);
            if (Array.isArray(parsed)) {
              ids = parsed.filter((v): v is string => typeof v === "string" && v !== receiptId);
            }
          } catch {
            ids = [];
          }
          await localDb.transactions.put({ ...tx, receiptIds: JSON.stringify(ids) });
        }
      }
    }
  });
  await notifyLocalWrite();
}
