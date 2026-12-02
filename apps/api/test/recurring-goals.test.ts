import { env } from "cloudflare:workers";
import {
  computeShard,
  createUlid,
  defaultCategoryId,
  defaultWalletId,
  type SyncPushResponse,
} from "@fgzm/shared";
import { and, eq } from "drizzle-orm";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { goals, recurring, transactions, wallets } from "../src/db/schema/data.js";
import { dataBinding, dataDb } from "../src/db/shard.js";
import type { ApiEnv } from "../src/env.js";
import { createApp } from "../src/index.js";
import { runHourlyRecurringJob } from "../src/services/cron.js";

const typedEnv = env as unknown as ApiEnv;

describe("M8 Goals Sync & Recurring Cron Idempotency (PRD F8, F9, §15.1)", () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let jwks: JSONWebKeySet;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "rec-kid-1";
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
      .setProtectedHeader({ alg: "RS256", kid: "rec-kid-1" })
      .setIssuer(`https://securetoken.google.com/${typedEnv.FIREBASE_PROJECT_ID}`)
      .setAudience(typedEnv.FIREBASE_PROJECT_ID)
      .setSubject(uid)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
  }

  it("syncs savings goals & goal contributions, and runs recurring cron idempotently with Feb clamping", async () => {
    const testApp = createApp({ jwksOverride: jwks });
    const uid = "uid-rec-goals-1";
    const token = await signUser(uid);

    await testApp.request(
      "/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      typedEnv,
    );

    const wId = defaultWalletId(uid);
    const catExpenseId = defaultCategoryId(uid, "tagihan");
    const catIncomeId = defaultCategoryId(uid, "gaji");
    const goalId = createUlid();
    const recId = createUlid();
    const depositTxId = createUlid();

    // Seed wallet with Rp2.000.000 opening balance, create goal + deposit + recurring rule (day 31)
    const pushRes = await testApp.request(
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
              id: wId,
              clientTs: Date.now(),
              payload: {
                id: wId,
                name: "Tabungan",
                type: "bank",
                openingBalance: 2_000_000,
                color: "#7B1F24",
                hiddenFromPartner: false,
                archived: false,
                sort: 0,
              },
            },
            {
              mutationId: createUlid(),
              entity: "goal",
              op: "upsert",
              id: goalId,
              clientTs: Date.now(),
              payload: {
                id: goalId,
                name: "Dana Darurat",
                targetAmount: 10_000_000,
                deadline: "2026-12-01",
                walletId: wId,
                color: "#2F7A72",
                archived: false,
              },
            },
            {
              mutationId: createUlid(),
              entity: "transaction",
              op: "upsert",
              id: depositTxId,
              clientTs: Date.now(),
              payload: {
                id: depositTxId,
                type: "income",
                amount: 1_500_000,
                walletId: wId,
                categoryId: catIncomeId,
                goalId,
                note: "Setoran dana darurat",
                occurredAt: Date.UTC(2026, 0, 10, 5, 0, 0),
                source: "manual",
              },
            },
            {
              mutationId: createUlid(),
              entity: "recurring",
              op: "upsert",
              id: recId,
              clientTs: Date.now(),
              payload: {
                id: recId,
                template: {
                  type: "expense",
                  amount: 350_000,
                  walletId: wId,
                  categoryId: catExpenseId,
                  note: "Langganan bulanan",
                },
                rule: {
                  frequency: "monthly",
                  dayOfMonth: 31,
                },
                startDate: "2026-01-31",
                endDate: null,
                nextRunDate: "2026-01-31",
                active: true,
              },
            },
          ],
        }),
      },
      typedEnv,
    );
    const pushBody = await pushRes.json<SyncPushResponse>();
    expect(pushBody.applied).toHaveLength(4);
    expect(pushBody.rejected).toEqual([]);

    const shard = computeShard(uid);
    const db = dataDb(typedEnv, shard);

    // Check goal savedAmount = 1.500.000
    const [goalRow1] = await db.select().from(goals).where(eq(goals.id, goalId));
    expect(goalRow1?.savedAmount).toBe(1_500_000);

    // Run cron at 2026-01-31 10:00 WIB (03:00Z)
    const jan31WibMs = Date.UTC(2026, 0, 31, 3, 0, 0);
    const run1 = await runHourlyRecurringJob(typedEnv, jan31WibMs);
    expect(run1.createdTx).toBe(1);

    const expectedTxId = `rec_${recId}_2026-01-31`;
    const [txRow] = await db.select().from(transactions).where(eq(transactions.id, expectedTxId));
    expect(txRow?.amount).toBe(350_000);
    expect(txRow?.source).toBe("recurring");

    const [recAfterJan] = await db.select().from(recurring).where(eq(recurring.id, recId));
    expect(recAfterJan?.lastRunDate).toBe("2026-01-31");
    // Short-month clamping: day 31 -> 2026-02-28
    expect(recAfterJan?.nextRunDate).toBe("2026-02-28");

    const [walletAfterJan] = await db.select().from(wallets).where(eq(wallets.id, wId));
    // 2_000_000 + 1_500_000 - 350_000 = 3_150_000
    expect(walletAfterJan?.balance).toBe(3_150_000);

    // Running cron AGAIN immediately creates 0 duplicates
    const run2 = await runHourlyRecurringJob(typedEnv, jan31WibMs);
    expect(run2.createdTx).toBe(0);

    // Even if recurring.next_run_date were replayed for 2026-01-31, deterministic PK prevents double write/delta
    await db
      .update(recurring)
      .set({ nextRunDate: "2026-01-31" })
      .where(and(eq(recurring.id, recId), eq(recurring.userId, uid)));
    const runReplay = await runHourlyRecurringJob(typedEnv, jan31WibMs);
    expect(runReplay.createdTx).toBe(0);

    const [walletAfterReplay] = await db.select().from(wallets).where(eq(wallets.id, wId));
    expect(walletAfterReplay?.balance).toBe(3_150_000);

    // Now simulate running on 2026-02-28 -> executes clamped Feb run and restores Mar 31!
    const feb28WibMs = Date.UTC(2026, 1, 28, 3, 0, 0);
    const runFeb = await runHourlyRecurringJob(typedEnv, feb28WibMs);
    expect(runFeb.createdTx).toBe(1);

    const [recAfterFeb] = await db.select().from(recurring).where(eq(recurring.id, recId));
    expect(recAfterFeb?.lastRunDate).toBe("2026-02-28");
    expect(recAfterFeb?.nextRunDate).toBe("2026-03-31");
  });

  it("uses due index idx_rec_due for cron queries (EXPLAIN QUERY PLAN)", async () => {
    const binding = dataBinding(typedEnv, 0);
    const plan = await binding
      .prepare(
        "EXPLAIN QUERY PLAN SELECT * FROM recurring WHERE active = 1 AND deleted = 0 AND next_run_date <= ?",
      )
      .bind("2026-12-01")
      .all<{ detail: string }>();
    expect(plan.results.map((r) => r.detail).join(" ")).toMatch(/USING INDEX idx_rec_due/);
  });
});
