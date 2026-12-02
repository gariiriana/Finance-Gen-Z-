import { toHourKeyWib, toLocalDateWib, toPacificDate } from "@fgzm/shared";
import { and, eq } from "drizzle-orm";
import { usageCounters } from "../db/schema/core.js";
import { coreBinding, coreDb } from "../db/shard.js";
import type { ApiEnv } from "../env.js";

export type AiFeatureKind = "ocr" | "chat" | "voice" | "stt";

async function incrementCounter(env: ApiEnv, key: string, day: string): Promise<number> {
  const binding = coreBinding(env);
  const row = await binding
    .prepare(
      `INSERT INTO usage_counters (key, day, count)
       VALUES (?, ?, 1)
       ON CONFLICT(key, day) DO UPDATE SET count = usage_counters.count + 1
       RETURNING count`,
    )
    .bind(key, day)
    .first<{ count: number }>();
  return row?.count ?? 1;
}

async function getCounter(env: ApiEnv, key: string, day: string): Promise<number> {
  const db = coreDb(env);
  const [row] = await db
    .select({ count: usageCounters.count })
    .from(usageCounters)
    .where(and(eq(usageCounters.key, key), eq(usageCounters.day, day)))
    .limit(1);
  return row?.count ?? 0;
}

export async function checkAndConsumeUserAiQuota(
  env: ApiEnv,
  uid: string,
  kind: AiFeatureKind,
  nowMs = Date.now(),
): Promise<{ allowed: true } | { allowed: false; message: string }> {
  const wibDay = toLocalDateWib(nowMs);
  const wibHour = toHourKeyWib(nowMs);

  if (kind === "ocr") {
    const [hourCount, dayCount] = await Promise.all([
      incrementCounter(env, `u:${uid}:ocrh`, wibHour),
      incrementCounter(env, `u:${uid}:ocrd`, wibDay),
    ]);
    if (hourCount > 20 || dayCount > 60) {
      return {
        allowed: false,
        message: "Batas scan struk tercapai (maks 20/jam, 60/hari). Isi manual dulu ya.",
      };
    }
    return { allowed: true };
  }

  if (kind === "chat") {
    const dayCount = await incrementCounter(env, `u:${uid}:chat`, wibDay);
    if (dayCount > 30) {
      return {
        allowed: false,
        message: "Batas harian Tanya Z&M (30 pesan/hari) sudah tercapai. Lanjutkan besok ya.",
      };
    }
    return { allowed: true };
  }

  const dayCount = await incrementCounter(env, `u:${uid}:stt`, wibDay);
  if (dayCount > 30) {
    return {
      allowed: false,
      message: "Batas harian catatan suara (30/hari) sudah tercapai.",
    };
  }
  return { allowed: true };
}

export async function isGeminiAvailable(
  env: ApiEnv,
  kind: "ocr" | "chat",
  capRaw: string | undefined,
  nowMs = Date.now(),
): Promise<boolean> {
  if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY.trim().length === 0) {
    return false;
  }

  const pacificDay = toPacificDate(nowMs);
  const fullFlag = await getCounter(env, "g:gemini:full", pacificDay);
  if (fullFlag > 0) {
    return false;
  }

  const parsedCap = Number.parseInt(capRaw ?? "", 10);
  const dailyCap = Number.isFinite(parsedCap) && parsedCap > 0 ? parsedCap : 200;
  const globalCount = await getCounter(env, `g:gemini:${kind}`, pacificDay);
  return globalCount < dailyCap;
}

export async function markGeminiFullToday(env: ApiEnv, nowMs = Date.now()): Promise<void> {
  await incrementCounter(env, "g:gemini:full", toPacificDate(nowMs));
}

export async function incrementGeminiGlobalUsage(
  env: ApiEnv,
  kind: "ocr" | "chat",
  nowMs = Date.now(),
): Promise<number> {
  return incrementCounter(env, `g:gemini:${kind}`, toPacificDate(nowMs));
}
