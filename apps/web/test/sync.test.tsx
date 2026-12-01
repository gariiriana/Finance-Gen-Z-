import "fake-indexeddb/auto";
import { toLocalDateWib, toMonthKey } from "@fgzm/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { clearLocalDatabase, localDb, setLocalDbLocked } from "../src/sync/db.js";
import { syncNow, useSyncStore } from "../src/sync/engine.js";
import {
  deleteTransactionLocal,
  deleteWalletLocal,
  restoreTransactionLocal,
  upsertCategoryLocal,
  upsertTransactionLocal,
  upsertWalletLocal,
} from "../src/sync/writer.js";

describe("Dexie local-first ledger writer & sync engine", () => {
  const uid = "user-test-1";

  beforeEach(async () => {
    await clearLocalDatabase();
    setLocalDbLocked(false);
    useSyncStore.getState().reset();
  });

  it("writes optimistic balances & monthly summaries while excluding transfers", async () => {
    const w1 = await upsertWalletLocal(uid, {
      name: "Tunai",
      type: "cash",
      openingBalance: 100_000,
      color: "#7B1F24",
      hiddenFromPartner: false,
      archived: false,
      sort: 0,
    });
    const w2 = await upsertWalletLocal(uid, {
      name: "BCA",
      type: "bank",
      openingBalance: 500_000,
      color: "#1B6B52",
      hiddenFromPartner: true,
      archived: false,
      sort: 1,
    });

    await upsertCategoryLocal(uid, {
      id: "cat-makan",
      name: "Makan",
      kind: "expense",
      icon: "utensils",
      color: "#C46A1A",
      archived: false,
      sort: 0,
    });
    await upsertCategoryLocal(uid, {
      id: "cat-gaji",
      name: "Gaji",
      kind: "income",
      icon: "wallet",
      color: "#1B6B52",
      archived: false,
      sort: 1,
    });

    const now = Date.now();
    const month = toMonthKey(toLocalDateWib(now));

    const txExpense = await upsertTransactionLocal(uid, {
      type: "expense",
      amount: 25_000,
      walletId: w1.id,
      toWalletId: null,
      categoryId: "cat-makan",
      goalId: null,
      note: "Sarapan",
      merchant: null,
      items: [],
      occurredAt: now,
      receiptIds: [],
      source: "manual",
      recurringId: null,
    });

    await upsertTransactionLocal(uid, {
      type: "income",
      amount: 200_000,
      walletId: w2.id,
      toWalletId: null,
      categoryId: "cat-gaji",
      goalId: null,
      note: "Bonus",
      merchant: null,
      items: [],
      occurredAt: now,
      receiptIds: [],
      source: "manual",
      recurringId: null,
    });

    await upsertTransactionLocal(uid, {
      type: "transfer",
      amount: 50_000,
      walletId: w2.id,
      toWalletId: w1.id,
      categoryId: null,
      goalId: null,
      note: "Tarik tunai",
      merchant: null,
      items: [],
      occurredAt: now,
      receiptIds: [],
      source: "manual",
      recurringId: null,
    });

    const latestW1 = await localDb.wallets.get(w1.id);
    const latestW2 = await localDb.wallets.get(w2.id);
    expect(latestW1?.balance).toBe(100_000 - 25_000 + 50_000);
    expect(latestW2?.balance).toBe(500_000 + 200_000 - 50_000);

    const summary = await localDb.summaries.get([uid, month]);
    expect(summary?.income).toBe(200_000);
    expect(summary?.expense).toBe(25_000);
    expect(summary?.txCount).toBe(3);

    // Block deleting wallet with active transaction
    await expect(deleteWalletLocal(uid, w1.id)).rejects.toThrow(/Dompet masih memiliki transaksi/);

    // Delete & restore with Urungkan
    const snap = await deleteTransactionLocal(uid, txExpense.id);
    expect(snap).not.toBeNull();
    const afterDelW1 = await localDb.wallets.get(w1.id);
    expect(afterDelW1?.balance).toBe(150_000);

    if (snap) {
      await restoreTransactionLocal(uid, snap);
    }
    const afterRestoreW1 = await localDb.wallets.get(w1.id);
    expect(afterRestoreW1?.balance).toBe(125_000);
  });

  it("batches outbox mutations by 50 during syncNow push & pull", async () => {
    const w = await upsertWalletLocal(uid, {
      name: "Dompet Utama",
      type: "cash",
      openingBalance: 1_000_000,
      color: "#7B1F24",
      hiddenFromPartner: false,
      archived: false,
      sort: 0,
    });
    await upsertCategoryLocal(uid, {
      id: "cat-1",
      name: "Jajan",
      kind: "expense",
      icon: "coffee",
      color: "#C46A1A",
      archived: false,
      sort: 0,
    });

    const now = Date.now();
    for (let i = 0; i < 53; i += 1) {
      await upsertTransactionLocal(uid, {
        type: "expense",
        amount: 1_000,
        walletId: w.id,
        toWalletId: null,
        categoryId: "cat-1",
        goalId: null,
        note: `Tx ${String(i + 1)}`,
        merchant: null,
        items: [],
        occurredAt: now + i,
        receiptIds: [],
        source: "manual",
        recurringId: null,
      });
    }

    // 1 wallet + 1 category + 53 tx = 55 outbox items
    expect(await localDb.outbox.count()).toBe(55);

    const pushBatchSizes: number[] = [];
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith("/api/sync/push")) {
        const rawBody = typeof init?.body === "string" ? init.body : "{}";
        const body = JSON.parse(rawBody) as {
          mutations: Array<{ mutationId: string }>;
        };
        pushBatchSizes.push(body.mutations.length);
        return Promise.resolve(
          new Response(
            JSON.stringify({
              applied: body.mutations.map((m) => m.mutationId),
              rejected: [],
              seq: pushBatchSizes.length * 50,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
        );
      }

      return Promise.resolve(
        new Response(
          JSON.stringify({
            nextCursor: 55,
            hasMore: false,
            changes: {
              wallets: [],
              categories: [],
              transactions: [],
              summaries: [],
              budgets: [],
              goals: [],
              recurring: [],
              receiptsIndex: [],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );
    });

    vi.stubGlobal("fetch", fetchMock);
    try {
      await syncNow(uid, () => Promise.resolve("test-token"));
    } finally {
      vi.unstubAllGlobals();
    }

    expect(pushBatchSizes).toEqual([50, 5]);
    expect(await localDb.outbox.count()).toBe(0);
    expect(useSyncStore.getState().status).toBe("saved");
  });
});
