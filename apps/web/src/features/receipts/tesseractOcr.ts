import type { OcrResult } from "@fgzm/shared";
import { parseReceiptText } from "./parseReceiptText.js";

export const TESSERACT_ASSET_OPTIONS = {
  workerPath: "/tesseract/worker.min.js",
  corePath: "/tesseract",
  langPath: "/tesseract",
  workerBlobURL: false,
} as const;

/**
 * Runs on-device Tesseract OCR (ind+eng, PSM 6) using self-hosted static assets
 * under `/tesseract/` so production CSP `'self'` blocks zero OCR resources.
 */
export async function runLocalTesseractOcr(imageBlob: Blob): Promise<OcrResult> {
  const Tesseract = await import("tesseract.js");
  const { createWorker, OEM, PSM } = Tesseract;

  const worker = await createWorker(["ind", "eng"], OEM.LSTM_ONLY, {
    ...TESSERACT_ASSET_OPTIONS,
  });
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
    });
    const result = await worker.recognize(imageBlob);
    return parseReceiptText(result.data.text);
  } finally {
    await worker.terminate();
  }
}
