import { z } from "zod";
import { MAX_TRANSACTION_AMOUNT } from "./constants.js";
import { assertIntegerRupiah } from "./money.js";

export const GoalPayloadSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(40),
  targetAmount: z.number().int().min(1).max(MAX_TRANSACTION_AMOUNT),
  deadline: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  walletId: z.string().min(1).max(64).nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  archived: z.boolean().default(false),
});

export type GoalPayload = z.infer<typeof GoalPayloadSchema>;

export interface GoalProgressResult {
  percent: number;
  remainingAmount: number;
  monthsLeft: number | null;
  neededPerMonth: number | null;
  reached: boolean;
}

function parseYmdNumbers(ymd: string): [number, number, number] | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function computeGoalProgress(params: {
  targetAmount: number;
  savedAmount: number;
  deadline: string | null;
  todayDate: string;
}): GoalProgressResult {
  const { targetAmount, savedAmount, deadline, todayDate } = params;
  assertIntegerRupiah(targetAmount, "Target tabungan");
  const clampedSaved = Math.max(0, savedAmount);
  const remainingAmount = Math.max(0, targetAmount - clampedSaved);
  const percent =
    targetAmount > 0 ? Math.min(100, Math.round((clampedSaved * 100) / targetAmount)) : 0;
  const reached = targetAmount > 0 && clampedSaved >= targetAmount;

  if (!deadline || remainingAmount === 0) {
    return {
      percent,
      remainingAmount,
      monthsLeft: null,
      neededPerMonth: null,
      reached,
    };
  }

  const parsedDeadline = parseYmdNumbers(deadline);
  const parsedToday = parseYmdNumbers(todayDate);
  if (!parsedDeadline || !parsedToday) {
    return {
      percent,
      remainingAmount,
      monthsLeft: null,
      neededPerMonth: null,
      reached,
    };
  }

  const [dy, dm, dd] = parsedDeadline;
  const [ty, tm, td] = parsedToday;
  const rawMonths = (dy - ty) * 12 + (dm - tm) + (dd > td ? 1 : 0);
  const monthsLeft = Math.max(1, rawMonths);
  const neededPerMonth = Math.ceil(remainingAmount / monthsLeft);

  return {
    percent,
    remainingAmount,
    monthsLeft,
    neededPerMonth,
    reached,
  };
}
