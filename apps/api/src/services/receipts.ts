import {
  RECEIPT_MAX_PER_USER,
  RECEIPT_MAX_SERVER_BYTES,
  RECEIPT_RETENTION_DAYS,
  RECEIPT_THUMB_MAX_SERVER_BYTES,
  createUlid,
} from "@fgzm/shared";
import { and, eq, inArray, or } from "drizzle-orm";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { partners, users } from "../db/schema/core.js";
import { receiptsIndex, transactions, userState, wallets } from "../db/schema/data.js";
import { coreDb, dataBinding, dataDb } from "../db/shard.js";
import type { ApiEnv } from "../env.js";
import {
  buildReceiptAad,
  decryptReceiptBinary,
  encryptReceiptBinary,
  parseReceiptKeyring,
  sha256Hex,
} from "../lib/crypto.js";
import { inspectJpeg } from "../lib/jpeg.js";
import { D1MediaStore } from "./mediaStore.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export class ReceiptServiceError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: string;

  constructor(status: ContentfulStatusCode, code: string, message: string) {
    super(message);
    this.name = "ReceiptServiceError";
    this.status = status;
    this.code = code;
  }
}

export interface UploadedReceiptSummary {
  id: string;
  txId: string | null;
  width: number;
  height: number;
  bytes: number;
  createdAt: number;
  expiresAt: number;
  updatedSeq: number;
  sha256: string;
}

function parseJsonStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export async function uploadReceiptForUser(
  env: ApiEnv,
  uid: string,
  shard: number,
  input: {
    imageBytes: Uint8Array;
    thumbBytes: Uint8Array;
    txId?: string | null;
    nowMs?: number;
  },
): Promise<UploadedReceiptSummary> {
  const { imageBytes, thumbBytes, txId = null, nowMs = Date.now() } = input;

  if (imageBytes.byteLength === 0 || thumbBytes.byteLength === 0) {
    throw new ReceiptServiceError(400, "VALIDATION_ERROR", "Foto struk dan thumbnail wajib diisi.");
  }
  if (imageBytes.byteLength > RECEIPT_MAX_SERVER_BYTES) {
    throw new ReceiptServiceError(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ukuran foto struk melebihi batas 450 KB.",
    );
  }
  if (thumbBytes.byteLength > RECEIPT_THUMB_MAX_SERVER_BYTES) {
    throw new ReceiptServiceError(
      413,
      "PAYLOAD_TOO_LARGE",
      "Ukuran thumbnail struk melebihi batas 20 KB.",
    );
  }

  let dims: { width: number; height: number };
  try {
    dims = inspectJpeg(imageBytes);
    inspectJpeg(thumbBytes);
  } catch (err) {
    throw new ReceiptServiceError(
      400,
      "INVALID_IMAGE",
      err instanceof Error ? err.message : "Gambar JPEG tidak valid.",
    );
  }

  const maxPerUserRaw = Number.parseInt(env.RECEIPT_MAX_PER_USER || "", 10);
  const maxPerUser =
    Number.isFinite(maxPerUserRaw) && maxPerUserRaw > 0 ? maxPerUserRaw : RECEIPT_MAX_PER_USER;

  const retentionDaysRaw = Number.parseInt(env.RECEIPT_RETENTION_DAYS || "", 10);
  const retentionDays =
    Number.isFinite(retentionDaysRaw) && retentionDaysRaw > 0
      ? retentionDaysRaw
      : RECEIPT_RETENTION_DAYS;

  const mediaStore = new D1MediaStore(env);
  if (await mediaStore.isShardNearCapacity(shard)) {
    throw new ReceiptServiceError(
      507,
      "MEDIA_SHARD_FULL",
      "Penyimpanan foto sedang penuh, transaksi tetap bisa dicatat.",
    );
  }

  const db = dataDb(env, shard);
  const binding = dataBinding(env, shard);

  const [stateRow] = await db.select().from(userState).where(eq(userState.userId, uid)).limit(1);
  if (!stateRow) {
    throw new ReceiptServiceError(403, "NOT_BOOTSTRAPPED", "Akun belum disiapkan.");
  }
  if (stateRow.receiptCount >= maxPerUser) {
    throw new ReceiptServiceError(
      409,
      "QUOTA_EXCEEDED",
      `Kuota ${String(maxPerUser)} struk tersimpan sudah penuh. Hapus struk lama terlebih dahulu.`,
    );
  }

  let linkedTxRow: typeof transactions.$inferSelect | undefined;
  if (txId) {
    const [found] = await db
      .select()
      .from(transactions)
      .where(
        and(eq(transactions.id, txId), eq(transactions.userId, uid), eq(transactions.deleted, 0)),
      )
      .limit(1);
    if (!found) {
      throw new ReceiptServiceError(404, "TX_NOT_FOUND", "Transaksi tujuan tidak ditemukan.");
    }
    const existingIds = parseJsonStringArray(found.receiptIds);
    if (existingIds.length >= 3) {
      throw new ReceiptServiceError(400, "TOO_MANY_RECEIPTS", "Maksimal 3 struk per transaksi.");
    }
    linkedTxRow = found;
  }

  const receiptId = createUlid(nowMs);
  const plaintextSha = await sha256Hex(imageBytes);
  if (!env.RECEIPT_ENC_KEYS) {
    throw new ReceiptServiceError(500, "CONFIG_ERROR", "Kunci enkripsi struk belum dikonfigurasi.");
  }
  const keyring = await parseReceiptKeyring(env.RECEIPT_ENC_KEYS, env.RECEIPT_ENC_ACTIVE || "v1");

  const encFull = await encryptReceiptBinary(
    keyring,
    buildReceiptAad(uid, receiptId, "full"),
    imageBytes,
  );
  const encThumb = await encryptReceiptBinary(
    keyring,
    buildReceiptAad(uid, receiptId, "thumb"),
    thumbBytes,
  );

  const totalBytes = imageBytes.byteLength + thumbBytes.byteLength;
  const expiresAt = nowMs + retentionDays * DAY_MS;

  await mediaStore.putReceipt(shard, {
    id: receiptId,
    userId: uid,
    keyVersion: encFull.keyVersion,
    nonce: encFull.nonce,
    data: encFull.ciphertext,
    thumbNonce: encThumb.nonce,
    thumb: encThumb.ciphertext,
    sha256: plaintextSha,
    createdAt: nowMs,
  });

  const nextSeq = stateRow.seq + 1;
  const statements: D1PreparedStatement[] = [
    binding
      .prepare(
        `UPDATE user_state
         SET seq = ?, receipt_count = receipt_count + 1, receipt_bytes = receipt_bytes + ?, updated_at = ?
         WHERE user_id = ?`,
      )
      .bind(nextSeq, totalBytes, nowMs, uid),
    binding
      .prepare(
        `INSERT INTO receipts_index (id, user_id, tx_id, width, height, bytes, ocr, created_at, expires_at, updated_seq, deleted)
         VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 0)`,
      )
      .bind(
        receiptId,
        uid,
        linkedTxRow?.id ?? null,
        dims.width,
        dims.height,
        totalBytes,
        nowMs,
        expiresAt,
        nextSeq,
      ),
  ];

  if (linkedTxRow) {
    const nextIds = [...parseJsonStringArray(linkedTxRow.receiptIds), receiptId];
    statements.push(
      binding
        .prepare(
          "UPDATE transactions SET receipt_ids = ?, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
        )
        .bind(JSON.stringify(nextIds), nextSeq, nowMs, linkedTxRow.id, uid),
    );
  }

  try {
    await binding.batch(statements);
  } catch (err) {
    await mediaStore.deleteReceipt(shard, uid, receiptId).catch(() => undefined);
    throw err;
  }

  return {
    id: receiptId,
    txId: linkedTxRow?.id ?? null,
    width: dims.width,
    height: dims.height,
    bytes: totalBytes,
    createdAt: nowMs,
    expiresAt,
    updatedSeq: nextSeq,
    sha256: plaintextSha,
  };
}

async function resolveReadableReceiptOwner(
  env: ApiEnv,
  callerUid: string,
  callerShard: number,
  receiptId: string,
): Promise<{
  ownerUid: string;
  ownerShard: number;
  row: typeof receiptsIndex.$inferSelect;
} | null> {
  const callerDb = dataDb(env, callerShard);
  const [ownRow] = await callerDb
    .select()
    .from(receiptsIndex)
    .where(
      and(
        eq(receiptsIndex.id, receiptId),
        eq(receiptsIndex.userId, callerUid),
        eq(receiptsIndex.deleted, 0),
      ),
    )
    .limit(1);

  if (ownRow) {
    return { ownerUid: callerUid, ownerShard: callerShard, row: ownRow };
  }

  // Check if caller has an active linked partner and receipt belongs to a visible partner tx
  const core = coreDb(env);
  const [partnership] = await core
    .select()
    .from(partners)
    .where(or(eq(partners.userId, callerUid), eq(partners.partnerId, callerUid)))
    .limit(1);
  if (!partnership) return null;

  const partnerUid = partnership.userId === callerUid ? partnership.partnerId : partnership.userId;
  const [partnerUser] = await core
    .select({ id: users.id, shard: users.shard })
    .from(users)
    .where(eq(users.id, partnerUid))
    .limit(1);
  if (!partnerUser) return null;

  const partnerDb = dataDb(env, partnerUser.shard);
  const [partnerReceipt] = await partnerDb
    .select()
    .from(receiptsIndex)
    .where(
      and(
        eq(receiptsIndex.id, receiptId),
        eq(receiptsIndex.userId, partnerUid),
        eq(receiptsIndex.deleted, 0),
      ),
    )
    .limit(1);
  if (!partnerReceipt) return null;

  const hiddenWalletIds = await partnerDb
    .select({ id: wallets.id })
    .from(wallets)
    .where(and(eq(wallets.userId, partnerUid), eq(wallets.hiddenFromPartner, 1)));
  const hiddenSet = new Set(hiddenWalletIds.map((w) => w.id));

  if (partnerReceipt.txId) {
    const [tx] = await partnerDb
      .select()
      .from(transactions)
      .where(and(eq(transactions.id, partnerReceipt.txId), eq(transactions.userId, partnerUid)))
      .limit(1);
    if (tx && (hiddenSet.has(tx.walletId) || (tx.toWalletId && hiddenSet.has(tx.toWalletId)))) {
      return null;
    }
  } else if (hiddenSet.size > 0) {
    // Also guard if receipt was attached to a hidden-wallet tx via sync without updating receipts_index.tx_id
    const hiddenIdArr = [...hiddenSet];
    const hiddenTxs = await partnerDb
      .select({ receiptIds: transactions.receiptIds })
      .from(transactions)
      .where(
        and(
          eq(transactions.userId, partnerUid),
          eq(transactions.deleted, 0),
          or(
            inArray(transactions.walletId, hiddenIdArr),
            inArray(transactions.toWalletId, hiddenIdArr),
          ),
        ),
      );
    for (const row of hiddenTxs) {
      if (parseJsonStringArray(row.receiptIds).includes(receiptId)) {
        return null;
      }
    }
  }

  return { ownerUid: partnerUid, ownerShard: partnerUser.shard, row: partnerReceipt };
}

export async function getReceiptBinaryForCaller(
  env: ApiEnv,
  callerUid: string,
  callerShard: number,
  receiptId: string,
  variant: "full" | "thumb",
): Promise<{ bytes: Uint8Array; sha256: string } | null> {
  const owner = await resolveReadableReceiptOwner(env, callerUid, callerShard, receiptId);
  if (!owner) return null;

  const mediaStore = new D1MediaStore(env);
  const blobRow = await mediaStore.getReceipt(owner.ownerShard, owner.ownerUid, receiptId);
  if (!blobRow) return null;

  if (!env.RECEIPT_ENC_KEYS) {
    return null;
  }
  const keyring = await parseReceiptKeyring(env.RECEIPT_ENC_KEYS, env.RECEIPT_ENC_ACTIVE || "v1");
  const aad = buildReceiptAad(owner.ownerUid, receiptId, variant);
  const nonce = variant === "full" ? blobRow.nonce : blobRow.thumbNonce;
  const cipher = variant === "full" ? blobRow.data : blobRow.thumb;

  const bytes = await decryptReceiptBinary(keyring, blobRow.keyVersion, aad, nonce, cipher);
  return { bytes, sha256: blobRow.sha256 };
}

export async function deleteReceiptForUser(
  env: ApiEnv,
  uid: string,
  shard: number,
  receiptId: string,
  nowMs = Date.now(),
): Promise<boolean> {
  const db = dataDb(env, shard);
  const binding = dataBinding(env, shard);

  const [existing] = await db
    .select()
    .from(receiptsIndex)
    .where(
      and(
        eq(receiptsIndex.id, receiptId),
        eq(receiptsIndex.userId, uid),
        eq(receiptsIndex.deleted, 0),
      ),
    )
    .limit(1);

  if (!existing) {
    return false;
  }

  const [stateRow] = await db.select().from(userState).where(eq(userState.userId, uid)).limit(1);
  const nextSeq = (stateRow?.seq ?? 0) + 1;

  const statements: D1PreparedStatement[] = [
    binding
      .prepare(
        "UPDATE receipts_index SET deleted = 1, updated_seq = ? WHERE id = ? AND user_id = ?",
      )
      .bind(nextSeq, receiptId, uid),
    binding
      .prepare(
        `UPDATE user_state
         SET seq = ?,
             receipt_count = MAX(0, receipt_count - 1),
             receipt_bytes = MAX(0, receipt_bytes - ?),
             updated_at = ?
         WHERE user_id = ?`,
      )
      .bind(nextSeq, existing.bytes, nowMs, uid),
  ];

  if (existing.txId) {
    const [tx] = await db
      .select()
      .from(transactions)
      .where(and(eq(transactions.id, existing.txId), eq(transactions.userId, uid)))
      .limit(1);
    if (tx) {
      const nextIds = parseJsonStringArray(tx.receiptIds).filter((id) => id !== receiptId);
      statements.push(
        binding
          .prepare(
            "UPDATE transactions SET receipt_ids = ?, updated_seq = ?, updated_at = ? WHERE id = ? AND user_id = ?",
          )
          .bind(JSON.stringify(nextIds), nextSeq, nowMs, tx.id, uid),
      );
    }
  }

  // PRD §7.5: mark index deleted in DATA first, then remove encrypted BLOB from MEDIA
  await binding.batch(statements);

  const mediaStore = new D1MediaStore(env);
  await mediaStore.deleteReceipt(shard, uid, receiptId);

  return true;
}
