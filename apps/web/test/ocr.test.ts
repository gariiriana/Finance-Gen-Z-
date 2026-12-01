import { describe, expect, it } from "vitest";
import { RECEIPT_FIXTURES } from "../src/features/receipts/__fixtures__/receiptsFixtures.js";
import {
  normalizeRupiahToken,
  parseReceiptText,
} from "../src/features/receipts/parseReceiptText.js";

describe("M6 Receipt text parser (PRD §11.2, F4)", () => {
  const fixedNow = new Date("2026-12-01T10:00:00+07:00").getTime();

  it("normalizes varied Rupiah number formats accurately", () => {
    expect(normalizeRupiahToken("45.500")).toBe(45500);
    expect(normalizeRupiahToken("45,500")).toBe(45500);
    expect(normalizeRupiahToken("Rp 45.500,00")).toBe(45500);
    expect(normalizeRupiahToken("Rp. 125.000,-")).toBe(125000);
    expect(normalizeRupiahToken("1.250.000")).toBe(1250000);
    expect(normalizeRupiahToken("1,250,000.00")).toBe(1250000);
  });

  it("parses all 15 Indonesian receipt fixtures accurately including totals, merchant, and date", () => {
    expect(RECEIPT_FIXTURES.length).toBeGreaterThanOrEqual(15);

    let totalMatches = 0;
    for (const fixture of RECEIPT_FIXTURES) {
      const parsed = parseReceiptText(fixture.text, fixedNow);
      if (parsed.total === fixture.expectedTotal) {
        totalMatches += 1;
      }
      expect(parsed.total, `${fixture.id} total`).toBe(fixture.expectedTotal);
      expect(parsed.merchant, `${fixture.id} merchant`).toBe(fixture.expectedMerchant);
      expect(parsed.date, `${fixture.id} date`).toBe(fixture.expectedDate);
      if (fixture.expectedCategory) {
        expect(parsed.suggestedCategory, `${fixture.id} category`).toBe(fixture.expectedCategory);
      }
      expect(parsed.provider).toBe("tesseract");
    }

    expect(totalMatches).toBe(RECEIPT_FIXTURES.length);
  });
});
