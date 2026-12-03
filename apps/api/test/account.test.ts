import { env } from "cloudflare:workers";
import { computeShard, defaultCategoryId, defaultWalletId, type MeResponse } from "@fgzm/shared";
import { eq } from "drizzle-orm";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { partnerEvents, partners, users } from "../src/db/schema/core.js";
import { transactions, userState, wallets } from "../src/db/schema/data.js";
import { avatars, receiptBlobs } from "../src/db/schema/media.js";
import { coreDb, dataDb, mediaBinding, mediaDb } from "../src/db/shard.js";
import type { ApiEnv } from "../src/env.js";
import { createApp } from "../src/index.js";
import { uploadReceiptForUser } from "../src/services/receipts.js";

const baseEnv = env as unknown as ApiEnv;
const TEST_KEY_V1 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const testEnv: ApiEnv = {
  ...baseEnv,
  RECEIPT_ENC_KEYS: `v1:${TEST_KEY_V1}`,
  RECEIPT_ENC_ACTIVE: "v1",
  RECEIPT_MAX_PER_USER: "20",
  RECEIPT_RETENTION_DAYS: "90",
};

let jwks: JSONWebKeySet;
let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];

async function signJwtWithAuthTime(
  uid: string,
  email: string,
  authAgeSeconds = 10,
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  return new SignJWT({
    email,
    email_verified: true,
    auth_time: nowSec - authAgeSeconds,
  })
    .setProtectedHeader({ alg: "RS256", kid: "test-key-acct" })
    .setIssuer(`https://securetoken.google.com/${baseEnv.FIREBASE_PROJECT_ID}`)
    .setAudience(baseEnv.FIREBASE_PROJECT_ID)
    .setSubject(uid)
    .setIssuedAt(nowSec)
    .setExpirationTime(nowSec + 3600)
    .sign(privateKey);
}

beforeAll(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const pubJwk = await exportJWK(pair.publicKey);
  jwks = { keys: [{ ...pubJwk, kid: "test-key-acct", use: "sig", alg: "RS256" }] };
});

describe("M13 Tutorial Completion & Clean Account Deletion (CORE/DATA/MEDIA)", () => {
  it("marks tutorialCompletedAt idempotently, enforces <5min re-auth on DELETE /api/account, unlinks partner, and wipes CORE/DATA/MEDIA completely", async () => {
    const app = createApp({ jwksOverride: jwks });
    const uidOwner = "user-acct-del-owner";
    const uidPartner = "user-acct-del-partner";

    const ownerTokenFresh = await signJwtWithAuthTime(uidOwner, "owner@example.com", 15);
    const ownerTokenStale = await signJwtWithAuthTime(uidOwner, "owner@example.com", 600);
    const partnerToken = await signJwtWithAuthTime(uidPartner, "partner@example.com", 15);

    // Bootstrap both users + link them as partners
    await app.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${ownerTokenFresh}` } },
      testEnv,
    );
    await app.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${partnerToken}` } },
      testEnv,
    );

    await app.request(
      "/api/me/handle",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${ownerTokenFresh}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "pemilik_hapus" }),
      },
      testEnv,
    );
    await app.request(
      "/api/me/handle",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${partnerToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "pasangan_saksi" }),
      },
      testEnv,
    );

    // Link partner via invite -> accept
    const invRes = await app.request(
      "/api/partner/invites",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerTokenFresh}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "pasangan_saksi" }),
      },
      testEnv,
    );
    expect(invRes.status).toBe(201);
    const invData = await invRes.json<{ invite: { id: string } }>();
    const accRes = await app.request(
      `/api/partner/invites/${invData.invite.id}/accept`,
      { method: "POST", headers: { Authorization: `Bearer ${partnerToken}` } },
      testEnv,
    );
    expect(accRes.status).toBe(200);

    // Complete tutorial idempotently
    const tut1 = await app.request(
      "/api/me/tutorial-complete",
      { method: "POST", headers: { Authorization: `Bearer ${ownerTokenFresh}` } },
      testEnv,
    );
    expect(tut1.status).toBe(200);
    const tut1Body = await tut1.json<{ user: MeResponse }>();
    expect(tut1Body.user.tutorialCompletedAt).toBeTypeOf("number");

    const tut2 = await app.request(
      "/api/me/tutorial-complete",
      { method: "POST", headers: { Authorization: `Bearer ${ownerTokenFresh}` } },
      testEnv,
    );
    const tut2Body = await tut2.json<{ user: MeResponse }>();
    expect(tut2Body.user.tutorialCompletedAt).toBe(tut1Body.user.tutorialCompletedAt);

    // Seed transaction + receipt + avatar in DATA & MEDIA
    const ownerShard = computeShard(uidOwner);
    await app.request(
      "/api/sync/push",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${ownerTokenFresh}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mutations: [
            {
              mutationId: "del-tx-mut-1",
              entity: "transaction",
              op: "upsert",
              id: "del-tx-1",
              clientTs: Date.now(),
              payload: {
                id: "del-tx-1",
                type: "expense",
                amount: 45_000,
                walletId: defaultWalletId(uidOwner),
                categoryId: defaultCategoryId(uidOwner, "makan"),
                note: "Akan dihapus bersama akun",
                items: [],
                occurredAt: Date.now(),
                receiptIds: [],
                source: "manual",
              },
            },
          ],
        }),
      },
      testEnv,
    );

    const minJpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00,
      0x01, 0x00, 0x01, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x64, 0x00, 0x64, 0x01,
      0x01, 0x11, 0x00, 0xff, 0xd9,
    ]);
    await uploadReceiptForUser(testEnv, uidOwner, ownerShard, {
      txId: "del-tx-1",
      imageBytes: minJpeg,
      thumbBytes: minJpeg,
    });
    await mediaBinding(testEnv, ownerShard)
      .prepare(
        "INSERT INTO avatars (user_id, mime, data, etag, updated_at) VALUES (?, 'image/webp', ?, 'e1', 1)",
      )
      .bind(uidOwner, minJpeg)
      .run();

    // 1. Stale authTime (> 5 minutes) must be rejected with 403
    const staleDel = await app.request(
      "/api/account",
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${ownerTokenStale}`, "Content-Type": "application/json" },
        body: JSON.stringify({ confirmText: "HAPUS" }),
      },
      testEnv,
    );
    expect(staleDel.status).toBe(403);

    // 2. Wrong confirmation phrase rejected with 400
    const badConfirm = await app.request(
      "/api/account",
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${ownerTokenFresh}`, "Content-Type": "application/json" },
        body: JSON.stringify({ confirmText: "hapus" }),
      },
      testEnv,
    );
    expect(badConfirm.status).toBe(400);

    // 3. Valid recent delete wipes everything & notifies partner
    const okDel = await app.request(
      "/api/account",
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${ownerTokenFresh}`, "Content-Type": "application/json" },
        body: JSON.stringify({ confirmText: "HAPUS" }),
      },
      testEnv,
    );
    expect(okDel.status).toBe(200);

    // Assert CORE / DATA / MEDIA are completely clean
    const core = coreDb(testEnv);
    const data = dataDb(testEnv, ownerShard);
    const media = mediaDb(testEnv, ownerShard);

    expect(await core.select().from(users).where(eq(users.id, uidOwner))).toHaveLength(0);
    expect(await core.select().from(partners).where(eq(partners.userId, uidPartner))).toHaveLength(
      0,
    );
    const partnerEvs = await core
      .select()
      .from(partnerEvents)
      .where(eq(partnerEvents.userId, uidPartner));
    expect(partnerEvs.some((ev) => ev.kind === "unlinked")).toBe(true);
    expect(await data.select().from(wallets).where(eq(wallets.userId, uidOwner))).toHaveLength(0);
    expect(
      await data.select().from(transactions).where(eq(transactions.userId, uidOwner)),
    ).toHaveLength(0);
    expect(await data.select().from(userState).where(eq(userState.userId, uidOwner))).toHaveLength(
      0,
    );
    expect(await media.select().from(avatars).where(eq(avatars.userId, uidOwner))).toHaveLength(0);
    expect(
      await media.select().from(receiptBlobs).where(eq(receiptBlobs.userId, uidOwner)),
    ).toHaveLength(0);
  });
});
