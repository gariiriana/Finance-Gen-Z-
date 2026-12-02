import type { ExportReceiptAttachment } from "@fgzm/shared";

const MAX_CONCURRENT_DOWNLOADS = 4;

export interface FetchedReceiptBinary {
  receiptId: string;
  bytes: Uint8Array;
  width: number;
  height: number;
}

export function readJpegDimensionsFromBytes(bytes: Uint8Array): { width: number; height: number } {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { width: 800, height: 1000 };
  }
  let i = 2;
  while (i + 8 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1];
    if (marker === undefined) break;
    if (
      marker === 0xd8 ||
      marker === 0xd9 ||
      marker === 0x00 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      i += 2;
      continue;
    }
    const segLen = ((bytes[i + 2] ?? 0) << 8) | (bytes[i + 3] ?? 0);
    if (segLen < 2) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && i + 8 < bytes.length) {
      const height = ((bytes[i + 5] ?? 0) << 8) | (bytes[i + 6] ?? 0);
      const width = ((bytes[i + 7] ?? 0) << 8) | (bytes[i + 8] ?? 0);
      if (width > 0 && height > 0) {
        return { width, height };
      }
    }
    i += 2 + segLen;
  }
  return { width: 800, height: 1000 };
}

export async function fetchExportReceipts(params: {
  attachments: readonly ExportReceiptAttachment[];
  getToken: () => Promise<string>;
  signal: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  fetcher?: typeof fetch;
}): Promise<Map<string, FetchedReceiptBinary>> {
  const { attachments, getToken, signal, onProgress, fetcher = fetch } = params;
  const result = new Map<string, FetchedReceiptBinary>();
  if (attachments.length === 0) return result;

  const total = attachments.length;
  let completed = 0;
  let nextIdx = 0;

  onProgress?.(0, total);
  const token = await getToken();

  async function worker(): Promise<void> {
    while (nextIdx < attachments.length) {
      if (signal.aborted) {
        throw new DOMException("Ekspor dibatalkan.", "AbortError");
      }
      const item = attachments[nextIdx];
      nextIdx += 1;
      if (!item) continue;

      try {
        const res = await fetcher(`/api/receipts/${encodeURIComponent(item.receiptId)}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal,
        });
        if (res.ok) {
          const buf = await res.arrayBuffer();
          const bytes = new Uint8Array(buf);
          const dims = readJpegDimensionsFromBytes(bytes);
          result.set(item.receiptId, {
            receiptId: item.receiptId,
            bytes,
            width: dims.width,
            height: dims.height,
          });
        }
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw err;
        }
        // Individual receipt fetch failure skips cleanly without blocking export
      } finally {
        completed += 1;
        onProgress?.(completed, total);
      }
    }
  }

  const workerCount = Math.min(MAX_CONCURRENT_DOWNLOADS, attachments.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return result;
}
