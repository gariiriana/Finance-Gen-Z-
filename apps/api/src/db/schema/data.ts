import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const userState = sqliteTable("user_state", {
  userId: text("user_id").primaryKey(),
  seq: integer("seq").notNull().default(0),
  receiptCount: integer("receipt_count").notNull().default(0),
  receiptBytes: integer("receipt_bytes").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
});

export const wallets = sqliteTable(
  "wallets",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    type: text("type").notNull(),
    openingBalance: integer("opening_balance").notNull(),
    balance: integer("balance").notNull(),
    color: text("color").notNull(),
    hiddenFromPartner: integer("hidden_from_partner").notNull().default(0),
    archived: integer("archived").notNull().default(0),
    sort: integer("sort").notNull().default(0),
    updatedSeq: integer("updated_seq").notNull(),
    deleted: integer("deleted").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_wallets_sync").on(table.userId, table.updatedSeq)],
);

export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    kind: text("kind").notNull(),
    icon: text("icon").notNull(),
    color: text("color").notNull(),
    archived: integer("archived").notNull().default(0),
    sort: integer("sort").notNull().default(0),
    updatedSeq: integer("updated_seq").notNull(),
    deleted: integer("deleted").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_categories_sync").on(table.userId, table.updatedSeq)],
);

export const transactions = sqliteTable(
  "transactions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    type: text("type").notNull(),
    amount: integer("amount").notNull(),
    walletId: text("wallet_id").notNull(),
    toWalletId: text("to_wallet_id"),
    categoryId: text("category_id"),
    goalId: text("goal_id"),
    note: text("note").notNull().default(""),
    merchant: text("merchant"),
    items: text("items").notNull().default("[]"),
    occurredAt: integer("occurred_at").notNull(),
    localDate: text("local_date").notNull(),
    month: text("month").notNull(),
    receiptIds: text("receipt_ids").notNull().default("[]"),
    source: text("source").notNull(),
    recurringId: text("recurring_id"),
    updatedSeq: integer("updated_seq").notNull(),
    deleted: integer("deleted").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("chk_tx_amount", sql`${table.amount} > 0 AND ${table.amount} <= 999999999999`),
    index("idx_tx_sync").on(table.userId, table.updatedSeq),
    index("idx_tx_date").on(table.userId, table.localDate),
  ],
);

export const summaries = sqliteTable(
  "summaries",
  {
    userId: text("user_id").notNull(),
    month: text("month").notNull(),
    income: integer("income").notNull().default(0),
    expense: integer("expense").notNull().default(0),
    txCount: integer("tx_count").notNull().default(0),
    byCategory: text("by_category").notNull().default("{}"),
    byWallet: text("by_wallet").notNull().default("{}"),
    byDay: text("by_day").notNull().default("{}"),
    updatedSeq: integer("updated_seq").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.month] }),
    index("idx_sum_sync").on(table.userId, table.updatedSeq),
  ],
);

export const budgets = sqliteTable(
  "budgets",
  {
    userId: text("user_id").notNull(),
    period: text("period").notNull(),
    totalAmount: integer("total_amount").notNull(),
    basis: text("basis").notNull(),
    pos: text("pos").notNull(),
    copiedFrom: text("copied_from"),
    updatedSeq: integer("updated_seq").notNull(),
    deleted: integer("deleted").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.period] }),
    index("idx_budget_sync").on(table.userId, table.updatedSeq),
  ],
);

export const goals = sqliteTable(
  "goals",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    name: text("name").notNull(),
    targetAmount: integer("target_amount").notNull(),
    savedAmount: integer("saved_amount").notNull().default(0),
    deadline: text("deadline"),
    walletId: text("wallet_id"),
    color: text("color").notNull(),
    archived: integer("archived").notNull().default(0),
    updatedSeq: integer("updated_seq").notNull(),
    deleted: integer("deleted").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_goals_sync").on(table.userId, table.updatedSeq)],
);

export const recurring = sqliteTable(
  "recurring",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    template: text("template").notNull(),
    rule: text("rule").notNull(),
    startDate: text("start_date").notNull(),
    endDate: text("end_date"),
    nextRunDate: text("next_run_date").notNull(),
    active: integer("active").notNull().default(1),
    lastRunDate: text("last_run_date"),
    updatedSeq: integer("updated_seq").notNull(),
    deleted: integer("deleted").notNull().default(0),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_rec_sync").on(table.userId, table.updatedSeq),
    index("idx_rec_due").on(table.active, table.nextRunDate),
  ],
);

export const receiptsIndex = sqliteTable(
  "receipts_index",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    txId: text("tx_id"),
    width: integer("width"),
    height: integer("height"),
    bytes: integer("bytes").notNull(),
    ocr: text("ocr"),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
    updatedSeq: integer("updated_seq").notNull(),
    deleted: integer("deleted").notNull().default(0),
  },
  (table) => [
    index("idx_ri_sync").on(table.userId, table.updatedSeq),
    index("idx_ri_exp").on(table.expiresAt),
  ],
);

export const aiConversations = sqliteTable(
  "ai_conversations",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    title: text("title").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_aic_user").on(table.userId, table.updatedAt)],
);

export const aiMessages = sqliteTable(
  "ai_messages",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id").notNull(),
    userId: text("user_id").notNull(),
    role: text("role").notNull(),
    text: text("text").notNull(),
    cards: text("cards").notNull().default("[]"),
    sources: text("sources").notNull().default("[]"),
    provider: text("provider"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_aim_conv").on(table.conversationId, table.createdAt)],
);

export const appliedMutations = sqliteTable(
  "applied_mutations",
  {
    userId: text("user_id").notNull(),
    mutationId: text("mutation_id").notNull(),
    appliedAt: integer("applied_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.mutationId] })],
);
