import { describe, expect, it } from "vitest";
import {
  DEFAULT_CATEGORIES,
  extractIndonesianAmounts,
  parseVoiceTranscriptToDrafts,
  type DraftCategoryRef,
  type DraftWalletRef,
} from "../src/index.js";

const SAMPLE_CATEGORIES: DraftCategoryRef[] = DEFAULT_CATEGORIES.map((c) => ({
  id: `cat-${c.slug}`,
  name: c.name,
  kind: c.kind,
}));

const SAMPLE_WALLETS: DraftWalletRef[] = [
  { id: "w-tunai", name: "Tunai", type: "cash" },
  { id: "w-bca", name: "BCA", type: "bank" },
  { id: "w-gopay", name: "GoPay", type: "ewallet" },
];

const FIXED_NOW = Date.UTC(2026, 11, 2, 5, 0, 0); // 2026-12-02 12:00 WIB

describe("M12 Indonesian Money & Voice Draft Parser", () => {
  it("extracts Indonesian slang, word numbers, and decimal millions accurately", () => {
    expect(extractIndonesianAmounts("beli es teh goceng")).toContain(5_000);
    expect(extractIndonesianAmounts("parkir ceban")).toContain(10_000);
    expect(extractIndonesianAmounts("bensin gocap")).toContain(50_000);
    expect(extractIndonesianAmounts("beli baju cepek")).toContain(100_000);
    expect(extractIndonesianAmounts("bonus sejuta")).toContain(1_000_000);
    expect(extractIndonesianAmounts("bakso lima belas ribu")).toContain(15_000);
    expect(extractIndonesianAmounts("kopi 15k")).toContain(15_000);
    expect(extractIndonesianAmounts("bayar kos satu setengah juta")).toContain(1_500_000);
    expect(extractIndonesianAmounts("nabung 1,5 jt di BCA")).toContain(1_500_000);
  });

  it("splits multi-transaction Indonesian sentences, assigns yesterday date, and flags uncertain wallets", () => {
    const drafts = parseVoiceTranscriptToDrafts(
      "Kemarin beli bakso lima belas ribu sama naik gojek 12k terus bayar kopi gopay goceng",
      SAMPLE_CATEGORIES,
      SAMPLE_WALLETS,
      FIXED_NOW,
    );

    expect(drafts).toHaveLength(3);

    expect(drafts[0]).toMatchObject({
      type: "expense",
      amount: 15_000,
      categoryId: "cat-makan",
      walletId: "w-tunai",
    });
    expect(drafts[0]?.needsReview).toContain("wallet"); // No wallet named on clause 1
    expect(drafts[0]?.occurredAt).toBe(FIXED_NOW - 86_400_000);

    expect(drafts[1]).toMatchObject({
      type: "expense",
      amount: 12_000,
      categoryId: "cat-transport",
    });

    expect(drafts[2]).toMatchObject({
      type: "expense",
      amount: 5_000,
      categoryId: "cat-makan",
      walletId: "w-gopay",
    });
    expect(drafts[2]?.needsReview).not.toContain("wallet");
  });

  it("flags amount as needsReview when spoken sentence has no recognizable amount", () => {
    const drafts = parseVoiceTranscriptToDrafts(
      "tadi beli pulsa telkomsel",
      SAMPLE_CATEGORIES,
      SAMPLE_WALLETS,
      FIXED_NOW,
    );

    expect(drafts).toHaveLength(1);
    expect(drafts[0]?.amount).toBe(0);
    expect(drafts[0]?.categoryId).toBe("cat-tagihan");
    expect(drafts[0]?.needsReview).toContain("amount");
  });
});
