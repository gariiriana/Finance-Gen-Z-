import { and, eq, or } from "drizzle-orm";
import { Hono } from "hono";
import { partnerInvites, partners, users } from "../db/schema/core.js";
import { avatars } from "../db/schema/media.js";
import { coreDb, mediaDb } from "../db/shard.js";
import { jsonError, type AppContext } from "../lib/errors.js";

export const avatarRoutes = new Hono<AppContext>();

async function canViewAvatar(
  core: ReturnType<typeof coreDb>,
  viewerUid: string,
  targetUid: string,
): Promise<boolean> {
  if (viewerUid === targetUid) return true;

  const [partnerRow] = await core
    .select({ userId: partners.userId })
    .from(partners)
    .where(and(eq(partners.userId, targetUid), eq(partners.partnerId, viewerUid)))
    .limit(1);
  if (partnerRow) return true;

  const [inviteRow] = await core
    .select({ id: partnerInvites.id })
    .from(partnerInvites)
    .where(
      and(
        eq(partnerInvites.status, "pending"),
        or(
          and(eq(partnerInvites.fromUser, targetUid), eq(partnerInvites.toUser, viewerUid)),
          and(eq(partnerInvites.fromUser, viewerUid), eq(partnerInvites.toUser, targetUid)),
        ),
      ),
    )
    .limit(1);

  return Boolean(inviteRow);
}

avatarRoutes.get("/:userId", async (c) => {
  const viewerUid = c.get("uid");
  if (!viewerUid) {
    return jsonError(c, 401, "UNAUTHORIZED", "Token sesi tidak ditemukan.");
  }

  const targetUid = c.req.param("userId").trim();
  if (!targetUid) {
    return jsonError(c, 400, "VALIDATION_ERROR", "ID pengguna tidak valid.");
  }

  const core = coreDb(c.env);
  const allowed = await canViewAvatar(core, viewerUid, targetUid);
  if (!allowed) {
    return jsonError(c, 403, "FORBIDDEN", "Tidak memiliki izin melihat foto profil ini.");
  }

  const [targetUser] = await core
    .select({ id: users.id, shard: users.shard, photoSource: users.photoSource })
    .from(users)
    .where(eq(users.id, targetUid))
    .limit(1);

  if (!targetUser || targetUser.photoSource !== "upload") {
    return jsonError(c, 404, "NOT_FOUND", "Foto profil tidak ditemukan.");
  }

  const mDb = mediaDb(c.env, targetUser.shard);
  const [avatarRow] = await mDb
    .select()
    .from(avatars)
    .where(eq(avatars.userId, targetUid))
    .limit(1);

  if (!avatarRow) {
    return jsonError(c, 404, "NOT_FOUND", "Foto profil tidak ditemukan.");
  }

  const etag = `"${avatarRow.etag}"`;
  const ifNoneMatch = c.req.header("if-none-match");
  if (ifNoneMatch && ifNoneMatch.trim() === etag) {
    return new Response(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "private, max-age=3600",
      },
    });
  }

  const bodyBytes = new Uint8Array(avatarRow.data.byteLength);
  bodyBytes.set(avatarRow.data);

  return new Response(bodyBytes, {
    status: 200,
    headers: {
      "Content-Type": avatarRow.mime,
      "Content-Length": String(bodyBytes.byteLength),
      ETag: etag,
      "Cache-Control": "private, max-age=3600",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
