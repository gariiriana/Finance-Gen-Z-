import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { users } from "../db/schema/core.js";
import { coreBinding, coreDb, dataBinding, mediaBinding } from "../db/shard.js";
import { jsonError, type AppContext } from "../lib/errors.js";
import { unlinkPartner } from "../services/partner.js";

const RECENT_AUTH_MAX_AGE_SECONDS = 300; // 5 minutes

const DeleteAccountSchema = z.object({
  confirmText: z.literal("HAPUS"),
});

export const accountRoutes = new Hono<AppContext>();

accountRoutes.delete("/", async (c) => {
  const uid = c.get("uid");
  const claims = c.get("tokenClaims");
  if (!uid || !claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (nowSec - claims.authTime > RECENT_AUTH_MAX_AGE_SECONDS) {
    return jsonError(
      c,
      403,
      "RECENT_AUTH_REQUIRED",
      "Sesi masuk sudah lebih dari 5 menit. Silakan masuk ulang sebelum menghapus akun.",
    );
  }

  const rawBody: unknown = await c.req.json().catch(() => null);
  const parsed = DeleteAccountSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(
      c,
      400,
      "VALIDATION_ERROR",
      'Ketik "HAPUS" untuk mengonfirmasi penghapusan akun permanen.',
    );
  }

  const core = coreDb(c.env);
  const [userRow] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!userRow) {
    return jsonError(c, 404, "NOT_FOUND", "Akun tidak ditemukan.");
  }

  // 1. Sever active Mode Berdua link & send notification to partner first
  await unlinkPartner(c.env, uid);

  // 2. Delete binary media blobs from MEDIA_<shard>
  const mBinding = mediaBinding(c.env, userRow.shard);
  await mBinding.batch([
    mBinding.prepare("DELETE FROM avatars WHERE user_id = ?").bind(uid),
    mBinding.prepare("DELETE FROM receipt_blobs WHERE user_id = ?").bind(uid),
  ]);

  // 3. Delete all user ledger/AI/sync tables from DATA_<shard>
  const dBinding = dataBinding(c.env, userRow.shard);
  await dBinding.batch([
    dBinding.prepare("DELETE FROM ai_messages WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM ai_conversations WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM receipts_index WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM recurring WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM goals WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM budgets WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM summaries WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM transactions WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM categories WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM wallets WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM applied_mutations WHERE user_id = ?").bind(uid),
    dBinding.prepare("DELETE FROM user_state WHERE user_id = ?").bind(uid),
  ]);

  // 4. Delete CORE user record, invites, self partner events, handle reservations, usage counters
  const cBinding = coreBinding(c.env);
  await cBinding.batch([
    cBinding
      .prepare("DELETE FROM partner_invites WHERE from_user = ? OR to_user = ?")
      .bind(uid, uid),
    cBinding.prepare("DELETE FROM partner_events WHERE user_id = ?").bind(uid),
    cBinding.prepare("DELETE FROM handle_reservations WHERE user_id = ?").bind(uid),
    cBinding.prepare("DELETE FROM usage_counters WHERE key LIKE ?").bind(`u:${uid}:%`),
    cBinding.prepare("DELETE FROM users WHERE id = ?").bind(uid),
  ]);

  return c.json({ ok: true });
});
