import type { SyncEntity } from "@fgzm/shared";
import Dexie, { type EntityTable } from "dexie";

export interface LocalMetaRow {
  key: string;
  value: string;
}

export interface LocalOutboxRow {
  mutationId: string;
  entity: SyncEntity;
  op: "upsert" | "delete";
  id: string;
  payload: string;
  clientTs: number;
}

export interface LocalWalletRow {
  id: string;
  userId: string;
  name: string;
  type: string;
  openingBalance: number;
  balance: number;
  color: string;
  hiddenFromPartner: number;
  archived: number;
  sort: number;
  updatedSeq: number;
  deleted: number;
  createdAt: number;
  updatedAt: number;
}

export interface LocalCategoryRow {
  id: string;
  userId: string;
  name: string;
  kind: string;
  icon: string;
  color: string;
  archived: number;
  sort: number;
  updatedSeq: number;
  deleted: number;
  updatedAt: number;
}

export interface LocalTransactionRow {
  id: string;
  userId: string;
  type: "income" | "expense" | "transfer";
  amount: number;
  walletId: string;
  toWalletId: string | null;
  categoryId: string | null;
  goalId: string | null;
  note: string;
  merchant: string | null;
  items: string;
  occurredAt: number;
  localDate: string;
  month: string;
  receiptIds: string;
  source: string;
  recurringId: string | null;
  updatedSeq: number;
  deleted: number;
  createdAt: number;
  updatedAt: number;
}

export interface LocalSummaryRow {
  userId: string;
  month: string;
  income: number;
  expense: number;
  txCount: number;
  byCategory: string;
  byWallet: string;
  byDay: string;
  updatedSeq: number;
}

export interface LocalBudgetRow {
  userId: string;
  period: string;
  totalAmount: number;
  basis: string;
  pos: string;
  copiedFrom: string | null;
  updatedSeq: number;
  deleted: number;
  updatedAt: number;
}

export interface LocalGoalRow {
  id: string;
  userId: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  deadline: string | null;
  walletId: string | null;
  color: string;
  archived: number;
  updatedSeq: number;
  deleted: number;
  updatedAt: number;
}

export interface LocalRecurringRow {
  id: string;
  userId: string;
  template: string;
  rule: string;
  startDate: string;
  endDate: string | null;
  nextRunDate: string;
  active: number;
  lastRunDate: string | null;
  updatedSeq: number;
  deleted: number;
  updatedAt: number;
}

export interface LocalReceiptIndexRow {
  id: string;
  userId: string;
  txId: string | null;
  width: number | null;
  height: number | null;
  bytes: number;
  ocr: string | null;
  createdAt: number;
  expiresAt: number;
  updatedSeq: number;
  deleted: number;
}

export interface LocalReceiptUploadRow {
  id: string;
  userId: string;
  txId: string | null;
  imageBlob: Blob;
  thumbBlob: Blob;
  width: number;
  height: number;
  createdAt: number;
}

export const DEXIE_DB_NAME = "fgzm-local";

export class FgzmDatabase extends Dexie {
  meta!: EntityTable<LocalMetaRow, "key">;
  outbox!: EntityTable<LocalOutboxRow, "mutationId">;
  wallets!: EntityTable<LocalWalletRow, "id">;
  categories!: EntityTable<LocalCategoryRow, "id">;
  transactions!: EntityTable<LocalTransactionRow, "id">;
  summaries!: Dexie.Table<LocalSummaryRow, [string, string]>;
  budgets!: Dexie.Table<LocalBudgetRow, [string, string]>;
  goals!: EntityTable<LocalGoalRow, "id">;
  recurring!: EntityTable<LocalRecurringRow, "id">;
  receipts_index!: EntityTable<LocalReceiptIndexRow, "id">;
  receipt_upload_queue!: EntityTable<LocalReceiptUploadRow, "id">;

  constructor() {
    super(DEXIE_DB_NAME);
    this.version(1).stores({
      meta: "&key",
      outbox: "&mutationId, clientTs, entity",
      wallets: "&id, userId, updatedSeq",
      categories: "&id, userId, updatedSeq",
      transactions: "&id, userId, updatedSeq, localDate",
      summaries: "&[userId+month], userId, updatedSeq",
      budgets: "&[userId+period], userId, updatedSeq",
      goals: "&id, userId, updatedSeq",
      recurring: "&id, userId, updatedSeq",
      receipts_index: "&id, userId, updatedSeq",
      receipt_upload_queue: "&id, createdAt",
    });
  }
}

export const localDb = new FgzmDatabase();

let localDbLocked = false;

export function setLocalDbLocked(locked: boolean): void {
  localDbLocked = locked;
}

export function isLocalDbLocked(): boolean {
  return localDbLocked;
}

export async function ensureLocalDbOpen(): Promise<void> {
  if (localDbLocked) {
    throw new Error("Local database is locked during sign-out");
  }
  if (!localDb.isOpen()) {
    await localDb.open();
  }
}

export async function clearLocalDatabase(): Promise<void> {
  localDbLocked = true;
  localDb.close();
  await Dexie.delete(DEXIE_DB_NAME);
}
