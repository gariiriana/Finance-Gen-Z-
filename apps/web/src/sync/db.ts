import Dexie, { type EntityTable } from "dexie";

export interface LocalMetaRow {
  key: string;
  value: string;
}

export interface LocalOutboxRow {
  mutationId: string;
  entity: string;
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

export const DEXIE_DB_NAME = "fgzm-local";

export class FgzmDatabase extends Dexie {
  meta!: EntityTable<LocalMetaRow, "key">;
  outbox!: EntityTable<LocalOutboxRow, "mutationId">;
  wallets!: EntityTable<LocalWalletRow, "id">;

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

/**
 * Deletes all local Dexie tables and queues on logout (PRD §8.3 & F1).
 */
export async function clearLocalDatabase(): Promise<void> {
  localDb.close();
  await Dexie.delete(DEXIE_DB_NAME);
}
