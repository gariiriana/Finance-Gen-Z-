import { AiChatRequestSchema, AiDraftRequestSchema } from "@fgzm/shared";
import { Hono } from "hono";
import { jsonError, type AppContext } from "../lib/errors.js";
import { checkAndConsumeUserAiQuota } from "../services/aiQuota.js";
import {
  assertUserAiConsent,
  buildVoiceDraftFromText,
  clearAllAiConversations,
  deleteAiConversation,
  getAiConversationMessages,
  handleAiChatTurn,
  listAiConversations,
  transcribeAudioBinary,
  type AiFetchFn,
} from "../services/aiChat.js";

const MAX_STT_AUDIO_BYTES = 1_048_576; // 1 MB (PRD §11.4)

export function createAiRoutes(options?: { fetchOverride?: AiFetchFn }) {
  const routes = new Hono<AppContext>();

  routes.get("/conversations", async (c) => {
    const uid = c.get("uid");
    const shard = c.get("userShard");
    if (!uid || shard === undefined) {
      return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
    }
    const items = await listAiConversations(c.env, uid, shard);
    return c.json({ items });
  });

  routes.get("/conversations/:id", async (c) => {
    const uid = c.get("uid");
    const shard = c.get("userShard");
    if (!uid || shard === undefined) {
      return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
    }
    const id = c.req.param("id");
    const data = await getAiConversationMessages(c.env, uid, shard, id);
    if (!data) {
      return jsonError(c, 404, "NOT_FOUND", "Riwayat percakapan tidak ditemukan.");
    }
    return c.json(data);
  });

  routes.delete("/conversations/:id", async (c) => {
    const uid = c.get("uid");
    const shard = c.get("userShard");
    if (!uid || shard === undefined) {
      return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
    }
    const id = c.req.param("id");
    const deleted = await deleteAiConversation(c.env, uid, shard, id);
    if (!deleted) {
      return jsonError(c, 404, "NOT_FOUND", "Percakapan tidak ditemukan.");
    }
    return c.json({ ok: true });
  });

  routes.delete("/conversations", async (c) => {
    const uid = c.get("uid");
    const shard = c.get("userShard");
    if (!uid || shard === undefined) {
      return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
    }
    await clearAllAiConversations(c.env, uid, shard);
    return c.json({ ok: true });
  });

  routes.post("/chat", async (c) => {
    const uid = c.get("uid");
    const shard = c.get("userShard");
    if (!uid || shard === undefined) {
      return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
    }

    const rl = await c.env.RL_CHAT.limit({ key: `chat:${uid}` });
    if (!rl.success) {
      return jsonError(
        c,
        429,
        "RATE_LIMITED",
        "Terlalu banyak pertanyaan sebentar ini. Tunggu 1 menit ya.",
      );
    }

    const rawBody: unknown = await c.req.json().catch(() => null);
    const parsed = AiChatRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonError(
        c,
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Pesan tidak valid.",
      );
    }

    const consentOk = await assertUserAiConsent(c.env, uid);
    if (!consentOk) {
      return jsonError(c, 403, "CONSENT_REQUIRED", "Persetujuan Tanya Z&M belum diberikan.");
    }

    const quota = await checkAndConsumeUserAiQuota(c.env, uid, "chat");
    if (!quota.allowed) {
      return jsonError(c, 429, "RATE_LIMITED", quota.message);
    }

    const response = await handleAiChatTurn({
      env: c.env,
      uid,
      shard,
      ...(parsed.data.conversationId ? { conversationId: parsed.data.conversationId } : {}),
      message: parsed.data.message,
      ...(options?.fetchOverride ? { fetchFn: options.fetchOverride } : {}),
    });

    return c.json(response);
  });

  routes.post("/draft", async (c) => {
    const uid = c.get("uid");
    const shard = c.get("userShard");
    if (!uid || shard === undefined) {
      return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
    }

    const rl = await c.env.RL_CHAT.limit({ key: `draft:${uid}` });
    if (!rl.success) {
      return jsonError(c, 429, "RATE_LIMITED", "Terlalu banyak permintaan. Tunggu sebentar ya.");
    }

    const rawBody: unknown = await c.req.json().catch(() => null);
    const parsed = AiDraftRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonError(
        c,
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Teks draf tidak valid.",
      );
    }

    const consentOk = await assertUserAiConsent(c.env, uid);
    if (!consentOk) {
      return jsonError(c, 403, "CONSENT_REQUIRED", "Persetujuan Tanya Z&M belum diberikan.");
    }

    const quota = await checkAndConsumeUserAiQuota(c.env, uid, "chat");
    if (!quota.allowed) {
      return jsonError(c, 429, "RATE_LIMITED", quota.message);
    }

    const result = await buildVoiceDraftFromText({
      env: c.env,
      uid,
      shard,
      text: parsed.data.text,
      ...(options?.fetchOverride ? { fetchFn: options.fetchOverride } : {}),
    });

    return c.json(result);
  });

  routes.post("/transcribe", async (c) => {
    const uid = c.get("uid");
    const shard = c.get("userShard");
    if (!uid || shard === undefined) {
      return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
    }

    const rl = await c.env.RL_CHAT.limit({ key: `stt:${uid}` });
    if (!rl.success) {
      return jsonError(
        c,
        429,
        "RATE_LIMITED",
        "Terlalu banyak rekaman dalam satu menit. Tunggu sebentar ya.",
      );
    }

    const consentOk = await assertUserAiConsent(c.env, uid);
    if (!consentOk) {
      return jsonError(c, 403, "CONSENT_REQUIRED", "Persetujuan fitur suara AI belum diberikan.");
    }

    const quota = await checkAndConsumeUserAiQuota(c.env, uid, "stt");
    if (!quota.allowed) {
      return jsonError(c, 429, "RATE_LIMITED", quota.message);
    }

    const form = await c.req.formData().catch(() => null);
    if (!form) {
      return jsonError(c, 400, "VALIDATION_ERROR", "Format audio multipart wajib dikirim.");
    }

    const audioEntry = form.get("audio");
    if (!(audioEntry instanceof Blob) || audioEntry.size === 0) {
      return jsonError(c, 400, "VALIDATION_ERROR", "File audio kosong.");
    }
    if (audioEntry.size > MAX_STT_AUDIO_BYTES) {
      return jsonError(c, 413, "PAYLOAD_TOO_LARGE", "Ukuran rekaman suara maksimal 1 MB.");
    }

    const bytes = new Uint8Array(await audioEntry.arrayBuffer());
    try {
      const text = await transcribeAudioBinary({ env: c.env, audioBytes: bytes });
      return c.json({ text });
    } catch {
      return jsonError(c, 503, "STT_UNAVAILABLE", "Transkripsi suara sedang tidak tersedia.");
    } finally {
      // Zero buffer immediately so audio is never retained
      bytes.fill(0);
    }
  });

  return routes;
}
