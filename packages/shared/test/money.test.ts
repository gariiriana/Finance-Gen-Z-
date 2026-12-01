import { describe, expect, it } from "vitest";
import {
  UNICODE_MINUS,
  assertIntegerRupiah,
  formatCompactRupiah,
  formatRupiah,
  formatSignedRupiah,
} from "../src/index.js";

describe("money utilities", () => {
  it("formats integer RupiahAmounts accurately", () => {
    expect(formatRupiah(0)).toBe("Rp0");
    expect(formatRupiah(7_000_000)).toBe("Rp7.000.000");
    expect(formatRupiah(1_250_000)).toBe("Rp1.250.000");
    expect(formatRupiah(-45_000)).toBe(`${UNICODE_MINUS}Rp45.000`);
  });

  it("formats signed transactions with Unicode minus for expenses", () => {
    expect(formatSignedRupiah(2_000_000, "income")).toBe("+Rp2.000.000");
    expect(formatSignedRupiah(45_000, "expense")).toBe(`${UNICODE_MINUS}Rp45.000`);
    expect(formatSignedRupiah(500_000, "transfer")).toBe("Rp500.000");
  });

  it("formats compact Rupiah for chart axes and wallet previews", () => {
    expect(formatCompactRupiah(7_000_000)).toBe("7,0 jt");
    expect(formatCompactRupiah(850_000)).toBe("850 rb");
    expect(formatCompactRupiah(500)).toBe("500");
    expect(formatCompactRupiah(-1_500_000)).toBe(`${UNICODE_MINUS}1,5 jt`);
  });

  it("rejects non-integer / float Rupiah amounts", () => {
    expect(() => assertIntegerRupiah(1000.5)).toThrow(RangeError);
    expect(() => formatRupiah(Number.NaN)).toThrow(RangeError);
    expect(() => formatSignedRupiah(12.34, "expense")).toThrow(RangeError);
  });
});
