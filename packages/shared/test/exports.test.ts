import { describe, expect, it } from "vitest";
import {
  buildExportCsvString,
  buildExportFileName,
  buildExportReportData,
  validateExportCustomRange,
} from "../src/exports.js";

describe("M11 Export helpers (PRD F10)", () => {
  it("validates custom ranges up to 12 months (366 days) and builds clean filenames", () => {
    expect(validateExportCustomRange("2026-01-01", "2026-12-31").ok).toBe(true);
    expect(validateExportCustomRange("2025-01-01", "2026-02-01").ok).toBe(false);
    expect(validateExportCustomRange("2026-05-10", "2026-05-01").ok).toBe(false);

    expect(buildExportFileName("2026-12", "pdf")).toBe("Rekap-Keuangan_2026-12.pdf");
    expect(buildExportFileName("2026-12", "docx")).toBe("Rekap-Keuangan_2026-12.docx");
    expect(buildExportFileName("2026-12", "csv")).toBe("Rekap-Keuangan_2026-12.csv");
    expect(buildExportFileName("2026-12", "xlsx")).toBe("Rekap-Keuangan_2026-12.xlsx");
  });

  it("computes end-of-period wallet balances, receipt codes S-001+, category shares, and UTF-8 BOM semicolon CSV", () => {
    const report = buildExportReportData({
      userName: "Dina",
      handle: "dina_25",
      createdAtLabel: "2 Des 2026",
      periodLabel: "Desember 2026",
      filePeriodSlug: "2026-12",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      wallets: [
        {
          id: "w-cash",
          name: "Tunai",
          type: "cash",
          openingBalance: 1_000_000,
          balance: 900_000,
          archived: 0,
        },
      ],
      categories: [
        { id: "c-makan", name: "Makan & Minum", kind: "expense", color: "#B4533F" },
        { id: "c-gaji", name: "Gaji", kind: "income", color: "#227252" },
      ],
      allTransactions: [
        {
          id: "tx-prev",
          type: "income",
          amount: 500_000,
          walletId: "w-cash",
          toWalletId: null,
          categoryId: "c-gaji",
          note: "Saldo bulan lalu",
          merchant: null,
          occurredAt: Date.parse("2026-11-28T10:00:00+07:00"),
          localDate: "2026-11-28",
          receiptIds: [],
          deleted: 0,
        },
        {
          id: "tx-1",
          type: "expense",
          amount: 28_000,
          walletId: "w-cash",
          toWalletId: null,
          categoryId: "c-makan",
          note: "Kopi; Susu",
          merchant: "Kopi Kenangan",
          occurredAt: Date.parse("2026-12-01T09:00:00+07:00"),
          localDate: "2026-12-01",
          receiptIds: ["rec-1"],
          deleted: 0,
        },
        {
          id: "tx-future",
          type: "expense",
          amount: 100_000,
          walletId: "w-cash",
          toWalletId: null,
          categoryId: "c-makan",
          note: "Belanja Januari",
          merchant: null,
          occurredAt: Date.parse("2027-01-03T12:00:00+07:00"),
          localDate: "2027-01-03",
          receiptIds: ["rec-future"],
          deleted: 0,
        },
      ],
      budget: {
        period: "2026-12",
        totalAmount: 500_000,
        basis: "manual",
        positions: [
          {
            id: "pos-1",
            name: "Makan",
            bp: 10_000,
            color: "#7B1F24",
            categoryIds: ["c-makan"],
            goalId: null,
          },
        ],
      },
    });

    // Wallet end balance includes Nov income (1_000_000 + 500_000 - 28_000 = 1_472_000), ignores Jan 2027 tx
    expect(report.walletBalances[0]?.endBalance).toBe(1_472_000);
    expect(report.summary).toEqual({
      income: 0,
      expense: 28_000,
      net: -28_000,
      txCount: 1,
    });
    expect(report.receiptAttachments).toHaveLength(1);
    expect(report.receiptAttachments[0]).toMatchObject({
      code: "S-001",
      receiptId: "rec-1",
      merchantOrNote: "Kopi Kenangan",
      amount: 28_000,
    });
    expect(report.budgetRows[0]?.spentAmount).toBe(28_000);

    const csv = buildExportCsvString(report);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain(
      "Tanggal;Waktu (WIB);Tipe;Nominal (Rp);Kategori;Dompet;Dompet Tujuan;Toko;Catatan;Kode Struk",
    );
    expect(csv).toContain('"Kopi; Susu"');
    expect(csv).toContain("S-001");
  });
});
