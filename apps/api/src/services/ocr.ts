import { UserSettingsSchema, sanitizeOcrResult, type OcrResult } from "@fgzm/shared";
import { eq } from "drizzle-orm";
import { users } from "../db/schema/core.js";
import { userState } from "../db/schema/data.js";
import { coreDb, dataBinding, dataDb } from "../db/shard.js";
import type { ApiEnv } from "../env.js";
import { incrementGeminiGlobalUsage, isGeminiAvailable, markGeminiFullToday } from "./aiQuota.js";
import { getReceiptBinaryForCaller } from "./receipts.js";

const OCR_TIMEOUT_MS = 15_000;

export const RECEIPT_OCR_PROMPT = `Baca gambar struk belanja Indonesia ini lalu keluarkan JSON SAJA tanpa penjelasan tambahan.
Aturan wajib:
1. Semua angka uang berupa integer Rupiah tanpa pemisah titik atau koma (contoh: 45500 bukan 45.500).
2. Prioritaskan angka "TOTAL" / "GRAND TOTAL" / "TOTAL BAYAR" / "TOTAL BELANJA" / "JUMLAH" daripada "SUBTOTAL".
3. Abaikan angka "TUNAI", "CASH", "KEMBALI", "KEMBALIAN", "CHANGE", atau uang diterima untuk field total.
4. Isi null jika field tidak terlihat jelas atau tidak yakin. JANGAN pernah mengarang angka atau teks.
5. Format date wajib "YYYY-MM-DD", format time "HH:MM" (WIB).
Skema JSON:
{
  "merchant": string | null,
  "date": string | null,
  "time": string | null,
  "total": number | null,
  "subtotal": number | null,
  "tax": number | null,
  "serviceCharge": number | null,
  "discount": number | null,
  "paymentMethod": string | null,
  "items": [{ "name": string, "qty": number, "price": number }],
  "suggestedCategory": string | null,
  "confidence": number
}`;

export type OcrFetchFn = typeof fetch;

export interface OcrChainResponse {
  provider: "gemini" | "workers-ai" | "none";
  result: OcrResult | null;
  reason?: "LOCAL_ONLY" | "CONSENT_REQUIRED" | "FALLBACK_CLIENT";
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function extractJsonFromLlmText(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced?.[1]?.trim() ?? trimmed;

  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function runGeminiOcr(
  env: ApiEnv,
  imageBytes: Uint8Array,
  fetchFn: OcrFetchFn,
  nowMs: number,
): Promise<OcrResult | null> {
  const model = env.GEMINI_MODEL_OCR.trim() || "gemini-3.5-flash-lite";
  const apiKey = env.GEMINI_API_KEY?.trim() ?? "";
  if (!apiKey) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const payload = {
    contents: [
      {
        parts: [
          {
            inline_data: {
              mime_type: "image/jpeg",
              data: uint8ToBase64(imageBytes),
            },
          },
          { text: RECEIPT_OCR_PROMPT },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
    },
  };

  try {
    const res = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(OCR_TIMEOUT_MS),
    });

    if (res.status === 429) {
      await markGeminiFullToday(env, nowMs);
      return null;
    }
    if (!res.ok) {
      return null;
    }

    const data = await res.json<{
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    }>();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    if (!rawText) return null;

    const parsedJson = extractJsonFromLlmText(rawText);
    const sanitized = sanitizeOcrResult(parsedJson, "gemini", nowMs);
    if (!sanitized) return null;

    await incrementGeminiGlobalUsage(env, "ocr", nowMs);
    return sanitized;
  } catch {
    return null;
  }
}

async function runWorkersAiOcr(
  env: ApiEnv,
  imageBytes: Uint8Array,
  nowMs: number,
): Promise<OcrResult | null> {
  if (typeof env.AI.run !== "function") {
    return null;
  }

  const model = env.WORKERS_AI_MODEL_VISION.trim() || "@cf/meta/llama-4-scout-17b-16e-instruct";

  try {
    const aiPromise = env.AI.run(model, {
      prompt: RECEIPT_OCR_PROMPT,
      image: [...imageBytes],
    } as Record<string, unknown>);

    const timeoutPromise = new Promise<never>((_, reject) => {
      setTimeout(() => {
        reject(new Error("Workers AI OCR timeout"));
      }, OCR_TIMEOUT_MS);
    });

    const rawOut = await Promise.race([aiPromise, timeoutPromise]);
    let rawText: string;
    if (typeof rawOut === "string") {
      rawText = rawOut;
    } else if (typeof rawOut === "object" && "response" in rawOut) {
      const respVal = (rawOut as { response?: unknown }).response;
      rawText = typeof respVal === "string" ? respVal : JSON.stringify(respVal ?? "");
    } else {
      rawText = JSON.stringify(rawOut);
    }

    const parsedJson = extractJsonFromLlmText(rawText);
    return sanitizeOcrResult(parsedJson, "workers-ai", nowMs);
  } catch {
    return null;
  }
}

async function persistOcrResult(
  env: ApiEnv,
  uid: string,
  shard: number,
  receiptId: string,
  result: OcrResult,
  nowMs: number,
): Promise<void> {
  const db = dataDb(env, shard);
  const binding = dataBinding(env, shard);
  const [stateRow] = await db.select().from(userState).where(eq(userState.userId, uid)).limit(1);
  const nextSeq = (stateRow?.seq ?? 0) + 1;

  await binding.batch([
    binding
      .prepare("UPDATE user_state SET seq = ?, updated_at = ? WHERE user_id = ?")
      .bind(nextSeq, nowMs, uid),
    binding
      .prepare("UPDATE receipts_index SET ocr = ?, updated_seq = ? WHERE id = ? AND user_id = ?")
      .bind(JSON.stringify(result), nextSeq, receiptId, uid),
  ]);
}

export async function runReceiptOcrChain(
  env: ApiEnv,
  uid: string,
  shard: number,
  receiptId: string,
  options?: { fetchFn?: OcrFetchFn; nowMs?: number },
): Promise<OcrChainResponse> {
  const fetchFn = options?.fetchFn ?? fetch;
  const nowMs = options?.nowMs ?? Date.now();

  const core = coreDb(env);
  const [userRow] = await core
    .select({ settings: users.settings })
    .from(users)
    .where(eq(users.id, uid))
    .limit(1);

  if (!userRow) {
    return { provider: "none", result: null, reason: "CONSENT_REQUIRED" };
  }

  let consent: string;
  try {
    const parsed = UserSettingsSchema.safeParse(JSON.parse(userRow.settings));
    consent = parsed.success ? parsed.data.ocrConsent : "unset";
  } catch {
    consent = "unset";
  }

  if (consent === "local-only") {
    return { provider: "none", result: null, reason: "LOCAL_ONLY" };
  }
  if (consent !== "granted") {
    return { provider: "none", result: null, reason: "CONSENT_REQUIRED" };
  }

  const binary = await getReceiptBinaryForCaller(env, uid, shard, receiptId, "full");
  if (!binary) {
    throw new Error("NOT_FOUND");
  }

  if (await isGeminiAvailable(env, "ocr", env.GEMINI_DAILY_CAP_OCR, nowMs)) {
    const geminiResult = await runGeminiOcr(env, binary.bytes, fetchFn, nowMs);
    if (geminiResult) {
      await persistOcrResult(env, uid, shard, receiptId, geminiResult, nowMs);
      return { provider: "gemini", result: geminiResult };
    }
  }

  const workersAiResult = await runWorkersAiOcr(env, binary.bytes, nowMs);
  if (workersAiResult) {
    await persistOcrResult(env, uid, shard, receiptId, workersAiResult, nowMs);
    return { provider: "workers-ai", result: workersAiResult };
  }

  return { provider: "none", result: null, reason: "FALLBACK_CLIENT" };
}
