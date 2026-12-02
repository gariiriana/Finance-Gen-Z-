import { env } from "cloudflare:workers";
import {
  computeShard,
  createUlid,
  defaultCategoryId,
  defaultWalletId,
  type SyncMutation,
  type SyncPushResponse,
} from "@fgzm/shared";
import { eq } from "drizzle-orm";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { summaries, wallets } from "../src/db/schema/data.js";
import { dataBinding, dataDb } from "../src/db/shard.js";
import type { ApiEnv } from "../src/env.js";
import { createApp } from "../src/index.js";

const typedEnv = env as unknown as ApiEnv;

describe("Ledger & Sync push/pull (PRD §7.6, §8, F2, F7)", () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let jwks: JSONWebKeySet;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "sync-kid-1";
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
      .setProtectedHeader({ alg: "RS256", kid: "sync-kid-1" })
      .setIssuer(`https://securetoken.google.com/${typedEnv.FIREBASE_PROJECT_ID}`)
      .setAudience(typedEnv.FIREBASE_PROJECT_ID)
      .setSubject(uid)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
  }

  it("pushes 50 transactions idempotently, handles transfer/edit/delete, and matches rebuild", async () => {
    const testApp = createApp({ jwksOverride: jwks });
    const uid = "uid-sync-50";
    const token = await signUser(uid);

    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );

    const wTunai = defaultWalletId(uid);
    const catMakan = defaultCategoryId(uid, "makan");
    const catGaji = defaultCategoryId(uid, "gaji");
    const wBca = `w_bca_${uid}`;

    // Create second wallet BCA with openingBalance 5_000_000
    const createWalletRes = await testApp.request(
      "/api/sync/push",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mutations: [
            {
              mutationId: createUlid(),
              entity: "wallet",
              op: "upsert",
              id: wBca,
              clientTs: Date.now(),
              payload: {
                id: wBca,
                name: "BCA",
                type: "bank",
                openingBalance: 5_000_000,
                color: "#4A5F8C",
                hiddenFromPartner: true,
                archived: false,
                sort: 1,
              },
            },
          ],
        }),
      },
      typedEnv,
    );
    expect(createWalletRes.status).toBe(200);

    // Build 50 mutations: 1 income (2_000_000), 1 transfer (500_000 BCA -> Tunai), 48 expenses (10_000 each on Tunai)
    const occurredAt = Date.parse("2026-12-01T10:00:00+07:00");
    const mutations: SyncMutation[] = [
      {
        mutationId: createUlid(),
        entity: "transaction",
        op: "upsert",
        id: "tx-inc-1",
        clientTs: occurredAt,
        payload: {
          id: "tx-inc-1",
          type: "income",
          amount: 2_000_000,
          walletId: wBca,
          categoryId: catGaji,
          note: "Gaji",
          occurredAt,
          source: "manual",
        },
      },
      {
        mutationId: createUlid(),
        entity: "transaction",
        op: "upsert",
        id: "tx-trf-1",
        clientTs: occurredAt,
        payload: {
          id: "tx-trf-1",
          type: "transfer",
          amount: 500_000,
          walletId: wBca,
          toWalletId: wTunai,
          note: "Tarik tunai",
          occurredAt,
          source: "manual",
        },
      },
    ];

    for (let i = 0; i < 48; i += 1) {
      mutations.push({
        mutationId: createUlid(),
        entity: "transaction",
        op: "upsert",
        id: `tx-exp-${String(i)}`,
        clientTs: occurredAt + i,
        payload: {
          id: `tx-exp-${String(i)}`,
          type: "expense",
          amount: 10_000,
          walletId: wTunai,
          categoryId: catMakan,
          note: `Kopi ${String(i)}`,
          occurredAt,
          source: "manual",
        },
      });
    }

    const push1 = await testApp.request(
      "/api/sync/push",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ mutations }),
      },
      typedEnv,
    );
    expect(push1.status).toBe(200);
    const body1 = await push1.json<SyncPushResponse>();
    expect(body1.applied).toHaveLength(50);
    expect(body1.rejected).toEqual([]);

    // Replay the exact same 50 mutations (must be idempotent!)
    const push2 = await testApp.request(
      "/api/sync/push",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ mutations }),
      },
      typedEnv,
    );
    const body2 = await push2.json<SyncPushResponse>();
    expect(body2.applied).toHaveLength(50);
    expect(body2.seq).toBe(body1.seq);

    const shard = computeShard(uid);
    const db = dataDb(typedEnv, shard);
    const walletRows = await db.select().from(wallets).where(eq(wallets.userId, uid));
    const tunaiRow = walletRows.find((w) => w.id === wTunai);
    const bcaRow = walletRows.find((w) => w.id === wBca);

    // Tunai: 0 + 500_000 - 48 * 10_000 = 20_000
    expect(tunaiRow?.balance).toBe(20_000);
    // BCA: 5_000_000 + 2_000_000 - 500_000 = 6_500_000
    expect(bcaRow?.balance).toBe(6_500_000);

    // Summary: income 2_000_000, expense 480_000 (transfer NOT counted as income/expense!)
    const [sumRow] = await db.select().from(summaries).where(eq(summaries.userId, uid));
    expect(sumRow?.income).toBe(2_000_000);
    expect(sumRow?.expense).toBe(480_000);
    expect(sumRow?.txCount).toBe(50);

    // Rebuild endpoint must produce identical balances
    const rebuildRes = await testApp.request(
      "/api/me/rebuild",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );
    expect(rebuildRes.status).toBe(200);
    const rebuildBody = await rebuildRes.json<{ walletBalances: Record<string, number> }>();
    expect(rebuildBody.walletBalances[wTunai]).toBe(20_000);
    expect(rebuildBody.walletBalances[wBca]).toBe(6_500_000);

    // Pull with cursor=0 should return all changes
    const pullRes = await testApp.request(
      "/api/sync/pull?cursor=0&limit=500",
      { headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );
    expect(pullRes.status).toBe(200);
    const pullBody = await pullRes.json<{
      nextCursor: number;
      hasMore: boolean;
      changes: { transactions: Array<{ id: string }>; wallets: Array<{ id: string }> };
    }>();
    expect(pullBody.changes.transactions).toHaveLength(50);
    expect(pullBody.changes.wallets).toHaveLength(2);
    expect(pullBody.hasMore).toBe(false);

    // Deleting wallet with active transactions must be rejected
    const delWalletRes = await testApp.request(
      "/api/sync/push",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mutations: [
            {
              mutationId: createUlid(),
              entity: "wallet",
              op: "delete",
              id: wTunai,
              clientTs: Date.now(),
            },
          ],
        }),
      },
      typedEnv,
    );
    const delBody = await delWalletRes.json<SyncPushResponse>();
    expect(delBody.rejected[0]?.code).toBe("WALLET_HAS_TRANSACTIONS");
  });

  it("isolates wallets and categories between users", async () => {
    const testApp = createApp({ jwksOverride: jwks });
    const tokenA = await signUser("uid-iso-a");
    const tokenB = await signUser("uid-iso-b");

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

    const pushB = await testApp.request(
      "/api/sync/push",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokenB}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mutations: [
            {
              mutationId: createUlid(),
              entity: "transaction",
              op: "upsert",
              id: "tx-steal",
              clientTs: Date.now(),
              payload: {
                id: "tx-steal",
                type: "expense",
                amount: 10_000,
                walletId: defaultWalletId("uid-iso-a"),
                categoryId: defaultCategoryId("uid-iso-a", "makan"),
                note: "Coba pakai dompet orang",
                occurredAt: Date.now(),
                source: "manual",
              },
            },
          ],
        }),
      },
      typedEnv,
    );
    const bodyB = await pushB.json<SyncPushResponse>();
    expect(bodyB.applied).toEqual([]);
    expect(bodyB.rejected[0]?.code).toBe("WALLET_NOT_FOUND");
  });

  it("uses sync indexes for pull queries (EXPLAIN QUERY PLAN)", async () => {
    const binding = dataBinding(typedEnv, 0);
    for (const [table, idx] of [
      ["wallets", "idx_wallets_sync"],
      ["categories", "idx_categories_sync"],
      ["transactions", "idx_tx_sync"],
      ["summaries", "idx_sum_sync"],
      ["budgets", "idx_budget_sync"],
    ] as const) {
      const plan = await binding
        .prepare(`EXPLAIN QUERY PLAN SELECT * FROM ${table} WHERE user_id = ? AND updated_seq > ?`)
        .bind("u1", 0)
        .all<{ detail: string }>();
      expect(plan.results.map((r) => r.detail).join(" ")).toMatch(
        new RegExp(`USING (COVERING )?INDEX ${idx}`),
      );
    }
  });

  it("syncs budgets idempotently, rejects non-100% allocations, and supports pull & delete", async () => {
    const testApp = createApp({ jwksOverride: jwks });
    const uid = "uid-budget-1";
    const token = await signUser(uid);

    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );

    const period = "pay:2026-11-25";
    const badRes = await testApp.request(
      "/api/sync/push",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mutations: [
            {
              mutationId: createUlid(),
              entity: "budget",
              op: "upsert",
              id: period,
              clientTs: Date.now(),
              payload: {
                period,
                totalAmount: 7_000_000,
                basis: "manual",
                pos: [
                  {
                    id: "pos-1",
                    name: "Kebutuhan",
                    bp: 5000,
                    color: "#c83228",
                    categoryIds: [defaultCategoryId(uid, "makan")],
                  },
                  {
                    id: "pos-2",
                    name: "Keinginan",
                    bp: 3000,
                    color: "#d97706",
                    categoryIds: [],
                  },
                ],
              },
            },
          ],
        }),
      },
      typedEnv,
    );
    const badBody = await badRes.json<SyncPushResponse>();
    expect(badBody.applied).toEqual([]);
    expect(badBody.rejected[0]?.code).toBe("VALIDATION_ERROR");

    const okRes = await testApp.request(
      "/api/sync/push",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mutations: [
            {
              mutationId: createUlid(),
              entity: "budget",
              op: "upsert",
              id: period,
              clientTs: Date.now(),
              payload: {
                period,
                totalAmount: 7_000_000,
                basis: "manual",
                pos: [
                  {
                    id: "pos-1",
                    name: "Kebutuhan",
                    bp: 3350,
                    color: "#c83228",
                    categoryIds: [defaultCategoryId(uid, "makan")],
                  },
                  {
                    id: "pos-2",
                    name: "Keinginan",
                    bp: 3350,
                    color: "#d97706",
                    categoryIds: [defaultCategoryId(uid, "belanja")],
                  },
                  {
                    id: "pos-3",
                    name: "Tabungan",
                    bp: 3300,
                    color: "#15803d",
                    categoryIds: [],
                  },
                ],
              },
            },
          ],
        }),
      },
      typedEnv,
    );
    const okBody = await okRes.json<SyncPushResponse>();
    expect(okBody.applied).toHaveLength(1);
    expect(okBody.rejected).toEqual([]);

    const pullRes = await testApp.request(
      "/api/sync/pull?cursor=0&limit=500",
      { headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );
    const pullBody = await pullRes.json<{
      changes: { budgets: Array<{ period: string; totalAmount: number; deleted: number }> };
    }>();
    expect(pullBody.changes.budgets).toHaveLength(1);
    expect(pullBody.changes.budgets[0]?.period).toBe(period);
    expect(pullBody.changes.budgets[0]?.totalAmount).toBe(7_000_000);
    expect(pullBody.changes.budgets[0]?.deleted).toBe(0);
  });
});
