import type {
  PartnerCategoryDto,
  PartnerTransactionDto,
  PartnerWalletDto,
  RecapTxInput,
} from "@fgzm/shared";
import type { LocalCategoryRow, LocalTransactionRow, LocalWalletRow } from "../../sync/db.js";

export function toMemoryWalletRows(
  partnerId: string,
  wallets: readonly PartnerWalletDto[],
): LocalWalletRow[] {
  return wallets.map((w) => ({
    id: w.id,
    userId: partnerId,
    name: w.name,
    type: w.type === "bank" || w.type === "ewallet" || w.type === "other" ? w.type : "cash",
    openingBalance: 0,
    balance: w.balance,
    color: w.color,
    hiddenFromPartner: 0,
    archived: w.archived,
    sort: w.sort,
    updatedSeq: 0,
    deleted: 0,
    createdAt: 0,
    updatedAt: 0,
  }));
}

export function toMemoryCategoryRows(
  partnerId: string,
  categories: readonly PartnerCategoryDto[],
): LocalCategoryRow[] {
  return categories.map((c, idx) => ({
    id: c.id,
    userId: partnerId,
    name: c.name,
    kind: c.kind,
    icon: c.icon,
    color: c.color,
    archived: 0,
    sort: idx,
    updatedSeq: 0,
    deleted: 0,
    updatedAt: 0,
  }));
}

export function toMemoryTransactionRows(
  partnerId: string,
  txs: readonly PartnerTransactionDto[],
): LocalTransactionRow[] {
  return txs.map((t) => ({
    id: t.id,
    userId: partnerId,
    type: t.type,
    amount: t.amount,
    walletId: t.walletId,
    toWalletId: t.toWalletId,
    categoryId: t.categoryId,
    goalId: t.goalId,
    note: t.note,
    merchant: t.merchant,
    items: "[]",
    occurredAt: t.occurredAt,
    localDate: t.localDate,
    month: t.localDate.slice(0, 7),
    receiptIds: JSON.stringify(t.receiptIds),
    source:
      t.source === "ocr" || t.source === "recurring" || t.source === "voice" ? t.source : "manual",
    recurringId: null,
    updatedSeq: 0,
    deleted: 0,
    createdAt: t.occurredAt,
    updatedAt: t.occurredAt,
  }));
}

export function toMemoryRecapInput(tx: PartnerTransactionDto): RecapTxInput {
  return {
    id: tx.id,
    type: tx.type,
    amount: tx.amount,
    walletId: tx.walletId,
    toWalletId: tx.toWalletId,
    categoryId: tx.categoryId,
    note: tx.note,
    merchant: tx.merchant,
    occurredAt: tx.occurredAt,
    localDate: tx.localDate,
    receiptIds: tx.receiptIds,
    deleted: 0,
  };
}
