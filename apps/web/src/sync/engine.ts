import type { SyncMutation, SyncPushRejected, SyncPushResponse } from "@fgzm/shared";
import { create } from "zustand";
import { apiFetch } from "../lib/api.js";
import type { SyncStatus } from "../components/ui/index.js";
import { uploadReceiptWithProgress } from "../features/receipts/api.js";
import {
  ensureLocalDbOpen,
  localDb,
  type LocalBudgetRow,
  type LocalCategoryRow,
  type LocalGoalRow,
  type LocalReceiptIndexRow,
  type LocalRecurringRow,
  type LocalSummaryRow,
  type LocalTransactionRow,
  type LocalWalletRow,
} from "./db.js";

interface SyncPullResponse {
  nextCursor: number;
  hasMore: boolean;
  changes: {
    wallets: LocalWalletRow[];
    categories: LocalCategoryRow[];
    transactions: LocalTransactionRow[];
    summaries: LocalSummaryRow[];
    budgets: LocalBudgetRow[];
    goals: LocalGoalRow[];
    recurring: LocalRecurringRow[];
    receiptsIndex: LocalReceiptIndexRow[];
  };
}

export interface SyncStoreState {
  status: SyncStatus;
  pendingCount: number;
  isSyncing: boolean;
  lastError: string | null;
  rejectedItems: SyncPushRejected[];
  lastPullAt: number;
  syncRevision: number;
  dismissRejected: () => void;
  clearError: () => void;
  reset: () => void;
}

export const useSyncStore = create<SyncStoreState>((set) => ({
  status: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "saved",
  pendingCount: 0,
  isSyncing: false,
  lastError: null,
  rejectedItems: [],
  lastPullAt: 0,
  syncRevision: 0,
  dismissRejected: () => {
    set({ rejectedItems: [] });
  },
  clearError: () => {
    set({ lastError: null });
  },
  reset: () => {
    fetchedOlderMonths.clear();
    set({
      status: typeof navigator !== "undefined" && !navigator.onLine ? "offline" : "saved",
      pendingCount: 0,
      isSyncing: false,
      lastError: null,
      rejectedItems: [],
      lastPullAt: 0,
      syncRevision: 0,
    });
  },
}));

const fetchedOlderMonths = new Set<string>();
let activeSyncPromise: Promise<void> | null = null;
let resyncRequested = false;

function isOnline(): boolean {
  return typeof navigator === "undefined" ? true : navigator.onLine;
}

export async function refreshPendingCount(): Promise<number> {
  await ensureLocalDbOpen();
  const [outboxCount, queueCount] = await Promise.all([
    localDb.outbox.count(),
    localDb.receipt_upload_queue.count(),
  ]);
  const count = outboxCount + queueCount;
  const online = isOnline();
  useSyncStore.setState((s) => ({
    pendingCount: count,
    status: s.isSyncing ? "saving" : !online || count > 0 ? "offline" : "saved",
  }));
  return count;
}

export async function notifyLocalWrite(): Promise<void> {
  await ensureLocalDbOpen();
  const [outboxCount, queueCount] = await Promise.all([
    localDb.outbox.count(),
    localDb.receipt_upload_queue.count(),
  ]);
  const count = outboxCount + queueCount;
  const online = isOnline();
  useSyncStore.setState((s) => ({
    pendingCount: count,
    status: !online ? "offline" : s.isSyncing || count > 0 ? "saving" : "saved",
    syncRevision: s.syncRevision + 1,
  }));
}

function safeParsePayload(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

function consumeResyncRequest(): boolean {
  const requested = resyncRequested;
  resyncRequested = false;
  return requested;
}

export async function syncNow(
  userId: string,
  getToken: () => Promise<string>,
  options?: { forceFullPull?: boolean },
): Promise<void> {
  if (activeSyncPromise) {
    resyncRequested = true;
    return activeSyncPromise;
  }

  activeSyncPromise = (async () => {
    let nextOptions = options;
    for (let pass = 0; pass < 5; pass += 1) {
      resyncRequested = false;
      await runSyncNow(userId, getToken, nextOptions);
      nextOptions = undefined;
      const requestedAgain = consumeResyncRequest();
      const outboxLeft = await localDb.outbox.count();
      const hasError = Boolean(useSyncStore.getState().lastError);
      if (!isOnline() || (!requestedAgain && (outboxLeft === 0 || hasError))) {
        break;
      }
    }
  })().finally(() => {
    activeSyncPromise = null;
    resyncRequested = false;
  });
  return activeSyncPromise;
}

async function runSyncNow(
  userId: string,
  getToken: () => Promise<string>,
  options?: { forceFullPull?: boolean },
): Promise<void> {
  await ensureLocalDbOpen();
  const initialCount = await localDb.outbox.count();

  if (!isOnline()) {
    useSyncStore.setState({
      pendingCount: initialCount,
      status: "offline",
      isSyncing: false,
    });
    return;
  }

  useSyncStore.setState({
    isSyncing: true,
    status: "saving",
    lastError: null,
    pendingCount: initialCount,
  });

  try {
    // 1. Push outbox in chronological chunks of max 50 mutations
    while (isOnline()) {
      const batch = await localDb.outbox.orderBy("clientTs").limit(50).toArray();
      if (batch.length === 0) break;

      const mutations: SyncMutation[] = batch.map((row) => ({
        mutationId: row.mutationId,
        entity: row.entity,
        op: row.op,
        id: row.id,
        payload: safeParsePayload(row.payload),
        clientTs: row.clientTs,
      }));

      const pushRes = await apiFetch<SyncPushResponse>("/api/sync/push", getToken, {
        method: "POST",
        body: JSON.stringify({ mutations }),
      });

      const doneIds = [...pushRes.applied, ...pushRes.rejected.map((r) => r.mutationId)];
      if (doneIds.length > 0) {
        await localDb.outbox.bulkDelete(doneIds);
      }

      if (pushRes.rejected.length > 0) {
        useSyncStore.setState((s) => ({
          rejectedItems: [...s.rejectedItems, ...pushRes.rejected],
        }));
      }

      const remaining =
        (await localDb.outbox.count()) + (await localDb.receipt_upload_queue.count());
      useSyncStore.setState({ pendingCount: remaining });

      if (doneIds.length === 0) {
        break;
      }
    }

    // 1b. Upload any offline-queued receipt blobs after their transactions exist on server
    if (isOnline()) {
      const queuedReceipts = await localDb.receipt_upload_queue.orderBy("createdAt").toArray();
      for (const queued of queuedReceipts) {
        if (queued.userId !== userId || !isOnline()) continue;
        try {
          await uploadReceiptWithProgress({
            getToken,
            imageBlob: queued.imageBlob,
            thumbBlob: queued.thumbBlob,
            txId: queued.txId,
          });
          await localDb.receipt_upload_queue.delete(queued.id);
        } catch {
          // Stop queue flush on error (e.g., quota full or transient offline) and surface error cleanly
          break;
        }
      }
    }

    // 2. Pull incremental server changes
    const cursorKey = `syncCursor:${userId}`;
    const metaCursor = await localDb.meta.get(cursorKey);
    let cursor = options?.forceFullPull ? 0 : Number.parseInt(metaCursor?.value ?? "0", 10);
    if (!Number.isFinite(cursor) || cursor < 0) cursor = 0;

    while (isOnline()) {
      const initialFlag = cursor === 0 ? "&initial=1" : "";
      const pullRes = await apiFetch<SyncPullResponse>(
        `/api/sync/pull?cursor=${String(cursor)}&limit=500${initialFlag}`,
        getToken,
      );

      const pendingOutbox = await localDb.outbox.toArray();
      const pendingWalletIds = new Set(
        pendingOutbox.filter((o) => o.entity === "wallet").map((o) => o.id),
      );
      const pendingCategoryIds = new Set(
        pendingOutbox.filter((o) => o.entity === "category").map((o) => o.id),
      );
      const pendingTxIds = new Set(
        pendingOutbox.filter((o) => o.entity === "transaction").map((o) => o.id),
      );

      const safeWallets = pullRes.changes.wallets.filter((w) => !pendingWalletIds.has(w.id));
      const safeCategories = pullRes.changes.categories.filter(
        (c) => !pendingCategoryIds.has(c.id),
      );
      const safeTxs = pullRes.changes.transactions.filter((t) => !pendingTxIds.has(t.id));

      await localDb.transaction(
        "rw",
        [
          localDb.wallets,
          localDb.categories,
          localDb.transactions,
          localDb.summaries,
          localDb.budgets,
          localDb.goals,
          localDb.recurring,
          localDb.receipts_index,
          localDb.meta,
        ],
        async () => {
          if (safeWallets.length > 0) await localDb.wallets.bulkPut(safeWallets);
          if (safeCategories.length > 0) await localDb.categories.bulkPut(safeCategories);
          if (safeTxs.length > 0) await localDb.transactions.bulkPut(safeTxs);
          if (pendingTxIds.size === 0 && pullRes.changes.summaries.length > 0) {
            await localDb.summaries.bulkPut(pullRes.changes.summaries);
          }
          if (pullRes.changes.budgets.length > 0) {
            await localDb.budgets.bulkPut(pullRes.changes.budgets);
          }
          if (pullRes.changes.goals.length > 0) {
            await localDb.goals.bulkPut(pullRes.changes.goals);
          }
          if (pullRes.changes.recurring.length > 0) {
            await localDb.recurring.bulkPut(pullRes.changes.recurring);
          }
          if (pullRes.changes.receiptsIndex.length > 0) {
            await localDb.receipts_index.bulkPut(pullRes.changes.receiptsIndex);
          }
          await localDb.meta.put({ key: cursorKey, value: String(pullRes.nextCursor) });
        },
      );

      cursor = pullRes.nextCursor;
      if (!pullRes.hasMore) break;
    }

    const finalCount =
      (await localDb.outbox.count()) + (await localDb.receipt_upload_queue.count());
    useSyncStore.setState((s) => ({
      isSyncing: false,
      pendingCount: finalCount,
      status: !isOnline() || finalCount > 0 ? "offline" : "saved",
      lastPullAt: Date.now(),
      syncRevision: s.syncRevision + 1,
    }));
  } catch (err) {
    const finalCount =
      (await localDb.outbox.count()) + (await localDb.receipt_upload_queue.count());
    useSyncStore.setState({
      isSyncing: false,
      pendingCount: finalCount,
      status: !isOnline() || finalCount > 0 ? "offline" : "saved",
      lastError: err instanceof Error ? err.message : "Sinkronisasi belum berhasil.",
    });
  }
}

export async function triggerServerRebuild(
  userId: string,
  getToken: () => Promise<string>,
): Promise<void> {
  await apiFetch<{ ok: true }>("/api/me/rebuild", getToken, { method: "POST" });
  await syncNow(userId, getToken, { forceFullPull: true });
}

export async function ensureMonthsLoaded(
  userId: string,
  months: readonly string[],
  getToken: () => Promise<string>,
): Promise<void> {
  if (!isOnline() || !userId || months.length === 0) return;

  for (const month of months) {
    const cacheKey = `${userId}:${month}`;
    if (fetchedOlderMonths.has(cacheKey)) continue;
    fetchedOlderMonths.add(cacheKey);
    try {
      await ensureLocalDbOpen();
      const res = await apiFetch<{ month: string; transactions: LocalTransactionRow[] }>(
        `/api/transactions?month=${encodeURIComponent(month)}`,
        getToken,
      );
      if (res.transactions.length > 0) {
        const pendingOutbox = await localDb.outbox.toArray();
        const pendingTxIds = new Set(
          pendingOutbox.filter((o) => o.entity === "transaction").map((o) => o.id),
        );
        const safeTxs = res.transactions.filter((t) => !pendingTxIds.has(t.id));
        if (safeTxs.length > 0) {
          await localDb.transactions.bulkPut(safeTxs);
          useSyncStore.setState((s) => ({ syncRevision: s.syncRevision + 1 }));
        }
      }
    } catch {
      fetchedOlderMonths.delete(cacheKey);
    }
  }
}
