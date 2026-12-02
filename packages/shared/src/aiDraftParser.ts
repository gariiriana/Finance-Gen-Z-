import { MAX_TRANSACTION_AMOUNT } from "./constants.js";
import { toLocalDateWib } from "./dates.js";
import type { DataCardDraftItem, DataCardDraftNeedsReview } from "./schemas/ai.js";
import { createUlid } from "./ulid.js";

function parseLocalDateParts(ymd: string): { year: number; month: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  const year = Number.parseInt(m[1] ?? "", 10);
  const month = Number.parseInt(m[2] ?? "", 10);
  const day = Number.parseInt(m[3] ?? "", 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return { year, month, day };
}

export interface DraftCategoryRef {
  id: string;
  name: string;
  kind: "expense" | "income";
  archived?: boolean;
}

export interface DraftWalletRef {
  id: string;
  name: string;
  type: "cash" | "bank" | "ewallet" | "other";
  archived?: boolean;
}

const SLANG_AMOUNTS: Record<string, number> = {
  seceng: 1_000,
  goceng: 5_000,
  ceban: 10_000,
  noban: 20_000,
  noben: 20_000,
  jiban: 20_000,
  gocap: 50_000,
  cepek: 100_000,
  gopek: 500_000,
  sejuta: 1_000_000,
};

const WORD_UNITS: Record<string, number> = {
  nol: 0,
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
  sepuluh: 10,
  sebelas: 11,
};

const WORD_MULTIPLIERS: Record<string, number> = {
  ribu: 1_000,
  rb: 1_000,
  k: 1_000,
  juta: 1_000_000,
  jt: 1_000_000,
};

const DAY_MS = 86_400_000;
const WIB_OFFSET_MS = 7 * 3600 * 1000;

function parseNumericTokenWithDecimals(rawNum: string): number | null {
  const cleaned = rawNum.trim().replace(/\s+/g, "");
  if (!cleaned) return null;

  // Distinguish Indonesian thousands ("45.500" / "1.250.000") vs decimal ("1,5" or "1.5" when < 3 digits after sep)
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(cleaned)) {
    const intPart = cleaned.split(",")[0]?.replaceAll(".", "") ?? "";
    const parsed = Number.parseInt(intPart, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }

  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(cleaned)) {
    const intPart = cleaned.split(".")[0]?.replaceAll(",", "") ?? "";
    const parsed = Number.parseInt(intPart, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }

  const normalizedDecimal = cleaned.replace(",", ".");
  const val = Number.parseFloat(normalizedDecimal);
  return Number.isFinite(val) ? val : null;
}

function parseIndonesianWordGroup(tokens: string[]): number | null {
  if (tokens.length === 0) return null;

  let current = 0;
  let total = 0;
  let consumedAny = false;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i] ?? "";
    if (tok === "setengah" || tok === "stengah") {
      current += 0.5;
      consumedAny = true;
      continue;
    }
    if (tok in WORD_UNITS) {
      current += WORD_UNITS[tok] ?? 0;
      consumedAny = true;
      continue;
    }
    if (tok === "belas") {
      current = current > 0 ? current + 10 : 10;
      consumedAny = true;
      continue;
    }
    if (tok === "puluh") {
      current = (current || 1) * 10;
      consumedAny = true;
      continue;
    }
    if (tok === "ratus" || tok === "seratus") {
      current = tok === "seratus" ? current + 100 : (current || 1) * 100;
      consumedAny = true;
      continue;
    }
    if (tok === "seribu") {
      total += (current || 1) * 1_000;
      current = 0;
      consumedAny = true;
      continue;
    }
    if (tok === "sejuta") {
      total += 1_000_000;
      current = 0;
      consumedAny = true;
      continue;
    }
    if (tok === "ribu" || tok === "rb") {
      total += (current || 1) * 1_000;
      current = 0;
      consumedAny = true;
      continue;
    }
    if (tok === "juta" || tok === "jt") {
      total += (current || 1) * 1_000_000;
      current = 0;
      consumedAny = true;
      continue;
    }
    if (/^\d+([.,]\d+)?$/.test(tok)) {
      const parsed = parseNumericTokenWithDecimals(tok);
      if (parsed !== null) {
        current += parsed;
        consumedAny = true;
        continue;
      }
    }
    if (consumedAny) {
      break;
    }
  }

  if (!consumedAny) return null;
  const combined = Math.round(total + current);
  if (combined <= 0 || combined > MAX_TRANSACTION_AMOUNT) return null;
  return combined;
}

/**
 * Extracts integer Rupiah amounts from natural Indonesian text (digits, decimals, word numbers, slang).
 */
export function extractIndonesianAmounts(rawText: string): number[] {
  const results: number[] = [];
  const lower = rawText.toLowerCase();

  // 1. Direct numeric expressions with optional unit: "15k", "15rb", "1,5 jt", "Rp45.500", "25000"
  const numRegex =
    /(?:rp\s*)?(\d{1,3}(?:[.,]\d{3})+|\d+(?:[.,]\d{1,2})?)\s*(juta|jt|ribu|rb|k)?\b/gi;
  let match: RegExpExecArray | null;
  while ((match = numRegex.exec(lower)) !== null) {
    const rawNum = match[1] ?? "";
    const unit = (match[2] ?? "").toLowerCase();
    const base = parseNumericTokenWithDecimals(rawNum);
    if (base === null || base <= 0) continue;

    // Avoid treating bare dates/times/years like "2026" or "12" unless preceded by Rp or unit or >= 1000
    const hasRpPrefix = /rp\s*$/i.test(lower.slice(Math.max(0, match.index - 4), match.index + 3));
    const multiplier = unit && unit in WORD_MULTIPLIERS ? (WORD_MULTIPLIERS[unit] ?? 1) : 1;
    const value = Math.round(base * multiplier);

    if (
      value > 0 &&
      value <= MAX_TRANSACTION_AMOUNT &&
      (multiplier > 1 || hasRpPrefix || value >= 500)
    ) {
      results.push(value);
    }
  }

  // 2. Slang tokens
  const words = lower
    .replace(/[^\p{L}\p{N}.,\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

  for (let i = 0; i < words.length; i += 1) {
    const w = words[i] ?? "";
    if (w in SLANG_AMOUNTS) {
      results.push(SLANG_AMOUNTS[w] ?? 0);
    }
  }

  // 3. Spoken Indonesian number phrases ("lima belas ribu", "satu setengah juta", "dua ratus lima puluh ribu")
  const numberKeywords = new Set([
    ...Object.keys(WORD_UNITS),
    "belas",
    "puluh",
    "ratus",
    "seratus",
    "seribu",
    "sejuta",
    "ribu",
    "rb",
    "juta",
    "jt",
    "setengah",
    "stengah",
  ]);

  let i = 0;
  while (i < words.length) {
    const tok = words[i] ?? "";
    if (
      numberKeywords.has(tok) ||
      (/^\d+([.,]\d+)?$/.test(tok) &&
        i + 1 < words.length &&
        numberKeywords.has(words[i + 1] ?? ""))
    ) {
      const group: string[] = [tok];
      let j = i + 1;
      while (j < words.length && numberKeywords.has(words[j] ?? "")) {
        group.push(words[j] ?? "");
        j += 1;
      }
      const hasScaleWord = group.some((g) =>
        ["ribu", "rb", "juta", "jt", "seribu", "sejuta", "ratus", "seratus"].includes(g),
      );
      if (hasScaleWord) {
        const parsed = parseIndonesianWordGroup(group);
        if (parsed !== null && parsed >= 500) {
          results.push(parsed);
        }
      }
      i = j;
    } else {
      i += 1;
    }
  }

  return Array.from(new Set(results));
}

function resolvePrimaryClauseAmount(clause: string): number | null {
  const lower = clause.toLowerCase();

  // Check spoken phrase first if it has scale word with words ("satu setengah juta", "lima belas ribu")
  const tokens = lower
    .replace(/[^\p{L}\p{N}.,\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

  const scaleWords = new Set(["ribu", "rb", "juta", "jt", "seribu", "sejuta"]);
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i] ?? "";
    if (t in SLANG_AMOUNTS) {
      return SLANG_AMOUNTS[t] ?? null;
    }
    if (
      t in WORD_UNITS ||
      t === "seratus" ||
      t === "seribu" ||
      t === "sejuta" ||
      t === "setengah"
    ) {
      const slice: string[] = [t];
      let j = i + 1;
      while (
        j < tokens.length &&
        (tokens[j] === "belas" ||
          tokens[j] === "puluh" ||
          tokens[j] === "ratus" ||
          tokens[j] === "seratus" ||
          tokens[j] === "setengah" ||
          tokens[j] === "stengah" ||
          (tokens[j] ?? "") in WORD_UNITS ||
          scaleWords.has(tokens[j] ?? ""))
      ) {
        slice.push(tokens[j] ?? "");
        j += 1;
      }
      if (slice.some((s) => scaleWords.has(s) || s === "seribu" || s === "sejuta")) {
        const val = parseIndonesianWordGroup(slice);
        if (val !== null) return val;
      }
    }
  }

  const extracted = extractIndonesianAmounts(clause);
  return extracted[0] ?? null;
}

const WEEKDAY_NAMES_ID: Array<{ name: string; jsDay: number }> = [
  { name: "minggu", jsDay: 0 },
  { name: "senin", jsDay: 1 },
  { name: "selasa", jsDay: 2 },
  { name: "rabu", jsDay: 3 },
  { name: "kamis", jsDay: 4 },
  { name: "jumat", jsDay: 5 },
  { name: "jum'at", jsDay: 5 },
  { name: "sabtu", jsDay: 6 },
];

export function resolveRelativeWibTimestamp(
  textOrIso: string | null | undefined,
  nowMs = Date.now(),
): {
  occurredAt: number;
  confident: boolean;
} {
  if (!textOrIso || !textOrIso.trim()) {
    return { occurredAt: nowMs, confident: true };
  }
  const trimmed = textOrIso.trim();

  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const parts = parseLocalDateParts(trimmed.slice(0, 10));
    if (parts) {
      const utcMid = Date.UTC(parts.year, parts.month - 1, parts.day, 5, 0, 0); // 12:00 WIB
      return { occurredAt: utcMid, confident: true };
    }
  }

  const lower = trimmed.toLowerCase();
  const wibTodayStr = toLocalDateWib(nowMs);
  const parts = parseLocalDateParts(wibTodayStr);
  const baseNoonMs = parts ? Date.UTC(parts.year, parts.month - 1, parts.day, 5, 0, 0) : nowMs;

  if (lower.includes("kemarin lusa")) {
    return { occurredAt: baseNoonMs - 2 * DAY_MS, confident: true };
  }
  if (lower.includes("kemarin") || lower.includes("semalam") || lower.includes("tadi malam")) {
    return { occurredAt: baseNoonMs - DAY_MS, confident: true };
  }
  if (lower.includes("hari ini") || lower.includes("tadi") || lower.includes("barusan")) {
    return { occurredAt: nowMs, confident: true };
  }

  const todayWibDay = new Date(nowMs + WIB_OFFSET_MS).getUTCDay();
  for (const wd of WEEKDAY_NAMES_ID) {
    if (lower.includes(wd.name)) {
      let diff = todayWibDay - wd.jsDay;
      if (diff <= 0) diff += 7;
      return { occurredAt: baseNoonMs - diff * DAY_MS, confident: true };
    }
  }

  return { occurredAt: nowMs, confident: false };
}

const EXPENSE_CATEGORY_SYNONYMS: Array<{ slugHint: string; keywords: string[] }> = [
  {
    slugHint: "makan",
    keywords: [
      "makan",
      "minum",
      "kopi",
      "bakso",
      "nasi",
      "mie",
      "ayam",
      "sate",
      "warung",
      "kafe",
      "cafe",
      "sarapan",
      "siang",
      "malam",
      "jajan",
      "snack",
      "minuman",
      "teh",
      "boba",
      "resto",
      "martabak",
      "gorengan",
      "warteg",
      "indomaret",
      "alfamart",
    ],
  },
  {
    slugHint: "transport",
    keywords: [
      "ojol",
      "gojek",
      "grab",
      "maxim",
      "bensin",
      "pertamax",
      "pertalite",
      "spbu",
      "parkir",
      "tol",
      "kereta",
      "krl",
      "mrt",
      "transjakarta",
      "bus",
      "tiket",
      "taksi",
      "servis",
      "transport",
    ],
  },
  {
    slugHint: "belanja",
    keywords: [
      "belanja",
      "baju",
      "sepatu",
      "shopee",
      "tokopedia",
      "lazada",
      "skincare",
      "sabun",
      "odol",
      "supermarket",
      "minimarket",
      "kado",
      "hadiah",
      "alat",
      "buku",
    ],
  },
  {
    slugHint: "tagihan",
    keywords: [
      "listrik",
      "pln",
      "token",
      "air",
      "pdam",
      "wifi",
      "internet",
      "indihome",
      "pulsa",
      "kuota",
      "paket data",
      "bpjs",
      "cicilan",
      "kos",
      "kontrakan",
      "tagihan",
      "pajak",
      "langganan",
    ],
  },
  {
    slugHint: "hiburan",
    keywords: [
      "nonton",
      "bioskop",
      "film",
      "netflix",
      "spotify",
      "youtube",
      "game",
      "steam",
      "karaoke",
      "konser",
      "liburan",
      "wisata",
      "hiburan",
    ],
  },
  {
    slugHint: "kesehatan",
    keywords: [
      "obat",
      "apotek",
      "dokter",
      "klinik",
      "rumah sakit",
      "vitamin",
      "gym",
      "olahraga",
      "dokter gigi",
      "checkup",
    ],
  },
];

const INCOME_CATEGORY_SYNONYMS: Array<{ slugHint: string; keywords: string[] }> = [
  { slugHint: "gaji", keywords: ["gaji", "gajian", "payroll", "honor", "upah"] },
  {
    slugHint: "bonus",
    keywords: ["bonus", "thr", "hadiah", "angpao", "cashback", "komisi", "tip"],
  },
  {
    slugHint: "pemasukan",
    keywords: ["jual", "freelance", "project", "proyek", "transfer masuk", "refund", "dividen"],
  },
];

export function matchCategoryForDraft(
  hintText: string,
  kind: "expense" | "income",
  categories: DraftCategoryRef[],
): { categoryId: string | null; confident: boolean } {
  const active = categories.filter((c) => !c.archived && c.kind === kind);
  if (active.length === 0) return { categoryId: null, confident: false };

  const lower = hintText.toLowerCase();

  // Direct name match
  for (const cat of active) {
    if (lower.includes(cat.name.toLowerCase())) {
      return { categoryId: cat.id, confident: true };
    }
  }

  // Synonym keyword match
  const rules = kind === "income" ? INCOME_CATEGORY_SYNONYMS : EXPENSE_CATEGORY_SYNONYMS;
  for (const rule of rules) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      const target = active.find(
        (c) =>
          c.name.toLowerCase().includes(rule.slugHint) ||
          c.id.toLowerCase().includes(rule.slugHint),
      );
      if (target) return { categoryId: target.id, confident: true };
    }
  }

  // Fallback to "Lainnya" / "Pemasukan Lain" marked uncertain
  const fallback = active.find((c) => c.name.toLowerCase().includes("lain")) ?? active[0] ?? null;
  return { categoryId: fallback?.id ?? null, confident: false };
}

export function matchWalletForDraft(
  hintText: string,
  wallets: DraftWalletRef[],
): { walletId: string | null; confident: boolean } {
  const active = wallets.filter((w) => !w.archived);
  if (active.length === 0) return { walletId: null, confident: false };

  const lower = hintText.toLowerCase();

  // Direct wallet name match
  for (const w of active) {
    if (lower.includes(w.name.toLowerCase())) {
      return { walletId: w.id, confident: true };
    }
  }

  // Common Indonesian payment shortcuts
  const ewalletHints = [
    "gopay",
    "ovo",
    "dana",
    "shopeepay",
    "linkaja",
    "qris",
    "ewallet",
    "e-wallet",
  ];
  if (ewalletHints.some((kw) => lower.includes(kw))) {
    const ew = active.find((w) => w.type === "ewallet");
    if (ew) return { walletId: ew.id, confident: true };
  }

  const bankHints = [
    "bca",
    "bri",
    "bni",
    "mandiri",
    "jago",
    "seabank",
    "blu",
    "rekening",
    "debit",
    "transfer",
  ];
  if (bankHints.some((kw) => lower.includes(kw))) {
    const bank = active.find((w) => w.type === "bank");
    if (bank) return { walletId: bank.id, confident: true };
  }

  if (lower.includes("cash") || lower.includes("tunai") || lower.includes("dompet")) {
    const cash = active.find((w) => w.type === "cash");
    if (cash) return { walletId: cash.id, confident: true };
  }

  // Default first wallet, marked uncertain ("wallet" in needsReview per PRD §11.4)
  return { walletId: active[0]?.id ?? null, confident: false };
}

function detectClauseType(clause: string): "expense" | "income" | "transfer" {
  const lower = clause.toLowerCase();
  if (
    lower.includes("pindah saldo") ||
    lower.includes("tarik tunai") ||
    lower.includes("topup") ||
    lower.includes("top up")
  ) {
    return "transfer";
  }
  const incomeKeywords = [
    "gaji",
    "gajian",
    "dapat uang",
    "terima uang",
    "terima transfer",
    "pemasukan",
    "bonus",
    "thr",
    "honor",
    "cashback",
    "refund",
    "jual",
  ];
  if (incomeKeywords.some((kw) => lower.includes(kw))) {
    return "income";
  }
  return "expense";
}

function splitMultiTxClauses(text: string): string[] {
  const rough = text
    .split(/\s*(?:,|;|\bterus\b|\blalu\b|\bkemudian\b|\bsama\b|\bdan\b)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  if (rough.length <= 1) return [text.trim()];

  // Keep segments that contain an amount; merge prefixless context like date ("Kemarin") forward
  const withAmounts: string[] = [];
  let pendingDateContext = "";

  for (const part of rough) {
    const amt = resolvePrimaryClauseAmount(part);
    if (amt !== null && amt > 0) {
      withAmounts.push(pendingDateContext ? `${pendingDateContext} ${part}` : part);
    } else if (
      /\b(kemarin|tadi|hari ini|senin|selasa|rabu|kamis|jumat|sabtu|minggu)\b/i.test(part)
    ) {
      pendingDateContext = part;
    } else if (withAmounts.length > 0) {
      const prevIdx = withAmounts.length - 1;
      withAmounts[prevIdx] = `${withAmounts[prevIdx] ?? ""} ${part}`;
    } else {
      pendingDateContext = part;
    }
  }

  return withAmounts.length > 0 ? withAmounts : [text.trim()];
}

function cleanClauseToNote(clause: string): string {
  return clause
    .replace(/^(tadi|kemarin(\s+lusa)?|hari ini|barusan)\s+/i, "")
    .replace(/^(catat|tolong catat|aku|saya|habis)\s+/i, "")
    .trim()
    .slice(0, 120);
}

/**
 * Deterministic Indonesian voice/text -> editable draft transactions parser (max 10 items).
 * Used as fallback or direct parser; never writes to storage directly.
 */
export function parseVoiceTranscriptToDrafts(
  text: string,
  categories: DraftCategoryRef[],
  wallets: DraftWalletRef[],
  nowMs = Date.now(),
): DataCardDraftItem[] {
  const globalDate = resolveRelativeWibTimestamp(text, nowMs);
  const clauses = splitMultiTxClauses(text).slice(0, 10);

  return clauses.map((clause) => {
    const amount = resolvePrimaryClauseAmount(clause);
    const clauseType = detectClauseType(clause);
    const clauseDate = resolveRelativeWibTimestamp(clause, nowMs);
    const occurredAt = clauseDate.confident ? clauseDate.occurredAt : globalDate.occurredAt;

    const categoryMatch =
      clauseType === "transfer"
        ? { categoryId: null, confident: true }
        : matchCategoryForDraft(clause, clauseType, categories);

    const walletMatch = matchWalletForDraft(clause, wallets);

    const needsReview: DataCardDraftNeedsReview[] = [];
    if (!amount || amount <= 0) needsReview.push("amount");
    if (clauseType !== "transfer" && (!categoryMatch.categoryId || !categoryMatch.confident)) {
      needsReview.push("category");
    }
    if (!walletMatch.walletId || !walletMatch.confident) {
      needsReview.push("wallet");
    }

    const note = cleanClauseToNote(clause) || "Catatan suara";

    return {
      tempId: createUlid(),
      type: clauseType,
      amount: amount ?? 0,
      categoryId: categoryMatch.categoryId,
      walletId: walletMatch.walletId,
      toWalletId:
        clauseType === "transfer"
          ? (wallets.find((w) => !w.archived && w.id !== walletMatch.walletId)?.id ?? null)
          : null,
      note,
      merchant: null,
      occurredAt,
      needsReview,
    };
  });
}
