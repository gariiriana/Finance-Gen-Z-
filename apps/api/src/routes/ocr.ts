import { OcrRequestSchema } from "@fgzm/shared";
import { Hono } from "hono";
import { jsonError, type AppContext } from "../lib/errors.js";
import { checkAndConsumeUserAiQuota } from "../services/aiQuota.js";
import { runReceiptOcrChain, type OcrFetchFn } from "../services/ocr.js";

export function createOcrRoutes(options?: { fetchOverride?: OcrFetchFn }) {
  const routes = new Hono<AppContext>();

  routes.post("/", async (c) => {
    const uid = c.get("uid");
    const shard = c.get("userShard");
    if (!uid || shard === undefined) {
      return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
    }

    const rawBody: unknown = await c.req.json().catch(() => null);
    const parsed = OcrRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonError(c, 400, "VALIDATION_ERROR", "ID struk wajib diisi.");
    }

    const quota = await checkAndConsumeUserAiQuota(c.env, uid, "ocr");
    if (!quota.allowed) {
      return jsonError(c, 429, "RATE_LIMITED", quota.message);
    }

    try {
      const outcome = await runReceiptOcrChain(c.env, uid, shard, parsed.data.receiptId, {
        ...(options?.fetchOverride ? { fetchFn: options.fetchOverride } : {}),
      });
      if (outcome.reason === "CONSENT_REQUIRED") {
        return jsonError(c, 403, "CONSENT_REQUIRED", "Persetujuan baca struk AI belum diberikan.");
      }
      return c.json(outcome);
    } catch (err) {
      if (err instanceof Error && err.message === "NOT_FOUND") {
        return jsonError(c, 404, "NOT_FOUND", "Struk tidak ditemukan.");
      }
      throw err;
    }
  });

  return routes;
}
