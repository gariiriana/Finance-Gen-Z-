export type CompressionMode = "receipt" | "photo";

export const MAX_INPUT_FILE_BYTES = 10 * 1024 * 1024;
export const RECEIPT_TARGET_BYTES = 300 * 1024;
export const PHOTO_TARGET_BYTES = 400 * 1024;
export const THUMB_TARGET_BYTES = 15 * 1024;

export interface CompressedReceiptResult {
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
}

export function computeScaledSize(
  width: number,
  height: number,
  maxEdge: number,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (longest <= maxEdge || longest === 0) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Applies monochrome high-readability filter for receipt scans without altering geometry.
 */
export function applyGrayscaleContrast(pixels: Uint8ClampedArray): void {
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i] ?? 0;
    const g = pixels[i + 1] ?? 0;
    const b = pixels[i + 2] ?? 0;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    const contrasted = Math.max(0, Math.min(255, Math.round((luma - 128) * 1.18 + 128)));
    pixels[i] = contrasted;
    pixels[i + 1] = contrasted;
    pixels[i + 2] = contrasted;
  }
}

export async function encodeWithSteppedQuality(
  maxBytes: number,
  renderAtQuality: (quality: number, scaleFactor: number) => Promise<Blob>,
): Promise<Blob> {
  const qualities = [0.75, 0.65, 0.55, 0.45, 0.35];
  const scaleFactors = [1, 0.85, 0.7];

  let lastBlob: Blob | null = null;
  for (const scaleFactor of scaleFactors) {
    for (const quality of qualities) {
      const blob = await renderAtQuality(quality, scaleFactor);
      lastBlob = blob;
      if (blob.size <= maxBytes) {
        return blob;
      }
    }
  }

  return lastBlob ?? (await renderAtQuality(0.35, 0.7));
}
