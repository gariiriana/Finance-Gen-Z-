import { env } from "cloudflare:workers";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import type { ApiEnv } from "../src/env.js";
import { createApp } from "../src/index.js";

const typedEnv = env as unknown as ApiEnv;

describe("JWT auth middleware & security", () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let jwks: JSONWebKeySet;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "test-kid-1";
    pubJwk.alg = "RS256";
    pubJwk.use = "sig";
    jwks = { keys: [pubJwk] };
  });

  async function signToken(overrides?: {
    sub?: string;
    iss?: string;
    aud?: string;
    expOffsetSec?: number;
    email?: string;
    emailVerified?: boolean;
  }): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      email: overrides?.email ?? "rina@example.com",
      email_verified: overrides?.emailVerified ?? false,
      name: "Rina",
      auth_time: now - 5,
    })
      .setProtectedHeader({ alg: "RS256", kid: "test-kid-1" })
      .setIssuer(overrides?.iss ?? `https://securetoken.google.com/${typedEnv.FIREBASE_PROJECT_ID}`)
      .setAudience(overrides?.aud ?? typedEnv.FIREBASE_PROJECT_ID)
      .setSubject(overrides?.sub ?? "uid-auth-test-1")
      .setIssuedAt(now - 5)
      .setExpirationTime(now + (overrides?.expOffsetSec ?? 3600))
      .sign(privateKey);
  }

  it("rejects missing, unsigned alg=none, expired, and wrong-aud tokens", async () => {
    const testApp = createApp({ jwksOverride: jwks });

    const noAuth = await testApp.request("/api/me", {}, typedEnv);
    expect(noAuth.status).toBe(401);

    // Forged alg=none token must be rejected in production env
    const headerB64 = btoa(JSON.stringify({ alg: "none", typ: "JWT" }));
    const payloadB64 = btoa(
      JSON.stringify({
        iss: `https://securetoken.google.com/${typedEnv.FIREBASE_PROJECT_ID}`,
        aud: typedEnv.FIREBASE_PROJECT_ID,
        sub: "hacker",
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    );
    const noneToken = `${headerB64}.${payloadB64}.`;
    const noneRes = await testApp.request(
      "/api/me",
      { headers: { Authorization: `Bearer ${noneToken}` } },
      typedEnv,
    );
    expect(noneRes.status).toBe(401);

    const expiredToken = await signToken({ expOffsetSec: -120 });
    const expiredRes = await testApp.request(
      "/api/me",
      { headers: { Authorization: `Bearer ${expiredToken}` } },
      typedEnv,
    );
    expect(expiredRes.status).toBe(401);

    const wrongAudToken = await signToken({ aud: "other-project" });
    const wrongAudRes = await testApp.request(
      "/api/me",
      { headers: { Authorization: `Bearer ${wrongAudToken}` } },
      typedEnv,
    );
    expect(wrongAudRes.status).toBe(401);
  });

  it("blocks non-bootstrap endpoints with 403 until user bootstraps", async () => {
    const testApp = createApp({ jwksOverride: jwks });
    const token = await signToken({ sub: "uid-unbootstrapped" });

    const meRes = await testApp.request(
      "/api/me",
      { headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );
    expect(meRes.status).toBe(403);
    const errBody = await meRes.json<{ error: { code: string } }>();
    expect(errBody.error.code).toBe("NOT_BOOTSTRAPPED");

    const bootRes = await testApp.request(
      "/api/me/bootstrap",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ id: "spoofed-uid" }),
      },
      typedEnv,
    );
    expect(bootRes.status).toBe(201);
    const bootBody = await bootRes.json<{ user: { id: string }; created: boolean }>();
    expect(bootBody.created).toBe(true);
    expect(bootBody.user.id).toBe("uid-unbootstrapped");
  });
});
