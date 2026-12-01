import { sanitizeOcrResult, type OcrResult } from "@fgzm/shared";

const MONTHS_MAP: Record<string, number> = {
  jan: 1,
  januari: 1,
  feb: 2,
  februari: 2,
  mar: 3,
  maret: 3,
  apr: 4,
  april: 4,
  mei: 5,
  may: 5,
  jun: 6,
  juni: 6,
  jul: 7,
  juli: 7,
  agu: 8,
  agt: 8,
  agustus: 8,
  aug: 8,
  sep: 9,
  september: 9,
  okt: 10,
  oktober: 10,
  oct: 10,
  nov: 11,
  november: 11,
  des: 12,
  desember: 12,
  dec: 12,
};

/**
 * Normalizes Indonesian/mixed receipt currency strings such as
 * "Rp 45.500,00", "45,500", "Rp125.000,-", "1.250.000" into integer Rupiah.
 */
export function normalizeRupiahToken(raw: string): number | null {
  let cleaned = raw.replace(/rp\.?/gi, "").replace(/idr/gi, "").replace(/,-$/, "").trim();

  if (!cleaned || !/\d/.test(cleaned)) return null;
  cleaned = cleaned.replace(/\s+/g, "");

  // Strip optional leading minus or enclosing parentheses
  cleaned = cleaned.replace(/^[-+(]+|[)]+$/g, "");

  // Handle decimal ",00" or ".00" (exactly 2 trailing digits after decimal delimiter)
  if (/^\d{1,3}(?:\.\d{3})+,\d{2}$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -3).replace(/\./g, "");
  } else if (/^\d{1,3}(?:,\d{3})+\.\d{2}$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -3).replace(/,/g, "");
  } else if (/^\d+,\d{2}$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -3);
  } else if (/^\d+\.\d{2}$/.test(cleaned)) {
    cleaned = cleaned.slice(0, -3);
  } else if (/^\d{1,3}(?:[.,]\d{3})+$/.test(cleaned)) {
    cleaned = cleaned.replace(/[.,]/g, "");
  } else {
    cleaned = cleaned.replace(/[.,]/g, "");
  }

  if (!/^\d+$/.test(cleaned)) return null;
  const parsed = Number.parseInt(cleaned, 10);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return null;
  return parsed;
}

function extractLastMoneyOnLine(line: string): number | null {
  const matches = line.match(/(?:rp\.?\s*)?\d[\d.,]*(?:,-)?/gi);
  if (!matches || matches.length === 0) return null;
  for (let i = matches.length - 1; i >= 0; i -= 1) {
    const token = matches[i];
    if (!token) continue;
    // Skip bare percentages like "11%" or bare small qty markers if adjacent to "%"
    const idx = line.lastIndexOf(token);
    if (line[idx + token.length] === "%") continue;
    const val = normalizeRupiahToken(token);
    if (val !== null && val >= 100) {
      return val;
    }
  }
  return null;
}

function parseReceiptDate(text: string): string | null {
  // 1. ISO YYYY-MM-DD
  const iso = /\b(20\d{2})-(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])\b/.exec(text);
  if (iso) {
    return `${iso[1] ?? "2026"}-${(iso[2] ?? "01").padStart(2, "0")}-${(iso[3] ?? "01").padStart(2, "0")}`;
  }

  // 2. DD/MM/YYYY or DD-MM-YYYY or DD.MM.YY
  const dmy = /\b(0?[1-9]|[12]\d|3[01])[./-](0?[1-9]|1[0-2])[./-](\d{2,4})\b/.exec(text);
  if (dmy) {
    const day = (dmy[1] ?? "01").padStart(2, "0");
    const mon = (dmy[2] ?? "01").padStart(2, "0");
    const rawYear = dmy[3] ?? "2026";
    const year = rawYear.length === 2 ? `20${rawYear}` : rawYear;
    return `${year}-${mon}-${day}`;
  }

  // 3. DD MMM YYYY (e.g., 01 Des 2026 or 15 Mei 26)
  const named = /\b(0?[1-9]|[12]\d|3[01])\s+([A-Za-z]+)\s+(\d{2,4})\b/.exec(text);
  if (named) {
    const monNum = MONTHS_MAP[(named[2] ?? "").toLowerCase()];
    if (monNum) {
      const day = (named[1] ?? "01").padStart(2, "0");
      const rawYear = named[3] ?? "2026";
      const year = rawYear.length === 2 ? `20${rawYear}` : rawYear;
      return `${year}-${String(monNum).padStart(2, "0")}-${day}`;
    }
  }

  return null;
}

function parseReceiptTime(text: string): string | null {
  const match = /\b([01]?\d|2[0-3])[:.]([0-5]\d)(?:[:.][0-5]\d)?\b/.exec(text);
  if (!match) return null;
  const hh = (match[1] ?? "00").padStart(2, "0");
  const mm = match[2] ?? "00";
  return `${hh}:${mm}`;
}

function detectMerchant(lines: readonly string[]): string | null {
  const skipHeader =
    /^(struk|nota|receipt|invoice|telp|tlp|npwp|jl\.?|jalan|tgl|tanggal|kasir|no\.?\s*trx)/i;
  for (const line of lines) {
    const clean = line.trim();
    if (clean.length < 3) continue;
    if (skipHeader.test(clean)) continue;
    if (/^\d+$/.test(clean.replace(/[\s./:-]/g, ""))) continue;
    const letters = clean.match(/[A-Za-z]/g) ?? [];
    if (letters.length >= 3) {
      return clean.slice(0, 80);
    }
  }
  return null;
}

function detectPaymentMethod(text: string): string | null {
  if (/\bqris\b/i.test(text)) return "QRIS";
  if (/\bgopay\b/i.test(text)) return "GoPay";
  if (/\bovo\b/i.test(text)) return "OVO";
  if (/\bdana\b/i.test(text)) return "DANA";
  if (/\bshopeepay\b/i.test(text)) return "ShopeePay";
  if (/\bdebit\b/i.test(text)) return "Kartu Debit";
  if (/\b(kredit|credit|visa|mastercard)\b/i.test(text)) return "Kartu Kredit";
  if (/\b(tunai|cash)\b/i.test(text)) return "Tunai";
  return null;
}

function matchCategoryKeywords(haystack: string): string | null {
  if (/(spbu|pertamina|shell|bbm|bensin|pertalite|pertamax|gojek|grab|parkir|tol)/.test(haystack)) {
    return "Transportasi";
  }
  if (/(apotek|kimia farma|k24|klinik|dokter|obat|vitamin|rumah sakit|halodoc)/.test(haystack)) {
    return "Kesehatan";
  }
  if (/(pln|token|listrik|pdam|pulsa|paket data|internet|telkom|indihome)/.test(haystack)) {
    return "Tagihan & Pulsa";
  }
  if (/(bioskop|cinema|xxi|cgv|netflix|spotify|game|tiket konser)/.test(haystack)) {
    return "Hiburan";
  }
  if (
    /(indomaret|alfamart|alfamidi|supermarket|hypermart|transmart|shopee|tokopedia|belanja)/.test(
      haystack,
    )
  ) {
    return "Belanja";
  }
  if (
    /(kopi|coffee|cafe|kafe|resto|warung|makan|bakmi|ayam|nasi|bakery|roti|teh|boba|kenangan|fore|starbucks)/.test(
      haystack,
    )
  ) {
    return "Makan & Minum";
  }
  return null;
}

function suggestCategory(text: string, merchant: string | null): string | null {
  if (merchant) {
    const byMerchant = matchCategoryKeywords(merchant.toLowerCase());
    if (byMerchant) return byMerchant;
  }
  return matchCategoryKeywords(text.toLowerCase());
}

export function parseReceiptText(rawText: string, nowMs = Date.now()): OcrResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  let total: number | null = null;
  let totalPriority = 0; // higher wins: 3=GRAND TOTAL/TOTAL BAYAR, 2=JUMLAH, 1=TOTAL
  let subtotal: number | null = null;
  let tax: number | null = null;
  let serviceCharge: number | null = null;
  let discount: number | null = null;

  for (const line of lines) {
    const lower = line.toLowerCase();

    // Ignore payment tender & change lines completely for total calculation
    if (/\b(tunai|cash|kembali|kembalian|change|bayar cash|uang diterima)\b/i.test(lower)) {
      continue;
    }

    const amount = extractLastMoneyOnLine(line);
    if (amount === null) continue;

    if (/\bsub\s*-?\s*total\b/i.test(lower)) {
      subtotal = amount;
      continue;
    }

    if (/\b(total item|total qty|qty total|item)\b/i.test(lower)) {
      continue;
    }

    if (
      /\b(grand\s*total|total\s*bayar|total\s*belanja|total\s*tagihan|total\s*pembayaran|nett?\s*total)\b/i.test(
        lower,
      )
    ) {
      total = amount;
      totalPriority = 3;
      continue;
    }

    if (/\b(jumlah\s*bayar|jumlah)\b/i.test(lower) && totalPriority <= 2) {
      total = amount;
      totalPriority = 2;
      continue;
    }

    if (/\btotal\b/i.test(lower) && totalPriority <= 1) {
      total = amount;
      totalPriority = 1;
      continue;
    }

    if (/\b(ppn|pb1|pajak|tax)\b/i.test(lower)) {
      tax = (tax ?? 0) + amount;
      continue;
    }

    if (/\b(service\s*charge|service|svc)\b/i.test(lower)) {
      serviceCharge = (serviceCharge ?? 0) + amount;
      continue;
    }

    if (/\b(diskon|disc|discount|potongan|hemat|voucher)\b/i.test(lower)) {
      discount = (discount ?? 0) + amount;
    }
  }

  const merchant = detectMerchant(lines);
  const date = parseReceiptDate(rawText);
  const time = parseReceiptTime(rawText);
  const paymentMethod = detectPaymentMethod(rawText);
  const suggestedCategory = suggestCategory(rawText, merchant);

  const confidence = total !== null && totalPriority >= 2 ? 0.72 : total !== null ? 0.58 : 0.3;

  const validated = sanitizeOcrResult(
    {
      merchant,
      date,
      time,
      total,
      subtotal,
      tax,
      serviceCharge,
      discount,
      paymentMethod,
      items: [],
      suggestedCategory,
      confidence,
    },
    "tesseract",
    nowMs,
  );

  return (
    validated ?? {
      merchant,
      date: null,
      time: null,
      total: null,
      subtotal: null,
      tax: null,
      serviceCharge: null,
      discount: null,
      paymentMethod,
      items: [],
      suggestedCategory,
      confidence: 0.25,
      provider: "tesseract",
    }
  );
}
