import {
  DEFAULT_USER_SETTINGS,
  PatchMeSchema,
  SetHandleSchema,
  UserSettingsSchema,
  defaultWalletId,
  validateHandle,
} from "@fgzm/shared";
import { and, eq, gt, ne } from "drizzle-orm";
import { Hono } from "hono";
import { handleReservations, users } from "../db/schema/core.js";
import { coreDb, dataBinding, mediaBinding } from "../db/shard.js";
import { sha256Hex } from "../lib/crypto.js";
import { jsonError, type AppContext } from "../lib/errors.js";
import { rateLimitHandle, rateLimitUpload } from "../middleware/rateLimit.js";
import { bootstrapUser, buildMeResponse } from "../services/bootstrap.js";
import { rebuildUserLedger } from "../services/ledger.js";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const MAX_AVATAR_BYTES = 24_576;

function detectAvatarMime(bytes: Uint8Array): "image/webp" | "image/jpeg" | null {
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  return null;
}

export const meRoutes = new Hono<AppContext>();

meRoutes.post("/bootstrap", async (c) => {
  const claims = c.get("tokenClaims");
  if (!claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const result = await bootstrapUser(c.env, claims);
  return c.json(result, result.created ? 201 : 200);
});

meRoutes.get("/", async (c) => {
  const uid = c.get("uid");
  const claims = c.get("tokenClaims");
  if (!uid || !claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const core = coreDb(c.env);
  const [userRow] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!userRow) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const user = await buildMeResponse(c.env, userRow, claims);
  return c.json({ user });
});

meRoutes.patch("/", async (c) => {
  const uid = c.get("uid");
  const claims = c.get("tokenClaims");
  if (!uid || !claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const rawBody: unknown = await c.req.json().catch(() => null);
  const parsed = PatchMeSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(c, 400, "VALIDATION_ERROR", "Data profil tidak valid.");
  }

  const core = coreDb(c.env);
  const [existing] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!existing) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const input = parsed.data;
  const now = Date.now();

  let currentSettings = { ...DEFAULT_USER_SETTINGS };
  try {
    const parsedSettings = UserSettingsSchema.safeParse(JSON.parse(existing.settings));
    if (parsedSettings.success) {
      currentSettings = parsedSettings.data;
    }
  } catch {
    currentSettings = { ...DEFAULT_USER_SETTINGS };
  }

  const mergedSettings = input.settings
    ? { ...currentSettings, ...input.settings }
    : currentSettings;

  await core
    .update(users)
    .set({
      displayName: input.displayName ?? existing.displayName,
      profession: input.profession !== undefined ? input.profession : existing.profession,
      city: input.city !== undefined ? input.city : existing.city,
      ageRange: input.ageRange !== undefined ? input.ageRange : existing.ageRange,
      goals: input.goals !== undefined ? JSON.stringify(input.goals) : existing.goals,
      payday: input.payday !== undefined ? input.payday : existing.payday,
      settings: JSON.stringify(mergedSettings),
      onboardedAt:
        input.completeOnboarding && existing.onboardedAt === null ? now : existing.onboardedAt,
      updatedAt: now,
    })
    .where(eq(users.id, uid));

  if (input.initialWallet) {
    const binding = dataBinding(c.env, existing.shard);
    const walletId = defaultWalletId(uid);
    const txCheck = await binding
      .prepare("SELECT id FROM transactions WHERE user_id = ? AND deleted = 0 LIMIT 1")
      .bind(uid)
      .first();

    if (!txCheck) {
      await binding.batch([
        binding
          .prepare("UPDATE user_state SET seq = seq + 1, updated_at = ? WHERE user_id = ?")
          .bind(now, uid),
        binding
          .prepare(
            "UPDATE wallets SET name = ?, opening_balance = ?, balance = ?, updated_seq = (SELECT seq FROM user_state WHERE user_id = ?), updated_at = ? WHERE id = ? AND user_id = ?",
          )
          .bind(
            input.initialWallet.name,
            input.initialWallet.openingBalance,
            input.initialWallet.openingBalance,
            uid,
            now,
            walletId,
            uid,
          ),
      ]);
    }
  }

  const [updated] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!updated) {
    return jsonError(c, 500, "INTERNAL_ERROR", "Gagal membaca profil terbaru.");
  }

  const user = await buildMeResponse(c.env, updated, claims);
  return c.json({ user });
});

meRoutes.put("/handle", rateLimitHandle, async (c) => {
  const uid = c.get("uid");
  const claims = c.get("tokenClaims");
  if (!uid || !claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const rawBody: unknown = await c.req.json().catch(() => null);
  const parsed = SetHandleSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError(c, 400, "HANDLE_INVALID", "@ID tidak valid.");
  }

  const validation = validateHandle(parsed.data.handle);
  if (!validation.ok) {
    return jsonError(c, 400, validation.code, validation.message);
  }
  const nextHandle = validation.handle;

  const core = coreDb(c.env);
  const [existing] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!existing) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  if (existing.handle === nextHandle) {
    const user = await buildMeResponse(c.env, existing, claims);
    return c.json({ user });
  }

  const now = Date.now();
  if (
    existing.handle &&
    existing.handleChangedAt !== null &&
    now - existing.handleChangedAt < THIRTY_DAYS_MS
  ) {
    return jsonError(
      c,
      400,
      "HANDLE_COOLDOWN",
      "@ID hanya bisa diganti maksimal 1 kali setiap 30 hari.",
    );
  }

  const [takenByUser] = await core
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.handle, nextHandle), ne(users.id, uid)))
    .limit(1);
  if (takenByUser) {
    return jsonError(c, 409, "HANDLE_TAKEN", "@ID ini sudah dipakai pengguna lain.");
  }

  const cutoff = now - THIRTY_DAYS_MS;
  const [reserved] = await core
    .select({ handle: handleReservations.handle, userId: handleReservations.userId })
    .from(handleReservations)
    .where(
      and(
        eq(handleReservations.handle, nextHandle),
        gt(handleReservations.releasedAt, cutoff),
        ne(handleReservations.userId, uid),
      ),
    )
    .limit(1);
  if (reserved) {
    return jsonError(c, 409, "HANDLE_TAKEN", "@ID ini belum tersedia untuk digunakan.");
  }

  const statements: D1PreparedStatement[] = [];
  if (existing.handle) {
    statements.push(
      c.env.CORE.prepare(
        "INSERT OR REPLACE INTO handle_reservations (handle, user_id, released_at) VALUES (?, ?, ?)",
      ).bind(existing.handle, uid, now),
    );
  }

  statements.push(
    c.env.CORE.prepare(
      "UPDATE users SET handle = ?, handle_changed_at = ?, updated_at = ? WHERE id = ?",
    ).bind(nextHandle, existing.handle ? now : existing.handleChangedAt, now, uid),
  );

  await c.env.CORE.batch(statements);

  const [updated] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!updated) {
    return jsonError(c, 500, "INTERNAL_ERROR", "Gagal memperbarui @ID.");
  }

  const user = await buildMeResponse(c.env, updated, claims);
  return c.json({ user });
});

meRoutes.put("/avatar", rateLimitUpload, async (c) => {
  const uid = c.get("uid");
  const claims = c.get("tokenClaims");
  if (!uid || !claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const core = coreDb(c.env);
  const [existing] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!existing) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const contentType = (c.req.header("content-type") ?? "").toLowerCase();
  let bytes: Uint8Array;
  if (contentType.includes("multipart/form-data")) {
    const form = await c.req.formData().catch(() => null);
    const fileEntry = form?.get("avatar");
    if (!fileEntry || typeof fileEntry === "string") {
      return jsonError(c, 400, "VALIDATION_ERROR", "File avatar wajib dikirim.");
    }
    const blob = fileEntry as unknown as { arrayBuffer(): Promise<ArrayBuffer> };
    bytes = new Uint8Array(await blob.arrayBuffer());
  } else {
    bytes = new Uint8Array(await c.req.arrayBuffer());
  }

  if (bytes.byteLength === 0 || bytes.byteLength > MAX_AVATAR_BYTES) {
    return jsonError(
      c,
      400,
      "PAYLOAD_TOO_LARGE",
      "Ukuran foto profil harus antara 1 B sampai 24 KB.",
    );
  }

  const mime = detectAvatarMime(bytes);
  if (!mime) {
    return jsonError(c, 400, "INVALID_IMAGE", "Foto profil harus berformat WebP atau JPEG.");
  }

  const etag = await sha256Hex(bytes);
  const now = Date.now();
  const mBinding = mediaBinding(c.env, existing.shard);
  const storedBytes = new Uint8Array(bytes.byteLength);
  storedBytes.set(bytes);

  await mBinding
    .prepare(
      `INSERT INTO avatars (user_id, mime, data, etag, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         mime = excluded.mime,
         data = excluded.data,
         etag = excluded.etag,
         updated_at = excluded.updated_at`,
    )
    .bind(uid, mime, storedBytes, etag, now)
    .run();

  await core.update(users).set({ photoSource: "upload", updatedAt: now }).where(eq(users.id, uid));

  const [updated] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!updated) {
    return jsonError(c, 500, "INTERNAL_ERROR", "Gagal memperbarui profil.");
  }

  const user = await buildMeResponse(c.env, updated, claims);
  return c.json({ user, etag });
});

meRoutes.delete("/avatar", async (c) => {
  const uid = c.get("uid");
  const claims = c.get("tokenClaims");
  if (!uid || !claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const core = coreDb(c.env);
  const [existing] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!existing) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const mBinding = mediaBinding(c.env, existing.shard);
  await mBinding.prepare("DELETE FROM avatars WHERE user_id = ?").bind(uid).run();

  const nextSource = existing.googlePhotoUrl ? "google" : "none";
  const now = Date.now();
  await core
    .update(users)
    .set({ photoSource: nextSource, updatedAt: now })
    .where(eq(users.id, uid));

  const [updated] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!updated) {
    return jsonError(c, 500, "INTERNAL_ERROR", "Gagal memperbarui profil.");
  }

  const user = await buildMeResponse(c.env, updated, claims);
  return c.json({ user });
});

meRoutes.post("/rebuild", async (c) => {
  const uid = c.get("uid");
  const shard = c.get("userShard");
  if (!uid || shard === undefined) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const result = await rebuildUserLedger(c.env, uid, shard);
  return c.json({ ok: true, ...result });
});

meRoutes.post("/tutorial-complete", async (c) => {
  const uid = c.get("uid");
  const claims = c.get("tokenClaims");
  if (!uid || !claims) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const core = coreDb(c.env);
  const [existing] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!existing) {
    return jsonError(c, 403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }

  const now = Date.now();
  if (existing.tutorialCompletedAt === null) {
    await core
      .update(users)
      .set({ tutorialCompletedAt: now, updatedAt: now })
      .where(eq(users.id, uid));
  }

  const [updated] = await core.select().from(users).where(eq(users.id, uid)).limit(1);
  if (!updated) {
    return jsonError(c, 500, "INTERNAL_ERROR", "Gagal memperbarui status tutorial.");
  }

  const user = await buildMeResponse(c.env, updated, claims);
  return c.json({ user });
});
