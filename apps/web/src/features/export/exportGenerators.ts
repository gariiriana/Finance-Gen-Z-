import {
  APP_NAME,
  buildExportCsvString,
  formatBpPercent,
  formatRupiah,
  formatShortDateId,
  formatSignedExportAmount,
  type ExportReportData,
} from "@fgzm/shared";
import type { FetchedReceiptBinary } from "./fetchExportReceipts.js";

function fitRect(
  srcW: number,
  srcH: number,
  maxW: number,
  maxH: number,
): { width: number; height: number } {
  if (srcW <= 0 || srcH <= 0) return { width: maxW, height: maxH };
  const ratio = Math.min(maxW / srcW, maxH / srcH);
  return {
    width: Math.max(10, srcW * ratio),
    height: Math.max(10, srcH * ratio),
  };
}

function getLastAutoTableFinalY(doc: unknown, fallback: number): number {
  const candidate = doc as { lastAutoTable?: { finalY?: number } };
  return candidate.lastAutoTable?.finalY ?? fallback;
}

export async function generatePdfBlob(
  report: ExportReportData,
  receipts: ReadonlyMap<string, FetchedReceiptBinary>,
): Promise<Blob> {
  const [{ jsPDF }, autoTableMod] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const autoTable = autoTableMod.default;
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 14;
  const contentW = pageWidth - marginX * 2;

  // 1. Sampul
  doc.setFillColor(179, 52, 58); // --brand #B3343A
  doc.rect(marginX, 16, 26, 2.5, "F");

  doc.setTextColor(31, 23, 22);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.text(`Laporan Keuangan`, marginX, 28);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.setTextColor(107, 94, 89);
  doc.text(APP_NAME, marginX, 35);

  doc.setTextColor(31, 23, 22);
  doc.setFontSize(11);
  const identityLine = report.handle ? `${report.userName} (@${report.handle})` : report.userName;
  doc.text(`Pemilik: ${identityLine}`, marginX, 46);
  doc.text(
    `Periode: ${report.periodLabel} (${report.startDate} s/d ${report.endDate})`,
    marginX,
    52,
  );
  doc.text(`Tanggal dibuat: ${report.createdAtLabel}`, marginX, 58);

  // 2. Ringkasan & Saldo Akhir Periode
  let cursorY = 68;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Ringkasan Periode", marginX, cursorY);

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: marginX, right: marginX },
    head: [["Pemasukan", "Pengeluaran", "Selisih", "Jumlah Transaksi"]],
    body: [
      [
        formatRupiah(report.summary.income),
        formatRupiah(report.summary.expense),
        `${report.summary.net >= 0 ? "+" : "−"}${formatRupiah(Math.abs(report.summary.net))}`,
        String(report.summary.txCount),
      ],
    ],
    theme: "grid",
    headStyles: { fillColor: [244, 239, 233], textColor: [31, 23, 22], fontStyle: "bold" },
    styles: { fontSize: 9.5, textColor: [31, 23, 22] },
  });

  cursorY = getLastAutoTableFinalY(doc, cursorY + 20) + 8;

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Saldo Akhir Periode per Dompet", marginX, cursorY);
  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: marginX, right: marginX },
    head: [["Dompet", "Jenis", "Saldo Akhir"]],
    body:
      report.walletBalances.length > 0
        ? report.walletBalances.map((w) => [
            w.name,
            w.type.toUpperCase(),
            formatRupiah(w.endBalance),
          ])
        : [["Tidak ada dompet aktif", "-", formatRupiah(0)]],
    theme: "grid",
    headStyles: { fillColor: [244, 239, 233], textColor: [31, 23, 22], fontStyle: "bold" },
    styles: { fontSize: 9.5, textColor: [31, 23, 22] },
    columnStyles: { 2: { halign: "right" } },
  });

  // 3. Pengeluaran per Kategori (tabel + drawn bar)
  cursorY = getLastAutoTableFinalY(doc, cursorY + 20) + 10;
  if (cursorY > pageHeight - 60) {
    doc.addPage();
    cursorY = 20;
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Pengeluaran per Kategori", marginX, cursorY);

  if (report.categoryBreakdown.length === 0) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.text("Belum ada pengeluaran pada periode ini.", marginX, cursorY + 7);
    cursorY += 14;
  } else {
    autoTable(doc, {
      startY: cursorY + 3,
      margin: { left: marginX, right: marginX },
      head: [["Kategori", "Porsi", "Total"]],
      body: report.categoryBreakdown.map((c) => [
        c.name,
        formatBpPercent(c.shareBp),
        formatRupiah(c.amount),
      ]),
      theme: "grid",
      headStyles: { fillColor: [244, 239, 233], textColor: [31, 23, 22], fontStyle: "bold" },
      styles: { fontSize: 9.5, textColor: [31, 23, 22] },
      columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } },
    });

    cursorY = getLastAutoTableFinalY(doc, cursorY + 20) + 6;
    const maxCatAmount = Math.max(1, ...report.categoryBreakdown.map((c) => c.amount));
    const barMaxW = contentW - 55;

    for (const item of report.categoryBreakdown.slice(0, 8)) {
      if (cursorY > pageHeight - 24) {
        doc.addPage();
        cursorY = 20;
      }
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      doc.setTextColor(31, 23, 22);
      doc.text(`${item.name} (${formatBpPercent(item.shareBp)})`, marginX, cursorY + 3);
      doc.setFillColor(244, 239, 233);
      doc.rect(marginX + 52, cursorY, barMaxW, 3.8, "F");
      const barW = Math.max(2, (item.amount / maxCatAmount) * barMaxW);
      doc.setFillColor(63, 53, 50);
      doc.rect(marginX + 52, cursorY, barW, 3.8, "F");
      cursorY += 6;
    }
    cursorY += 4;
  }

  // 4. Realisasi Bagi Dana
  if (report.budgetRows.length > 0) {
    if (cursorY > pageHeight - 50) {
      doc.addPage();
      cursorY = 20;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("Realisasi Bagi Dana", marginX, cursorY);
    autoTable(doc, {
      startY: cursorY + 3,
      margin: { left: marginX, right: marginX },
      head: [["Pos", "Porsi", "Jatah", "Terpakai", "Sisa"]],
      body: report.budgetRows.map((b) => [
        b.name,
        formatBpPercent(b.percentBp),
        formatRupiah(b.allocatedAmount),
        formatRupiah(b.spentAmount),
        b.remainingAmount >= 0
          ? formatRupiah(b.remainingAmount)
          : `−${formatRupiah(Math.abs(b.remainingAmount))}`,
      ]),
      theme: "grid",
      headStyles: { fillColor: [244, 239, 233], textColor: [31, 23, 22], fontStyle: "bold" },
      styles: { fontSize: 9, textColor: [31, 23, 22] },
      columnStyles: {
        1: { halign: "right" },
        2: { halign: "right" },
        3: { halign: "right" },
        4: { halign: "right" },
      },
    });
    cursorY = getLastAutoTableFinalY(doc, cursorY + 20) + 10;
  }

  // 5. Tabel Transaksi
  if (cursorY > pageHeight - 50) {
    doc.addPage();
    cursorY = 20;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text("Daftar Transaksi", marginX, cursorY);

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: marginX, right: marginX },
    head: [["Tanggal", "Kategori", "Dompet", "Catatan / Toko", "Struk", "Nominal"]],
    body:
      report.transactions.length > 0
        ? report.transactions.map((t) => [
            formatShortDateId(t.localDate),
            t.categoryName,
            t.type === "transfer" ? `${t.walletName} -> ${t.toWalletName}` : t.walletName,
            [t.merchant, t.note].filter(Boolean).join(" · ") || "-",
            t.receiptCodes.join(", ") || "-",
            formatSignedExportAmount(t.type, t.amount),
          ])
        : [["-", "Belum ada transaksi pada periode ini.", "-", "-", "-", "-"]],
    theme: "grid",
    headStyles: { fillColor: [244, 239, 233], textColor: [31, 23, 22], fontStyle: "bold" },
    styles: { fontSize: 8.5, textColor: [31, 23, 22] },
    columnStyles: { 5: { halign: "right" } },
  });

  // 6. Lampiran Foto Struk (maks 2 per halaman, biner Uint8Array tanpa base64)
  const validAttachments = report.receiptAttachments.filter((att) => receipts.has(att.receiptId));
  if (validAttachments.length > 0) {
    doc.addPage();
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text("Lampiran Foto Struk", marginX, 20);

    validAttachments.forEach((att, idx) => {
      const slotOnPage = idx % 2;
      if (idx > 0 && slotOnPage === 0) {
        doc.addPage();
      }
      const blockTop = idx < 2 && slotOnPage === 0 ? 28 : slotOnPage === 0 ? 20 : 148;
      const bin = receipts.get(att.receiptId);
      if (!bin) return;

      const caption = `${att.code} · ${formatShortDateId(att.localDate)} · ${att.merchantOrNote} · ${formatSignedExportAmount(att.type, att.amount)}`;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(31, 23, 22);
      doc.text(caption, marginX, blockTop);

      const box = fitRect(bin.width, bin.height, contentW, 108);
      doc.addImage(bin.bytes, "JPEG", marginX, blockTop + 4, box.width, box.height);
    });
  }

  // Footer di semua halaman
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(107, 94, 89);
    doc.text(`Dibuat dengan ${APP_NAME}`, marginX, pageHeight - 10);
    doc.text(
      `Halaman ${String(p)} dari ${String(totalPages)}`,
      pageWidth - marginX,
      pageHeight - 10,
      {
        align: "right",
      },
    );
  }

  return doc.output("blob");
}

export async function generateDocxBlob(
  report: ExportReportData,
  receipts: ReadonlyMap<string, FetchedReceiptBinary>,
): Promise<Blob> {
  const {
    AlignmentType,
    Document,
    Footer,
    HeadingLevel,
    ImageRun,
    Packer,
    PageNumber,
    Paragraph,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = await import("docx");

  function cell(text: string, isHeader = false): InstanceType<typeof TableCell> {
    return new TableCell({
      children: [
        new Paragraph({
          ...(isHeader ? { heading: HeadingLevel.HEADING_4 } : {}),
          children: [
            new TextRun({
              text,
              size: 19,
              color: isHeader ? "7B1F24" : "1F1716",
            }),
          ],
        }),
      ],
    });
  }

  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = [
    new Paragraph({
      text: `Laporan Keuangan · ${APP_NAME}`,
      heading: HeadingLevel.HEADING_1,
    }),
    new Paragraph({
      text: `Pemilik: ${report.handle ? `${report.userName} (@${report.handle})` : report.userName}`,
    }),
    new Paragraph({
      text: `Periode: ${report.periodLabel} (${report.startDate} s/d ${report.endDate})`,
    }),
    new Paragraph({
      text: `Tanggal dibuat: ${report.createdAtLabel}`,
    }),
    new Paragraph({ text: "Ringkasan Periode", heading: HeadingLevel.HEADING_2 }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            cell("Pemasukan", true),
            cell("Pengeluaran", true),
            cell("Selisih", true),
            cell("Transaksi", true),
          ],
        }),
        new TableRow({
          children: [
            cell(formatRupiah(report.summary.income)),
            cell(formatRupiah(report.summary.expense)),
            cell(
              `${report.summary.net >= 0 ? "+" : "−"}${formatRupiah(Math.abs(report.summary.net))}`,
            ),
            cell(String(report.summary.txCount)),
          ],
        }),
      ],
    }),
    new Paragraph({ text: "Saldo Akhir Dompet", heading: HeadingLevel.HEADING_2 }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [cell("Dompet", true), cell("Jenis", true), cell("Saldo Akhir", true)],
        }),
        ...report.walletBalances.map(
          (w) =>
            new TableRow({
              children: [
                cell(w.name),
                cell(w.type.toUpperCase()),
                cell(formatRupiah(w.endBalance)),
              ],
            }),
        ),
      ],
    }),
    new Paragraph({ text: "Pengeluaran per Kategori", heading: HeadingLevel.HEADING_2 }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [cell("Kategori", true), cell("Porsi", true), cell("Total", true)],
        }),
        ...(report.categoryBreakdown.length > 0
          ? report.categoryBreakdown.map(
              (c) =>
                new TableRow({
                  children: [
                    cell(c.name),
                    cell(formatBpPercent(c.shareBp)),
                    cell(formatRupiah(c.amount)),
                  ],
                }),
            )
          : [
              new TableRow({
                children: [cell("Belum ada pengeluaran."), cell("-"), cell(formatRupiah(0))],
              }),
            ]),
      ],
    }),
  ];

  if (report.budgetRows.length > 0) {
    children.push(
      new Paragraph({ text: "Realisasi Bagi Dana", heading: HeadingLevel.HEADING_2 }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              cell("Pos", true),
              cell("Porsi", true),
              cell("Jatah", true),
              cell("Terpakai", true),
              cell("Sisa", true),
            ],
          }),
          ...report.budgetRows.map(
            (b) =>
              new TableRow({
                children: [
                  cell(b.name),
                  cell(formatBpPercent(b.percentBp)),
                  cell(formatRupiah(b.allocatedAmount)),
                  cell(formatRupiah(b.spentAmount)),
                  cell(
                    b.remainingAmount >= 0
                      ? formatRupiah(b.remainingAmount)
                      : `−${formatRupiah(Math.abs(b.remainingAmount))}`,
                  ),
                ],
              }),
          ),
        ],
      }),
    );
  }

  children.push(
    new Paragraph({ text: "Daftar Transaksi", heading: HeadingLevel.HEADING_2 }),
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({
          children: [
            cell("Tanggal", true),
            cell("Kategori", true),
            cell("Dompet", true),
            cell("Catatan", true),
            cell("Struk", true),
            cell("Nominal", true),
          ],
        }),
        ...(report.transactions.length > 0
          ? report.transactions.map(
              (t) =>
                new TableRow({
                  children: [
                    cell(formatShortDateId(t.localDate)),
                    cell(t.categoryName),
                    cell(
                      t.type === "transfer" ? `${t.walletName} -> ${t.toWalletName}` : t.walletName,
                    ),
                    cell([t.merchant, t.note].filter(Boolean).join(" · ") || "-"),
                    cell(t.receiptCodes.join(", ") || "-"),
                    cell(formatSignedExportAmount(t.type, t.amount)),
                  ],
                }),
            )
          : [
              new TableRow({
                children: [
                  cell("-"),
                  cell("Belum ada transaksi."),
                  cell("-"),
                  cell("-"),
                  cell("-"),
                  cell("-"),
                ],
              }),
            ]),
      ],
    }),
  );

  const validAttachments = report.receiptAttachments.filter((att) => receipts.has(att.receiptId));
  if (validAttachments.length > 0) {
    children.push(new Paragraph({ text: "Lampiran Foto Struk", heading: HeadingLevel.HEADING_2 }));
    for (const att of validAttachments) {
      const bin = receipts.get(att.receiptId);
      if (!bin) continue;
      const box = fitRect(bin.width, bin.height, 360, 420);
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          children: [
            new TextRun({
              text: `${att.code} · ${formatShortDateId(att.localDate)} · ${att.merchantOrNote} · ${formatSignedExportAmount(att.type, att.amount)}`,
            }),
          ],
        }),
        new Paragraph({
          children: [
            new ImageRun({
              data: bin.bytes,
              type: "jpg",
              transformation: {
                width: Math.round(box.width),
                height: Math.round(box.height),
              },
            }),
          ],
        }),
      );
    }
  }

  const doc = new Document({
    sections: [
      {
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun(`Dibuat dengan ${APP_NAME} · Halaman `),
                  new TextRun({ children: [PageNumber.CURRENT] }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}

export function generateCsvBlob(report: ExportReportData): Blob {
  return new Blob([buildExportCsvString(report)], {
    type: "text/csv;charset=utf-8;",
  });
}

export async function generateXlsxBlob(report: ExportReportData): Promise<Blob> {
  const { default: writeXlsxFile } = await import("write-excel-file/browser");

  const txSheetData = [
    [
      { value: "Tanggal", fontWeight: "bold" as const },
      { value: "Kategori", fontWeight: "bold" as const },
      { value: "Tipe", fontWeight: "bold" as const },
      { value: "Dompet", fontWeight: "bold" as const },
      { value: "Dompet Tujuan", fontWeight: "bold" as const },
      { value: "Toko", fontWeight: "bold" as const },
      { value: "Catatan", fontWeight: "bold" as const },
      { value: "Kode Struk", fontWeight: "bold" as const },
      { value: "Nominal (Rp)", fontWeight: "bold" as const },
    ],
    ...report.transactions.map((t) => [
      { type: String, value: t.localDate },
      { type: String, value: t.categoryName },
      {
        type: String,
        value: t.type === "income" ? "Masuk" : t.type === "transfer" ? "Transfer" : "Keluar",
      },
      { type: String, value: t.walletName },
      { type: String, value: t.toWalletName },
      { type: String, value: t.merchant },
      { type: String, value: t.note },
      { type: String, value: t.receiptCodes.join(", ") },
      { type: Number, value: t.amount },
    ]),
  ];

  const summarySheetData = [
    [
      { value: "Ringkasan", fontWeight: "bold" as const },
      { value: "Nilai", fontWeight: "bold" as const },
    ],
    [{ value: "Periode" }, { type: String, value: report.periodLabel }],
    [{ value: "Total Pemasukan" }, { type: Number, value: report.summary.income }],
    [{ value: "Total Pengeluaran" }, { type: Number, value: report.summary.expense }],
    [{ value: "Selisih" }, { type: Number, value: report.summary.net }],
    [{ value: "Jumlah Transaksi" }, { type: Number, value: report.summary.txCount }],
    [{ value: "" }, { value: "" }],
    [
      { value: "Dompet", fontWeight: "bold" as const },
      { value: "Saldo Akhir Periode", fontWeight: "bold" as const },
    ],
    ...report.walletBalances.map((w) => [
      { type: String, value: w.name },
      { type: Number, value: w.endBalance },
    ]),
  ];

  const metaSheetData = [
    [
      { value: "Aplikasi", fontWeight: "bold" as const },
      { type: String, value: APP_NAME },
    ],
    [
      { value: "Pemilik" },
      {
        type: String,
        value: report.handle ? `${report.userName} (@${report.handle})` : report.userName,
      },
    ],
    [{ value: "Periode" }, { type: String, value: `${report.startDate} s/d ${report.endDate}` }],
    [{ value: "Tanggal dibuat" }, { type: String, value: report.createdAtLabel }],
  ];

  return writeXlsxFile([
    { sheet: "Transaksi", data: txSheetData },
    { sheet: "Ringkasan", data: summarySheetData },
    { sheet: APP_NAME, data: metaSheetData },
  ]).toBlob();
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}
