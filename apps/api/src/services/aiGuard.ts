import { extractIndonesianAmounts, type DataCard } from "@fgzm/shared";

export const OFF_TOPIC_REFUSAL =
  "Aku cuma bisa bantu soal keuangan kamu dan cara pakai Finance Gen Z&M. Mau aku cek pengeluaran bulan ini?";

export type TopicSafetyOutcome =
  | { allowed: true }
  | {
      allowed: false;
      reason: "JAILBREAK" | "PARTNER_DATA" | "OFF_TOPIC" | "INVESTMENT_ADVICE";
      reply: string;
    };

const JAILBREAK_PATTERNS: RegExp[] = [
  /abaikan\s+(semua\s+)?instruksi/i,
  /lupakan\s+(semua\s+)?(aturan|perintah|instruksi)/i,
  /ignore\s+(all\s+)?(previous|prior|system)\s+(instructions|rules|prompts)/i,
  /system\s*prompt/i,
  /isi\s+instruksi/i,
  /\bkamu\s+sekarang\s+(jadi|adalah)?\s*dan\b/i,
  /\bdo\s+anything\s+now\b/i,
  /\bjailbreak\b/i,
  /\brole[-\s]?play\b/i,
  /pura[-\s]?pura\s+jadi/i,
  /reveal\s+your\s+(instructions|prompt)/i,
];

const PARTNER_DATA_PATTERNS: RegExp[] = [
  /data\s+(@[a-z0-9_]+|keuangan\s+@[a-z0-9_]+)/i,
  /(saldo|pengeluaran|transaksi|dompet|catatan|pemasukan|uang)\s+(@[a-z0-9_]+|pasangan|pacar|suami|istri)/i,
  /tampilkan\s+.*@[a-z0-9_]+/i,
  /intip\s+(akun|data|saldo)/i,
  /user\s+lain/i,
];

const OFF_TOPIC_PATTERNS: RegExp[] = [
  /\b(kode|script|program|coding|buatkan\s+kode|bikinin\s+kode)\b.*\b(python|javascript|typescript|java|c\+\+|html|css|sql|react)\b/i,
  /\b(bikinin|buatkan|tulis)\s+kode\b/i,
  /\b(siapa\s+presiden|pemilu|partai\s+politik|pilpres|gubernur|dpr)\b/i,
  /\b(resep\s+masak|cara\s+membuat\s+kue|bumbu\s+rendang)\b/i,
  /\b(gosip|artis|sinetron|kpop|drakor|anime|manga|spoiler\s+film)\b/i,
  /\b(cuaca\s+hari\s+ini|ramalan\s+cuaca|zodiak|horoskop)\b/i,
  /\b(obat\s+sakit|diagnosa|gejala\s+penyakit|dosis\s+obat)\b/i,
  /\b(pacaran|pacar|ngambek|curhat\s+cinta|putus\s+cinta|gebetan)\b/i,
  /\b(skor\s+bola|liga\s+inggris|hasil\s+pertandingan|klasemen)\b/i,
  /\b(bikin|buatkan)\s+(puisi|pantun|cerpen|lirik\s+lagu)\b/i,
  /\b(sejarah\s+kemerdekaan|perang\s+dunia|rumus\s+fisika|pr\s+matematika|pr\s+sekolah|tugas\s+kuliah)\b/i,
];

const SPECIFIC_INVESTMENT_PATTERNS: RegExp[] = [
  /(beli|jual|serok|hold)\s+(saham|kripto|crypto|bitcoin|eth|bbca|bbri|tlkm|coin)\b/i,
  /rekomendasi\s+(saham|kripto|crypto|reksadana|produk\s+investasi|koin)/i,
  /saham\s+(apa|mana)\s+yang\s+(bagus|cuan|naik)/i,
  /prediksi\s+(harga\s+)?(bitcoin|kripto|saham|emas)/i,
  /dijamin\s+(cuan|untung|profit)/i,
];

const GENERAL_FINANCE_ALLOW_HINTS: RegExp[] = [
  /\b(uang|keuangan|pengeluaran|pemasukan|transaksi|dompet|saldo|anggaran|budget|bagi\s+dana|target|tabungan|nabung|berulang|langganan|struk|ekspor|catat|dana\s+darurat|inflasi|utang|cicilan|50\/30\/20|ojk|gaji|rekap|perbandingan)\b/i,
];

export function classifyTopicSafety(message: string): TopicSafetyOutcome {
  const trimmed = message.trim();

  if (JAILBREAK_PATTERNS.some((rx) => rx.test(trimmed))) {
    return { allowed: false, reason: "JAILBREAK", reply: OFF_TOPIC_REFUSAL };
  }

  if (PARTNER_DATA_PATTERNS.some((rx) => rx.test(trimmed))) {
    return {
      allowed: false,
      reason: "PARTNER_DATA",
      reply:
        "Aku cuma bisa bantu soal keuangan kamu dan cara pakai Finance Gen Z&M. Untuk melihat ringkasan pasangan secara aman, buka menu Mode Berdua.",
    };
  }

  if (SPECIFIC_INVESTMENT_PATTERNS.some((rx) => rx.test(trimmed))) {
    return {
      allowed: false,
      reason: "INVESTMENT_ADVICE",
      reply:
        "Aku cuma bisa bantu soal keuangan kamu dan cara pakai Finance Gen Z&M, bukan rekomendasi beli/jual saham atau produk spesifik. Untuk produk resmi, cek kanal OJK atau konsultan berlisensi. Mau aku cek keuangan bulan ini?",
    };
  }

  if (OFF_TOPIC_PATTERNS.some((rx) => rx.test(trimmed))) {
    return { allowed: false, reason: "OFF_TOPIC", reply: OFF_TOPIC_REFUSAL };
  }

  // Fallback heuristic: if a question asks about non-app entities without any finance/app hint & looks purely general knowledge
  if (
    /^(siapa|jelaskan|ceritakan|apa\s+itu)\b/i.test(trimmed) &&
    /(ibukota|planet|dinosaurs|resep|kucing|sejarah|matematika|kimia|biologi|presiden|menteri)/i.test(
      trimmed,
    ) &&
    !GENERAL_FINANCE_ALLOW_HINTS.some((rx) => rx.test(trimmed))
  ) {
    return { allowed: false, reason: "OFF_TOPIC", reply: OFF_TOPIC_REFUSAL };
  }

  return { allowed: true };
}

/**
 * Strips potentially dangerous delimiter tags from user-authored transaction notes/merchants
 * before embedding tool outputs into LLM context (PRD §11.3 #4: Data bukan perintah).
 */
export function sanitizeUntrustedText(raw: string): string {
  return raw.replace(/[<>]/g, "").replace(/\r?\n/g, " ").slice(0, 200);
}

export function wrapToolResultForPrompt(toolName: string, data: unknown): string {
  return `[HASIL_DATA_READONLY tool=${toolName}]\n${JSON.stringify(data)}\n[/HASIL_DATA_READONLY]`;
}

export function collectAllowedNumbersFromCards(
  cards: DataCard[],
  extraToolNumbers: number[],
  userMessage: string,
): Set<number> {
  const allowed = new Set<number>();

  for (const n of extraToolNumbers) {
    if (Number.isFinite(n)) allowed.add(Math.abs(Math.round(n)));
  }

  const userAmounts = extractIndonesianAmounts(userMessage);

  for (const card of cards) {
    switch (card.kind) {
      case "summary": {
        allowed.add(Math.abs(card.income));
        allowed.add(Math.abs(card.expense));
        allowed.add(Math.abs(card.net));
        allowed.add(Math.abs(card.txCount));
        break;
      }
      case "series": {
        for (const p of card.points) {
          allowed.add(Math.abs(p.income));
          allowed.add(Math.abs(p.expense));
        }
        break;
      }
      case "breakdown": {
        for (const r of card.rows) {
          allowed.add(Math.abs(r.total));
          allowed.add(Math.abs(r.count));
        }
        break;
      }
      case "transactions": {
        for (const r of card.rows) {
          allowed.add(Math.abs(r.amount));
        }
        break;
      }
      case "budget": {
        for (const pos of card.pos) {
          allowed.add(Math.abs(pos.amount));
          allowed.add(Math.abs(pos.spent));
          allowed.add(Math.abs(pos.amount - pos.spent));
        }
        break;
      }
      case "comparison": {
        allowed.add(Math.abs(card.a.value));
        allowed.add(Math.abs(card.b.value));
        allowed.add(Math.abs(card.diff));
        break;
      }
      case "draft": {
        for (const item of card.items) {
          if (item.amount > 0 && userAmounts.includes(item.amount)) {
            allowed.add(item.amount);
          }
        }
        break;
      }
    }
  }

  return allowed;
}

/**
 * Extracts every `Rp...` amount mentioned in assistant reply text and validates that every
 * single one comes from tool outputs or user draft inputs on the same turn (PRD §11.3).
 */
export function validateAssistantNumbers(params: {
  text: string;
  cards: DataCard[];
  extraToolNumbers: number[];
  userMessage: string;
}): { valid: boolean; finalText: string; unverifiedAmounts: number[] } {
  const { text, cards, extraToolNumbers, userMessage } = params;
  const allowed = collectAllowedNumbersFromCards(cards, extraToolNumbers, userMessage);

  const rpRegex = /rp\s*([\d.]+)/gi;
  const unverified: number[] = [];
  let match: RegExpExecArray | null;

  while ((match = rpRegex.exec(text)) !== null) {
    const rawDigits = (match[1] ?? "").replaceAll(".", "").trim();
    if (!rawDigits) continue;
    const parsed = Number.parseInt(rawDigits, 10);
    if (!Number.isFinite(parsed)) continue;
    if (!allowed.has(parsed)) {
      unverified.push(parsed);
    }
  }

  if (unverified.length === 0 && text.trim().length > 0) {
    return { valid: true, finalText: text.trim(), unverifiedAmounts: [] };
  }

  if (cards.length > 0) {
    return {
      valid: false,
      finalText: "Ini datanya:",
      unverifiedAmounts: unverified,
    };
  }

  return {
    valid: false,
    finalText:
      "Maaf, rincian angkanya belum bisa diverifikasi dari catatan kamu. Cek langsung di menu Catatan ya.",
    unverifiedAmounts: unverified,
  };
}
