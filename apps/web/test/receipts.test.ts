import { describe, expect, it } from "vitest";
import { MAX_INPUT_FILE_BYTES, compressReceiptFile } from "../src/features/receipts/compress.js";
import {
  applyGrayscaleContrast,
  computeScaledSize,
} from "../src/features/receipts/compressCore.js";

describe("M5 Receipt compression, EXIF removal, and sizing helpers", () => {
  it("computes scaled dimensions with longest edge capped", () => {
    expect(computeScaledSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(computeScaledSize(1200, 2400, 1600)).toEqual({ width: 800, height: 1600 });
    expect(computeScaledSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it("applies monochrome contrast filter across RGBA pixel buffers", () => {
    const px = new Uint8ClampedArray([255, 0, 0, 255, 240, 240, 240, 255]);
    applyGrayscaleContrast(px);
    // Monochrome: R === G === B for each pixel
    expect(px[0]).toBe(px[1]);
    expect(px[1]).toBe(px[2]);
    expect(px[4]).toBe(px[5]);
    expect(px[5]).toBe(px[6]);
  });

  it("rejects input images over 10 MB immediately", async () => {
    const oversized = new Blob([new Uint8Array(MAX_INPUT_FILE_BYTES + 1)], {
      type: "image/jpeg",
    });
    await expect(compressReceiptFile(oversized, "receipt")).rejects.toThrow(/maksimal 10 MB/);
  });
});
