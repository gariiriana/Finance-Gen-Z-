import type { OcrResult } from "@fgzm/shared";
import { parseReceiptText } from "./parseReceiptText.js";

/**
 * Runs on-device Tesseract OCR (ind+eng, PSM 6) cleanly without polluting the main bundle
 * and parses the extracted text into an OcrResult draft.
 */
export async function runLocalTesseractOcr(imageBlob: Blob): Promise<OcrResult> {
  const Tesseract = await import("tesseract.js");
  const { createWorker, PSM } = Tesseract;

  const worker = await createWorker(["ind", "eng"]);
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
