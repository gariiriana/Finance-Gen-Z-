/// <reference lib="webworker" />

import {
  PHOTO_TARGET_BYTES,
  RECEIPT_TARGET_BYTES,
  THUMB_TARGET_BYTES,
  applyGrayscaleContrast,
  computeScaledSize,
  encodeWithSteppedQuality,
  type CompressionMode,
} from "./compressCore.js";

export interface WorkerRequest {
  id: number;
  file: Blob;
  mode: CompressionMode;
}

export type WorkerResponse =
  | { id: number; ok: true; imageBlob: Blob; thumbBlob: Blob; width: number; height: number }
  | { id: number; ok: false; error: string };

async function renderOffscreenJpeg(
  bitmap: ImageBitmap,
  targetEdge: number,
  mode: CompressionMode,
  quality: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const { width, height } = computeScaledSize(bitmap.width, bitmap.height, targetEdge);
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Gagal menyiapkan kanvas gambar.");
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);

  if (mode === "receipt") {
    const imgData = ctx.getImageData(0, 0, width, height);
    applyGrayscaleContrast(imgData.data);
    ctx.putImageData(imgData, 0, 0);
  }

  const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
  return { blob, width, height };
}

self.addEventListener("message", (event: MessageEvent<WorkerRequest>) => {
  const { id, file, mode } = event.data;

  void (async () => {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    try {
      const targetMaxBytes = mode === "receipt" ? RECEIPT_TARGET_BYTES : PHOTO_TARGET_BYTES;
      let finalW = bitmap.width;
      let finalH = bitmap.height;

      const imageBlob = await encodeWithSteppedQuality(targetMaxBytes, async (quality, scale) => {
        const rendered = await renderOffscreenJpeg(bitmap, Math.round(1600 * scale), mode, quality);
        finalW = rendered.width;
        finalH = rendered.height;
        return rendered.blob;
      });

      const thumbBlob = await encodeWithSteppedQuality(
        THUMB_TARGET_BYTES,
        async (quality, scale) => {
          const rendered = await renderOffscreenJpeg(
            bitmap,
            Math.round(240 * scale),
            mode,
            quality,
          );
          return rendered.blob;
        },
      );

      const response: WorkerResponse = {
        id,
        ok: true,
        imageBlob,
        thumbBlob,
        width: finalW,
        height: finalH,
      };
      self.postMessage(response);
    } catch (err) {
      const response: WorkerResponse = {
        id,
        ok: false,
        error: err instanceof Error ? err.message : "Gagal memproses foto struk.",
      };
      self.postMessage(response);
    } finally {
      bitmap.close();
    }
  })();
});
