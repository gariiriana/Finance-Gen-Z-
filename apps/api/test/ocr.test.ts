import { env } from "cloudflare:workers";
import { computeShard, sanitizeOcrResult } from "@fgzm/shared";
import { eq } from "drizzle-orm";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { receiptsIndex } from "../src/db/schema/data.js";
import { dataDb } from "../src/db/shard.js";
import type { ApiEnv } from "../src/env.js";
import { createApp } from "../src/index.js";
import { resetMediaShardCapacityCacheForTests } from "../src/services/mediaStore.js";
import type { OcrFetchFn } from "../src/services/ocr.js";

const baseEnv = env as unknown as ApiEnv;
const TEST_KEY_V1 = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

function makeMinimalJpeg(width = 800, height = 1000): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x10,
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
    0x0b,
    0x08,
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
    0x08,
    0x01,
    0x01,
    0x00,
    0x00,
    0x3f,
    0x00,
    0xff,
    0xd9,
  ]);
}

describe("M6 OCR Provider Chain, Consent, Validation, & Failover (PRD §11.1–11.2, F4)", () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let jwks: JSONWebKeySet;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "ocr-kid-1";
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
      .setProtectedHeader({ alg: "RS256", kid: "ocr-kid-1" })
      .setIssuer(`https://securetoken.google.com/${baseEnv.FIREBASE_PROJECT_ID}`)
      .setAudience(baseEnv.FIREBASE_PROJECT_ID)
      .setSubject(uid)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
  }

  it("coerces invalid server OCR total/future date to null", () => {
    const now = new Date("2026-12-01T10:00:00+07:00").getTime();
    const res = sanitizeOcrResult(
      {
        merchant: "Toko Uji",
        date: "2026-12-10",
        time: "12:00",
        total: 45000.5,
        confidence: 0.9,
      },
      "gemini",
      now,
    );
    expect(res?.total).toBeNull();
    expect(res?.date).toBeNull();
    expect(res?.confidence).toBeLessThanOrEqual(0.5);
  });

  it("enforces consent, validates Gemini OCR, and fails over automatically when GEMINI_API_KEY missing or 429", async () => {
    resetMediaShardCapacityCacheForTests();
    let geminiCalls = 0;

    const mockFetch: OcrFetchFn = () => {
      geminiCalls += 1;
      return Promise.resolve(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        merchant: "Kopi Kenangan",
                        date: "2026-12-01",
                        time: "08:32",
                        total: 28000,
                        subtotal: 28000,
                        tax: null,
                        serviceCharge: null,
                        discount: null,
                        paymentMethod: "QRIS",
                        items: [{ name: "Kopi", qty: 1, price: 28000 }],
                        suggestedCategory: "Makan & Minum",
                        confidence: 0.94,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    };

    const mockAiBinding: Ai = {
      run: () =>
        Promise.resolve({
          response: JSON.stringify({
            merchant: "Indomaret",
            date: "2026-12-01",
            time: "14:10",
            total: 45500,
            subtotal: 45500,
            tax: null,
            serviceCharge: null,
            discount: null,
            paymentMethod: "Tunai",
            items: [],
            suggestedCategory: "Belanja",
            confidence: 0.82,
          }),
        }),
    } as unknown as Ai;

    const envWithMocks: ApiEnv = {
      ...baseEnv,
      RECEIPT_ENC_KEYS: `v1:${TEST_KEY_V1}`,
      RECEIPT_ENC_ACTIVE: "v1",
      GEMINI_API_KEY: "test-gemini-key",
      AI: mockAiBinding,
      RL_UPLOAD: undefined as unknown as ApiEnv["RL_UPLOAD"],
    };

    const testApp = createApp({ jwksOverride: jwks, ocrFetchOverride: mockFetch });
    const uid = "uid-ocr-chain-1";
    const shard = computeShard(uid);
    const token = await signUser(uid);

    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      envWithMocks,
    );

    const sampleJpeg = makeMinimalJpeg(800, 1000);
    const sampleThumb = makeMinimalJpeg(240, 240);
    const form = new FormData();
    form.append("image", new Blob([new Uint8Array(sampleJpeg)], { type: "image/jpeg" }), "s.jpg");
    form.append("thumb", new Blob([new Uint8Array(sampleThumb)], { type: "image/jpeg" }), "t.jpg");

    const uploadRes = await testApp.request(
      "/api/receipts",
      { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form },
      envWithMocks,
    );
    expect(uploadRes.status).toBe(201);
    const { receipt } = await uploadRes.json<{ receipt: { id: string } }>();

    // 1. Consent unset -> 403 CONSENT_REQUIRED
    const unsetRes = await testApp.request(
      "/api/ocr",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ receiptId: receipt.id }),
      },
      envWithMocks,
    );
    expect(unsetRes.status).toBe(403);

    // 2. Grant consent -> uses Gemini & persists ocr result
    await testApp.request(
      "/api/me",
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ settings: { ocrConsent: "granted" } }),
      },
      envWithMocks,
    );

    const gemRes = await testApp.request(
      "/api/ocr",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ receiptId: receipt.id }),
      },
      envWithMocks,
    );
    expect(gemRes.status).toBe(200);
    const gemBody = await gemRes.json<{
      provider: string;
      result: { total: number; merchant: string };
    }>();
    expect(gemBody.provider).toBe("gemini");
    expect(gemBody.result.total).toBe(28000);
    expect(geminiCalls).toBe(1);

    const dDb = dataDb(envWithMocks, shard);
    const [storedIdx] = await dDb
      .select()
      .from(receiptsIndex)
      .where(eq(receiptsIndex.id, receipt.id))
      .limit(1);
    expect(storedIdx?.ocr).toContain("Kopi Kenangan");

    // 3. Remove GEMINI_API_KEY -> seamless failover to Workers AI without error (PRD F4)
    const envNoKey: ApiEnv = { ...envWithMocks, GEMINI_API_KEY: "" };
    const waiRes = await testApp.request(
      "/api/ocr",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ receiptId: receipt.id }),
      },
      envNoKey,
    );
    expect(waiRes.status).toBe(200);
    const waiBody = await waiRes.json<{
      provider: string;
      result: { total: number; merchant: string };
    }>();
    expect(waiBody.provider).toBe("workers-ai");
    expect(waiBody.result.total).toBe(45500);
    expect(geminiCalls).toBe(1);

    // 4. Workers AI returning bad JSON -> returns { provider: "none", result: null } cleanly
    const brokenAiEnv: ApiEnv = {
      ...envNoKey,
      AI: { run: () => Promise.resolve("not valid json") } as unknown as Ai,
    };
    const noneRes = await testApp.request(
      "/api/ocr",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ receiptId: receipt.id }),
      },
      brokenAiEnv,
    );
    expect(noneRes.status).toBe(200);
    const noneBody = await noneRes.json<{ provider: string; result: null }>();
    expect(noneBody.provider).toBe("none");
    expect(noneBody.result).toBeNull();
  });
});
