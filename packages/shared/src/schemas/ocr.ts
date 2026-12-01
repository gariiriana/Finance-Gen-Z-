import { z } from "zod";
import { MAX_TRANSACTION_AMOUNT } from "../constants.js";
import { toLocalDateWib } from "../dates.js";
import { addDaysToLocalDate } from "../periods.js";

export const OcrProviderSchema = z.enum(["gemini", "workers-ai", "tesseract"]);
export type OcrProvider = z.infer<typeof OcrProviderSchema>;

export const OcrItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  qty: z.number().positive().max(9999),
  price: z.number().int().min(0).max(MAX_TRANSACTION_AMOUNT),
});

export type OcrItem = z.infer<typeof OcrItemSchema>;

export interface OcrResult {
  merchant: string | null;
  date: string | null;
  time: string | null;
  total: number | null;
  subtotal: number | null;
  tax: number | null;
  serviceCharge: number | null;
  discount: number | null;
  paymentMethod: string | null;
  items: OcrItem[];
  suggestedCategory: string | null;
  confidence: number;
  provider: OcrProvider;
}

export const OcrRequestSchema = z.object({
  receiptId: z.string().min(1).max(64),
});

function sanitizeOptionalString(val: unknown, maxLen: number): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (trimmed.length === 0 || trimmed.toLowerCase() === "null") return null;
  return trimmed.slice(0, maxLen);
}

function sanitizeMoneyInt(val: unknown, minValue: number): number | null {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  if (!Number.isInteger(val)) return null;
  if (val < minValue || val > MAX_TRANSACTION_AMOUNT) return null;
  return val;
}

function sanitizeReceiptDate(val: unknown, nowMs: number): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;

  const todayWib = toLocalDateWib(nowMs);
  const maxFuture = addDaysToLocalDate(todayWib, 1);
  const minPast = addDaysToLocalDate(todayWib, -731);

  if (trimmed > maxFuture || trimmed < minPast) {
    return null;
  }
  return trimmed;
}

function sanitizeReceiptTime(val: unknown): string | null {
  if (typeof val !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(val.trim());
  return match ? `${match[1] ?? "00"}:${match[2] ?? "00"}` : null;
}

/**
 * Validates and normalizes raw OCR model JSON per PRD §11.2.
 * Fields failing validation are coerced to null rather than fabricating numbers.
 */
export function sanitizeOcrResult(
  raw: unknown,
  provider: OcrProvider,
  nowMs = Date.now(),
): OcrResult | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;

  const total = sanitizeMoneyInt(obj.total, 1);
  const subtotal = sanitizeMoneyInt(obj.subtotal, 0);
  const tax = sanitizeMoneyInt(obj.tax, 0);
  const serviceCharge = sanitizeMoneyInt(obj.serviceCharge, 0);
  const discount = sanitizeMoneyInt(obj.discount, 0);
  const date = sanitizeReceiptDate(obj.date, nowMs);
  const time = sanitizeReceiptTime(obj.time);
  const merchant = sanitizeOptionalString(obj.merchant, 80);
  const paymentMethod = sanitizeOptionalString(obj.paymentMethod, 40);
  const suggestedCategory = sanitizeOptionalString(obj.suggestedCategory, 40);

  const items: OcrItem[] = [];
  if (Array.isArray(obj.items)) {
    for (const rawItem of obj.items.slice(0, 50)) {
      const parsed = OcrItemSchema.safeParse(rawItem);
      if (parsed.success) {
        items.push(parsed.data);
      }
    }
  }

  let confidence =
    typeof obj.confidence === "number" && Number.isFinite(obj.confidence)
      ? Math.max(0, Math.min(1, obj.confidence))
      : total !== null
        ? 0.75
        : 0.35;
  if (total === null && confidence > 0.5) {
    confidence = 0.45;
  }

  return {
    merchant,
    date,
    time,
    total,
    subtotal,
    tax,
    serviceCharge,
    discount,
    paymentMethod,
    items,
    suggestedCategory,
    confidence,
    provider,
  };
}
