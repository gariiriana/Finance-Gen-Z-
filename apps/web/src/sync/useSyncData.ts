import { useEffect, useState } from "react";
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
import { useSyncStore } from "./engine.js";

function useDexieQuery<T>(
  enabled: boolean,
  emptyValue: T,
  loader: () => Promise<T>,
  deps: readonly unknown[],
): { data: T; loading: boolean } {
  const syncRevision = useSyncStore((s) => s.syncRevision);
  const [data, setData] = useState<T>(emptyValue);
  const [loading, setLoading] = useState<boolean>(enabled);

  useEffect(() => {
    if (!enabled) return;
    const token = { cancelled: false };

    void (async () => {
      try {
        await ensureLocalDbOpen();
        const result = await loader();
        if (token.cancelled) return;
        setData(result);
        setLoading(false);
      } catch {
        if (!token.cancelled) setLoading(false);
      }
    })();

    return () => {
      token.cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, syncRevision, ...deps]);

  return {
    data: enabled ? data : emptyValue,
    loading: enabled ? loading : false,
  };
}

export function useLocalWallets(
  userId: string | undefined,
  includeArchived = false,
): {
  wallets: LocalWalletRow[];
  loading: boolean;
} {
  const { data, loading } = useDexieQuery<LocalWalletRow[]>(
    Boolean(userId),
    [],
    async () => {
      if (!userId) return [];
      const rows = await localDb.wallets.where("userId").equals(userId).toArray();
      return rows
        .filter((w) => w.deleted === 0 && (includeArchived || w.archived === 0))
        .sort((a, b) => a.sort - b.sort || a.createdAt - b.createdAt);
    },
    [userId, includeArchived],
  );
  return { wallets: data, loading };
}

export function useLocalCategories(userId: string | undefined): {
  categories: LocalCategoryRow[];
  loading: boolean;
} {
  const { data, loading } = useDexieQuery<LocalCategoryRow[]>(
    Boolean(userId),
    [],
    async () => {
      if (!userId) return [];
      const rows = await localDb.categories.where("userId").equals(userId).toArray();
      return rows
        .filter((c) => c.deleted === 0 && c.archived === 0)
        .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, "id"));
    },
    [userId],
  );
  return { categories: data, loading };
}

export function useLocalTransactions(
  userId: string | undefined,
  month?: string,
): {
  transactions: LocalTransactionRow[];
  loading: boolean;
} {
  const { data, loading } = useDexieQuery<LocalTransactionRow[]>(
    Boolean(userId),
    [],
    async () => {
      if (!userId) return [];
      const rows = await localDb.transactions.where("userId").equals(userId).toArray();
      return rows
        .filter((t) => t.deleted === 0 && (!month || t.month === month))
        .sort((a, b) => b.occurredAt - a.occurredAt || b.createdAt - a.createdAt);
    },
    [userId, month],
  );
  return { transactions: data, loading };
}

export function useLocalSummary(
  userId: string | undefined,
  month: string,
): {
  summary: LocalSummaryRow | null;
  loading: boolean;
} {
  const { data, loading } = useDexieQuery<LocalSummaryRow | null>(
    Boolean(userId),
    null,
    async () => {
      if (!userId) return null;
      const row = await localDb.summaries.get([userId, month]);
      return row ?? null;
    },
    [userId, month],
  );
  return { summary: data, loading };
}

export function useLocalReceipts(userId: string | undefined): {
  receipts: LocalReceiptIndexRow[];
  loading: boolean;
} {
  const { data, loading } = useDexieQuery<LocalReceiptIndexRow[]>(
    Boolean(userId),
    [],
    async () => {
      if (!userId) return [];
      const rows = await localDb.receipts_index.where("userId").equals(userId).toArray();
      return rows.filter((r) => r.deleted === 0).sort((a, b) => b.createdAt - a.createdAt);
    },
    [userId],
  );
  return { receipts: data, loading };
}

export function useLocalBudgets(userId: string | undefined): {
  budgets: LocalBudgetRow[];
  loading: boolean;
} {
  const { data, loading } = useDexieQuery<LocalBudgetRow[]>(
    Boolean(userId),
    [],
    async () => {
      if (!userId) return [];
      const rows = await localDb.budgets.where("userId").equals(userId).toArray();
      return rows.filter((b) => b.deleted === 0);
    },
    [userId],
  );
  return { budgets: data, loading };
}

export function useLocalGoals(
  userId: string | undefined,
  includeArchived = false,
): {
  goals: LocalGoalRow[];
  loading: boolean;
} {
  const { data, loading } = useDexieQuery<LocalGoalRow[]>(
    Boolean(userId),
    [],
    async () => {
      if (!userId) return [];
      const rows = await localDb.goals.where("userId").equals(userId).toArray();
      return rows
        .filter((g) => g.deleted === 0 && (includeArchived || g.archived === 0))
        .sort((a, b) => a.updatedAt - b.updatedAt);
    },
    [userId, includeArchived],
  );
  return { goals: data, loading };
}

export function useLocalRecurring(userId: string | undefined): {
  recurringList: LocalRecurringRow[];
  loading: boolean;
} {
  const { data, loading } = useDexieQuery<LocalRecurringRow[]>(
    Boolean(userId),
    [],
    async () => {
      if (!userId) return [];
      const rows = await localDb.recurring.where("userId").equals(userId).toArray();
      return rows
        .filter((r) => r.deleted === 0)
        .sort((a, b) => a.nextRunDate.localeCompare(b.nextRunDate));
    },
    [userId],
  );
  return { recurringList: data, loading };
}
