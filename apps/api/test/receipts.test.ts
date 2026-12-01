import { env } from "cloudflare:workers";
import { computeShard } from "@fgzm/shared";
import { and, eq } from "drizzle-orm";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { receiptsIndex, userState } from "../src/db/schema/data.js";
import { receiptBlobs } from "../src/db/schema/media.js";
import { dataBinding, dataDb, mediaDb } from "../src/db/shard.js";
import type { ApiEnv } from "../src/env.js";
import { createApp } from "../src/index.js";
import { inspectJpeg } from "../src/lib/jpeg.js";
import { runDailyMediaCleanup } from "../src/services/cron.js";
import {
  markMediaShardNearCapacityForTests,
  resetMediaShardCapacityCacheForTests,
} from "../src/services/mediaStore.js";
import { ReceiptServiceError, uploadReceiptForUser } from "../src/services/receipts.js";

const baseEnv = env as unknown as ApiEnv;

const TEST_KEY_V1 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
const TEST_KEY_V2 = "fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210";

const testEnv: ApiEnv = {
  ...baseEnv,
  RECEIPT_ENC_KEYS: `v1:${TEST_KEY_V1},v2:${TEST_KEY_V2}`,
  RECEIPT_ENC_ACTIVE: "v1",
  RECEIPT_MAX_PER_USER: "20",
  RECEIPT_RETENTION_DAYS: "90",
};

function makeMinimalJpeg(width = 800, height = 1200, extraPadBytes = 32): Uint8Array {
  const header = [
    0xff,
    0xd8, // SOI
    0xff,
    0xe0,
    0x00,
    0x10, // APP0 length 16
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    0x01,
    0x01,
    0x00,
    0x00,
    0x01,
    0x00,
    0x01,
    0x00,
    0x00,
    0xff,
    0xc0,
    0x00,
    0x0b, // SOF0 length 11
    0x08, // precision
    (height >> 8) & 0xff,
    height & 0xff,
    (width >> 8) & 0xff,
    width & 0xff,
    0x01,
    0x01,
    0x11,
    0x00,
    0xff,
    0xda,
    0x00,
    0x08, // SOS
    0x01,
    0x01,
    0x00,
    0x00,
    0x3f,
    0x00,
  ];
  const out = new Uint8Array(header.length + extraPadBytes + 2);
  out.set(header, 0);
  for (let i = 0; i < extraPadBytes; i += 1) {
    out[header.length + i] = (i * 17) & 0x7f;
  }
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9;
  return out;
}

describe("Receipts API, AES-256-GCM encryption, quota 20, & cron cleanup (PRD §3.3, §9.3, F3)", () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let jwks: JSONWebKeySet;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "receipt-kid-1";
    pubJwk.alg = "RS256";
    pubJwk.use = "sig";
    jwks = { keys: [pubJwk] };
  });

  async function signUser(uid: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      email: `${uid}@example.com`,
      email_verified: true,
      name: uid,
      auth_time: now,
    })
      .setProtectedHeader({ alg: "RS256", kid: "receipt-kid-1" })
      .setIssuer(`https://securetoken.google.com/${baseEnv.FIREBASE_PROJECT_ID}`)
      .setAudience(baseEnv.FIREBASE_PROJECT_ID)
      .setSubject(uid)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
  }

  it("validates JPEG magic bytes & SOF dimensions and rejects > 4096 px or non-JPEG", () => {
    expect(inspectJpeg(makeMinimalJpeg(1200, 1600))).toEqual({ width: 1200, height: 1600 });
    expect(() =>
      inspectJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])),
    ).toThrow();
    expect(() => inspectJpeg(makeMinimalJpeg(5000, 1000))).toThrow(/4096/);
  });

  it("encrypts receipt BLOBs with AES-256-GCM + AAD, supports ETag 304 & key rotation, and blocks 21st upload", async () => {
    resetMediaShardCapacityCacheForTests();
    const testApp = createApp({ jwksOverride: jwks });
    const uid = "uid-receipt-quota-1";
    const shard = computeShard(uid);
    const token = await signUser(uid);

    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      testEnv,
    );

    const sampleJpeg = makeMinimalJpeg(1200, 1600, 256);
    const sampleThumb = makeMinimalJpeg(240, 240, 48);

    let firstReceiptId = "";
    let firstEtag = "";

    // First 10 uploads via HTTP hit real RL_UPLOAD limit (10/60s); 11th HTTP returns 429
    for (let i = 0; i < 10; i += 1) {
      const form = new FormData();
      form.append(
        "image",
        new Blob([new Uint8Array(sampleJpeg)], { type: "image/jpeg" }),
        "struk.jpg",
      );
      form.append(
        "thumb",
        new Blob([new Uint8Array(sampleThumb)], { type: "image/jpeg" }),
        "thumb.jpg",
      );

      const uploadRes = await testApp.request(
        "/api/receipts",
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        },
        testEnv,
      );
      expect(uploadRes.status).toBe(201);
      if (i === 0) {
        const body = await uploadRes.json<{ receipt: { id: string; sha256: string } }>();
        firstReceiptId = body.receipt.id;
        firstEtag = `"${body.receipt.sha256}"`;
      }
    }

    const rateLimitedForm = new FormData();
    rateLimitedForm.append(
      "image",
      new Blob([new Uint8Array(sampleJpeg)], { type: "image/jpeg" }),
      "rl.jpg",
    );
    rateLimitedForm.append(
      "thumb",
      new Blob([new Uint8Array(sampleThumb)], { type: "image/jpeg" }),
      "t.jpg",
    );
    const rateLimitedRes = await testApp.request(
      "/api/receipts",
      { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: rateLimitedForm },
      testEnv,
    );
    expect(rateLimitedRes.status).toBe(429);

    // Fill remaining 10 slots via service to reach user quota 20
    for (let i = 10; i < 20; i += 1) {
      await uploadReceiptForUser(testEnv, uid, shard, {
        imageBytes: sampleJpeg,
        thumbBytes: sampleThumb,
      });
    }

    // Verify encrypted BLOB in MEDIA D1 is NOT plaintext JPEG
    const mDb = mediaDb(testEnv, shard);
    const [blobRow] = await mDb
      .select()
      .from(receiptBlobs)
      .where(eq(receiptBlobs.id, firstReceiptId))
      .limit(1);
    expect(blobRow).toBeDefined();
    expect(blobRow?.keyVersion).toBe("v1");
    expect(blobRow?.nonce.byteLength).toBe(12);
    expect(blobRow?.data[0]).not.toBe(0xff);

    // 21st receipt is rejected with 409 QUOTA_EXCEEDED
    const unthrottledEnv: ApiEnv = {
      ...testEnv,
      RL_UPLOAD: undefined as unknown as ApiEnv["RL_UPLOAD"],
    };
    const form21 = new FormData();
    form21.append(
      "image",
      new Blob([new Uint8Array(sampleJpeg)], { type: "image/jpeg" }),
      "s21.jpg",
    );
    form21.append(
      "thumb",
      new Blob([new Uint8Array(sampleThumb)], { type: "image/jpeg" }),
      "t21.jpg",
    );
    const res21 = await testApp.request(
      "/api/receipts",
      { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form21 },
      unthrottledEnv,
    );
    expect(res21.status).toBe(409);

    await expect(
      uploadReceiptForUser(testEnv, uid, shard, {
        imageBytes: sampleJpeg,
        thumbBytes: sampleThumb,
      }),
    ).rejects.toBeInstanceOf(ReceiptServiceError);

    // Key rotation to v2 active still decrypts v1 receipt cleanly + supports 304 ETag
    const rotatedEnv: ApiEnv = { ...testEnv, RECEIPT_ENC_ACTIVE: "v2" };
    const getFull = await testApp.request(
      `/api/receipts/${firstReceiptId}`,
      { headers: { Authorization: `Bearer ${token}` } },
      rotatedEnv,
    );
    expect(getFull.status).toBe(200);
    expect(getFull.headers.get("Content-Type")).toBe("image/jpeg");
    expect(getFull.headers.get("ETag")).toBe(firstEtag);
    expect(new Uint8Array(await getFull.arrayBuffer())).toEqual(sampleJpeg);

    const get304 = await testApp.request(
      `/api/receipts/${firstReceiptId}`,
      { headers: { Authorization: `Bearer ${token}`, "If-None-Match": firstEtag } },
      rotatedEnv,
    );
    expect(get304.status).toBe(304);

    // Cross-user isolation (other user cannot read)
    const otherToken = await signUser("uid-receipt-stranger");
    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${otherToken}` } },
      testEnv,
    );
    const resCross = await testApp.request(
      `/api/receipts/${firstReceiptId}`,
      { headers: { Authorization: `Bearer ${otherToken}` } },
      testEnv,
    );
    expect(resCross.status).toBe(404);

    // Oversized image > 450 KB returns 413
    const hugeForm = new FormData();
    hugeForm.append(
      "image",
      new Blob([new Uint8Array(makeMinimalJpeg(1000, 1000, 460 * 1024))], { type: "image/jpeg" }),
      "huge.jpg",
    );
    hugeForm.append(
      "thumb",
      new Blob([new Uint8Array(sampleThumb)], { type: "image/jpeg" }),
      "t.jpg",
    );
    const hugeRes = await testApp.request(
      "/api/receipts",
      { method: "POST", headers: { Authorization: `Bearer ${otherToken}` }, body: hugeForm },
      testEnv,
    );
    expect(hugeRes.status).toBe(413);

    // Near capacity shard check blocks upload gracefully (507)
    markMediaShardNearCapacityForTests(computeShard("uid-receipt-stranger"), true);
    const nearFullForm = new FormData();
    nearFullForm.append(
      "image",
      new Blob([new Uint8Array(sampleJpeg)], { type: "image/jpeg" }),
      "ok.jpg",
    );
    nearFullForm.append(
      "thumb",
      new Blob([new Uint8Array(sampleThumb)], { type: "image/jpeg" }),
      "t.jpg",
    );
    const nearFullRes = await testApp.request(
      "/api/receipts",
      { method: "POST", headers: { Authorization: `Bearer ${otherToken}` }, body: nearFullForm },
      testEnv,
    );
    expect(nearFullRes.status).toBe(507);
    resetMediaShardCapacityCacheForTests();

    // Delete receipt frees quota & cleans MEDIA blob
    const delRes = await testApp.request(
      `/api/receipts/${firstReceiptId}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${token}` } },
      testEnv,
    );
    expect(delRes.status).toBe(200);

    const [afterDelBlob] = await mDb
      .select()
      .from(receiptBlobs)
      .where(eq(receiptBlobs.id, firstReceiptId))
      .limit(1);
    expect(afterDelBlob).toBeUndefined();

    // Daily cron cleanup removes expired > 90 days receipts & orphans without touching user transactions
    const dBinding = dataBinding(testEnv, shard);
    const dDb = dataDb(testEnv, shard);
    const activeRows = await dDb
      .select()
      .from(receiptsIndex)
      .where(and(eq(receiptsIndex.userId, uid), eq(receiptsIndex.deleted, 0)));
    expect(activeRows.length).toBe(19);

    const targetExpireId = activeRows[0]?.id ?? "";
    await dBinding
      .prepare("UPDATE receipts_index SET expires_at = 1000 WHERE id = ? AND user_id = ?")
      .bind(targetExpireId, uid)
      .run();

    const cleanupRes = await runDailyMediaCleanup(testEnv, 5000);
    expect(cleanupRes.expiredDeleted).toBe(1);

    const [expiredRow] = await dDb
      .select()
      .from(receiptsIndex)
      .where(eq(receiptsIndex.id, targetExpireId))
      .limit(1);
    expect(expiredRow?.deleted).toBe(1);

    const [expiredBlob] = await mDb
      .select()
      .from(receiptBlobs)
      .where(eq(receiptBlobs.id, targetExpireId))
      .limit(1);
    expect(expiredBlob).toBeUndefined();

    const [stateAfterCron] = await dDb
      .select()
      .from(userState)
      .where(eq(userState.userId, uid))
      .limit(1);
    expect(stateAfterCron?.receiptCount).toBe(18);
  });
});
