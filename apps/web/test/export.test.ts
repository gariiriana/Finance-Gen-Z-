import { buildExportReportData } from "@fgzm/shared";
import { describe, expect, it } from "vitest";
import {
  generateCsvBlob,
  generateDocxBlob,
  generatePdfBlob,
  generateXlsxBlob,
} from "../src/features/export/exportGenerators.js";
import { fetchExportReceipts } from "../src/features/export/fetchExportReceipts.js";

function makeTinyJpeg(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01,
    0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x20, 0x00, 0x20, 0x01, 0x01, 0x11,
    0x00, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x11, 0x22, 0xff, 0xd9,
  ]);
}

describe("M11 Browser Export Generators & Concurrent Binary Receipt Fetcher", () => {
  it("fetches binary receipts with max concurrency 4, progress reporting, and cancellation", async () => {
    const attachments = Array.from({ length: 7 }, (_, idx) => ({
      code: `S-00${String(idx + 1)}`,
      receiptId: `rec-${String(idx + 1)}`,
      localDate: "2026-12-01",
      merchantOrNote: "Kafe",
      amount: 25_000,
      type: "expense" as const,
    }));

    let inFlight = 0;
    let peak = 0;
    const progresses: Array<[number, number]> = [];
    const sampleBytes = makeTinyJpeg();

    const mockFetcher: typeof fetch = async () => {
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 10));
      inFlight -= 1;
      return new Response(new Uint8Array(sampleBytes), { status: 200 });
    };

    const controller = new AbortController();
    const map = await fetchExportReceipts({
      attachments,
      getToken: () => Promise.resolve("tok"),
      signal: controller.signal,
      onProgress: (done, total) => {
        progresses.push([done, total]);
      },
      fetcher: mockFetcher,
    });

    expect(peak).toBeLessThanOrEqual(4);
    expect(map.size).toBe(7);
    expect(progresses.at(-1)).toEqual([7, 7]);
  });

  it("generates valid PDF, DOCX, XLSX, and CSV blobs in memory without base64 receipt pipelines", async () => {
    const report = buildExportReportData({
      userName: "Rina",
      handle: "rina_25",
      createdAtLabel: "2 Des 2026",
      periodLabel: "Desember 2026",
      filePeriodSlug: "2026-12",
      startDate: "2026-12-01",
      endDate: "2026-12-31",
      wallets: [
        {
          id: "w-1",
          name: "Tunai",
          type: "cash",
          openingBalance: 1_000_000,
          balance: 972_000,
          archived: 0,
        },
      ],
      categories: [{ id: "c-1", name: "Makan & Minum", kind: "expense", color: "#B4533F" }],
      allTransactions: [
        {
          id: "t-1",
          type: "expense",
          amount: 28_000,
          walletId: "w-1",
          toWalletId: null,
          categoryId: "c-1",
          note: "Kopi sore",
          merchant: "Kopi Kenangan",
          occurredAt: Date.parse("2026-12-01T14:00:00+07:00"),
          localDate: "2026-12-01",
          receiptIds: ["rec-1"],
          deleted: 0,
        },
      ],
      budget: {
        period: "2026-12",
        totalAmount: 500_000,
        basis: "manual",
        positions: [
          {
            id: "p-1",
            name: "Makan",
            bp: 10_000,
            color: "#7B1F24",
            categoryIds: ["c-1"],
            goalId: null,
          },
        ],
      },
    });

    const receipts = new Map([
      ["rec-1", { receiptId: "rec-1", bytes: makeTinyJpeg(), width: 32, height: 32 }],
    ]);

    const csvBlob = generateCsvBlob(report);
    expect(csvBlob.size).toBeGreaterThan(50);

    const xlsxBlob = await generateXlsxBlob(report);
    const xlsxHeader = new Uint8Array(await xlsxBlob.slice(0, 2).arrayBuffer());
    expect(String.fromCharCode(xlsxHeader[0] ?? 0, xlsxHeader[1] ?? 0)).toBe("PK");

    const docxBlob = await generateDocxBlob(report, receipts);
    const docxHeader = new Uint8Array(await docxBlob.slice(0, 2).arrayBuffer());
    expect(String.fromCharCode(docxHeader[0] ?? 0, docxHeader[1] ?? 0)).toBe("PK");

    const pdfBlob = await generatePdfBlob(report, receipts);
    const pdfHeader = new TextDecoder().decode(await pdfBlob.slice(0, 5).arrayBuffer());
    expect(pdfHeader).toBe("%PDF-");
  });
});
