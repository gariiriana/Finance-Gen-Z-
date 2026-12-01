import { ID_TEXT } from "../../i18n/id.js";
import {
  MAX_INPUT_FILE_BYTES,
  PHOTO_TARGET_BYTES,
  RECEIPT_TARGET_BYTES,
  THUMB_TARGET_BYTES,
  applyGrayscaleContrast,
  computeScaledSize,
  encodeWithSteppedQuality,
  type CompressedReceiptResult,
  type CompressionMode,
} from "./compressCore.js";
import type { WorkerRequest, WorkerResponse } from "./compress.worker.js";

export { MAX_INPUT_FILE_BYTES } from "./compressCore.js";
export type { CompressedReceiptResult, CompressionMode } from "./compressCore.js";

let nextJobId = 1;

function compressViaWorker(file: Blob, mode: CompressionMode): Promise<CompressedReceiptResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./compress.worker.ts", import.meta.url), {
      type: "module",
    });
    const id = nextJobId;
    nextJobId += 1;

    const cleanup = () => {
      worker.terminate();
    };

    worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
      if (event.data.id !== id) return;
      cleanup();
      if (event.data.ok) {
        resolve({
          imageBlob: event.data.imageBlob,
          thumbBlob: event.data.thumbBlob,
          width: event.data.width,
          height: event.data.height,
        });
      } else {
        reject(new Error(event.data.error));
      }
    });

    worker.addEventListener("error", () => {
      cleanup();
      reject(new Error("Gagal memproses gambar di latar belakang."));
    });

    const req: WorkerRequest = { id, file, mode };
    worker.postMessage(req);
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Browser gagal membuat JPEG."));
      },
      "image/jpeg",
      quality,
    );
  });
}

async function loadImageSource(file: Blob): Promise<{
  source: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  release: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => {
        bitmap.close();
      },
    };
  }

  const objectUrl = URL.createObjectURL(file);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => {
      resolve();
    };
    img.onerror = () => {
      reject(new Error("Gambar tidak bisa dibaca browser."));
    };
    img.src = objectUrl;
  });

  return {
    source: img,
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    release: () => {
      URL.revokeObjectURL(objectUrl);
    },
  };
}

async function compressFallbackCanvas(
  file: Blob,
  mode: CompressionMode,
): Promise<CompressedReceiptResult> {
  const loaded = await loadImageSource(file);
  try {
    const render = async (targetEdge: number, quality: number) => {
      const { width, height } = computeScaledSize(loaded.width, loaded.height, targetEdge);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Kanvas HTML tidak tersedia.");

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(loaded.source, 0, 0, width, height);

      if (mode === "receipt") {
        const imgData = ctx.getImageData(0, 0, width, height);
        applyGrayscaleContrast(imgData.data);
        ctx.putImageData(imgData, 0, 0);
      }

      const blob = await canvasToJpegBlob(canvas, quality);
      return { blob, width, height };
    };

    const targetMaxBytes = mode === "receipt" ? RECEIPT_TARGET_BYTES : PHOTO_TARGET_BYTES;
    let finalW = loaded.width;
    let finalH = loaded.height;

    const imageBlob = await encodeWithSteppedQuality(targetMaxBytes, async (quality, scale) => {
      const out = await render(Math.round(1600 * scale), quality);
      finalW = out.width;
      finalH = out.height;
      return out.blob;
    });

    const thumbBlob = await encodeWithSteppedQuality(THUMB_TARGET_BYTES, async (quality, scale) => {
      const out = await render(Math.round(240 * scale), quality);
      return out.blob;
    });

    return { imageBlob, thumbBlob, width: finalW, height: finalH };
  } finally {
    loaded.release();
  }
}

export async function compressReceiptFile(
  file: Blob,
  mode: CompressionMode = "receipt",
): Promise<CompressedReceiptResult> {
  if (file.size > MAX_INPUT_FILE_BYTES) {
    throw new Error(ID_TEXT.receipts.maxFileSizeError);
  }

  if (
    typeof Worker !== "undefined" &&
    typeof OffscreenCanvas !== "undefined" &&
    typeof createImageBitmap === "function"
  ) {
    try {
      return await compressViaWorker(file, mode);
    } catch {
      // Fall back transparently to main-thread canvas if worker initialization fails
    }
  }

  return compressFallbackCanvas(file, mode);
}
