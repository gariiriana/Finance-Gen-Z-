import { env } from "cloudflare:workers";
import {
  computeBudgetRealization,
  computeShard,
  defaultCategoryId,
  defaultWalletId,
  getBudgetPeriodKey,
  getPeriodRange,
  getTodayWibDate,
  type PartnerBudgetResponse,
  type PartnerGoalsResponse,
  type PartnerInvitesResponse,
  type PartnerOverviewResponse,
  type PartnerStateResponse,
  type PartnerTransactionsResponse,
} from "@fgzm/shared";
import { eq } from "drizzle-orm";
import { exportJWK, generateKeyPair, SignJWT, type JSONWebKeySet } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { partners } from "../src/db/schema/core.js";
import { coreDb } from "../src/db/shard.js";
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

function makeMinimalJpeg(width = 640, height = 480, extraPadBytes = 24): Uint8Array {
  const header = [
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
  ];
  const out = new Uint8Array(header.length + extraPadBytes + 2);
  out.set(header, 0);
  for (let i = 0; i < extraPadBytes; i += 1) {
    out[header.length + i] = (i * 19) & 0x7f;
  }
  out[out.length - 2] = 0xff;
  out[out.length - 1] = 0xd9;
  return out;
}

describe("M10 Mode Berdua (Invite limits, 1-partner DB lock, hidden wallet & receipt isolation, instant unlink)", () => {
  let privateKey: Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
  let jwks: JSONWebKeySet;

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    privateKey = pair.privateKey;
    const pubJwk = await exportJWK(pair.publicKey);
    pubJwk.kid = "partner-kid-1";
    pubJwk.alg = "RS256";
    pubJwk.use = "sig";
    jwks = { keys: [pubJwk] };
  });

  async function signUser(uid: string, verified = true): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return new SignJWT({
      email: `${uid}@example.com`,
      email_verified: verified,
      name: uid,
      auth_time: now,
    })
      .setProtectedHeader({ alg: "RS256", kid: "partner-kid-1" })
      .setIssuer(`https://securetoken.google.com/${testEnv.FIREBASE_PROJECT_ID}`)
      .setAudience(testEnv.FIREBASE_PROJECT_ID)
      .setSubject(uid)
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(privateKey);
  }

  async function bootstrapAndSetHandle(
    app: ReturnType<typeof createApp>,
    token: string,
    handle: string | null,
    displayName: string,
  ): Promise<void> {
    const bootRes = await app.request(
      "http://localhost/api/me/bootstrap",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      testEnv,
    );
    expect([200, 201]).toContain(bootRes.status);

    await app.request(
      "http://localhost/api/me",
      {
        method: "PATCH",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName,
          profession: "Karyawan",
          city: "BandungRahasia",
          ageRange: "25-30",
        }),
      },
      testEnv,
    );

    if (handle) {
      const hRes = await app.request(
        "http://localhost/api/me/handle",
        {
          method: "PUT",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify({ handle }),
        },
        testEnv,
      );
      expect(hRes.status).toBe(200);
    }
  }

  it("enforces @ID + email verified, max 3 pending invites, DB 1-partner limit, hidden wallet/receipt isolation, and immediate unlink 403", async () => {
    const testApp = createApp({ jwksOverride: jwks });

    const uidA = "uid-partner-a";
    const uidB = "uid-partner-b";
    const uidC = "uid-partner-c";
    const uidD = "uid-partner-d";
    const uidUnverified = "uid-partner-unver";

    const tokA = await signUser(uidA, true);
    const tokB = await signUser(uidB, true);
    const tokC = await signUser(uidC, true);
    const tokD = await signUser(uidD, true);
    const tokUnver = await signUser(uidUnverified, false);

    await bootstrapAndSetHandle(testApp, tokA, "rina_a", "Rina");
    await bootstrapAndSetHandle(testApp, tokB, "budi_b", "Budi");
    await bootstrapAndSetHandle(testApp, tokC, "citra_c", "Citra");
    await bootstrapAndSetHandle(testApp, tokD, "dani_d", "Dani");
    await bootstrapAndSetHandle(testApp, tokUnver, "unver_e", "Belum Verif");

    // Unverified sender is blocked
    const unverifiedInvite = await testApp.request(
      "http://localhost/api/partner/invites",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokUnver}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "budi_b" }),
      },
      testEnv,
    );
    expect(unverifiedInvite.status).toBe(400);

    // Inviting unverified target is blocked
    const targetUnverified = await testApp.request(
      "http://localhost/api/partner/invites",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "unver_e" }),
      },
      testEnv,
    );
    expect(targetUnverified.status).toBe(400);

    // Non-linked partner endpoints return 403
    const beforeLink = await testApp.request(
      "http://localhost/api/partner/overview",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(beforeLink.status).toBe(403);

    // A sends up to 3 pending invites (B, C, D); 4th is rejected (cancel one first, or test limit with extra user)
    const invB = await testApp.request(
      "http://localhost/api/partner/invites",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "@budi_b" }),
      },
      testEnv,
    );
    expect(invB.status).toBe(201);
    const invBJson = await invB.json<{ invite: { id: string } }>();

    const invC = await testApp.request(
      "http://localhost/api/partner/invites",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "citra_c" }),
      },
      testEnv,
    );
    expect(invC.status).toBe(201);

    const invD = await testApp.request(
      "http://localhost/api/partner/invites",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "dani_d" }),
      },
      testEnv,
    );
    expect(invD.status).toBe(201);

    const uidExtra = "uid-partner-extra";
    const tokExtra = await signUser(uidExtra, true);
    await bootstrapAndSetHandle(testApp, tokExtra, "eka_f", "Eka");

    const inv4 = await testApp.request(
      "http://localhost/api/partner/invites",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokA}`, "Content-Type": "application/json" },
        body: JSON.stringify({ handle: "eka_f" }),
      },
      testEnv,
    );
    expect(inv4.status).toBe(429);

    // C cannot accept B's invite (403)
    const wrongAccept = await testApp.request(
      `http://localhost/api/partner/invites/${invBJson.invite.id}/accept`,
      { method: "POST", headers: { Authorization: `Bearer ${tokC}` } },
      testEnv,
    );
    expect(wrongAccept.status).toBe(403);

    // B sees incoming invite & brief profile without email/city
    const listB = await testApp.request(
      "http://localhost/api/partner/invites",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(listB.status).toBe(200);
    const listBJson = await listB.json<PartnerInvitesResponse>();
    expect(listBJson.incoming).toHaveLength(1);
    expect(listBJson.incoming[0]?.otherUser.handle).toBe("rina_a");
    expect(JSON.stringify(listBJson)).not.toContain("BandungRahasia");
    expect(JSON.stringify(listBJson)).not.toContain(`${uidA}@example.com`);

    // B accepts invite
    const acceptB = await testApp.request(
      `http://localhost/api/partner/invites/${invBJson.invite.id}/accept`,
      { method: "POST", headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(acceptB.status).toBe(200);

    // Active partner cannot accept a second link, and DB constraints reject any second row
    const invCJson = await invC.json<{ invite: { id: string } }>();
    const acceptSecond = await testApp.request(
      `http://localhost/api/partner/invites/${invCJson.invite.id}/accept`,
      { method: "POST", headers: { Authorization: `Bearer ${tokC}` } },
      testEnv,
    );
    expect(acceptSecond.status).toBe(409);

    await expect(
      coreDb(testEnv)
        .insert(partners)
        .values({ userId: uidA, partnerId: uidC, linkedAt: Date.now(), lastViewedAt: null }),
    ).rejects.toThrow();

    // Seed A with: visible wallet, hidden wallet, visible tx, hidden tx, transfer into hidden wallet, budget, goal
    const today = getTodayWibDate();
    const now = Date.now();
    const visibleWalletId = defaultWalletId(uidA);
    const hiddenWalletId = "w-secret-a";
    const visibleTxId = "tx-vis-1";
    const hiddenTxId = "tx-hid-1";
    const transferHiddenTxId = "tx-hid-trf-1";
    const makanCatId = defaultCategoryId(uidA, "makan");
    const gajiCatId = defaultCategoryId(uidA, "gaji");
    const monthRange = getPeriodRange(today, "monthly", "calendar", null);
    const periodKey = getBudgetPeriodKey("calendar", monthRange.startDate);

    // Upload two receipts: one linked to visibleTx, one unlinked then referenced in hiddenTx
    const shardA = computeShard(uidA);
    const recVis = await uploadReceiptForUser(testEnv, uidA, shardA, {
      imageBytes: makeMinimalJpeg(),
      thumbBytes: makeMinimalJpeg(160, 120),
      txId: null,
    });
    const recHid = await uploadReceiptForUser(testEnv, uidA, shardA, {
      imageBytes: makeMinimalJpeg(),
      thumbBytes: makeMinimalJpeg(160, 120),
      txId: null,
    });

    const syncARes = await testApp.request(
      "http://localhost/api/sync/push",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${tokA}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          mutations: [
            {
              mutationId: "m1",
              entity: "wallet",
              op: "upsert",
              id: visibleWalletId,
              payload: {
                id: visibleWalletId,
                name: "Tunai",
                type: "cash",
                openingBalance: 1_000_000,
                color: "#7B1F24",
                hiddenFromPartner: false,
                archived: false,
                sort: 0,
              },
              clientTs: now,
            },
            {
              mutationId: "m2",
              entity: "wallet",
              op: "upsert",
              id: hiddenWalletId,
              payload: {
                id: hiddenWalletId,
                name: "Tabungan Rahasia",
                type: "bank",
                openingBalance: 5_000_000,
                color: "#2F7A72",
                hiddenFromPartner: true,
                archived: false,
                sort: 1,
              },
              clientTs: now,
            },
            {
              mutationId: "m3",
              entity: "transaction",
              op: "upsert",
              id: visibleTxId,
              payload: {
                id: visibleTxId,
                type: "expense",
                amount: 50_000,
                walletId: visibleWalletId,
                toWalletId: null,
                categoryId: makanCatId,
                goalId: null,
                note: "Kopi Pagi",
                merchant: "Kafe",
                items: [],
                occurredAt: now,
                receiptIds: [recVis.id],
                source: "manual",
              },
              clientTs: now,
            },
            {
              mutationId: "m4",
              entity: "transaction",
              op: "upsert",
              id: hiddenTxId,
              payload: {
                id: hiddenTxId,
                type: "expense",
                amount: 300_000,
                walletId: hiddenWalletId,
                toWalletId: null,
                categoryId: makanCatId,
                goalId: null,
                note: "Belanja Rahasia",
                merchant: "RahasiaStore",
                items: [],
                occurredAt: now - 1000,
                receiptIds: [recHid.id],
                source: "manual",
              },
              clientTs: now,
            },
            {
              mutationId: "m5",
              entity: "transaction",
              op: "upsert",
              id: transferHiddenTxId,
              payload: {
                id: transferHiddenTxId,
                type: "transfer",
                amount: 100_000,
                walletId: visibleWalletId,
                toWalletId: hiddenWalletId,
                categoryId: null,
                goalId: null,
                note: "Transfer ke Rahasia",
                merchant: null,
                items: [],
                occurredAt: now - 2000,
                receiptIds: [],
                source: "manual",
              },
              clientTs: now,
            },
            {
              mutationId: "m6",
              entity: "transaction",
              op: "upsert",
              id: "tx-hid-inc-1",
              payload: {
                id: "tx-hid-inc-1",
                type: "income",
                amount: 9_000_000,
                walletId: hiddenWalletId,
                toWalletId: null,
                categoryId: gajiCatId,
                goalId: null,
                note: "Bonus Rahasia",
                merchant: null,
                items: [],
                occurredAt: now - 3000,
                receiptIds: [],
                source: "manual",
              },
              clientTs: now,
            },
            {
              mutationId: "m7",
              entity: "budget",
              op: "upsert",
              id: periodKey,
              payload: {
                period: periodKey,
                totalAmount: 500_000,
                basis: "manual",
                pos: [
                  {
                    id: "pos-makan",
                    name: "Makan",
                    bp: 10000,
                    categoryIds: [makanCatId],
                    goalId: null,
                    color: "#7B1F24",
                  },
                ],
                copiedFrom: null,
              },
              clientTs: now,
            },
            {
              mutationId: "m8",
              entity: "goal",
              op: "upsert",
              id: "goal-secret-wallet",
              payload: {
                id: "goal-secret-wallet",
                name: "Dana Darurat",
                targetAmount: 2_000_000,
                deadline: null,
                walletId: hiddenWalletId,
                color: "#7B1F24",
                archived: false,
              },
              clientTs: now,
            },
          ],
        }),
      },
      testEnv,
    );
    expect(syncARes.status).toBe(200);
    const syncAResJson = await syncARes.json<{ applied: string[]; rejected: unknown[] }>();
    expect(syncAResJson.rejected).toEqual([]);

    // Compute what hidden wallets should NOT leak into:
    // Visible wallet balance = 1_000_000 - 50_000 - 100_000 (transfer out) = 850_000
    // Recomputed summary excludes hiddenTxId, transferHiddenTxId (involves hiddenWalletId), tx-hid-inc-1 -> ONLY visibleTxId (50_000 expense, 0 income, txCount = 1)!
    const overviewB = await testApp.request(
      "http://localhost/api/partner/overview",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(overviewB.status).toBe(200);
    const overviewJson = await overviewB.json<PartnerOverviewResponse>();
    expect(overviewJson.wallets).toHaveLength(1);
    expect(overviewJson.wallets[0]?.name).toBe("Tunai");
    expect(overviewJson.hiddenWalletsCount).toBe(1);
    expect(overviewJson.totalBalance).toBe(850_000);
    expect(overviewJson.summary).toEqual({
      income: 0,
      expense: 50_000,
      net: -50_000,
      txCount: 1,
    });
    const rawOverviewText = JSON.stringify(overviewJson);
    expect(rawOverviewText).not.toContain("Tabungan Rahasia");
    expect(rawOverviewText).not.toContain("Belanja Rahasia");
    expect(rawOverviewText).not.toContain("Transfer ke Rahasia");
    expect(rawOverviewText).not.toContain("Bonus Rahasia");
    expect(rawOverviewText).not.toContain("BandungRahasia");
    expect(rawOverviewText).not.toContain(`${uidA}@example.com`);

    // last_viewed_at updated on A's row!
    const [linkA] = await coreDb(testEnv)
      .select()
      .from(partners)
      .where(eq(partners.userId, uidA))
      .limit(1);
    expect(linkA?.lastViewedAt).not.toBeNull();

    // Partner transactions excludes hidden wallets and transfers to hidden wallets
    const txBRes = await testApp.request(
      `http://localhost/api/partner/transactions?from=${monthRange.startDate}&to=${monthRange.endDate}`,
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(txBRes.status).toBe(200);
    const txBJson = await txBRes.json<PartnerTransactionsResponse>();
    expect(txBJson.transactions).toHaveLength(1);
    expect(txBJson.transactions[0]?.id).toBe(visibleTxId);

    // Partner budget recalculates spending excluding hiddenTxId (50_000 only, not 350_000!)
    const budgetBRes = await testApp.request(
      `http://localhost/api/partner/budget?period=${periodKey}`,
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(budgetBRes.status).toBe(200);
    const budgetBJson = await budgetBRes.json<PartnerBudgetResponse>();
    expect(budgetBJson.positions[0]?.spent).toBe(50_000);
    // Sanity check matches shared calculation
    const expectedReal = computeBudgetRealization({
      totalAmount: 500_000,
      positions: [
        {
          id: "pos-makan",
          name: "Makan",
          bp: 10000,
          categoryIds: [makanCatId],
          goalId: null,
          color: "#7B1F24",
        },
      ],
      transactions: [
        {
          type: "expense",
          amount: 50_000,
          categoryId: makanCatId,
          localDate: today,
          deleted: 0,
        },
      ],
      startDate: monthRange.startDate,
      endDate: monthRange.endDate,
      expenseCategories: [{ id: makanCatId, name: "Makan & Minum", color: "#7B1F24" }],
    });
    expect(budgetBJson.positions[0]?.remaining).toBe(expectedReal.positions[0]?.remainingAmount);

    // Partner goals masks walletId if linked to hidden wallet
    const goalsBRes = await testApp.request(
      "http://localhost/api/partner/goals",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(goalsBRes.status).toBe(200);
    const goalsBJson = await goalsBRes.json<PartnerGoalsResponse>();
    expect(goalsBJson.goals).toHaveLength(1);
    expect(goalsBJson.goals[0]?.walletId).toBeNull();

    // Receipts isolation: visible receipt -> 200, hidden receipt -> 404, stranger C -> 404
    const visReceiptB = await testApp.request(
      `http://localhost/api/receipts/${recVis.id}`,
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(visReceiptB.status).toBe(200);

    const hidReceiptB = await testApp.request(
      `http://localhost/api/receipts/${recHid.id}`,
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(hidReceiptB.status).toBe(404);

    const visReceiptC = await testApp.request(
      `http://localhost/api/receipts/${recVis.id}`,
      { headers: { Authorization: `Bearer ${tokC}` } },
      testEnv,
    );
    expect(visReceiptC.status).toBe(404);

    // A unlinks immediately -> B immediately loses access (403 on /api/partner/*, 404 on /api/receipts/*) and sees unlinkNotice
    const unlinkA = await testApp.request(
      "http://localhost/api/partner",
      { method: "DELETE", headers: { Authorization: `Bearer ${tokA}` } },
      testEnv,
    );
    expect(unlinkA.status).toBe(200);

    const afterUnlinkOverview = await testApp.request(
      "http://localhost/api/partner/overview",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(afterUnlinkOverview.status).toBe(403);

    const afterUnlinkTx = await testApp.request(
      "http://localhost/api/partner/transactions",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(afterUnlinkTx.status).toBe(403);

    const afterUnlinkBudget = await testApp.request(
      "http://localhost/api/partner/budget",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(afterUnlinkBudget.status).toBe(403);

    const afterUnlinkGoals = await testApp.request(
      "http://localhost/api/partner/goals",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(afterUnlinkGoals.status).toBe(403);

    const afterUnlinkReceipt = await testApp.request(
      `http://localhost/api/receipts/${recVis.id}`,
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(afterUnlinkReceipt.status).toBe(404);

    const stateB = await testApp.request(
      "http://localhost/api/partner",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    expect(stateB.status).toBe(200);
    const stateBJson = await stateB.json<PartnerStateResponse>();
    expect(stateBJson.partner).toBeNull();
    expect(stateBJson.unlinkNotice?.otherHandle).toBe("rina_a");

    await testApp.request(
      "http://localhost/api/partner/notice/dismiss",
      { method: "POST", headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    const stateB2 = await testApp.request(
      "http://localhost/api/partner",
      { headers: { Authorization: `Bearer ${tokB}` } },
      testEnv,
    );
    const stateB2Json = await stateB2.json<PartnerStateResponse>();
    expect(stateB2Json.unlinkNotice).toBeNull();
  });
});
