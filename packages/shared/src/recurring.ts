import { z } from "zod";
import { MAX_TRANSACTION_AMOUNT } from "./constants.js";
import { addDaysToLocalDate, daysInMonth } from "./periods.js";

export const RecurringRuleSchema = z
  .object({
    frequency: z.enum(["monthly", "weekly"]),
    /** Day of month 1..31 for monthly rules (clamped on short months e.g. Feb) */
    dayOfMonth: z.number().int().min(1).max(31).optional(),
    /** Day of week 0 (Min) .. 6 (Sab) for weekly rules */
    weekday: z.number().int().min(0).max(6).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.frequency === "monthly" && val.dayOfMonth === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "Tanggal bulanan (1-31) wajib dipilih.",
        path: ["dayOfMonth"],
      });
    }
    if (val.frequency === "weekly" && val.weekday === undefined) {
      ctx.addIssue({
        code: "custom",
        message: "Hari mingguan wajib dipilih.",
        path: ["weekday"],
      });
    }
  });

export type RecurringRule = z.infer<typeof RecurringRuleSchema>;

export const RecurringTemplateSchema = z
  .object({
    type: z.enum(["expense", "income", "transfer"]),
    amount: z.number().int().min(1).max(MAX_TRANSACTION_AMOUNT),
    walletId: z.string().min(1).max(64),
    toWalletId: z.string().min(1).max(64).nullable().optional(),
    categoryId: z.string().min(1).max(64).nullable().optional(),
    goalId: z.string().min(1).max(64).nullable().optional(),
    note: z.string().max(240).default(""),
    merchant: z.string().max(80).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.type === "transfer") {
      if (!val.toWalletId || val.toWalletId === val.walletId) {
        ctx.addIssue({
          code: "custom",
          message: "Dompet tujuan transfer wajib berbeda.",
          path: ["toWalletId"],
        });
      }
    } else if (!val.categoryId) {
      ctx.addIssue({
        code: "custom",
        message: "Kategori wajib dipilih.",
        path: ["categoryId"],
      });
    }
  });

export type RecurringTemplate = z.infer<typeof RecurringTemplateSchema>;

export const RecurringPayloadSchema = z.object({
  id: z.string().min(1).max(64),
  template: RecurringTemplateSchema,
  rule: RecurringRuleSchema,
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  nextRunDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  active: z.boolean().default(true),
});

export type RecurringPayload = z.infer<typeof RecurringPayloadSchema>;

function parseYmdParts(ymd: string): [number, number, number] {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) {
    throw new Error(`Format tanggal tidak valid: ${ymd}`);
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function formatYmdParts(year: number, month1To12: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${String(month1To12).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Resolves the first occurrence >= startDate for a given rule.
 * Clamps dayOfMonth 29-31 to the last day of short months (PRD F8).
 */
export function resolveInitialRecurringRunDate(startDate: string, rule: RecurringRule): string {
  const [y, m, d] = parseYmdParts(startDate);
  if (rule.frequency === "monthly") {
    const targetDom = rule.dayOfMonth ?? d;
    const clampedThisMonth = Math.min(targetDom, daysInMonth(y, m));
    const thisCandidate = formatYmdParts(y, m, clampedThisMonth);
    if (thisCandidate >= startDate) {
      return thisCandidate;
    }
    const nextMonth = m === 12 ? 1 : m + 1;
    const nextYear = m === 12 ? y + 1 : y;
    const clampedNext = Math.min(targetDom, daysInMonth(nextYear, nextMonth));
    return formatYmdParts(nextYear, nextMonth, clampedNext);
  }

  const targetWd = rule.weekday ?? 0;
  const startDow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  const offset = (targetWd - startDow + 7) % 7;
  return addDaysToLocalDate(startDate, offset);
}

/**
 * Advances a runDate strictly to the next scheduled occurrence.
 * Preserves original anchor dayOfMonth (e.g. 31 -> 28 Feb -> 31 Mar).
 */
export function computeNextRecurringRunDate(currentRunDate: string, rule: RecurringRule): string {
  if (rule.frequency === "weekly") {
    return addDaysToLocalDate(currentRunDate, 7);
  }

  const [y, m] = parseYmdParts(currentRunDate);
  const nextMonth = m === 12 ? 1 : m + 1;
  const nextYear = m === 12 ? y + 1 : y;
  const targetDom = rule.dayOfMonth ?? 1;
  const clampedDay = Math.min(targetDom, daysInMonth(nextYear, nextMonth));
  return formatYmdParts(nextYear, nextMonth, clampedDay);
}

/**
 * Deterministic ID guaranteed unique per (recurringId, YYYY-MM-DD) execution (PRD F8).
 */
export function deterministicRecurringTxId(recurringId: string, runDateYmd: string): string {
  return `rec_${recurringId}_${runDateYmd}`;
}

/**
 * Formats YYYY-MM-DD at 07:00 WIB (UTC+7 -> 00:00Z) epoch milliseconds for cron insertion.
 */
export function recurringRunDateToWibEpochMs(runDateYmd: string): number {
  const [y, m, d] = parseYmdParts(runDateYmd);
  return Date.UTC(y, m - 1, d, 0, 0, 0, 0);
}
