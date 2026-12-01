import { env } from "cloudflare:workers";
import { DEFAULT_CATEGORIES, computeShard } from "@fgzm/shared";
import { eq } from "drizzle-orm";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { users } from "../src/db/schema/core.js";
import { categories, userState, wallets } from "../src/db/schema/data.js";
import { coreDb, dataBinding, dataDb } from "../src/db/shard.js";
import type { ApiEnv } from "../src/env.js";
import { createApp } from "../src/index.js";

const typedEnv = env as unknown as ApiEnv;

describe("Bootstrap idempotency, /api/me, and handles", () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let jwks: JSONWebKeySet;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "boot-kid-1";
    pubJwk.alg = "RS256";
    pubJwk.use = "sig";
    jwks = { keys: [pubJwk] };
  });

  async function signUser(uid: string, emailVerified = false): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      email: `${uid}@example.com`,
      email_verified: emailVerified,
      name: "Budi Santoso",
      auth_time: now,
    })
      .setProtectedHeader({ alg: "RS256", kid: "boot-kid-1" })
      .setIssuer(`https://securetoken.google.com/${typedEnv.FIREBASE_PROJECT_ID}`)
      .setAudience(typedEnv.FIREBASE_PROJECT_ID)
      .setSubject(uid)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
  }

  it("is idempotent when POST /api/me/bootstrap is called 3 times", async () => {
    const testApp = createApp({ jwksOverride: jwks });
    const uid = "uid-bootstrap-3x";
    const token = await signUser(uid);

    const r1 = await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );
    const r2 = await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );
    const r3 = await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );

    expect(r1.status).toBe(201);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(200);

    const shard = computeShard(uid);
    const coreRows = await coreDb(typedEnv).select().from(users).where(eq(users.id, uid));
    const stateRows = await dataDb(typedEnv, shard)
      .select()
      .from(userState)
      .where(eq(userState.userId, uid));
    const walletRows = await dataDb(typedEnv, shard)
      .select()
      .from(wallets)
      .where(eq(wallets.userId, uid));
    const categoryRows = await dataDb(typedEnv, shard)
      .select()
      .from(categories)
      .where(eq(categories.userId, uid));

    expect(coreRows).toHaveLength(1);
    expect(stateRows).toHaveLength(1);
    expect(walletRows).toHaveLength(1);
    expect(walletRows[0]?.name).toBe("Tunai");
    expect(categoryRows).toHaveLength(DEFAULT_CATEGORIES.length);
  });

  it("updates onboarding profile, initial wallet, handle, and syncs emailVerified", async () => {
    const testApp = createApp({ jwksOverride: jwks });
    const uid = "uid-onboarding-1";
    const tokenUnverified = await signUser(uid, false);

    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${tokenUnverified}` } },
      typedEnv,
    );

    const checkHandle = await testApp.request(
      "/api/handles/budi_25",
      { headers: { Authorization: `Bearer ${tokenUnverified}` } },
      typedEnv,
    );
    expect(checkHandle.status).toBe(200);
    expect(await checkHandle.json<{ available: boolean }>()).toMatchObject({ available: true });

    const setHandle = await testApp.request(
      "/api/me/handle",
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${tokenUnverified}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ handle: "Budi_25" }),
      },
      typedEnv,
    );
    expect(setHandle.status).toBe(200);
    expect(await setHandle.json<{ user: { handle: string } }>()).toMatchObject({
      user: { handle: "budi_25" },
    });

    const patchRes = await testApp.request(
      "/api/me",
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${tokenUnverified}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          displayName: "Budi",
          payday: 25,
          settings: { monthlyIncomeEstimate: 7_000_000 },
          initialWallet: { name: "BCA Utama", openingBalance: 5_000_000 },
          completeOnboarding: true,
        }),
      },
      typedEnv,
    );
    expect(patchRes.status).toBe(200);
    const patched = await patchRes.json<{
      user: {
        displayName: string;
        payday: number;
        onboardedAt: number | null;
        settings: { monthlyIncomeEstimate: number | null };
      };
    }>();
    expect(patched.user.displayName).toBe("Budi");
    expect(patched.user.payday).toBe(25);
    expect(patched.user.onboardedAt).not.toBeNull();
    expect(patched.user.settings.monthlyIncomeEstimate).toBe(7_000_000);

    const shard = computeShard(uid);
    const [walletRow] = await dataDb(typedEnv, shard)
      .select()
      .from(wallets)
      .where(eq(wallets.userId, uid));
    expect(walletRow?.name).toBe("BCA Utama");
    expect(walletRow?.openingBalance).toBe(5_000_000);
    expect(walletRow?.balance).toBe(5_000_000);

    // Sync emailVerified when refreshed token has email_verified=true
    const tokenVerified = await signUser(uid, true);
    const meVerified = await testApp.request(
      "/api/me",
      { headers: { Authorization: `Bearer ${tokenVerified}` } },
      typedEnv,
    );
    expect(meVerified.status).toBe(200);
    expect(await meVerified.json<{ user: { emailVerified: boolean } }>()).toMatchObject({
      user: { emailVerified: true },
    });
  });

  it("uses indexes for /api/me queries (EXPLAIN QUERY PLAN)", async () => {
    const invPlan = await typedEnv.CORE.prepare(
      "EXPLAIN QUERY PLAN SELECT count(*) FROM partner_invites WHERE to_user = ? AND status = ?",
    )
      .bind("u1", "pending")
      .all<{ detail: string }>();
    expect(invPlan.results.map((r) => r.detail).join(" ")).toMatch(
      /USING (COVERING )?INDEX idx_inv_to/,
    );

    const riPlan = await dataBinding(typedEnv, 0)
      .prepare(
        "EXPLAIN QUERY PLAN SELECT count(*) FROM receipts_index WHERE user_id = ? AND deleted = 0 AND expires_at <= ?",
      )
      .bind("u1", Date.now())
      .all<{ detail: string }>();
    expect(riPlan.results.map((r) => r.detail).join(" ")).toContain("USING INDEX idx_ri_sync");
  });
});
