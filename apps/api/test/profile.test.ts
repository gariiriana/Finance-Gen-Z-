import { env } from "cloudflare:workers";
import type { MeResponse } from "@fgzm/shared";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import type { ApiEnv } from "../src/env.js";
import { createApp } from "../src/index.js";

const typedEnv = env as unknown as ApiEnv;

function makeTinyWebpBytes(): Uint8Array<ArrayBuffer> {
  // Valid RIFF....WEBP header bytes for server magic validation
  const buf = new ArrayBuffer(20);
  const view = new Uint8Array(buf);
  view.set([0x52, 0x49, 0x46, 0x46, 12, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);
  return view;
}

describe("M9 Profile, Avatar WebP, & Handle Reservation (PRD F12)", () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let jwks: JSONWebKeySet;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "prof-kid-1";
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
      .setProtectedHeader({ alg: "RS256", kid: "prof-kid-1" })
      .setIssuer(`https://securetoken.google.com/${typedEnv.FIREBASE_PROJECT_ID}`)
      .setAudience(typedEnv.FIREBASE_PROJECT_ID)
      .setSubject(uid)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
  }

  it("uploads WebP avatar, serves binary with ETag/304, blocks strangers, and deletes cleanly", async () => {
    const testApp = createApp({ jwksOverride: jwks });
    const uidA = "uid-prof-a";
    const uidB = "uid-prof-b";
    const tokenA = await signUser(uidA);
    const tokenB = await signUser(uidB);

    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${tokenA}` } },
      typedEnv,
    );
    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${tokenB}` } },
      typedEnv,
    );

    // Reject invalid bytes
    const badRes = await testApp.request(
      "/api/me/avatar",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "application/octet-stream" },
        body: new Uint8Array([1, 2, 3, 4]),
      },
      typedEnv,
    );
    expect(badRes.status).toBe(400);

    // Reject oversized > 24 KB
    const big = new Uint8Array(25_000);
    big.set(makeTinyWebpBytes());
    const bigRes = await testApp.request(
      "/api/me/avatar",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "image/webp" },
        body: big,
      },
      typedEnv,
    );
    expect(bigRes.status).toBe(400);

    // Valid WebP upload
    const webp = makeTinyWebpBytes();
    const putRes = await testApp.request(
      "/api/me/avatar",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${tokenA}`, "Content-Type": "image/webp" },
        body: webp,
      },
      typedEnv,
    );
    expect(putRes.status).toBe(200);
    const putBody = await putRes.json<{ user: MeResponse; etag: string }>();
    expect(putBody.user.photoSource).toBe("upload");
    expect(putBody.etag.length).toBe(64);

    // Self fetch returns 200 + ETag; 304 on If-None-Match
    const getSelf = await testApp.request(
      `/api/avatars/${uidA}`,
      { headers: { Authorization: `Bearer ${tokenA}` } },
      typedEnv,
    );
    expect(getSelf.status).toBe(200);
    expect(getSelf.headers.get("content-type")).toBe("image/webp");
    const etagHeader = getSelf.headers.get("etag") ?? "";
    expect(etagHeader).toBe(`"${putBody.etag}"`);

    const get304 = await testApp.request(
      `/api/avatars/${uidA}`,
      { headers: { Authorization: `Bearer ${tokenA}`, "If-None-Match": etagHeader } },
      typedEnv,
    );
    expect(get304.status).toBe(304);

    // Stranger B is forbidden (403)
    const getStranger = await testApp.request(
      `/api/avatars/${uidA}`,
      { headers: { Authorization: `Bearer ${tokenB}` } },
      typedEnv,
    );
    expect(getStranger.status).toBe(403);

    // Delete avatar restores photoSource = "none"
    const delRes = await testApp.request(
      "/api/me/avatar",
      { method: "DELETE", headers: { Authorization: `Bearer ${tokenA}` } },
      typedEnv,
    );
    expect(delRes.status).toBe(200);
    const delBody = await delRes.json<{ user: MeResponse }>();
    expect(delBody.user.photoSource).toBe("none");
  });

  it("blocks reserved @IDs, enforces 30-day cooldown, and holds old @ID in handle_reservations", async () => {
    const testApp = createApp({ jwksOverride: jwks });
    const uid1 = "uid-handle-1";
    const uid2 = "uid-handle-2";
    const token1 = await signUser(uid1);
    const token2 = await signUser(uid2);

    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token1}` } },
      typedEnv,
    );
    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token2}` } },
      typedEnv,
    );

    // Reserved handles blocked
    const reservedRes = await testApp.request(
      "/api/me/handle",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${token1}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "admin" }),
      },
      typedEnv,
    );
    expect(reservedRes.status).toBe(400);

    // Initial handle set
    const firstRes = await testApp.request(
      "/api/me/handle",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${token1}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "raka_utama" }),
      },
      typedEnv,
    );
    expect(firstRes.status).toBe(200);

    // First handle change succeeds and reserves "raka_utama" for 30 days
    const secondRes = await testApp.request(
      "/api/me/handle",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${token1}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "raka_baru" }),
      },
      typedEnv,
    );
    expect(secondRes.status).toBe(200);

    // Second change within 30 days is blocked (400 HANDLE_COOLDOWN)
    const thirdRes = await testApp.request(
      "/api/me/handle",
      {
        method: "PUT",
        headers: { Authorization: `Bearer ${token1}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "raka_ketiga" }),
      },
      typedEnv,
    );
    expect(thirdRes.status).toBe(400);

    // User 2 cannot claim "raka_utama" while reserved
    const checkReserved = await testApp.request(
      "/api/handles/raka_utama",
      { headers: { Authorization: `Bearer ${token2}` } },
      typedEnv,
    );
    expect(checkReserved.status).toBe(200);
    const checkBody = await checkReserved.json<{ available: boolean; reason?: string }>();
    expect(checkBody.available).toBe(false);
    expect(checkBody.reason).toBe("HANDLE_RESERVED");
  });
});
